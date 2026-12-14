//! File access with the semantics of the Python pipeline: bounded evidence reads,
//! crash-safe replacement of generated artifacts, `Path.read_text()` newline handling and
//! `OSError` messages in CPython's `[Errno N] message: 'path'` form.

use crate::py::{PyErr, PyResult, text};
use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The repository root: `UNIBENCH_ROOT` when set, otherwise the checkout this binary was
/// built from (the crate lives in `crates/unibench`).
pub fn project_root() -> &'static Path {
    static ROOT: OnceLock<PathBuf> = OnceLock::new();
    ROOT.get_or_init(|| {
        let configured = std::env::var_os("UNIBENCH_ROOT")
            .map(PathBuf::from)
            .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."));
        fs::canonicalize(&configured).unwrap_or(configured)
    })
}

/// `str(OSError)` for an I/O failure on `path`.
pub fn os_error(error: &std::io::Error, path: &Path) -> PyErr {
    PyErr::os(os_error_message(error, Some(path)))
}

/// CPython's rendering of an OS error, with or without the file name.
pub fn os_error_message(error: &std::io::Error, path: Option<&Path>) -> String {
    let rendered = error.to_string();
    match error.raw_os_error() {
        Some(code) => {
            let reason = rendered.strip_suffix(&format!(" (os error {code})")).unwrap_or(&rendered);
            match path {
                Some(p) => format!("[Errno {code}] {reason}: {}", text::repr_str(&p.to_string_lossy())),
                None => format!("[Errno {code}] {reason}"),
            }
        }
        None => rendered,
    }
}

/// CPython rejects a path containing a NUL byte before making any system call; this is
/// the builtin `open()` wording.
fn reject_nul(path: &Path) -> PyResult<()> {
    if path.as_os_str().as_encoded_bytes().contains(&0) {
        return Err(PyErr::value("embedded null byte"));
    }
    Ok(())
}

/// [`reject_nul`] in the `os` module's wording, which names the function and the argument
/// (`os.lstat` says "lstat: embedded null character in path").
fn reject_nul_os(path: &Path, function: &str, argument: &str) -> PyResult<()> {
    if path.as_os_str().as_encoded_bytes().contains(&0) {
        return Err(PyErr::value(format!("{function}: embedded null character in {argument}")));
    }
    Ok(())
}

/// `stat(path)` (or `lstat` when `follow` is false) as pathlib's predicates use it
/// (Python 3.13): `None` when the path is missing or unreachable (`ENOENT`, `ENOTDIR`,
/// `EBADF`, `ELOOP`) or contains a NUL byte; any other failure raises.
fn stat_present(path: &Path, follow: bool) -> PyResult<Option<fs::Metadata>> {
    if reject_nul(path).is_err() {
        return Ok(None);
    }
    let result = if follow { fs::metadata(path) } else { fs::symlink_metadata(path) };
    match result {
        Ok(metadata) => Ok(Some(metadata)),
        Err(e) if matches!(e.raw_os_error(), Some(libc::ENOENT | libc::ENOTDIR | libc::EBADF | libc::ELOOP)) => {
            Ok(None)
        }
        Err(e) => Err(os_error(&e, path)),
    }
}

/// `Path.exists()`.
pub fn path_exists(path: &Path) -> PyResult<bool> {
    Ok(stat_present(path, true)?.is_some())
}

/// `Path.is_file()`: a regular file, or a symlink to one.
pub fn path_is_file(path: &Path) -> PyResult<bool> {
    Ok(stat_present(path, true)?.is_some_and(|m| m.is_file()))
}

/// `Path.is_dir()`.
pub fn path_is_dir(path: &Path) -> PyResult<bool> {
    Ok(stat_present(path, true)?.is_some_and(|m| m.is_dir()))
}

/// `Path.is_symlink()`.
pub fn path_is_symlink(path: &Path) -> PyResult<bool> {
    Ok(stat_present(path, false)?.is_some_and(|m| m.file_type().is_symlink()))
}

/// `Path.stat().st_size`.
pub fn file_size(path: &Path) -> PyResult<u64> {
    reject_nul_os(path, "stat", "path")?;
    fs::metadata(path).map(|m| m.len()).map_err(|e| os_error(&e, path))
}

/// The entries of `directory` as `os.scandir` lists them, or `None` when listing fails at
/// any point (glob ignores the whole directory then).
fn scandir(directory: &Path) -> Option<Vec<fs::DirEntry>> {
    fs::read_dir(directory).ok()?.collect::<Result<Vec<_>, _>>().ok()
}

/// `list(top.rglob("*"))` (Python 3.13, `recurse_symlinks=False`): every descendant, hidden
/// ones included, in the order glob's recursive selector yields them. Symlinked directories
/// are listed but not entered; directories that cannot be listed are skipped.
pub fn rglob_all(top: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = scandir(top).into_iter().flatten().map(|entry| entry.path()).collect();
    let mut stack = vec![top.to_path_buf()];
    while let Some(directory) = stack.pop() {
        for entry in scandir(&directory).into_iter().flatten() {
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                let path = entry.path();
                found.extend(scandir(&path).into_iter().flatten().map(|child| child.path()));
                stack.push(path);
            }
        }
    }
    found
}

/// `directory.glob(prefix + "*" + suffix)`: the entries whose names carry both affixes
/// without overlapping, hidden ones included, sorted by name.
pub fn glob_affix(directory: &Path, prefix: &str, suffix: &str) -> Vec<PathBuf> {
    let (prefix, suffix) = (prefix.as_bytes(), suffix.as_bytes());
    let mut paths: Vec<PathBuf> = scandir(directory)
        .into_iter()
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.as_bytes();
            name.len() >= prefix.len() + suffix.len() && name.starts_with(prefix) && name.ends_with(suffix)
        })
        .map(|entry| entry.path())
        .collect();
    paths.sort();
    paths
}

/// `os.path.realpath(path)` (Python 3.13, `strict=False`): resolve symlinks one component
/// at a time. A component that cannot be examined is kept as written, `..` removes the last
/// resolved component, and a symlink loop leaves the looping link unresolved. A NUL byte
/// raises `ValueError`.
pub fn realpath(path: &Path) -> PyResult<PathBuf> {
    let parts =
        |raw: &[u8]| -> Vec<Option<Vec<u8>>> { raw.split(|&b| b == b'/').rev().map(|p| Some(p.to_vec())).collect() };
    let raw = path.as_os_str().as_bytes();
    // Unprocessed parts, last first. `None` marks a symlink whose target has just been
    // resolved; the symlink's own path sits below it.
    let mut rest = parts(raw);
    let mut part_count = rest.len();
    let mut resolved: Vec<u8> = if raw.starts_with(b"/") {
        b"/".to_vec()
    } else {
        std::env::current_dir().map_err(|e| PyErr::os(os_error_message(&e, None)))?.into_os_string().into_vec()
    };
    let mut seen: HashMap<Vec<u8>, Option<Vec<u8>>> = HashMap::new();
    while part_count > 0 {
        let Some(name) = rest.pop().flatten() else {
            if let Some(link) = rest.pop().flatten() {
                seen.insert(link, Some(resolved.clone()));
            }
            continue;
        };
        part_count -= 1;
        if name.is_empty() || name == b"." {
            continue;
        }
        if name == b".." {
            let cut = resolved.iter().rposition(|&b| b == b'/').unwrap_or(0);
            resolved.truncate(cut);
            if resolved.is_empty() {
                resolved.push(b'/');
            }
            continue;
        }
        let mut candidate = resolved.clone();
        if candidate != b"/" {
            candidate.push(b'/');
        }
        candidate.extend_from_slice(&name);
        let candidate_path = Path::new(OsStr::from_bytes(&candidate));
        reject_nul_os(candidate_path, "lstat", "path")?;
        let is_link = fs::symlink_metadata(candidate_path).is_ok_and(|m| m.file_type().is_symlink());
        if is_link && let Some(cached) = seen.get(&candidate) {
            // A resolved link reuses its target; an unresolved one is a loop.
            resolved = cached.clone().unwrap_or(candidate);
            continue;
        }
        match is_link.then(|| fs::read_link(candidate_path).ok()).flatten() {
            Some(target) => {
                let target = target.into_os_string().into_vec();
                if target.starts_with(b"/") {
                    resolved = b"/".to_vec();
                }
                seen.insert(candidate.clone(), None);
                rest.push(Some(candidate));
                rest.push(None);
                let target_parts = parts(&target);
                part_count += target_parts.len();
                rest.extend(target_parts);
            }
            None => resolved = candidate,
        }
    }
    Ok(PathBuf::from(OsString::from_vec(resolved)))
}

/// `read_bounded(path, maximum)`: at most `maximum` bytes, or a `ValueError`.
pub fn read_bounded(path: &Path, maximum: usize) -> PyResult<Vec<u8>> {
    reject_nul(path)?;
    let file = File::open(path).map_err(|e| os_error(&e, path))?;
    let mut content = Vec::new();
    file.take(maximum as u64 + 1).read_to_end(&mut content).map_err(|e| os_error(&e, path))?;
    if content.len() > maximum {
        return Err(PyErr::value(format!("Source snapshot exceeds bounded input size: {}", path.display())));
    }
    Ok(content)
}

/// `Path.read_bytes()`.
pub fn read_bytes(path: &Path) -> PyResult<Vec<u8>> {
    reject_nul(path)?;
    fs::read(path).map_err(|e| os_error(&e, path))
}

/// `bytes.decode()` (UTF-8, strict) with CPython's `UnicodeDecodeError` message.
pub fn decode_utf8(bytes: Vec<u8>) -> PyResult<String> {
    String::from_utf8(bytes).or_else(|e| crate::py::json::decode_utf8_strict(e.as_bytes()).map_err(PyErr::from))
}

/// `Path.read_text()` in a UTF-8 locale: strict decoding plus universal newlines
/// (`\r\n` and `\r` become `\n`).
pub fn read_text(path: &Path) -> PyResult<String> {
    let text = decode_utf8(read_bytes(path)?)?;
    Ok(universal_newlines(text))
}

/// The newline translation Python's text mode applies when reading.
pub fn universal_newlines(text: String) -> String {
    if !text.contains('\r') {
        return text;
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// `write_atomic(path, content)`: write a sibling temporary file (`mkstemp`, mode 0600),
/// fsync it, then rename it over the target; the temporary never outlives the call.
pub fn write_atomic(path: &Path, content: &[u8]) -> PyResult<()> {
    let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    make_dirs(parent)?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let (temporary, mut stream) = create_temporary(parent, &name)?;
    let result = (|| -> PyResult<()> {
        stream.write_all(content).map_err(|e| os_error(&e, &temporary))?;
        stream.flush().map_err(|e| os_error(&e, &temporary))?;
        stream.sync_all().map_err(|e| os_error(&e, &temporary))?;
        drop(stream);
        replace(&temporary, path)
    })();
    let _ = fs::remove_file(&temporary);
    result
}

/// `Path.mkdir(parents=True, exist_ok=True)`.
pub fn make_dirs(path: &Path) -> PyResult<()> {
    fs::create_dir_all(path).map_err(|e| os_error(&e, path))
}

/// `Path.write_bytes(content)`: create or truncate, then write.
pub fn write_bytes(path: &Path, content: &[u8]) -> PyResult<()> {
    fs::write(path, content).map_err(|e| os_error(&e, path))
}

/// `Path.replace(target)` (`os.replace`), reporting both paths as CPython does.
pub fn replace(from: &Path, to: &Path) -> PyResult<()> {
    if let Some(message) = REPLACE_FAILURE.with(|failure| failure.borrow().clone()) {
        return Err(PyErr::os(message));
    }
    fs::rename(from, to).map_err(|e| PyErr::os(rename_message(&e, from, to)))
}

thread_local! {
    static REPLACE_FAILURE: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}

/// Make [`replace`] on this thread fail with `OSError(message)` until the returned guard
/// drops: the seam tests use to show a failed publication keeps the previous artifact
/// (`mock.patch("pipeline_io.os.replace", side_effect=OSError(...))` in the Python tests).
pub fn fail_replace(message: &str) -> ReplaceFailure {
    REPLACE_FAILURE.with(|failure| *failure.borrow_mut() = Some(message.to_owned()));
    ReplaceFailure(std::marker::PhantomData)
}

/// Restores [`replace`] when dropped. Not `Send`: the failure belongs to one thread.
pub struct ReplaceFailure(std::marker::PhantomData<*const ()>);

impl Drop for ReplaceFailure {
    fn drop(&mut self) {
        REPLACE_FAILURE.with(|failure| failure.borrow_mut().take());
    }
}

fn rename_message(error: &std::io::Error, from: &Path, to: &Path) -> String {
    match error.raw_os_error() {
        Some(_) => format!("{} -> {}", os_error_message(error, Some(from)), text::repr_str(&to.to_string_lossy())),
        None => error.to_string(),
    }
}

/// `tempfile.mkstemp(prefix=f".{name}.", dir=parent)`.
fn create_temporary(parent: &Path, name: &str) -> PyResult<(PathBuf, File)> {
    use std::os::unix::fs::OpenOptionsExt;
    const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789_";
    for attempt in 0u32..100 {
        let mut seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0)
            ^ (u64::from(std::process::id()) << 32)
            ^ u64::from(attempt).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let mut suffix = String::with_capacity(8);
        for _ in 0..8 {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            suffix.push(ALPHABET[(seed % ALPHABET.len() as u64) as usize] as char);
        }
        let candidate = parent.join(format!(".{name}.{suffix}"));
        match OpenOptions::new().write(true).create_new(true).mode(0o600).open(&candidate) {
            Ok(file) => return Ok((candidate, file)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(os_error(&e, &candidate)),
        }
    }
    Err(PyErr::os(format!("[Errno 17] No usable temporary file name found in {}", parent.display())))
}

/// `str(PurePosixPath(raw))` on bytes: drop empty and `.` components and trailing
/// separators; exactly two leading slashes are kept.
fn normalize(raw: &[u8]) -> Vec<u8> {
    let mut out = match (raw.starts_with(b"/"), raw.starts_with(b"//") && !raw.starts_with(b"///")) {
        (true, true) => b"//".to_vec(),
        (true, false) => b"/".to_vec(),
        (false, _) => Vec::new(),
    };
    let parts: Vec<&[u8]> = raw.split(|&b| b == b'/').filter(|p| !p.is_empty() && *p != b".").collect();
    out.extend(parts.join(&b'/'));
    if out.is_empty() {
        out.push(b'.');
    }
    out
}

/// `str(Path(arg))`: drop empty and `.` components and trailing separators.
pub fn display_path(arg: &str) -> String {
    String::from_utf8(normalize(arg.as_bytes())).expect("splitting UTF-8 at '/' keeps it UTF-8")
}

/// `base / part` for pathlib paths: an absolute part replaces the base, and the result is
/// normalized as `PurePosixPath` does.
pub fn join(base: &Path, part: &OsStr) -> PathBuf {
    let (base, part) = (base.as_os_str().as_bytes(), part.as_bytes());
    let raw = if part.starts_with(b"/") || base.is_empty() {
        part.to_vec()
    } else if base.ends_with(b"/") {
        [base, part].concat()
    } else {
        [base, b"/", part].concat()
    };
    PathBuf::from(OsString::from_vec(normalize(&raw)))
}

/// `Path.mkdir(exist_ok=True)` without `parents`: an existing directory is fine, a missing
/// parent is not.
pub fn mkdir_exist_ok(path: &Path) -> PyResult<()> {
    reject_nul_os(path, "mkdir", "path")?;
    match fs::create_dir(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(os_error(&e, path)),
        Err(e) if path_is_dir(path)? => {
            drop(e);
            Ok(())
        }
        Err(e) => Err(os_error(&e, path)),
    }
}

/// `path.open("xb")`: create a new file, failing if anything exists there.
pub fn create_new(path: &Path) -> PyResult<File> {
    reject_nul(path)?;
    OpenOptions::new().write(true).create_new(true).open(path).map_err(|e| os_error(&e, path))
}

/// `Path.unlink(missing_ok=True)`.
pub fn unlink_missing_ok(path: &Path) -> PyResult<()> {
    reject_nul_os(path, "unlink", "path")?;
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(os_error(&e, path)),
        _ => Ok(()),
    }
}

/// `Path.unlink()`.
pub fn unlink(path: &Path) -> PyResult<()> {
    reject_nul_os(path, "unlink", "path")?;
    fs::remove_file(path).map_err(|e| os_error(&e, path))
}

/// `link.hardlink_to(target)` (`os.link(target, link)`), reporting both paths as CPython
/// does.
pub fn hard_link(target: &Path, link: &Path) -> PyResult<()> {
    reject_nul_os(target, "link", "src")?;
    reject_nul_os(link, "link", "dst")?;
    fs::hard_link(target, link).map_err(|e| PyErr::os(rename_message(&e, target, link)))
}

/// `shutil.disk_usage(path).free`: `f_bavail * f_frsize` from `statvfs`.
pub fn disk_free(path: &Path) -> PyResult<u64> {
    reject_nul_os(path, "statvfs", "path")?;
    let c_path = std::ffi::CString::new(path.as_os_str().as_bytes())
        .map_err(|_| PyErr::value("statvfs: embedded null character in path"))?;
    // SAFETY: `c_path` is a valid C string and `stats` is plain data `statvfs` fills in.
    let stats = unsafe {
        let mut stats: libc::statvfs = std::mem::zeroed();
        if libc::statvfs(c_path.as_ptr(), &mut stats) != 0 {
            return Err(os_error(&std::io::Error::last_os_error(), path));
        }
        stats
    };
    // `fsblkcnt_t` and `c_ulong` are 64-bit on 64-bit Linux but narrower elsewhere (macOS).
    #[allow(clippy::useless_conversion)]
    let free = u64::from(stats.f_bavail).saturating_mul(u64::from(stats.f_frsize));
    Ok(free)
}

//! `unibench package-taste`: package the verified local Taste build without dependencies or
//! browser traces, as `exports/UniBench-Kinetic-Atlas-Taste.zip`.
//!
//! The source/build snapshot must still match `artifacts/taste/final-build-source-sha256.json`.
//! The selection takes the root project files, every allowed file under the source, data,
//! build and documentation directories, the final Taste evidence, and the local targets that
//! selected Markdown documents link to, so included documentation stays navigable. Each file
//! is hashed again as it is archived; the archive is read back and CRC-checked, then
//! published by hard link, which cannot silently replace an archive created concurrently.
//! The partial archive never outlives a failure.

use super::{path_part, sha256_hex};
use crate::args::{Kind, Opt, Spec};
use crate::fsio::{
    create_new, disk_free, display_path, file_size, glob_affix, hard_link, join, mkdir_exist_ok, path_exists,
    path_is_dir, path_is_file, path_is_symlink, project_root, read_bytes, read_text, realpath, rglob_all, unlink,
    unlink_missing_ok, write_bytes,
};
use crate::py::dt::DateTime;
use crate::py::json::{self, Dump, Value};
use crate::py::obj::{item, iterate, py_str};
use crate::py::url::{unquote, urlsplit};
use crate::py::zipfile::{ZipReader, ZipWriter};
use crate::py::{Exc, PyErr, PyResult, text};
use crate::pydict;
use regex::Regex;
use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs::File;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::LazyLock;

const SPEC: Spec = Spec {
    prog: "unibench package-taste",
    description: "Package the verified local Taste build without dependencies or browser traces.",
    abbrev: true,
    options: &[
        Opt { flag: "--dry-run", kind: Kind::Switch, help: Some("Inspect the package without writing a ZIP") },
        Opt { flag: "--plan", kind: Kind::Text, help: Some("Write the selected file/hash manifest as JSON") },
    ],
};

const PREFIX: &str = "UniBench-Kinetic-Atlas-Taste";
const EXCLUDED_PARTS: [&str; 4] = ["node_modules", ".git", "__pycache__", ".ruff_cache"];
const ROOT_FILES: [&str; 9] = [
    ".gitignore",
    "README.md",
    "index.html",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "vite.config.ts",
    "vitest.config.ts",
    "playwright.config.ts",
];
const DIRECTORIES: [&str; 8] = ["src", "tests", "scripts", "public", "data", "dist", "docs", "research"];
const EXCLUSIONS: [&str; 6] = [
    "node_modules",
    ".git",
    "test-results*",
    "browser traces",
    "old export archives",
    "unreferenced historical screenshots",
];
/// Head room on top of the uncompressed size before packaging starts.
const SPARE_BYTES: u64 = 32 * 1024 * 1024;

/// Fenced code blocks, whose link-like text is not navigation.
static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)```.*?```").expect("valid fence pattern"));
/// Markdown links and images; the target is an `<...>` form or a run without whitespace
/// (Python's `\s`) or `)`.
static LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"!?\[[^\]]*\]\((<[^>]+>|[^{})]+)", text::RE_SPACE)).expect("valid link pattern")
});

/// One selected file as the manifest records it.
struct Entry {
    path: String,
    bytes: u64,
    sha256: String,
}

/// pathlib's `suffix`: the last `.`-suffix of a name that neither starts nor ends with it.
fn suffix(name: &[u8]) -> &[u8] {
    match name.iter().rposition(|&b| b == b'.') {
        Some(i) if i > 0 && i + 1 < name.len() => &name[i..],
        _ => b"",
    }
}

/// `path.relative_to(root)`, with pathlib's error for a path outside it.
fn relative_to<'a>(path: &'a Path, root: &Path) -> PyResult<&'a Path> {
    path.strip_prefix(root).map_err(|_| {
        PyErr::value(format!(
            "{} is not in the subpath of {}",
            text::repr_str(&path.to_string_lossy()),
            text::repr_str(&root.to_string_lossy())
        ))
    })
}

/// Regular, non-symlinked files outside dependency, VCS, cache and test-result
/// directories, minus Finder metadata, bytecode, TypeScript build info and archives.
fn allowed(path: &Path, root: &Path) -> PyResult<bool> {
    let relative = relative_to(path, root)?;
    if !path_is_file(path)? || path_is_symlink(path)? {
        return Ok(false);
    }
    let excluded_part = relative.components().any(|part| {
        let part = part.as_os_str().as_bytes();
        EXCLUDED_PARTS.iter().any(|excluded| part == excluded.as_bytes()) || part.starts_with(b"test-results")
    });
    let name = path.file_name().map(OsStr::as_bytes).unwrap_or_default();
    Ok(!excluded_part && name != b".DS_Store" && !matches!(suffix(name), b".pyc" | b".tsbuildinfo" | b".zip"))
}

/// Add the local targets one Markdown document links to: a file when allowed, a directory's
/// allowed descendants. Targets must stay inside the project and exist.
fn add_link_targets(document: &Path, root: &Path, files: &mut BTreeSet<PathBuf>) -> PyResult<()> {
    let content = read_text(document)?;
    let content = FENCE.replace_all(&content, "");
    let parent = document.parent().unwrap_or(document);
    for capture in LINK.captures_iter(&content) {
        let target = urlsplit(capture[1].trim_matches(['<', '>']))?;
        if !target.scheme.is_empty() || !target.netloc.is_empty() || target.path.is_empty() {
            continue;
        }
        let path = realpath(&join(parent, OsStr::new(&unquote(&target.path))))?;
        if !path.starts_with(root) {
            return Err(PyErr::value(format!("Local document target escapes the project: {}", document.display())));
        }
        if !path_exists(&path)? {
            return Err(PyErr::value(format!("Missing local document target: {}", path.display())));
        }
        if path_is_dir(&path)? {
            for descendant in rglob_all(&path) {
                if allowed(&descendant, root)? {
                    files.insert(descendant);
                }
            }
        } else if allowed(&path, root)? {
            files.insert(path);
        }
    }
    Ok(())
}

/// The files to package, in path order.
fn select_files(root: &Path) -> PyResult<Vec<PathBuf>> {
    let mut files: BTreeSet<PathBuf> = ROOT_FILES.iter().map(|name| root.join(name)).collect();
    for directory in DIRECTORIES {
        for path in rglob_all(&root.join(directory)) {
            if allowed(&path, root)? {
                files.insert(path);
            }
        }
    }
    let taste = root.join("artifacts/taste");
    files.extend(glob_affix(&taste, "final-", ".png"));
    files.extend(["data-integrity.json", "final-build-source-sha256.json"].map(|name| taste.join(name)));
    files.extend(glob_affix(&taste.join("validation"), "", ".log"));

    // Retain linked historical evidence so included documentation stays navigable. Only the
    // documents selected so far are scanned, not the targets they add.
    let documents: Vec<PathBuf> = files
        .iter()
        .filter(|path| suffix(path.file_name().map(OsStr::as_bytes).unwrap_or_default()) == b".md")
        .cloned()
        .collect();
    for document in documents {
        add_link_targets(&document, root, &mut files)?;
    }
    let mut selected = Vec::with_capacity(files.len());
    for path in files {
        if allowed(&path, root)? {
            selected.push(path);
        }
    }
    Ok(selected)
}

/// The source and production-build files recorded at verification must be unchanged.
fn verify_snapshot(root: &Path) -> PyResult<()> {
    let manifest = json::loads(&read_text(&root.join("artifacts/taste/final-build-source-sha256.json"))?)?;
    for group in ["source", "productionBuild"] {
        let files = item(item(&manifest, group)?, "files")?;
        for entry in iterate(files)?.iter() {
            let relative = item(entry, "path")?;
            let path = join(root, OsStr::new(path_part(relative)?));
            if !path_is_file(&path)? || Value::from(sha256_hex(&read_bytes(&path)?)) != *item(entry, "sha256")? {
                return Err(PyErr::value(format!("Source/build snapshot changed: {}", py_str(relative))));
            }
        }
    }
    Ok(())
}

/// `str(path.relative_to(root))`. File names must be UTF-8: the manifest and the archive
/// store them as text.
fn relative_name(path: &Path, root: &Path) -> PyResult<String> {
    let relative = relative_to(path, root)?;
    relative
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| PyErr::value(format!("File name is not valid UTF-8: {}", relative.display())))
}

/// Write every file and the release manifest into the new archive, then read it back.
fn write_archive(handle: File, temporary: &Path, files: &[PathBuf], entries: &[Entry], manifest: &str) -> PyResult<()> {
    let mut archive = ZipWriter::new(handle);
    for (path, entry) in files.iter().zip(entries) {
        let data = read_bytes(path)?;
        if sha256_hex(&data) != entry.sha256 {
            return Err(PyErr::value(format!("File changed during packaging: {}", entry.path)));
        }
        archive.writestr(&format!("{PREFIX}/{}", entry.path), &data)?;
    }
    archive.writestr(&format!("{PREFIX}/RELEASE_MANIFEST.json"), manifest.as_bytes())?;
    drop(archive.finish()?);

    let handle = File::open(temporary).map_err(|e| crate::fsio::os_error(&e, temporary))?;
    let mut archive = ZipReader::open(handle)?;
    if let Some(bad_member) = archive.testzip()? {
        return Err(PyErr::value(format!("Archive CRC verification failed: {bad_member}")));
    }
    for entry in entries {
        let data = archive.read(&format!("{PREFIX}/{}", entry.path))?;
        if data.len() as u64 != entry.bytes || sha256_hex(&data) != entry.sha256 {
            return Err(PyErr::value(format!("Archived byte verification failed: {}", entry.path)));
        }
    }
    Ok(())
}

fn run(dry_run: bool, plan: Option<&str>) -> PyResult<()> {
    let root = project_root();
    verify_snapshot(root)?;
    let files = select_files(root)?;
    let mut entries = Vec::with_capacity(files.len());
    for path in &files {
        let relative = relative_name(path, root)?;
        let bytes = file_size(path)?;
        entries.push(Entry { path: relative, bytes, sha256: sha256_hex(&read_bytes(path)?) });
    }
    let total_bytes: u64 = entries.iter().map(|entry| entry.bytes).sum();
    let created_at = DateTime::now_utc().isoformat();
    let manifest = pydict! {
        "schemaVersion" => 1,
        "createdAt" => created_at.as_str(),
        "rootDirectory" => PREFIX,
        "fileCount" => entries.len(),
        "totalBytes" => total_bytes,
        "files" => Value::List(
            entries
                .iter()
                .map(|entry| pydict! { "path" => entry.path.as_str(), "bytes" => entry.bytes, "sha256" => entry.sha256.as_str() })
                .collect(),
        ),
        "manifestExcludesItself" => true,
        "exclusions" => Value::List(EXCLUSIONS.iter().map(|&name| Value::from(name)).collect()),
    };
    let manifest = Dump::new().indent(2).dumps(&manifest) + "\n";
    if let Some(plan) = plan {
        write_bytes(Path::new(&display_path(plan)), manifest.as_bytes())?;
    }
    let exports = root.join("exports");
    let output = exports.join(format!("{PREFIX}.zip"));
    let output_name = output.to_string_lossy().into_owned();
    if dry_run {
        let summary = pydict! {
            "dryRun" => true,
            "fileCount" => entries.len(),
            "uncompressedBytes" => total_bytes,
            "output" => output_name.as_str(),
        };
        println!("{}", Dump::new().indent(2).dumps(&summary));
        return Ok(());
    }
    if path_exists(&output)? {
        return Err(PyErr::os(format!("Refusing to overwrite existing archive: {output_name}")));
    }
    if disk_free(root)? < total_bytes + SPARE_BYTES {
        return Err(PyErr::os("Insufficient free space for safe package verification"));
    }
    mkdir_exist_ok(&exports)?;
    let temporary = exports.join(format!("{PREFIX}.zip.partial"));
    let handle = create_new(&temporary)?;
    let published = write_archive(handle, &temporary, &files, &entries, &manifest)
        // Hard-link publication cannot silently replace a concurrently created ZIP.
        .and_then(|()| hard_link(&temporary, &output))
        .and_then(|()| unlink(&temporary));
    if let Err(error) = published {
        unlink_missing_ok(&temporary)?;
        return Err(error);
    }
    let verification = pydict! {
        "fileCount" => entries.len(),
        "uncompressedBytes" => total_bytes,
        "output" => output_name.as_str(),
        "createdAt" => created_at.as_str(),
        "archiveBytes" => file_size(&output)?,
        "archiveSha256" => sha256_hex(&read_bytes(&output)?),
        "archiveMemberCount" => entries.len() + 1,
        "crcVerification" => "passed for every archive member",
        "verifiedFileCount" => entries.len(),
        "verification" => "Every archived file matched its pre-package SHA-256 and byte length without extraction",
    };
    let verification = Dump::new().indent(2).dumps(&verification);
    write_bytes(&exports.join(format!("{PREFIX}.verification.json")), format!("{verification}\n").as_bytes())?;
    println!("{verification}");
    Ok(())
}

pub fn main(argv: &[String]) -> ExitCode {
    let parsed = match SPEC.parse(argv) {
        Ok(parsed) => parsed,
        Err(code) => return code,
    };
    let result = run(parsed.flag("--dry-run"), parsed.value("--plan"));
    super::finish(result, "", &[Exc::OSError, Exc::ValueError, Exc::BadZipFile])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_pathlib_suffixes() {
        assert_eq!(suffix(b"a.tar.gz"), b".gz");
        assert_eq!(suffix(b".bashrc"), b"");
        assert_eq!(suffix(b"name."), b"");
        assert_eq!(suffix(b"plain"), b"");
    }

    #[test]
    fn finds_markdown_link_targets() {
        let text = "[a](docs/x.md) ![i](<img one.png>) [b](  y) [c](z w)\n```\n[d](hidden.md)\n```\n[e](f\u{1c}g)";
        let content = FENCE.replace_all(text, "");
        let targets: Vec<&str> = LINK.captures_iter(&content).map(|c| c.get(1).unwrap().as_str()).collect();
        assert_eq!(targets, ["docs/x.md", "<img one.png>", "z", "f"]);
    }
}

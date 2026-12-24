//! The ZIP layout Python 3.13's `zipfile` writes for `ZipFile(fp, "w", ZIP_DEFLATED,
//! compresslevel=6)` followed by `writestr(name, data)` calls on a seekable file, and the
//! reads `testzip()` and `read(name)` perform on it.
//!
//! Headers, field values, member order, flags, timestamps (`time.localtime()` at each
//! `writestr`) and external attributes match CPython; the deflate stream itself comes from
//! miniz_oxide rather than zlib, so compressed bytes differ while the stored data, sizes and
//! CRC-32 values do not. ZIP64 records are never written: a member or archive that would
//! need them is refused with an error instead. When reading, a corrupt deflate stream is
//! reported like a CRC mismatch (`BadZipFile`), where CPython raises `zlib.error`.

use super::{Exc, PyErr, PyResult, text};
use flate2::Compression;
use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};

const LOCAL_SIGNATURE: &[u8; 4] = b"PK\x03\x04";
const CENTRAL_SIGNATURE: &[u8; 4] = b"PK\x01\x02";
const END_SIGNATURE: &[u8; 4] = b"PK\x05\x06";
const LOCAL_HEADER_SIZE: usize = 30;
const CENTRAL_HEADER_SIZE: usize = 46;
const END_RECORD_SIZE: usize = 22;
/// `DEFAULT_VERSION`: what a deflated member needs and what the writer claims.
const DEFAULT_VERSION: u8 = 20;
/// `create_system` on any non-Windows platform.
const CREATE_SYSTEM_UNIX: u8 = 3;
const STORED: u16 = 0;
const DEFLATED: u16 = 8;
const UTF8_FLAG: u16 = 0x800;
/// `ZIP64_LIMIT`: beyond this a size or offset needs ZIP64 records.
const ZIP64_LIMIT: u64 = (1 << 31) - 1;
/// `ZIP_FILECOUNT_LIMIT`.
const FILECOUNT_LIMIT: usize = (1 << 16) - 1;
/// `0o600 << 16`: a regular file readable and writable by its owner.
const EXTERNAL_ATTR: u32 = 0o600 << 16;

fn bad_zip(msg: impl Into<String>) -> PyErr {
    PyErr::new(Exc::BadZipFile, msg)
}

fn zip64_refused(what: &str) -> PyErr {
    PyErr::value(format!("{what} would require ZIP64 extensions, which this archive writer does not produce"))
}

fn write_error(error: &std::io::Error) -> PyErr {
    PyErr::os(crate::fsio::os_error_message(error, None))
}

unsafe extern "C" {
    /// POSIX `tzset()`, which the `libc` crate does not declare: load the zone from `TZ`.
    fn tzset();
}

/// `time.localtime(time.time())[:6]` as the DOS date and time fields `ZipInfo` stores.
fn dos_timestamp() -> PyResult<(u16, u16)> {
    let seconds = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let when = libc::time_t::try_from(seconds).map_err(|_| PyErr::new(Exc::OverflowError, "timestamp out of range"))?;
    // SAFETY: `tm` is plain data that `localtime_r` fills in; both pointers are valid for the
    // duration of the calls.
    let tm = unsafe {
        let mut tm: libc::tm = std::mem::zeroed();
        tzset();
        if libc::localtime_r(&when, &mut tm).is_null() {
            return Err(PyErr::new(Exc::OverflowError, "timestamp out of range for platform time_t"));
        }
        tm
    };
    let year = i64::from(tm.tm_year) + 1900;
    if year < 1980 {
        return Err(PyErr::value("ZIP does not support timestamps before 1980"));
    }
    if year > 1980 + 127 {
        return Err(PyErr::value("ZIP does not support timestamps after 2107"));
    }
    let date = (((year - 1980) << 9) | (i64::from(tm.tm_mon + 1) << 5) | i64::from(tm.tm_mday)) as u16;
    let time = ((tm.tm_hour << 11) | (tm.tm_min << 5) | (tm.tm_sec / 2)) as u16;
    Ok((time, date))
}

/// `ZipInfo._encodeFilenameFlags()`: ASCII names as they are, others as UTF-8 with the
/// language-encoding flag.
fn encode_name(name: &str) -> (Vec<u8>, u16) {
    (name.as_bytes().to_vec(), if name.is_ascii() { 0 } else { UTF8_FLAG })
}

struct Written {
    name: Vec<u8>,
    flags: u16,
    time: u16,
    date: u16,
    crc: u32,
    compress_size: u32,
    file_size: u32,
    header_offset: u32,
}

/// An archive being written member by member.
pub struct ZipWriter {
    out: BufWriter<File>,
    offset: u64,
    members: Vec<Written>,
    names: HashSet<String>,
}

impl ZipWriter {
    /// `ZipFile(file, "w", compression=ZIP_DEFLATED, compresslevel=6)` on a new, empty file.
    pub fn new(file: File) -> Self {
        ZipWriter { out: BufWriter::new(file), offset: 0, members: Vec::new(), names: HashSet::new() }
    }

    /// `writestr(name, data)`: one deflated member stamped with the current local time.
    pub fn writestr(&mut self, name: &str, data: &[u8]) -> PyResult<()> {
        let (time, date) = dos_timestamp()?;
        // `_sanitize_filename`: a NUL ends the name.
        let name = name.split('\0').next().unwrap_or_default();
        if !self.names.insert(name.to_owned()) {
            eprintln!("UserWarning: Duplicate name: {}", text::repr_str(name));
        }
        // `_open_to_write` switches to ZIP64 once `file_size * 1.05` passes the limit.
        if data.len() as f64 * 1.05 > ZIP64_LIMIT as f64 {
            return Err(zip64_refused("Filesize"));
        }
        if self.offset > ZIP64_LIMIT {
            return Err(zip64_refused("Zipfile size"));
        }
        let mut encoder = DeflateEncoder::new(Vec::with_capacity(data.len() / 2 + 64), Compression::new(6));
        encoder.write_all(data).map_err(|e| write_error(&e))?;
        let compressed = encoder.finish().map_err(|e| write_error(&e))?;
        if compressed.len() as u64 > ZIP64_LIMIT {
            return Err(PyErr::new(Exc::RuntimeError, "Compressed size too large, try using force_zip64"));
        }
        let (encoded, flags) = encode_name(name);
        let member = Written {
            flags,
            time,
            date,
            crc: crc32fast::hash(data),
            compress_size: compressed.len() as u32,
            file_size: data.len() as u32,
            header_offset: self.offset as u32,
            name: encoded,
        };
        let mut header = Vec::with_capacity(LOCAL_HEADER_SIZE + member.name.len());
        header.extend_from_slice(LOCAL_SIGNATURE);
        header.extend_from_slice(&[DEFAULT_VERSION, 0]);
        for field in [member.flags, DEFLATED, member.time, member.date] {
            header.extend_from_slice(&field.to_le_bytes());
        }
        for field in [member.crc, member.compress_size, member.file_size] {
            header.extend_from_slice(&field.to_le_bytes());
        }
        header.extend_from_slice(&(member.name.len() as u16).to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&member.name);
        self.out.write_all(&header).map_err(|e| write_error(&e))?;
        self.out.write_all(&compressed).map_err(|e| write_error(&e))?;
        self.offset += (header.len() + compressed.len()) as u64;
        self.members.push(member);
        Ok(())
    }

    /// `close()`: the central directory and end record, then a flush. Returns the file.
    pub fn finish(mut self) -> PyResult<File> {
        let start = self.offset;
        let mut directory = Vec::new();
        for member in &self.members {
            directory.extend_from_slice(CENTRAL_SIGNATURE);
            directory.extend_from_slice(&[DEFAULT_VERSION, CREATE_SYSTEM_UNIX, DEFAULT_VERSION, 0]);
            for field in [member.flags, DEFLATED, member.time, member.date] {
                directory.extend_from_slice(&field.to_le_bytes());
            }
            for field in [member.crc, member.compress_size, member.file_size] {
                directory.extend_from_slice(&field.to_le_bytes());
            }
            // Name length, then empty extra and comment, disk 0 and internal attributes 0.
            for field in [member.name.len() as u16, 0, 0, 0, 0] {
                directory.extend_from_slice(&field.to_le_bytes());
            }
            directory.extend_from_slice(&EXTERNAL_ATTR.to_le_bytes());
            directory.extend_from_slice(&member.header_offset.to_le_bytes());
            directory.extend_from_slice(&member.name);
        }
        let count = self.members.len();
        if count > FILECOUNT_LIMIT {
            return Err(zip64_refused("Files count"));
        }
        if start > ZIP64_LIMIT {
            return Err(zip64_refused("Central directory offset"));
        }
        if directory.len() as u64 > ZIP64_LIMIT {
            return Err(zip64_refused("Central directory size"));
        }
        directory.extend_from_slice(END_SIGNATURE);
        for field in [0u16, 0, count as u16, count as u16] {
            directory.extend_from_slice(&field.to_le_bytes());
        }
        let size = (directory.len() - END_SIGNATURE.len() - 8) as u32;
        directory.extend_from_slice(&size.to_le_bytes());
        directory.extend_from_slice(&(start as u32).to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        self.out.write_all(&directory).map_err(|e| write_error(&e))?;
        self.out.into_inner().map_err(|e| write_error(e.error()))
    }
}

fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

/// One central-directory entry.
struct Entry {
    name: String,
    flags: u16,
    method: u16,
    crc: u32,
    compress_size: u64,
    file_size: u64,
    header_offset: u64,
}

/// An archive opened for reading (`ZipFile(path)`).
pub struct ZipReader {
    file: File,
    entries: Vec<Entry>,
    by_name: HashMap<String, usize>,
}

fn decode_name(raw: &[u8], flags: u16) -> String {
    if flags & UTF8_FLAG != 0 {
        String::from_utf8_lossy(raw).into_owned()
    } else {
        // cp437 agrees with ASCII, which is all this writer stores without the flag.
        raw.iter().map(|&b| if b.is_ascii() { char::from(b) } else { '\u{FFFD}' }).collect()
    }
}

impl ZipReader {
    /// `_RealGetContents`: find the end record, then read the central directory.
    pub fn open(mut file: File) -> PyResult<Self> {
        let io = |e: std::io::Error| write_error(&e);
        let size = file.seek(SeekFrom::End(0)).map_err(io)?;
        let tail_start = size.saturating_sub((1 << 16) + END_RECORD_SIZE as u64);
        file.seek(SeekFrom::Start(tail_start)).map_err(io)?;
        let mut tail = Vec::new();
        file.read_to_end(&mut tail).map_err(io)?;
        // `_EndRecData`: the record without a comment ends the file; otherwise search for it.
        let fixed = tail
            .len()
            .checked_sub(END_RECORD_SIZE)
            .filter(|&at| tail[at..at + 4] == *END_SIGNATURE && tail[tail.len() - 2..] == [0, 0]);
        let at = match fixed {
            Some(at) => at,
            None => tail
                .windows(4)
                .rposition(|w| w == END_SIGNATURE)
                .filter(|&at| at + END_RECORD_SIZE <= tail.len())
                .ok_or_else(|| bad_zip("File is not a zip file"))?,
        };
        let record = &tail[at..at + END_RECORD_SIZE];
        let size_cd = u64::from(u32_at(record, 12));
        let offset_cd = u64::from(u32_at(record, 16));
        let location = tail_start + at as u64;
        // "concat" is non-zero only when the archive was appended to other data.
        let start_dir = (location as i128 - size_cd as i128 - offset_cd as i128) + offset_cd as i128;
        if start_dir < 0 {
            return Err(bad_zip("Bad offset for central directory"));
        }
        let concat = start_dir as u64 - offset_cd;
        file.seek(SeekFrom::Start(start_dir as u64)).map_err(io)?;
        let mut directory = Vec::new();
        (&mut file).take(size_cd).read_to_end(&mut directory).map_err(io)?;
        let mut entries = Vec::new();
        let mut by_name = HashMap::new();
        let mut pos = 0usize;
        while (pos as u64) < size_cd {
            let header =
                directory.get(pos..pos + CENTRAL_HEADER_SIZE).ok_or_else(|| bad_zip("Truncated central directory"))?;
            if header[..4] != *CENTRAL_SIGNATURE {
                return Err(bad_zip("Bad magic number for central directory"));
            }
            let flags = u16_at(header, 8);
            let (name_len, extra_len, comment_len) =
                (usize::from(u16_at(header, 28)), usize::from(u16_at(header, 30)), usize::from(u16_at(header, 32)));
            let name_start = pos + CENTRAL_HEADER_SIZE;
            let raw = directory
                .get(name_start..name_start + name_len)
                .unwrap_or(&directory[name_start.min(directory.len())..]);
            let entry = Entry {
                name: decode_name(raw, flags),
                flags,
                method: u16_at(header, 10),
                crc: u32_at(header, 16),
                compress_size: u64::from(u32_at(header, 20)),
                file_size: u64::from(u32_at(header, 24)),
                header_offset: u64::from(u32_at(header, 42)) + concat,
            };
            // Later duplicates replace earlier ones, as `NameToInfo` does.
            by_name.insert(entry.name.clone(), entries.len());
            entries.push(entry);
            pos = name_start + name_len + extra_len + comment_len;
        }
        Ok(ZipReader { file, entries, by_name })
    }

    /// The member names in directory order.
    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.entries.iter().map(|e| e.name.as_str())
    }

    /// `read(name)`: the member's data, checked against its stored CRC-32.
    pub fn read(&mut self, name: &str) -> PyResult<Vec<u8>> {
        let index = *self.by_name.get(name).ok_or_else(|| {
            PyErr::new(Exc::KeyError, format!("There is no item named {} in the archive", text::repr_str(name)))
        })?;
        self.read_entry(index)
    }

    fn read_entry(&mut self, index: usize) -> PyResult<Vec<u8>> {
        let io = |e: std::io::Error| write_error(&e);
        let entry = &self.entries[index];
        self.file.seek(SeekFrom::Start(entry.header_offset)).map_err(io)?;
        let mut header = [0u8; LOCAL_HEADER_SIZE];
        let mut got = 0;
        while got < header.len() {
            match self.file.read(&mut header[got..]).map_err(io)? {
                0 => return Err(bad_zip("Truncated file header")),
                n => got += n,
            }
        }
        if header[..4] != *LOCAL_SIGNATURE {
            return Err(bad_zip("Bad magic number for file header"));
        }
        let mut raw = vec![0u8; usize::from(u16_at(&header, 26))];
        self.file.read_exact(&mut raw).map_err(|_| bad_zip("Truncated file header"))?;
        self.file.seek(SeekFrom::Current(i64::from(u16_at(&header, 28)))).map_err(io)?;
        if decode_name(&raw, u16_at(&header, 6)) != entry.name {
            return Err(bad_zip(format!(
                "File name in directory {} and header {} differ.",
                text::repr_str(&entry.name),
                bytes_repr(&raw)
            )));
        }
        if entry.flags & 0x1 != 0 {
            return Err(PyErr::new(
                Exc::RuntimeError,
                format!("File {} is encrypted, password required for extraction", text::repr_str(&entry.name)),
            ));
        }
        let mut compressed = Vec::new();
        (&mut self.file).take(entry.compress_size).read_to_end(&mut compressed).map_err(io)?;
        let data = match entry.method {
            STORED => compressed.into_iter().take(entry.file_size as usize).collect(),
            DEFLATED => {
                let mut data = Vec::with_capacity(entry.file_size as usize);
                DeflateDecoder::new(&compressed[..])
                    .take(entry.file_size)
                    .read_to_end(&mut data)
                    .map_err(|_| bad_zip(format!("Bad CRC-32 for file {}", text::repr_str(&entry.name))))?;
                data
            }
            _ => return Err(PyErr::new(Exc::NotImplementedError, "That compression method is not supported")),
        };
        if crc32fast::hash(&data) != entry.crc {
            return Err(bad_zip(format!("Bad CRC-32 for file {}", text::repr_str(&entry.name))));
        }
        Ok(data)
    }

    /// `testzip()`: the first member that cannot be read back intact, if any.
    pub fn testzip(&mut self) -> PyResult<Option<String>> {
        for index in 0..self.entries.len() {
            match self.read_entry(index) {
                Ok(_) => {}
                Err(e) if e.exc == Exc::BadZipFile => return Ok(Some(self.entries[index].name.clone())),
                Err(e) => return Err(e),
            }
        }
        Ok(None)
    }
}

/// `repr(bytes)`.
fn bytes_repr(raw: &[u8]) -> String {
    let quote = if raw.contains(&b'\'') && !raw.contains(&b'"') { '"' } else { '\'' };
    let mut out = String::from("b");
    out.push(quote);
    for &b in raw {
        match b {
            b'\\' => out.push_str("\\\\"),
            b'\t' => out.push_str("\\t"),
            b'\n' => out.push_str("\\n"),
            b'\r' => out.push_str("\\r"),
            b if b == quote as u8 => {
                out.push('\\');
                out.push(quote);
            }
            0x20..=0x7e => out.push(char::from(b)),
            _ => out.push_str(&format!("\\x{b:02x}")),
        }
    }
    out.push(quote);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_detects_corruption() {
        let dir = std::env::temp_dir().join(format!("unibench-zip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.zip");
        let _ = std::fs::remove_file(&path);
        let mut writer = ZipWriter::new(File::create_new(&path).unwrap());
        writer.writestr("p/a.txt", b"hello hello hello").unwrap();
        writer.writestr("p/\u{e9}.txt", b"").unwrap();
        writer.writestr("p/a.txt", b"second").unwrap();
        writer.finish().unwrap();
        let mut reader = ZipReader::open(File::open(&path).unwrap()).unwrap();
        assert_eq!(reader.names().collect::<Vec<_>>(), ["p/a.txt", "p/\u{e9}.txt", "p/a.txt"]);
        assert_eq!(reader.testzip().unwrap(), None);
        assert_eq!(reader.read("p/a.txt").unwrap(), b"second");
        assert_eq!(reader.read("p/\u{e9}.txt").unwrap(), b"");
        assert_eq!(reader.read("missing").unwrap_err().msg, "There is no item named 'missing' in the archive");

        // Flip one CRC byte in the first member's central entry.
        let mut bytes = std::fs::read(&path).unwrap();
        let directory = bytes.windows(4).position(|w| w == CENTRAL_SIGNATURE).unwrap();
        bytes[directory + 16] ^= 0xff;
        std::fs::write(&path, &bytes).unwrap();
        let mut reader = ZipReader::open(File::open(&path).unwrap()).unwrap();
        assert_eq!(reader.testzip().unwrap().as_deref(), Some("p/a.txt"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reprs_bytes_like_python() {
        assert_eq!(bytes_repr(b"a'b\x00\\"), "b\"a'b\\x00\\\\\"");
        assert_eq!(bytes_repr(b"plain"), "b'plain'");
    }
}

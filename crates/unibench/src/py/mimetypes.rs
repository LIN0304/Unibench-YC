//! `mimetypes.guess_type()` as the Python service used it: CPython 3.13's built-in table,
//! extended by the same system `mime.types` files that `mimetypes.init()` reads.

use super::url::urlsplit;
use super::{PyResult, text};
use std::collections::HashMap;
use std::sync::OnceLock;

/// `mimetypes._types_map_default` of CPython 3.13 (the strict table).
const DEFAULT_TYPES: [(&str, &str); 154] = [
    (".js", "text/javascript"),
    (".mjs", "text/javascript"),
    (".json", "application/json"),
    (".webmanifest", "application/manifest+json"),
    (".doc", "application/msword"),
    (".dot", "application/msword"),
    (".wiz", "application/msword"),
    (".nq", "application/n-quads"),
    (".nt", "application/n-triples"),
    (".bin", "application/octet-stream"),
    (".a", "application/octet-stream"),
    (".dll", "application/octet-stream"),
    (".exe", "application/octet-stream"),
    (".o", "application/octet-stream"),
    (".obj", "application/octet-stream"),
    (".so", "application/octet-stream"),
    (".oda", "application/oda"),
    (".pdf", "application/pdf"),
    (".p7c", "application/pkcs7-mime"),
    (".ps", "application/postscript"),
    (".ai", "application/postscript"),
    (".eps", "application/postscript"),
    (".trig", "application/trig"),
    (".m3u", "application/vnd.apple.mpegurl"),
    (".m3u8", "application/vnd.apple.mpegurl"),
    (".xls", "application/vnd.ms-excel"),
    (".xlb", "application/vnd.ms-excel"),
    (".ppt", "application/vnd.ms-powerpoint"),
    (".pot", "application/vnd.ms-powerpoint"),
    (".ppa", "application/vnd.ms-powerpoint"),
    (".pps", "application/vnd.ms-powerpoint"),
    (".pwz", "application/vnd.ms-powerpoint"),
    (".wasm", "application/wasm"),
    (".bcpio", "application/x-bcpio"),
    (".cpio", "application/x-cpio"),
    (".csh", "application/x-csh"),
    (".dvi", "application/x-dvi"),
    (".gtar", "application/x-gtar"),
    (".hdf", "application/x-hdf"),
    (".h5", "application/x-hdf5"),
    (".latex", "application/x-latex"),
    (".mif", "application/x-mif"),
    (".cdf", "application/x-netcdf"),
    (".nc", "application/x-netcdf"),
    (".p12", "application/x-pkcs12"),
    (".pfx", "application/x-pkcs12"),
    (".ram", "application/x-pn-realaudio"),
    (".pyc", "application/x-python-code"),
    (".pyo", "application/x-python-code"),
    (".sh", "application/x-sh"),
    (".shar", "application/x-shar"),
    (".swf", "application/x-shockwave-flash"),
    (".sv4cpio", "application/x-sv4cpio"),
    (".sv4crc", "application/x-sv4crc"),
    (".tar", "application/x-tar"),
    (".tcl", "application/x-tcl"),
    (".tex", "application/x-tex"),
    (".texi", "application/x-texinfo"),
    (".texinfo", "application/x-texinfo"),
    (".roff", "application/x-troff"),
    (".t", "application/x-troff"),
    (".tr", "application/x-troff"),
    (".man", "application/x-troff-man"),
    (".me", "application/x-troff-me"),
    (".ms", "application/x-troff-ms"),
    (".ustar", "application/x-ustar"),
    (".src", "application/x-wais-source"),
    (".xsl", "application/xml"),
    (".rdf", "application/xml"),
    (".wsdl", "application/xml"),
    (".xpdl", "application/xml"),
    (".zip", "application/zip"),
    (".3gp", "audio/3gpp"),
    (".3gpp", "audio/3gpp"),
    (".3g2", "audio/3gpp2"),
    (".3gpp2", "audio/3gpp2"),
    (".aac", "audio/aac"),
    (".adts", "audio/aac"),
    (".loas", "audio/aac"),
    (".ass", "audio/aac"),
    (".au", "audio/basic"),
    (".snd", "audio/basic"),
    (".mp3", "audio/mpeg"),
    (".mp2", "audio/mpeg"),
    (".opus", "audio/opus"),
    (".aif", "audio/x-aiff"),
    (".aifc", "audio/x-aiff"),
    (".aiff", "audio/x-aiff"),
    (".ra", "audio/x-pn-realaudio"),
    (".wav", "audio/x-wav"),
    (".avif", "image/avif"),
    (".bmp", "image/bmp"),
    (".gif", "image/gif"),
    (".ief", "image/ief"),
    (".jpg", "image/jpeg"),
    (".jpe", "image/jpeg"),
    (".jpeg", "image/jpeg"),
    (".heic", "image/heic"),
    (".heif", "image/heif"),
    (".png", "image/png"),
    (".svg", "image/svg+xml"),
    (".tiff", "image/tiff"),
    (".tif", "image/tiff"),
    (".ico", "image/vnd.microsoft.icon"),
    (".webp", "image/webp"),
    (".ras", "image/x-cmu-raster"),
    (".pnm", "image/x-portable-anymap"),
    (".pbm", "image/x-portable-bitmap"),
    (".pgm", "image/x-portable-graymap"),
    (".ppm", "image/x-portable-pixmap"),
    (".rgb", "image/x-rgb"),
    (".xbm", "image/x-xbitmap"),
    (".xpm", "image/x-xpixmap"),
    (".xwd", "image/x-xwindowdump"),
    (".eml", "message/rfc822"),
    (".mht", "message/rfc822"),
    (".mhtml", "message/rfc822"),
    (".nws", "message/rfc822"),
    (".css", "text/css"),
    (".csv", "text/csv"),
    (".html", "text/html"),
    (".htm", "text/html"),
    (".md", "text/markdown"),
    (".markdown", "text/markdown"),
    (".n3", "text/n3"),
    (".txt", "text/plain"),
    (".bat", "text/plain"),
    (".c", "text/plain"),
    (".h", "text/plain"),
    (".ksh", "text/plain"),
    (".pl", "text/plain"),
    (".srt", "text/plain"),
    (".rtx", "text/richtext"),
    (".rtf", "text/rtf"),
    (".tsv", "text/tab-separated-values"),
    (".vtt", "text/vtt"),
    (".py", "text/x-python"),
    (".rst", "text/x-rst"),
    (".etx", "text/x-setext"),
    (".sgm", "text/x-sgml"),
    (".sgml", "text/x-sgml"),
    (".vcf", "text/x-vcard"),
    (".xml", "text/xml"),
    (".mp4", "video/mp4"),
    (".mpeg", "video/mpeg"),
    (".m1v", "video/mpeg"),
    (".mpa", "video/mpeg"),
    (".mpe", "video/mpeg"),
    (".mpg", "video/mpeg"),
    (".mov", "video/quicktime"),
    (".qt", "video/quicktime"),
    (".webm", "video/webm"),
    (".avi", "video/x-msvideo"),
    (".movie", "video/x-sgi-movie"),
];

/// `mimetypes._encodings_map_default`: compression suffixes, case-sensitive.
const ENCODINGS: [(&str, &str); 5] =
    [(".gz", "gzip"), (".Z", "compress"), (".bz2", "bzip2"), (".xz", "xz"), (".br", "br")];

/// `mimetypes._suffix_map_default`: shorthand suffixes expanded before lookup.
const SUFFIXES: [(&str, &str); 6] = [
    (".svgz", ".svg.gz"),
    (".tgz", ".tar.gz"),
    (".taz", ".tar.gz"),
    (".tz", ".tar.gz"),
    (".tbz2", ".tar.bz2"),
    (".txz", ".tar.xz"),
];

/// `mimetypes.knownfiles` on POSIX: read in order, later entries overriding earlier ones.
const KNOWN_FILES: [&str; 9] = [
    "/etc/mime.types",
    "/etc/httpd/mime.types",
    "/etc/httpd/conf/mime.types",
    "/etc/apache/mime.types",
    "/etc/apache2/mime.types",
    "/usr/local/etc/httpd/conf/mime.types",
    "/usr/local/lib/netscape/mime.types",
    "/usr/local/etc/httpd/conf/mime.types",
    "/usr/local/etc/mime.types",
];

/// The schemes whose URLs `urlparse` splits `;params` from.
const USES_PARAMS: [&str; 16] = [
    "", "ftp", "hdl", "prospero", "http", "imap", "https", "shttp", "rtsp", "rtsps", "rtspu", "sip", "sips", "mms",
    "sftp", "tel",
];

fn types_map() -> &'static HashMap<String, String> {
    static MAP: OnceLock<HashMap<String, String>> = OnceLock::new();
    MAP.get_or_init(|| {
        let mut map: HashMap<String, String> =
            DEFAULT_TYPES.iter().map(|(ext, kind)| ((*ext).to_owned(), (*kind).to_owned())).collect();
        for file in KNOWN_FILES {
            // `MimeTypes.read` opens the file as UTF-8; an unreadable file is skipped here
            // rather than failing every later lookup as `mimetypes.init()` would.
            let Ok(bytes) = std::fs::read(file) else { continue };
            let Ok(content) = String::from_utf8(bytes) else { continue };
            read_mime_types(&content, &mut map);
        }
        map
    })
}

/// `MimeTypes.readfp`: `type ext ext ...` lines, `#` starting a comment word.
fn read_mime_types(content: &str, map: &mut HashMap<String, String>) {
    // Text-mode reading translates `\r\n` and `\r`; only those end a line.
    for line in content.replace("\r\n", "\n").replace('\r', "\n").split('\n') {
        let mut words = text::split_ws(line);
        if let Some(comment) = words.iter().position(|word| word.starts_with('#')) {
            words.truncate(comment);
        }
        let Some((kind, suffixes)) = words.split_first() else { continue };
        for suffix in suffixes {
            map.insert(format!(".{suffix}"), (*kind).to_owned());
        }
    }
}

/// `posixpath.splitext`: the extension starts at the last dot of the final component,
/// unless that dot only follows leading dots.
fn splitext(path: &str) -> (&str, &str) {
    let separator = path.rfind('/').map_or(0, |i| i + 1);
    if let Some(dot) = path.rfind('.')
        && dot > separator
        && path[separator..dot].chars().any(|c| c != '.')
    {
        return (&path[..dot], &path[dot..]);
    }
    (path, "")
}

/// `MimeTypes._guess_file_type(path, strict=True)`: the type only.
fn guess_file_type(path: &str) -> Option<String> {
    let owned = |(base, ext): (&str, &str)| (base.to_owned(), ext.to_owned());
    let (mut base, mut ext) = owned(splitext(path));
    while let Some((_, replacement)) = SUFFIXES.iter().find(|(suffix, _)| *suffix == text::lower(&ext)) {
        (base, ext) = owned(splitext(&format!("{base}{replacement}")));
    }
    if ENCODINGS.iter().any(|(suffix, _)| *suffix == ext) {
        ext = splitext(&base).1.to_owned();
    }
    types_map().get(&text::lower(&ext)).cloned()
}

/// `mimetypes.guess_type(url)[0]`: a name that parses with a scheme longer than one letter
/// is treated as a URL (its path is looked up; `data:` URLs carry their own type).
pub fn guess_type(url: &str) -> PyResult<Option<String>> {
    let parsed = urlsplit(url)?;
    if parsed.scheme.chars().count() <= 1 {
        return Ok(guess_file_type(url));
    }
    let mut path = parsed.path.as_str();
    if USES_PARAMS.contains(&parsed.scheme.as_str()) && path.contains(';') {
        let start = path.rfind('/').unwrap_or(0);
        if let Some(i) = path[start..].find(';') {
            path = &path[..start + i];
        }
    }
    if parsed.scheme == "data" {
        let Some(comma) = path.find(',') else { return Ok(None) };
        let kind = match path[..comma].find(';') {
            Some(semi) => &path[..semi],
            None => &path[..comma],
        };
        return Ok(Some(if kind.contains('=') || !kind.contains('/') {
            "text/plain".to_owned()
        } else {
            kind.to_owned()
        }));
    }
    Ok(guess_file_type(path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn built_in_types_and_suffix_rules() {
        assert_eq!(guess_type("index.html").unwrap().as_deref(), Some("text/html"));
        assert_eq!(guess_type("app.JS").unwrap().as_deref(), Some("text/javascript"));
        assert_eq!(guess_type("font.woff2").unwrap().as_deref(), Some("font/woff2"));
        assert_eq!(guess_type("icon.svgz").unwrap().as_deref(), Some("image/svg+xml"));
        assert_eq!(guess_type("bundle.js.gz").unwrap().as_deref(), Some("text/javascript"));
        assert_eq!(guess_type(".hidden").unwrap(), None);
        assert_eq!(splitext("..a"), ("..a", ""));
        assert_eq!(splitext("a.b.c"), ("a.b", ".c"));
    }
}

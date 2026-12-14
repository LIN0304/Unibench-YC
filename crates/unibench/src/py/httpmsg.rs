//! HTTP/1.x message framing as CPython's `http.client` and `http.server` read it: a
//! buffered reader with `readline(limit)`/`read1(n)`, the bounded header-block reader and
//! the `email` compat32 header parser (first match wins for `get`, values keep folding).

use std::io::{self, Read};

/// `http.client._MAXLINE`: the longest status, request, header or chunk-size line.
pub const MAX_LINE: usize = 65536;
/// `http.client._MAXHEADERS`.
pub const MAX_HEADERS: usize = 100;
/// `io.DEFAULT_BUFFER_SIZE`, the buffer of `socket.makefile("rb")`.
const BUFFER_SIZE: usize = 8192;

/// `io.BufferedReader` over a socket: whole lines and single-read chunks.
pub struct BufferedReader<R> {
    inner: R,
    buffer: Vec<u8>,
    position: usize,
}

impl<R: Read> BufferedReader<R> {
    pub fn new(inner: R) -> Self {
        BufferedReader { inner, buffer: Vec::new(), position: 0 }
    }

    pub fn get_ref(&self) -> &R {
        &self.inner
    }

    pub fn get_mut(&mut self) -> &mut R {
        &mut self.inner
    }

    fn buffered(&self) -> &[u8] {
        &self.buffer[self.position..]
    }

    /// One read from the stream into the (empty) buffer; `Ok(0)` at end of stream.
    fn fill(&mut self) -> io::Result<usize> {
        self.buffer.resize(BUFFER_SIZE, 0);
        self.position = 0;
        let read = loop {
            match self.inner.read(&mut self.buffer) {
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                other => break other,
            }
        };
        let read = read.inspect_err(|_| self.buffer.clear())?;
        self.buffer.truncate(read);
        Ok(read)
    }

    fn take(&mut self, n: usize) -> Vec<u8> {
        let end = (self.position + n).min(self.buffer.len());
        let out = self.buffer[self.position..end].to_vec();
        self.position = end;
        out
    }

    /// `readline(limit)`: up to and including the next `\n`, at most `limit` bytes; shorter
    /// only at end of stream.
    pub fn readline(&mut self, limit: usize) -> io::Result<Vec<u8>> {
        let mut line = Vec::new();
        while line.len() < limit {
            if self.buffered().is_empty() && self.fill()? == 0 {
                break;
            }
            let wanted = limit - line.len();
            let available = self.buffered();
            let end = match available.iter().take(wanted).position(|&b| b == b'\n') {
                Some(newline) => newline + 1,
                None => available.len().min(wanted),
            };
            let found = available[..end].ends_with(b"\n");
            line.extend(self.take(end));
            if found {
                break;
            }
        }
        Ok(line)
    }

    /// `read1(n)`: buffered bytes if there are any, otherwise one read of the stream. A
    /// negative size means "one buffer's worth".
    pub fn read1(&mut self, n: i128) -> io::Result<Vec<u8>> {
        let n = if n < 0 { BUFFER_SIZE } else { usize::try_from(n).unwrap_or(usize::MAX) };
        if n == 0 {
            return Ok(Vec::new());
        }
        if self.buffered().is_empty() {
            if n > BUFFER_SIZE {
                let mut out = vec![0; n];
                let read = loop {
                    match self.inner.read(&mut out) {
                        Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                        other => break other?,
                    }
                };
                out.truncate(read);
                return Ok(out);
            }
            self.fill()?;
        }
        Ok(self.take(n))
    }

    /// `read(n)`: exactly `n` bytes, or fewer at end of stream.
    pub fn read(&mut self, n: usize) -> io::Result<Vec<u8>> {
        let mut out = Vec::with_capacity(n.min(1 << 20));
        while out.len() < n {
            if self.buffered().is_empty() && self.fill()? == 0 {
                break;
            }
            let wanted = n - out.len();
            out.extend(self.take(wanted));
        }
        Ok(out)
    }
}

/// Why a header block was refused: `LineTooLong` or the plain `HTTPException`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderLimit {
    /// `str(LineTooLong(kind))`.
    LineTooLong(String),
    /// `str(HTTPException("got more than 100 headers"))`.
    TooMany(String),
}

/// `str(http.client.LineTooLong(line_type))`.
pub fn line_too_long(line_type: &str) -> String {
    format!("got more than {MAX_LINE} bytes when reading {line_type}")
}

/// `http.client._read_headers`: raw lines up to and including the blank line (or end of
/// stream). The blank line counts toward the hundred-line limit.
pub fn read_header_lines<R: Read>(fp: &mut BufferedReader<R>) -> io::Result<Result<Vec<Vec<u8>>, HeaderLimit>> {
    let mut lines = Vec::new();
    loop {
        let line = fp.readline(MAX_LINE + 1)?;
        if line.len() > MAX_LINE {
            return Ok(Err(HeaderLimit::LineTooLong(line_too_long("header line"))));
        }
        let end = matches!(line.as_slice(), b"\r\n" | b"\n" | b"");
        lines.push(line);
        if lines.len() > MAX_HEADERS {
            return Ok(Err(HeaderLimit::TooMany(format!("got more than {MAX_HEADERS} headers"))));
        }
        if end {
            return Ok(Ok(lines));
        }
    }
}

/// Bytes as ISO-8859-1 text, the decoding `http.client` applies to header blocks.
pub fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| char::from(b)).collect()
}

/// Parsed header fields in arrival order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Headers(pub Vec<(String, String)>);

/// `headerRE`: a field name of printable ASCII but `:` and space, then `:`; a
/// continuation; or a Unix `From ` line.
fn header_line(line: &str) -> bool {
    if line.starts_with("From ") || line.starts_with([' ', '\t']) {
        return true;
    }
    let name_end = line.find(|c: char| !matches!(c, '\u{21}'..='\u{39}' | '\u{3b}'..='\u{7e}')).unwrap_or(line.len());
    line[name_end..].starts_with(':')
}

/// Lines with their terminators, split at `\r\n`, `\r` or `\n` as `StringIO(newline='')`
/// reads them for the feed parser.
fn crack_lines(text: &str) -> Vec<&str> {
    let bytes = text.as_bytes();
    let mut lines = Vec::new();
    let mut start = 0;
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\n' => {
                lines.push(&text[start..=i]);
                start = i + 1;
            }
            b'\r' => {
                let end = if bytes.get(i + 1) == Some(&b'\n') { i + 2 } else { i + 1 };
                lines.push(&text[start..end]);
                start = end;
                i = end - 1;
            }
            _ => {}
        }
        i += 1;
    }
    if start < bytes.len() {
        lines.push(&text[start..]);
    }
    lines
}

/// compat32 `header_source_parse`: the name up to the first `:`, the value with leading
/// blanks and line breaks removed and the trailing line break dropped.
fn source_parse(lines: &[&str]) -> (String, String) {
    let first = lines[0];
    let colon = first.find(':').unwrap_or(first.len());
    let mut value = first[(colon + 1).min(first.len())..].to_owned();
    for continuation in &lines[1..] {
        value.push_str(continuation);
    }
    let value = value.trim_start_matches([' ', '\t', '\r', '\n']).trim_end_matches(['\r', '\n']);
    (first[..colon].to_owned(), value.to_owned())
}

impl Headers {
    /// `email.parser.Parser().parsestr(text)` header extraction, as `http.client`
    /// `parse_headers` runs it on the ISO-8859-1 header block.
    pub fn parse(text: &str) -> Headers {
        let mut collected = Vec::new();
        for line in crack_lines(text) {
            if !header_line(line) {
                break;
            }
            collected.push(line);
        }
        let mut fields = Vec::new();
        let mut current: Vec<&str> = Vec::new();
        for (number, line) in collected.iter().enumerate() {
            if line.starts_with([' ', '\t']) {
                if !current.is_empty() {
                    current.push(line);
                }
                continue;
            }
            if !current.is_empty() {
                fields.push(source_parse(&current));
                current.clear();
            }
            if line.starts_with("From ") {
                if number == collected.len() - 1 && number != 0 {
                    break;
                }
                continue;
            }
            if line.starts_with(':') {
                continue;
            }
            current.push(line);
        }
        if !current.is_empty() {
            fields.push(source_parse(&current));
        }
        Headers(fields)
    }

    /// `msg.get(name)`: the first field with that name, compared case-insensitively.
    pub fn get(&self, name: &str) -> Option<&str> {
        self.0.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str())
    }

    /// `HTTPResponse.getheader(name)`: every field with that name joined by `", "`.
    pub fn getheader(&self, name: &str) -> Option<String> {
        let values: Vec<&str> =
            self.0.iter().filter(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str()).collect();
        (!values.is_empty()).then(|| values.join(", "))
    }

    /// `msg.get_content_type()`: the lower-cased media type, `text/plain` when missing or
    /// malformed.
    pub fn content_type(&self) -> String {
        let Some(value) = self.get("content-type") else {
            return "text/plain".to_owned();
        };
        let media = super::text::lower(super::text::strip(value.split(';').next().unwrap_or_default()));
        if media.matches('/').count() == 1 { media } else { "text/plain".to_owned() }
    }
}

/// `(phrase, description)` of `http.HTTPStatus`, for the codes this service sends.
pub fn status_text(code: u16) -> (&'static str, &'static str) {
    match code {
        100 => ("Continue", "Request received, please continue"),
        200 => ("OK", "Request fulfilled, document follows"),
        202 => ("Accepted", "Request accepted, processing continues off-line"),
        400 => ("Bad Request", "Bad request syntax or unsupported method"),
        403 => ("Forbidden", "Request forbidden -- authorization will not help"),
        404 => ("Not Found", "Nothing matches the given URI"),
        409 => ("Conflict", "Request conflict"),
        413 => ("Content Too Large", "Content is too large"),
        414 => ("URI Too Long", "URI is too long"),
        415 => ("Unsupported Media Type", "Entity body in unsupported format"),
        431 => (
            "Request Header Fields Too Large",
            "The server is unwilling to process the request because its header fields are too large",
        ),
        500 => ("Internal Server Error", "Server got itself in trouble"),
        501 => ("Not Implemented", "Server does not support this operation"),
        503 => ("Service Unavailable", "The server cannot process the request due to a high load"),
        505 => ("HTTP Version Not Supported", "Cannot fulfill request"),
        _ => ("???", "???"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(raw: &str) -> Headers {
        Headers::parse(raw)
    }

    #[test]
    fn compat32_header_rules() {
        let headers = parse("Host: a\r\nX-Folded: one\r\n two\r\nhost: b\r\n\r\n");
        assert_eq!(headers.get("HOST"), Some("a"));
        assert_eq!(headers.get("x-folded"), Some("one\r\n two"));
        assert_eq!(headers.getheader("host").as_deref(), Some("a, b"));
        // A name with a space ends the header block; later fields are body text.
        let headers = parse("A: 1\r\nBad Name: 2\r\nC: 3\r\n\r\n");
        assert_eq!(headers.0.len(), 1);
        // A lone carriage return is a line break for the email parser.
        let headers = parse("A: 1\rB: 2\r\n\r\n");
        assert_eq!(headers.get("b"), Some("2"));
        assert_eq!(parse("Content-Type:  Application/JSON ; charset=utf-8\r\n").content_type(), "application/json");
        assert_eq!(parse("Content-Type: json\r\n").content_type(), "text/plain");
        assert_eq!(parse("\r\n").content_type(), "text/plain");
        assert_eq!(parse("A:\r\n  continued\r\n").get("a"), Some("continued"));
    }

    #[test]
    fn readline_and_header_limits() {
        let mut reader = BufferedReader::new(&b"GET / HTTP/1.1\r\nA: 1\r\n\r\nbody"[..]);
        assert_eq!(reader.readline(MAX_LINE + 1).unwrap(), b"GET / HTTP/1.1\r\n");
        assert_eq!(read_header_lines(&mut reader).unwrap().unwrap().len(), 2);
        assert_eq!(reader.read(10).unwrap(), b"body");
        let many = "A: 1\r\n".repeat(100) + "\r\n";
        let mut reader = BufferedReader::new(many.as_bytes());
        assert_eq!(
            read_header_lines(&mut reader).unwrap(),
            Err(HeaderLimit::TooMany("got more than 100 headers".to_owned()))
        );
        let long = "A: ".to_owned() + &"x".repeat(MAX_LINE) + "\r\n";
        let mut reader = BufferedReader::new(long.as_bytes());
        assert!(matches!(read_header_lines(&mut reader).unwrap(), Err(HeaderLimit::LineTooLong(_))));
    }
}

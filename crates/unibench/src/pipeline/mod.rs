//! The evidence pipeline: importers, checks and generators behind `npm run check:data`
//! and `npm run build`. Each command keeps the output format, messages and exit codes of
//! the Python script it replaces.

pub mod audit_freshness;
pub mod build_pulse;
pub mod import_deepseek;
pub mod import_frontier;
pub mod import_openai;
pub mod import_release;
pub mod package_taste;
mod pulse_hooks;
pub mod recover_catalog;

use crate::py::{Exc, PyErr, PyResult};
use std::process::ExitCode;

/// Report a failure the way the Python entry point did: handled exception classes print
/// `"{prefix}{error}"`; anything else is an uncaught exception. Both exit with status 1.
pub fn finish(result: PyResult<()>, prefix: &str, handled: &[Exc]) -> ExitCode {
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            // Python matches subclasses too: JSONDecodeError and UnicodeDecodeError are
            // ValueErrors and TimeoutError an OSError.
            let caught = handled.iter().any(|&base| error.exc.is_a(base));
            if caught {
                eprintln!("{prefix}{error}");
            } else if error.msg.is_empty() {
                // A traceback names an exception without arguments on its own.
                eprintln!("{}", exception_name(&error));
            } else {
                eprintln!("{}: {}", exception_name(&error), error.msg);
            }
            ExitCode::from(1)
        }
    }
}

/// The class name Python would print, including the `OSError` subclass its errno selects.
pub fn exception_name(error: &PyErr) -> &'static str {
    if error.exc == Exc::OSError {
        let errno = error
            .msg
            .strip_prefix("[Errno ")
            .and_then(|rest| rest.split(']').next())
            .and_then(|n| n.parse::<i32>().ok());
        if let Some(name) = errno.and_then(os_error_subclass) {
            return name;
        }
    }
    match error.exc {
        Exc::ValueError => "ValueError",
        Exc::TypeError => "TypeError",
        Exc::KeyError => "KeyError",
        Exc::IndexError => "IndexError",
        Exc::AttributeError => "AttributeError",
        Exc::OverflowError => "OverflowError",
        Exc::OSError => "OSError",
        Exc::TimeoutError => "TimeoutError",
        Exc::RecursionError => "RecursionError",
        Exc::UnicodeDecodeError => "UnicodeDecodeError",
        Exc::UnicodeEncodeError => "UnicodeEncodeError",
        Exc::AssertionError => "AssertionError",
        Exc::StopIteration => "StopIteration",
        Exc::NotImplementedError => "NotImplementedError",
        Exc::RuntimeError => "RuntimeError",
        Exc::BadZipFile => "zipfile.BadZipFile",
        // Tracebacks qualify classes defined outside the builtins with their module.
        Exc::JSONDecodeError => "json.decoder.JSONDecodeError",
        Exc::AdvisoryValidationError => "backend.advisory.AdvisoryValidationError",
        Exc::AdvisoryEvidenceUnavailable => "backend.advisory.AdvisoryEvidenceUnavailable",
        Exc::HTTPException => "http.client.HTTPException",
        Exc::SSLError => "ssl.SSLError",
    }
}

/// `sorted(directory.glob("*" + suffix))`: every entry whose name ends with `suffix`,
/// hidden ones included, in name order; a directory that cannot be listed matches nothing.
pub fn glob_suffix(directory: &std::path::Path, suffix: &str) -> Vec<std::path::PathBuf> {
    crate::fsio::glob_affix(directory, "", suffix)
}

/// The text of a path segment for `Path / value`, or the `TypeError` pathlib raises for a
/// non-string operand.
pub fn path_part(value: &crate::py::json::Value) -> PyResult<&str> {
    value.as_str().ok_or_else(|| {
        PyErr::type_error(format!("unsupported operand type(s) for /: 'PosixPath' and '{}'", value.type_name()))
    })
}

/// The lowercase hex SHA-256 of `bytes`: `hashlib.sha256(bytes).hexdigest()`.
pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// `dict(Counter(values))`: counts in first-seen order.
pub fn counter<I: IntoIterator<Item = String>>(values: I) -> crate::py::json::Dict {
    let mut counts = crate::py::json::Dict::new();
    for value in values {
        let entry = counts.entry(value).or_insert(crate::py::json::Value::Int(0));
        if let crate::py::json::Value::Int(n) = entry {
            *n += 1;
        }
    }
    counts
}

/// CPython's errno-to-subclass map for `OSError` (Linux errno values).
fn os_error_subclass(errno: i32) -> Option<&'static str> {
    Some(match errno {
        1 | 13 => "PermissionError",
        2 => "FileNotFoundError",
        3 => "ProcessLookupError",
        4 => "InterruptedError",
        10 => "ChildProcessError",
        11 | 114 | 115 => "BlockingIOError",
        17 => "FileExistsError",
        20 => "NotADirectoryError",
        21 => "IsADirectoryError",
        32 | 108 => "BrokenPipeError",
        104 => "ConnectionResetError",
        103 => "ConnectionAbortedError",
        111 => "ConnectionRefusedError",
        110 => "TimeoutError",
        _ => return None,
    })
}

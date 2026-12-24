//! Command-line parsing that reproduces Python 3.13 `argparse` for the parsers this project
//! declares: optional switches and single-value options, no positionals.
//!
//! Parsing follows `ArgumentParser._parse_known_args`: arguments that look like options
//! (negative numbers and words with spaces do not), everything after `--` taken as extra,
//! `-hVALUE` concatenation, `--flag=value`, and long-option abbreviations when `abbrev` is
//! set. Help and usage text follow `HelpFormatter`, wrapped with `textwrap` at `$COLUMNS`
//! or the terminal width, as `shutil.get_terminal_size` reports it.

use crate::py::{decimal_value, int_from_str, text, textwrap};
use std::collections::HashMap;
use std::io::Write;
use std::process::ExitCode;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// `action="store_true"`.
    Switch,
    /// One value, kept as given (`type=str` or `type=Path`).
    Text,
    /// One value, converted with `int()`.
    Int,
}

/// One optional argument.
pub struct Opt {
    pub flag: &'static str,
    pub kind: Kind,
    /// `None` for an option declared without `help=`.
    pub help: Option<&'static str>,
}

pub struct Spec {
    pub prog: &'static str,
    pub description: &'static str,
    /// `allow_abbrev`: whether unambiguous prefixes of long options are accepted.
    pub abbrev: bool,
    pub options: &'static [Opt],
}

/// Parsed options: switches map to `None` when present; valued options to their value
/// (an `Int` option's value is its canonical decimal).
pub struct Parsed(HashMap<&'static str, Option<String>>);

impl Parsed {
    pub fn flag(&self, name: &str) -> bool {
        self.0.contains_key(name)
    }
    pub fn value(&self, name: &str) -> Option<&str> {
        self.0.get(name).and_then(|v| v.as_deref())
    }
}

/// `-h/--help` or one of the declared options.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Action {
    Help,
    Opt(usize),
}

/// What `_parse_optional` found for one argument: the action (`None` for an unknown
/// option), the option string, whether `=` separated an explicit argument, and that
/// argument.
struct Candidate {
    action: Option<Action>,
    option: String,
    eq: bool,
    explicit: Option<String>,
}

/// Why parsing ended without a result.
enum Stop {
    Help,
    Error(String),
}

/// `shutil.get_terminal_size().columns`: `$COLUMNS` when it is a positive integer, else the
/// terminal on standard output, else 80.
fn terminal_columns() -> i64 {
    let from_env = std::env::var("COLUMNS")
        .ok()
        .and_then(|v| int_from_str(&v))
        .map_or(0, |digits| digits.parse::<i64>().unwrap_or(if digits.starts_with('-') { i64::MIN } else { i64::MAX }));
    if from_env > 0 {
        return from_env;
    }
    match tty_columns() {
        0 => 80,
        columns => columns,
    }
}

#[cfg(unix)]
fn tty_columns() -> i64 {
    let mut size = libc::winsize { ws_row: 0, ws_col: 0, ws_xpixel: 0, ws_ypixel: 0 };
    // SAFETY: TIOCGWINSZ only writes a `winsize` into the struct passed by pointer.
    let status = unsafe { libc::ioctl(libc::STDOUT_FILENO, libc::TIOCGWINSZ, &mut size) };
    if status == 0 { i64::from(size.ws_col) } else { 0 }
}

#[cfg(not(unix))]
fn tty_columns() -> i64 {
    0
}

/// `len()` of a `str`.
fn width_of(s: &str) -> i64 {
    s.chars().count() as i64
}

/// `HelpFormatter._whitespace_matcher.sub(' ', text).strip()`.
fn normalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_space = false;
    for c in text.chars() {
        if c.is_ascii_whitespace() || c == '\x0b' {
            if !in_space {
                out.push(' ');
            }
            in_space = true;
        } else {
            out.push(c);
            in_space = false;
        }
    }
    text::strip(&out).to_owned()
}

/// `^-\d+$|^-\d*\.\d+$`: arguments that read as negative numbers are values, not options.
fn negative_number(arg: &str) -> bool {
    let body = arg.strip_suffix('\n').unwrap_or(arg);
    let Some(rest) = body.strip_prefix('-') else { return false };
    let digits = |s: &str| s.chars().all(|c| decimal_value(c).is_some());
    (!rest.is_empty() && digits(rest))
        || rest
            .split_once('.')
            .is_some_and(|(whole, fraction)| digits(whole) && !fraction.is_empty() && digits(fraction))
}

/// The terminal-dependent layout `HelpFormatter.__init__` derives.
struct Layout {
    width: i64,
    max_help_position: i64,
}

impl Layout {
    fn new() -> Self {
        let width = terminal_columns().saturating_sub(2);
        Layout { width, max_help_position: 24.min(width.saturating_sub(20).max(4)) }
    }
}

impl Spec {
    /// `_option_string_actions` in insertion order.
    fn option_strings(&self) -> impl Iterator<Item = (&'static str, Action)> + '_ {
        [("-h", Action::Help), ("--help", Action::Help)]
            .into_iter()
            .chain(self.options.iter().enumerate().map(|(i, opt)| (opt.flag, Action::Opt(i))))
    }

    fn lookup(&self, option: &str) -> Option<Action> {
        self.option_strings().find(|&(known, _)| known == option).map(|(_, action)| action)
    }

    fn takes_value(&self, action: Action) -> bool {
        matches!(action, Action::Opt(i) if self.options[i].kind != Kind::Switch)
    }

    /// `ArgumentError`'s text: `argument -h/--help: message`.
    fn argument_error(&self, action: Action, message: &str) -> Stop {
        let name = match action {
            Action::Help => "-h/--help",
            Action::Opt(i) => self.options[i].flag,
        };
        Stop::Error(format!("argument {name}: {message}"))
    }

    /// The metavar `argparse` derives from the flag: `--dry-run` reads `DRY_RUN`.
    fn metavar(opt: &Opt) -> String {
        opt.flag.trim_start_matches('-').replace('-', "_").to_uppercase()
    }

    /// The help-table form of an option: `--html HTML`.
    fn invocation(opt: &Opt) -> String {
        match opt.kind {
            Kind::Switch => opt.flag.to_owned(),
            Kind::Text | Kind::Int => format!("{} {}", opt.flag, Self::metavar(opt)),
        }
    }

    /// `HelpFormatter._format_usage`, without the trailing blank line.
    fn usage(&self, layout: &Layout) -> String {
        const PREFIX: &str = "usage: ";
        let parts: Vec<String> = std::iter::once("[-h]".to_owned())
            .chain(self.options.iter().map(|opt| format!("[{}]", Self::invocation(opt))))
            .collect();
        let usage = format!("{} {}", self.prog, parts.join(" "));
        let text_width = layout.width;
        if width_of(PREFIX) + width_of(&usage) <= text_width {
            return format!("{PREFIX}{usage}");
        }
        let get_lines = |parts: &[String], indent: &str, prefix: Option<&str>| -> Vec<String> {
            let mut lines = Vec::new();
            let mut line: Vec<&str> = Vec::new();
            let indent_length = width_of(indent);
            let mut line_len = prefix.map_or(indent_length, width_of) - 1;
            for part in parts {
                if line_len + 1 + width_of(part) > text_width && !line.is_empty() {
                    lines.push(format!("{indent}{}", line.join(" ")));
                    line.clear();
                    line_len = indent_length - 1;
                }
                line.push(part);
                line_len += width_of(part) + 1;
            }
            if !line.is_empty() {
                lines.push(format!("{indent}{}", line.join(" ")));
            }
            if prefix.is_some()
                && let Some(first) = lines.first_mut()
            {
                *first = first.chars().skip(indent_length as usize).collect();
            }
            lines
        };
        let prog_len = width_of(PREFIX) + width_of(self.prog);
        let lines = if prog_len as f64 <= 0.75 * text_width as f64 {
            let indent = " ".repeat(prog_len as usize + 1);
            let all: Vec<String> = std::iter::once(self.prog.to_owned()).chain(parts).collect();
            get_lines(&all, &indent, Some(PREFIX))
        } else {
            let indent = " ".repeat(width_of(PREFIX) as usize);
            std::iter::once(self.prog.to_owned()).chain(get_lines(&parts, &indent, None)).collect()
        };
        format!("{PREFIX}{}", lines.join("\n"))
    }

    /// `ArgumentParser.format_help()`.
    fn help(&self, layout: &Layout) -> String {
        let mut out = format!("{}\n\n", self.usage(layout));
        out.push_str(&textwrap::fill(&normalize(self.description), layout.width.max(11) as usize));
        out.push_str("\n\n");
        let rows: Vec<(String, Option<&str>)> =
            std::iter::once(("-h, --help".to_owned(), Some("show this help message and exit")))
                .chain(self.options.iter().map(|opt| (Self::invocation(opt), opt.help)))
                .collect();
        // The section indent is 2; the help column sits two spaces after the longest entry.
        let longest = rows.iter().map(|(invocation, _)| width_of(invocation) + 2).max().unwrap_or(0);
        let help_position = (longest + 2).min(layout.max_help_position);
        let help_width = layout.width.saturating_sub(help_position).max(11) as usize;
        let action_width = help_position - 4;
        let mut items = String::new();
        for (invocation, help) in rows {
            let help = help.filter(|h| !h.is_empty());
            let (header, indent_first) = match help {
                None => (format!("  {invocation}\n"), 0),
                Some(_) if width_of(&invocation) <= action_width => {
                    (format!("  {invocation:<width$}  ", width = action_width as usize), 0)
                }
                Some(_) => (format!("  {invocation}\n"), help_position as usize),
            };
            items.push_str(&header);
            match help.map(normalize).filter(|h| !h.is_empty()) {
                Some(text) => {
                    let lines = textwrap::wrap(&text, help_width);
                    for (i, line) in lines.iter().enumerate() {
                        let indent = if i == 0 { indent_first } else { help_position as usize };
                        items.push_str(&format!("{}{line}\n", " ".repeat(indent)));
                    }
                }
                None if !header.ends_with('\n') => items.push('\n'),
                None => {}
            }
        }
        out.push_str(&format!("\noptions:\n{items}\n"));
        // `_long_break_matcher.sub('\n\n', help)`, then `help.strip('\n') + '\n'`.
        let mut collapsed = String::with_capacity(out.len());
        let mut run = 0;
        for c in out.chars() {
            run = if c == '\n' { run + 1 } else { 0 };
            if run <= 2 {
                collapsed.push(c);
            }
        }
        format!("{}\n", collapsed.trim_matches('\n'))
    }

    /// `parser.error(message)`: usage and message on stderr, exit status 2.
    pub fn fail(&self, message: &str) -> ExitCode {
        let usage = self.usage(&Layout::new());
        let _ = writeln!(std::io::stderr(), "{usage}\n{}: error: {message}", self.prog);
        ExitCode::from(2)
    }

    /// `parser.parse_args(argv)`. `Err` carries the exit status after `--help` or an error.
    pub fn parse(&self, argv: &[String]) -> Result<Parsed, ExitCode> {
        match self.parse_args(argv) {
            Ok(parsed) => Ok(parsed),
            Err(Stop::Help) => {
                let _ = std::io::stdout().write_all(self.help(&Layout::new()).as_bytes());
                Err(ExitCode::SUCCESS)
            }
            Err(Stop::Error(message)) => Err(self.fail(&message)),
        }
    }

    /// `_parse_optional`: `None` for an argument that reads as a value.
    fn parse_optional(&self, arg: &str) -> Option<Vec<Candidate>> {
        if !arg.starts_with('-') {
            return None;
        }
        if let Some(action) = self.lookup(arg) {
            return Some(vec![Candidate { action: Some(action), option: arg.to_owned(), eq: false, explicit: None }]);
        }
        if arg.chars().count() == 1 {
            return None;
        }
        if let Some((option, explicit)) = arg.split_once('=')
            && let Some(action) = self.lookup(option)
        {
            let explicit = Some(explicit.to_owned());
            return Some(vec![Candidate { action: Some(action), option: option.to_owned(), eq: true, explicit }]);
        }
        let found = self.option_tuples(arg);
        if !found.is_empty() {
            return Some(found);
        }
        if negative_number(arg) || arg.contains(' ') {
            return None;
        }
        Some(vec![Candidate { action: None, option: arg.to_owned(), eq: false, explicit: None }])
    }

    /// `_get_option_tuples`: abbreviations of long options, and `-xVALUE` for short ones.
    fn option_tuples(&self, arg: &str) -> Vec<Candidate> {
        let (prefix, eq, explicit) = match arg.split_once('=') {
            Some((prefix, explicit)) => (prefix, true, Some(explicit.to_owned())),
            None => (arg, false, None),
        };
        let candidate = |action, option: &str, eq, explicit: &Option<String>| Candidate {
            action: Some(action),
            option: option.to_owned(),
            eq,
            explicit: explicit.clone(),
        };
        let mut found = Vec::new();
        if arg.chars().nth(1) == Some('-') {
            if self.abbrev {
                for (option, action) in self.option_strings() {
                    if option.starts_with(prefix) {
                        found.push(candidate(action, option, eq, &explicit));
                    }
                }
            }
        } else {
            let short: String = arg.chars().take(2).collect();
            let short_explicit = Some(arg.chars().skip(2).collect::<String>());
            for (option, action) in self.option_strings() {
                if option == short {
                    found.push(candidate(action, option, false, &short_explicit));
                } else if self.abbrev && option.starts_with(prefix) {
                    found.push(candidate(action, option, eq, &explicit));
                }
            }
        }
        found
    }

    fn parse_args(&self, argv: &[String]) -> Result<Parsed, Stop> {
        let mut pattern = Vec::with_capacity(argv.len());
        let mut options: HashMap<usize, Vec<Candidate>> = HashMap::new();
        for (i, arg) in argv.iter().enumerate() {
            if arg == "--" {
                // Everything after `--` is a value; with no positionals it is all extra.
                pattern.push('-');
                pattern.resize(argv.len(), 'A');
                break;
            }
            match self.parse_optional(arg) {
                Some(candidates) => {
                    options.insert(i, candidates);
                    pattern.push('O');
                }
                None => pattern.push('A'),
            }
        }
        let mut values = HashMap::new();
        let mut extras: Vec<String> = Vec::new();
        let mut start = 0;
        if let Some(&last) = options.keys().max() {
            while start <= last {
                let mut next = start;
                while next <= last && !options.contains_key(&next) {
                    next += 1;
                }
                if !options.contains_key(&start) {
                    extras.extend_from_slice(&argv[start..next]);
                    start = next;
                }
                start = self.consume_optional(start, argv, &pattern, &options[&start], &mut extras, &mut values)?;
            }
        }
        extras.extend_from_slice(&argv[start.min(argv.len())..]);
        if !extras.is_empty() {
            return Err(Stop::Error(format!("unrecognized arguments: {}", extras.join(" "))));
        }
        Ok(Parsed(values))
    }

    /// `consume_optional`: the option at `start`, its argument, and any short options
    /// concatenated after it; returns the index after what it consumed.
    fn consume_optional(
        &self,
        start: usize,
        argv: &[String],
        pattern: &[char],
        candidates: &[Candidate],
        extras: &mut Vec<String>,
        values: &mut HashMap<&'static str, Option<String>>,
    ) -> Result<usize, Stop> {
        if candidates.len() > 1 {
            let matches: Vec<&str> = candidates.iter().map(|c| c.option.as_str()).collect();
            return Err(Stop::Error(format!("ambiguous option: {} could match {}", argv[start], matches.join(", "))));
        }
        let first = &candidates[0];
        let (mut action, mut option, mut eq, mut explicit) =
            (first.action, first.option.clone(), first.eq, first.explicit.clone());
        let mut taken: Vec<(Action, Option<String>)> = Vec::new();
        let stop = loop {
            let Some(current) = action else {
                extras.push(argv[start].clone());
                return Ok(start + 1);
            };
            let Some(arg) = explicit.take() else {
                let count = if self.takes_value(current) {
                    if pattern.get(start + 1) != Some(&'A') {
                        return Err(self.argument_error(current, "expected one argument"));
                    }
                    1
                } else {
                    0
                };
                taken.push((current, (count == 1).then(|| argv[start + 1].clone())));
                break start + 1 + count;
            };
            if self.takes_value(current) {
                taken.push((current, Some(arg)));
                break start + 1;
            }
            if option.chars().nth(1) == Some('-') || arg.is_empty() {
                return Err(
                    self.argument_error(current, &format!("ignored explicit argument {}", text::repr_str(&arg)))
                );
            }
            // A short switch followed by more characters: `-hx` reads as `-h -x`.
            if eq || arg.starts_with('-') {
                return Err(
                    self.argument_error(current, &format!("ignored explicit argument {}", text::repr_str(&arg)))
                );
            }
            taken.push((current, None));
            let mut rest = arg.chars();
            let short = format!("-{}", rest.next().unwrap_or_default());
            let rest: String = rest.collect();
            match self.lookup(&short) {
                Some(next) => {
                    action = Some(next);
                    option = short;
                    (eq, explicit) = match rest.strip_prefix('=') {
                        _ if rest.is_empty() => (false, None),
                        Some(after) => (true, Some(after.to_owned())),
                        None => (false, Some(rest)),
                    };
                }
                None => {
                    extras.push(format!("-{arg}"));
                    break start + 1;
                }
            }
        };
        for (action, value) in taken {
            self.take_action(action, value, values)?;
        }
        Ok(stop)
    }

    fn take_action(
        &self,
        action: Action,
        value: Option<String>,
        values: &mut HashMap<&'static str, Option<String>>,
    ) -> Result<(), Stop> {
        let Action::Opt(i) = action else { return Err(Stop::Help) };
        let opt = &self.options[i];
        let stored =
            match (opt.kind, value) {
                (Kind::Int, Some(raw)) => Some(int_from_str(&raw).ok_or_else(|| {
                    self.argument_error(action, &format!("invalid int value: {}", text::repr_str(&raw)))
                })?),
                (_, value) => value,
            };
        values.insert(opt.flag, stored);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: Spec = Spec {
        prog: "unibench test",
        description: "A parser.",
        abbrev: true,
        options: &[
            Opt { flag: "--dry-run", kind: Kind::Switch, help: Some("Inspect only") },
            Opt { flag: "--plan", kind: Kind::Text, help: None },
            Opt { flag: "--port", kind: Kind::Int, help: Some("Port") },
        ],
    };

    fn parse(args: &[&str]) -> Result<Parsed, String> {
        let argv: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        SPEC.parse_args(&argv).map_err(|stop| match stop {
            Stop::Help => "help".to_owned(),
            Stop::Error(message) => message,
        })
    }

    #[test]
    fn follows_argparse() {
        let parsed = parse(&["--dry", "--plan", "-5", "--port", " 0_80 "]).ok().unwrap();
        assert!(parsed.flag("--dry-run"));
        assert_eq!(parsed.value("--plan"), Some("-5"));
        assert_eq!(parsed.value("--port"), Some("80"));
        assert_eq!(parse(&["--p"]).err().unwrap(), "ambiguous option: --p could match --plan, --port");
        assert_eq!(parse(&["--port", "x"]).err().unwrap(), "argument --port: invalid int value: 'x'");
        assert_eq!(parse(&["--plan"]).err().unwrap(), "argument --plan: expected one argument");
        assert_eq!(parse(&["--", "--dry-run"]).err().unwrap(), "unrecognized arguments: -- --dry-run");
        assert_eq!(parse(&["-hx"]).err().unwrap(), "help");
        assert_eq!(parse(&["-h=x"]).err().unwrap(), "argument -h/--help: ignored explicit argument 'x'");
        assert_eq!(parse(&["--dry-run=1"]).err().unwrap(), "argument --dry-run: ignored explicit argument '1'");
    }
}

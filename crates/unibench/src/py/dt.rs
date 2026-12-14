//! `datetime.date` / `datetime.datetime` as CPython 3.13's C implementation
//! (`Modules/_datetimemodule.c`) parses and formats them.
//!
//! `fromisoformat` is a byte-level port of `parse_isoformat_date`, `parse_hh_mm_ss_ff`,
//! `parse_isoformat_time` and `_find_isoformat_datetime_separator`, including their
//! leniencies (for example `date.fromisoformat("2026090312")` is 2026-09-03), so that a
//! value the Python backend accepted is accepted here and every rejection carries the
//! same message. Reads past the end of the input see `0`, as the C code sees the
//! string's terminating NUL.

use super::{PyErr, PyResult, text};

pub const MINYEAR: i32 = 1;
pub const MAXYEAR: i32 = 9999;

const DAYS_IN_MONTH: [u32; 13] = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAYS_BEFORE_MONTH: [u32; 13] = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const MICROS_PER_DAY: i64 = 86_400_000_000;
/// `date(1970, 1, 1).toordinal()`.
const EPOCH_ORDINAL: i64 = 719_163;

pub fn is_leap(year: i32) -> bool {
    year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
}

pub fn days_in_month(year: i32, month: u32) -> u32 {
    if month == 2 && is_leap(year) { 29 } else { DAYS_IN_MONTH[month as usize] }
}

fn days_before_year(year: i32) -> i64 {
    let y = i64::from(year) - 1;
    y * 365 + y / 4 - y / 100 + y / 400
}

fn ymd_to_ord(year: i32, month: u32, day: u32) -> i64 {
    let before_month = i64::from(DAYS_BEFORE_MONTH[month as usize]) + i64::from(month > 2 && is_leap(year));
    days_before_year(year) + before_month + i64::from(day)
}

/// `ord_to_ymd`: 0001-01-01 is ordinal 1.
fn ord_to_ymd(ordinal: i64) -> (i32, u32, u32) {
    let n = ordinal - 1;
    let n400 = n.div_euclid(146_097);
    let n = n.rem_euclid(146_097);
    let n100 = n / 36_524;
    let n = n % 36_524;
    let n4 = n / 1_461;
    let n = n % 1_461;
    let n1 = n / 365;
    let n = n % 365;
    let year = n400 * 400 + 1 + n100 * 100 + n4 * 4 + n1;
    if n1 == 4 || n100 == 4 {
        return ((year - 1) as i32, 12, 31);
    }
    let year = year as i32;
    let leap = n1 == 3 && (n4 != 24 || n100 == 3);
    let mut month = ((n + 50) >> 5) as u32;
    let mut preceding = i64::from(DAYS_BEFORE_MONTH[month as usize]) + i64::from(month > 2 && leap);
    if preceding > n {
        month -= 1;
        preceding -= i64::from(days_in_month(year, month));
    }
    (year, month, (n - preceding + 1) as u32)
}

/// `check_date_args`.
fn check_date(year: i32, month: u32, day: u32) -> PyResult<()> {
    if !(MINYEAR..=MAXYEAR).contains(&year) {
        return Err(PyErr::value(format!("year {year} is out of range")));
    }
    if !(1..=12).contains(&month) {
        return Err(PyErr::value("month must be in 1..12"));
    }
    if day < 1 || day > days_in_month(year, month) {
        return Err(PyErr::value("day is out of range for month"));
    }
    Ok(())
}

/// `check_time_args` (parsed fields are never negative).
fn check_time(hour: u32, minute: u32, second: u32, microsecond: u32) -> PyResult<()> {
    if hour > 23 {
        return Err(PyErr::value("hour must be in 0..23"));
    }
    if minute > 59 {
        return Err(PyErr::value("minute must be in 0..59"));
    }
    if second > 59 {
        return Err(PyErr::value("second must be in 0..59"));
    }
    if microsecond > 999_999 {
        return Err(PyErr::value("microsecond must be in 0..999999"));
    }
    Ok(())
}

fn invalid_isoformat(s: &str) -> PyErr {
    PyErr::value(format!("Invalid isoformat string: {}", text::repr_str(s)))
}

/// A proleptic Gregorian calendar date.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Date {
    pub year: i32,
    pub month: u32,
    pub day: u32,
}

impl Date {
    /// `date(year, month, day)`.
    pub fn new(year: i32, month: u32, day: u32) -> PyResult<Date> {
        check_date(year, month, day)?;
        Ok(Date { year, month, day })
    }

    pub fn toordinal(&self) -> i64 {
        ymd_to_ord(self.year, self.month, self.day)
    }

    /// `date.fromordinal(n)` for `1 <= n <= date.max.toordinal()`.
    pub fn from_ordinal(n: i64) -> Date {
        let (year, month, day) = ord_to_ymd(n);
        Date { year, month, day }
    }

    /// Monday is 0, as `date.weekday()`.
    pub fn weekday(&self) -> u32 {
        ((self.toordinal() + 6) % 7) as u32
    }

    pub fn isoformat(&self) -> String {
        format!("{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }

    /// `date.fromisoformat(s)`.
    pub fn fromisoformat(s: &str) -> PyResult<Date> {
        let b = s.as_bytes();
        if !matches!(b.len(), 7 | 8 | 10) {
            return Err(invalid_isoformat(s));
        }
        let (year, month, day) = parse_isoformat_date(b, b.len()).map_err(|()| invalid_isoformat(s))?;
        Date::new(year, month, day)
    }
}

/// A `datetime`: naive when `offset` is `None`, otherwise aware with a fixed UTC offset
/// in microseconds (what `timezone(timedelta(...))` holds).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DateTime {
    pub date: Date,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
    pub microsecond: u32,
    pub offset: Option<i64>,
}

impl DateTime {
    /// Microseconds since 1970-01-01T00:00:00 of the wall-clock fields, ignoring any offset.
    fn wall_micros(&self) -> i64 {
        let days = self.date.toordinal() - EPOCH_ORDINAL;
        let seconds =
            days * 86_400 + i64::from(self.hour) * 3_600 + i64::from(self.minute) * 60 + i64::from(self.second);
        seconds * 1_000_000 + i64::from(self.microsecond)
    }

    /// Microseconds since the Unix epoch, for an aware datetime.
    pub fn epoch_micros(&self) -> Option<i64> {
        self.offset.map(|offset| self.wall_micros() - offset)
    }

    /// An aware datetime in UTC from microseconds since the epoch.
    pub fn from_epoch_micros_utc(micros: i64) -> DateTime {
        let days = micros.div_euclid(MICROS_PER_DAY);
        let rest = micros.rem_euclid(MICROS_PER_DAY);
        let seconds = rest / 1_000_000;
        DateTime {
            date: Date::from_ordinal(EPOCH_ORDINAL + days),
            hour: (seconds / 3_600) as u32,
            minute: (seconds % 3_600 / 60) as u32,
            second: (seconds % 60) as u32,
            microsecond: (rest % 1_000_000) as u32,
            offset: Some(0),
        }
    }

    /// `datetime.fromtimestamp(t, timezone.utc)`: the fraction is rounded half-to-even to
    /// microseconds, as `_PyTime_ObjectToTimeval(..., _PyTime_ROUND_HALF_EVEN)` does.
    pub fn from_timestamp_utc(t: f64) -> DateTime {
        let int_part = t.trunc();
        let mut frac = ((t - int_part) * 1e6).round_ties_even();
        let mut seconds = int_part;
        if frac >= 1e6 {
            frac -= 1e6;
            seconds += 1.0;
        } else if frac < 0.0 {
            frac += 1e6;
            seconds -= 1.0;
        }
        Self::from_epoch_micros_utc(seconds as i64 * 1_000_000 + frac as i64)
    }

    /// `datetime.now(timezone.utc)`.
    pub fn now_utc() -> DateTime {
        let micros = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| i64::try_from(d.as_micros()).unwrap_or(i64::MAX))
            .unwrap_or(0);
        Self::from_epoch_micros_utc(micros)
    }

    /// `dt.astimezone(timezone.utc)` for an aware datetime.
    pub fn to_utc(&self) -> Option<DateTime> {
        self.epoch_micros().map(Self::from_epoch_micros_utc)
    }

    /// `dt.timestamp()`. Aware values use their offset (`(dt - EPOCH).total_seconds()`);
    /// naive values are local wall-clock time, resolved as CPython's `local_to_seconds`.
    pub fn timestamp(&self) -> f64 {
        match self.epoch_micros() {
            Some(micros) => micros_to_seconds(micros),
            None => {
                let wall_seconds = self.wall_micros().div_euclid(1_000_000);
                local_to_seconds(wall_seconds) as f64 + f64::from(self.microsecond) / 1e6
            }
        }
    }

    /// `dt.isoformat()`: separator `T`, microseconds only when non-zero, then the offset.
    pub fn isoformat(&self) -> String {
        let mut out = format!("{}T{:02}:{:02}:{:02}", self.date.isoformat(), self.hour, self.minute, self.second);
        if self.microsecond != 0 {
            out.push_str(&format!(".{:06}", self.microsecond));
        }
        if let Some(offset) = self.offset {
            out.push_str(&format_offset(offset));
        }
        out
    }

    /// `datetime.fromisoformat(s)`.
    pub fn fromisoformat(s: &str) -> PyResult<DateTime> {
        // _sanitize_isoformat_str: every valid string has at least 7 characters.
        if s.chars().count() < 7 {
            return Err(invalid_isoformat(s));
        }
        let b = s.as_bytes();
        let separator = find_isoformat_datetime_separator(b).ok_or_else(|| invalid_isoformat(s))?;
        let (year, month, day) = parse_isoformat_date(b, separator).map_err(|()| invalid_isoformat(s))?;
        let mut time = TimeParts::default();
        if b.len() > separator {
            // The separator is any one character; skip its UTF-8 encoding.
            let lead = b[separator];
            let width = if lead & 0x80 == 0 {
                1
            } else {
                match lead & 0xf0 {
                    0xe0 => 3,
                    0xf0 => 4,
                    _ => 2,
                }
            };
            let rest = b.get(separator + width..).unwrap_or_default();
            time = parse_isoformat_time(rest).map_err(|()| invalid_isoformat(s))?;
        }
        if let Some(micros) = time.offset
            && micros.abs() >= MICROS_PER_DAY
        {
            return Err(PyErr::value(format!(
                "offset must be a timedelta strictly between -timedelta(hours=24) and timedelta(hours=24), not {}.",
                timedelta_repr(micros)
            )));
        }
        check_date(year, month, day)?;
        check_time(time.hour, time.minute, time.second, time.microsecond)?;
        Ok(DateTime {
            date: Date { year, month, day },
            hour: time.hour,
            minute: time.minute,
            second: time.second,
            microsecond: time.microsecond,
            offset: time.offset,
        })
    }
}

/// `micros / 10**6` correctly rounded, as Python's int true division gives it: exact
/// operands below 2**53 divide exactly-rounded; larger ones go through the exact decimal.
fn micros_to_seconds(micros: i64) -> f64 {
    if micros.unsigned_abs() < 1 << 53 {
        return micros as f64 / 1e6;
    }
    let sign = if micros < 0 { "-" } else { "" };
    let abs = micros.unsigned_abs();
    format!("{sign}{}.{:06}", abs / 1_000_000, abs % 1_000_000).parse().unwrap_or(f64::NAN)
}

/// The `utcoffset` part of `isoformat()`: `+HH:MM`, with `:SS` and `.ffffff` only when needed.
pub fn format_offset(offset: i64) -> String {
    let sign = if offset < 0 { '-' } else { '+' };
    let total = offset.unsigned_abs();
    let micros = total % 1_000_000;
    let seconds = total / 1_000_000;
    let mut out = format!("{sign}{:02}:{:02}", seconds / 3_600, seconds % 3_600 / 60);
    if micros != 0 {
        out.push_str(&format!(":{:02}.{micros:06}", seconds % 60));
    } else if !seconds.is_multiple_of(60) {
        out.push_str(&format!(":{:02}", seconds % 60));
    }
    out
}

/// `repr(timedelta(microseconds=micros))`.
pub fn timedelta_repr(micros: i64) -> String {
    let days = micros.div_euclid(MICROS_PER_DAY);
    let rest = micros.rem_euclid(MICROS_PER_DAY);
    let (seconds, us) = (rest / 1_000_000, rest % 1_000_000);
    let mut parts = Vec::new();
    if days != 0 {
        parts.push(format!("days={days}"));
    }
    if seconds != 0 {
        parts.push(format!("seconds={seconds}"));
    }
    if us != 0 {
        parts.push(format!("microseconds={us}"));
    }
    let args = if parts.is_empty() { "0".to_owned() } else { parts.join(", ") };
    format!("datetime.timedelta({args})")
}

/// The UTC offset in seconds that the local time zone applies at the UTC instant `u`.
fn local_offset_at(u: i64) -> i64 {
    use chrono::{Local, Offset, TimeZone};
    match Local.timestamp_opt(u, 0) {
        chrono::LocalResult::Single(t) | chrono::LocalResult::Ambiguous(t, _) => {
            i64::from(t.offset().fix().local_minus_utc())
        }
        chrono::LocalResult::None => 0,
    }
}

/// CPython's `local_to_seconds` with `fold=0`: the POSIX time of a local wall-clock time
/// given as seconds since 1970-01-01 of the wall clock. Repeated times resolve to the
/// earlier instant; skipped times use the offset from before the transition.
fn local_to_seconds(t: i64) -> i64 {
    const MAX_FOLD_SECONDS: i64 = 24 * 3_600;
    let local = |u: i64| u + local_offset_at(u);
    let a = local(t) - t;
    let u1 = t - a;
    let t1 = local(u1);
    let b;
    if t1 == t {
        let u2 = u1 - MAX_FOLD_SECONDS;
        b = local(u2) - u2;
        if a == b {
            return u1;
        }
    } else {
        b = t1 - u1;
    }
    let u2 = t - b;
    if local(u2) == t {
        return u2;
    }
    if t1 == t {
        return u1;
    }
    u1.max(u2)
}

/// The byte at `i`, or 0 past the end (the C code reads the terminating NUL there).
fn at(b: &[u8], i: usize) -> u8 {
    b.get(i).copied().unwrap_or(0)
}

/// `parse_digits`: `count` ASCII digits starting at `pos`; returns the value and the
/// position after them.
fn parse_digits(b: &[u8], pos: usize, count: usize) -> Option<(u32, usize)> {
    let mut value = 0u32;
    for i in 0..count {
        let c = at(b, pos + i);
        if !c.is_ascii_digit() {
            return None;
        }
        value = value * 10 + u32::from(c - b'0');
    }
    Some((value, pos + count))
}

fn iso_week1_monday(year: i32) -> i64 {
    let first_day = ymd_to_ord(year, 1, 1);
    let first_weekday = (first_day + 6) % 7;
    let mut week1_monday = first_day - first_weekday;
    if first_weekday > 3 {
        week1_monday += 7;
    }
    week1_monday
}

/// `iso_to_ymd`.
fn iso_to_ymd(iso_year: i32, iso_week: u32, iso_day: u32) -> Result<(i32, u32, u32), ()> {
    if !(MINYEAR..=MAXYEAR).contains(&iso_year) {
        return Err(());
    }
    if iso_week == 0 || iso_week >= 53 {
        // A year has 53 ISO weeks when it starts on a Thursday, or on a Wednesday in a leap year.
        let first_weekday = ymd_to_ord(iso_year, 1, 1) % 7;
        let has_week_53 = first_weekday == 4 || (first_weekday == 3 && is_leap(iso_year));
        if !(iso_week == 53 && has_week_53) {
            return Err(());
        }
    }
    if iso_day == 0 || iso_day >= 8 {
        return Err(());
    }
    let day_offset = i64::from((iso_week - 1) * 7 + iso_day - 1);
    Ok(ord_to_ymd(iso_week1_monday(iso_year) + day_offset))
}

/// `parse_isoformat_date(dtstr, len)`; reads may go past `len` into the rest of `b`.
fn parse_isoformat_date(b: &[u8], len: usize) -> Result<(i32, u32, u32), ()> {
    let (year, mut p) = parse_digits(b, 0, 4).ok_or(())?;
    let year = year as i32;
    let uses_separator = at(b, p) == b'-';
    if uses_separator {
        p += 1;
    }
    if at(b, p) == b'W' {
        let (iso_week, next) = parse_digits(b, p + 1, 2).ok_or(())?;
        p = next;
        let mut iso_day = 1;
        if p < len {
            if uses_separator {
                if at(b, p) != b'-' {
                    return Err(());
                }
                p += 1;
            }
            iso_day = parse_digits(b, p, 1).ok_or(())?.0;
        }
        return iso_to_ymd(year, iso_week, iso_day);
    }
    let (month, mut p) = parse_digits(b, p, 2).ok_or(())?;
    if uses_separator {
        if at(b, p) != b'-' {
            return Err(());
        }
        p += 1;
    }
    let (day, _) = parse_digits(b, p, 2).ok_or(())?;
    Ok((year, month, day))
}

/// `_find_isoformat_datetime_separator`; `None` where the C code returns -1 (its date
/// parse then always fails). The caller guarantees at least 7 bytes.
fn find_isoformat_datetime_separator(b: &[u8]) -> Option<usize> {
    let len = b.len();
    if len == 7 {
        return Some(7);
    }
    if b[4] == b'-' {
        if b[5] != b'W' {
            return Some(10);
        }
        if len > 8 && b[8] == b'-' {
            if len == 9 {
                return None;
            }
            if len > 10 && b[10].is_ascii_digit() {
                return Some(8);
            }
            return Some(10);
        }
        return Some(8);
    }
    if b[4] == b'W' {
        let mut idx = 7;
        while idx < len && b[idx].is_ascii_digit() {
            idx += 1;
        }
        if idx < 9 {
            return Some(idx);
        }
        return Some(if idx % 2 == 0 { 7 } else { 8 });
    }
    Some(8)
}

#[derive(Default)]
struct TimeParts {
    hour: u32,
    minute: u32,
    second: u32,
    microsecond: u32,
    offset: Option<i64>,
}

/// `parse_hh_mm_ss_ff(tstr, tstr_end)` over `b[start..end]`. The flag is the C return
/// value 1 ("text remains") versus 0; `Err` stands for the negative codes.
fn parse_hh_mm_ss_ff(b: &[u8], start: usize, end: usize) -> Result<([u32; 4], bool), ()> {
    let mut vals = [0u32; 4];
    let mut p = start;
    let mut has_separator = true;
    for i in 0..3 {
        let (value, next) = parse_digits(b, p, 2).ok_or(())?;
        vals[i] = value;
        let c = at(b, next);
        p = next + 1;
        if i == 0 {
            has_separator = c == b':';
        }
        if c == b'.' || c == b',' {
            if p >= end {
                return Err(()); // decimal mark not followed by any digit
            }
            break;
        } else if p >= end {
            return Ok((vals, c != 0));
        } else if has_separator && c == b':' {
            continue;
        } else if !has_separator {
            p -= 1;
        } else {
            return Err(()); // malformed time separator
        }
    }
    let to_parse = (end - p).min(6);
    let (mut micro, mut p) = parse_digits(b, p, to_parse).ok_or(())?;
    const CORRECTION: [u32; 5] = [100_000, 10_000, 1_000, 100, 10];
    if to_parse < 6 {
        micro *= CORRECTION[to_parse - 1];
    }
    vals[3] = micro;
    while at(b, p).is_ascii_digit() {
        p += 1;
    }
    Ok((vals, at(b, p) != 0))
}

/// `parse_isoformat_time` over the bytes after the separator.
fn parse_isoformat_time(t: &[u8]) -> Result<TimeParts, ()> {
    let end = t.len();
    let mut tz = 0;
    loop {
        if matches!(at(t, tz), b'Z' | b'+' | b'-') {
            break;
        }
        tz += 1;
        if tz >= end {
            break;
        }
    }
    let (vals, rest) = parse_hh_mm_ss_ff(t, 0, tz)?;
    let mut parts = TimeParts { hour: vals[0], minute: vals[1], second: vals[2], microsecond: vals[3], offset: None };
    if tz == end {
        // No time zone: anything left over is an error.
        return if rest { Err(()) } else { Ok(parts) };
    }
    if at(t, tz) == b'Z' {
        if at(t, tz + 1) != 0 {
            return Err(());
        }
        parts.offset = Some(0);
        return Ok(parts);
    }
    let sign = if at(t, tz) == b'-' { -1 } else { 1 };
    let (tzv, rest) = parse_hh_mm_ss_ff(t, tz + 1, end)?;
    if rest {
        return Err(());
    }
    let seconds = i64::from(tzv[0]) * 3_600 + i64::from(tzv[1]) * 60 + i64::from(tzv[2]);
    parts.offset = Some(sign * (seconds * 1_000_000 + i64::from(tzv[3])));
    Ok(parts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinals_round_trip() {
        for n in [1, 365, 366, EPOCH_ORDINAL, 738_000, 3_652_059] {
            assert_eq!(Date::from_ordinal(n).toordinal(), n);
        }
        assert_eq!(Date::from_ordinal(EPOCH_ORDINAL), Date { year: 1970, month: 1, day: 1 });
    }

    #[test]
    fn isoformat_parsing_matches_cpython() {
        let date = |s: &str| Date::fromisoformat(s).map(|d| d.isoformat()).map_err(|e| e.msg);
        assert_eq!(date("2026-09-03"), Ok("2026-09-03".into()));
        assert_eq!(date("2026090312"), Ok("2026-09-03".into()));
        assert_eq!(date("2026-W36-4"), Ok("2026-09-03".into()));
        assert_eq!(date("2026-02-30"), Err("day is out of range for month".into()));
        assert_eq!(date("2026-W00-1"), Err("Invalid isoformat string: '2026-W00-1'".into()));
        let datetime = |s: &str| DateTime::fromisoformat(s).map(|d| d.isoformat()).map_err(|e| e.msg);
        assert_eq!(datetime("2026-09-20T12:34:56.5+05:30"), Ok("2026-09-20T12:34:56.500000+05:30".into()));
        assert_eq!(datetime("2026-09-20T12:34:56Z"), Ok("2026-09-20T12:34:56+00:00".into()));
        assert_eq!(datetime("2026-09-03T12x+05:00"), Ok("2026-09-03T12:00:00+05:00".into()));
        assert_eq!(datetime("2026-09-03\u{e9}12:00"), Ok("2026-09-03T12:00:00".into()));
        assert_eq!(datetime("2026-09-03T12:00+00:00:00.5"), Ok("2026-09-03T12:00:00+00:00:00.500000".into()));
        assert_eq!(datetime("2026-09-03T24:00"), Err("hour must be in 0..23".into()));
        assert_eq!(
            datetime("2026-09-03T12:00+23:99"),
            Err("offset must be a timedelta strictly between -timedelta(hours=24) and timedelta(hours=24), not datetime.timedelta(days=1, seconds=2340).".into())
        );
        assert_eq!(
            datetime("2026-09-03T12:00:00.+05:00"),
            Err("Invalid isoformat string: '2026-09-03T12:00:00.+05:00'".into())
        );
        assert_eq!(DateTime::fromisoformat("2026-09-20").unwrap().offset, None);
    }

    #[test]
    fn timestamps_round_trip() {
        let dt = DateTime::fromisoformat("2026-09-07T04:33:35+00:00").unwrap();
        assert_eq!(dt.timestamp(), 1_788_755_615.0);
        assert_eq!(DateTime::from_timestamp_utc(1_788_755_615.25).isoformat(), "2026-09-07T04:33:35.250000+00:00");
    }
}

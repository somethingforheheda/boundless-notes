#![forbid(unsafe_code)]

use crate::value::{is_js_whitespace, FResult, FormulaError, Value};

// ECMAScript TimeClip permits exactly 100 million days on either side of the epoch.
const MAX_DATE_MS: i64 = 8_640_000_000_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalDateTime {
    pub year: i32,
    pub month: u32, // 1..=12
    pub day: u32,   // 1..=31
    pub hour: u32,  // 0..=23
    pub minute: u32,
    pub second: u32,
    pub ms: u32,
    pub date_only: bool,
}

/// Howard Hinnant's civil-to-days algorithm (days since 1970-01-01).
pub fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + (d as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + (doe as i64) - 719468
}

/// Howard Hinnant's days-to-civil algorithm.
pub fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = y + if m <= 2 { 1 } else { 0 };
    (y as i32, m as u32, d as u32)
}

pub fn is_leap_year(y: i32) -> bool {
    (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0)
}

pub fn days_in_month(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if is_leap_year(y) { 29 } else { 28 },
        _ => 30,
    }
}

/// 0 = Sunday, 1 = Monday, ..., 6 = Saturday
pub fn weekday_sun0(y: i32, m: u32, d: u32) -> u32 {
    let days = days_from_civil(y as i64, m, d);
    // 1970-01-01 was Thursday (4)
    (days + 4).rem_euclid(7) as u32
}

/// ISO-8601 week number matching `weekNumber()` in `engine/formula-engine.ts`
pub fn iso_week_number(y: i32, m: u32, d: u32) -> i64 {
    let days = days_from_civil(y as i64, m, d);
    let dow_mon1 = match weekday_sun0(y, m, d) {
        0 => 7,
        x => x as i64,
    };
    let thursday_days = days + 4 - dow_mon1;
    let (thu_year, _, _) = civil_from_days(thursday_days);
    let jan1 = days_from_civil(thu_year as i64, 1, 1);
    ((thursday_days - jan1) / 7) + 1
}

pub fn is_date_only_str(s: &str) -> bool {
    let t = s.trim_matches(is_js_whitespace);
    let sep = if t.len() >= 5 {
        let b = t.as_bytes()[4];
        if b == b'-' || b == b'/' {
            b as char
        } else {
            return false;
        }
    } else {
        return false;
    };
    let mut parts = t.split(sep);
    let (Some(y), Some(m), Some(d), None) = (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    y.len() == 4
        && (1..=2).contains(&m.len())
        && (1..=2).contains(&d.len())
        && y.bytes().all(|b| b.is_ascii_digit())
        && m.bytes().all(|b| b.is_ascii_digit())
        && d.bytes().all(|b| b.is_ascii_digit())
}

impl LocalDateTime {
    pub fn to_epoch_ms(self, tz_offset_min: i32) -> i64 {
        let days = days_from_civil(self.year as i64, self.month, self.day);
        let local_ms = days * 86_400_000
            + (self.hour as i64) * 3_600_000
            + (self.minute as i64) * 60_000
            + (self.second as i64) * 1_000
            + (self.ms as i64);
        // tz_offset_min is UTC+X in minutes (e.g. +480 for Asia/Shanghai)
        local_ms - (tz_offset_min as i64) * 60_000
    }

    pub fn from_epoch_ms(epoch_ms: i64, tz_offset_min: i32, date_only: bool) -> Self {
        let local_ms = epoch_ms + (tz_offset_min as i64) * 60_000;
        let days = local_ms.div_euclid(86_400_000);
        let rem = local_ms.rem_euclid(86_400_000) as u32;
        let (year, month, day) = civil_from_days(days);
        let hour = rem / 3_600_000;
        let rem = rem % 3_600_000;
        let minute = rem / 60_000;
        let rem = rem % 60_000;
        let second = rem / 1_000;
        let ms = rem % 1_000;
        Self {
            year,
            month,
            day,
            hour,
            minute,
            second,
            ms,
            date_only,
        }
    }

    pub fn format_calendar(self) -> String {
        format!("{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }

    pub fn to_iso_utc(self, tz_offset_min: i32) -> String {
        let utc = Self::from_epoch_ms(self.to_epoch_ms(tz_offset_min), 0, false);
        let year = if (0..=9999).contains(&utc.year) {
            format!("{:04}", utc.year)
        } else {
            format!("{:+07}", utc.year)
        };
        format!(
            "{year}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
            utc.month, utc.day, utc.hour, utc.minute, utc.second, utc.ms
        )
    }
}

pub fn parse_date_value(v: &Value, tz_offset_min: i32) -> FResult<LocalDateTime> {
    let raw_str = match v {
        Value::DateRange { start, .. } => start.as_str(),
        Value::Str(s) => s.as_str(),
        Value::Number(n) => {
            if !n.is_finite() || n.abs() > MAX_DATE_MS as f64 {
                return Err(FormulaError::runtime("日期无效"));
            }
            return Ok(LocalDateTime::from_epoch_ms(*n as i64, tz_offset_min, false));
        }
        _ => return Err(FormulaError::runtime("日期无效")),
    };
    parse_date_str(raw_str, tz_offset_min)
}

pub fn parse_date_str(raw: &str, tz_offset_min: i32) -> FResult<LocalDateTime> {
    let s = raw.trim_matches(is_js_whitespace);
    if s.len() < 8 {
        return Err(FormulaError::runtime("日期无效"));
    }
    let (date_part, time_part_opt) = s
        .split_once(|c| c == 'T' || is_js_whitespace(c))
        .map_or((s, None), |(date, time)| (date, Some(time)));
    let db = date_part.as_bytes();
    if db.len() < 8 || (db[4] != b'-' && db[4] != b'/') {
        return Err(FormulaError::runtime("日期无效"));
    }
    let sep = db[4] as char;
    let mut dparts = date_part.split(sep);
    let (Some(ys), Some(ms), Some(ds), None) =
        (dparts.next(), dparts.next(), dparts.next(), dparts.next())
    else {
        return Err(FormulaError::runtime("日期无效"));
    };
    if ys.len() != 4
        || !(1..=2).contains(&ms.len())
        || !(1..=2).contains(&ds.len())
        || !ys.bytes().all(|b| b.is_ascii_digit())
        || !ms.bytes().all(|b| b.is_ascii_digit())
        || !ds.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(FormulaError::runtime("日期无效"));
    }
    let year: i32 = ys.parse().map_err(|_| FormulaError::runtime("日期无效"))?;
    let month: u32 = ms.parse().map_err(|_| FormulaError::runtime("日期无效"))?;
    let day: u32 = ds.parse().map_err(|_| FormulaError::runtime("日期无效"))?;
    if !(1..=12).contains(&month) || day < 1 || day > days_in_month(year, month) {
        return Err(FormulaError::runtime("日期无效"));
    }
    let Some(time_part) = time_part_opt else {
        return Ok(LocalDateTime {
            year,
            month,
            day,
            hour: 0,
            minute: 0,
            second: 0,
            ms: 0,
            date_only: true,
        });
    };
    // Split timezone suffix if present (Z or +HH:MM / -HH:MM / +HHMM / -HHMM)
    let (clock, explicit_tz_min) = if let Some(stripped) = time_part.strip_suffix('Z') {
        (stripped, Some(0i32))
    } else if let Some(pos) = time_part.rfind(['+', '-']) {
        let tz_str = &time_part[pos..];
        let sign = if tz_str.starts_with('-') { -1 } else { 1 };
        let digits = &tz_str[1..];
        let pair = |a: u8, b: u8| -> FResult<i32> {
            if !a.is_ascii_digit() || !b.is_ascii_digit() {
                return Err(FormulaError::runtime("日期无效"));
            }
            Ok(i32::from(a - b'0') * 10 + i32::from(b - b'0'))
        };
        let (th, tm) = match *digits.as_bytes() {
            [a, b, c, d] | [a, b, b':', c, d] => (pair(a, b)?, pair(c, d)?),
            _ => return Err(FormulaError::runtime("日期无效")),
        };
        if !(0..=23).contains(&th) || !(0..=59).contains(&tm) {
            return Err(FormulaError::runtime("日期无效"));
        }
        (&time_part[..pos], Some(sign * (th * 60 + tm)))
    } else {
        (time_part, None)
    };

    let (hms, frac_opt) = if let Some(dot) = clock.find('.') {
        let frac = &clock[dot + 1..];
        if frac.is_empty() || !frac.bytes().all(|b| b.is_ascii_digit()) {
            return Err(FormulaError::runtime("日期无效"));
        }
        (&clock[..dot], Some(frac))
    } else {
        (clock, None)
    };

    let mut parts = hms.split(':');
    let h_s = parts.next().ok_or_else(|| FormulaError::runtime("日期无效"))?;
    let m_s = parts.next().ok_or_else(|| FormulaError::runtime("日期无效"))?;
    let s_opt = parts.next();
    if parts.next().is_some() {
        return Err(FormulaError::runtime("日期无效"));
    }
    // Fractional seconds (`.sss`) are only valid when seconds (`HH:mm:ss`) are present.
    if frac_opt.is_some() && s_opt.is_none() {
        return Err(FormulaError::runtime("日期无效"));
    }
    let ms = match frac_opt {
        Some(frac) => match frac.len() {
            1 => frac.parse::<u32>().unwrap_or(0) * 100,
            2 => frac.parse::<u32>().unwrap_or(0) * 10,
            _ => frac[..3].parse::<u32>().unwrap_or(0),
        },
        None => 0,
    };
    if !(1..=2).contains(&h_s.len())
        || !(1..=2).contains(&m_s.len())
        || !h_s.bytes().all(|b| b.is_ascii_digit())
        || !m_s.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(FormulaError::runtime("日期无效"));
    }
    let hour: u32 = h_s.parse().map_err(|_| FormulaError::runtime("日期无效"))?;
    let minute: u32 = m_s.parse().map_err(|_| FormulaError::runtime("日期无效"))?;
    let second: u32 = match s_opt {
        Some(ss) => {
            if !(1..=2).contains(&ss.len()) || !ss.bytes().all(|b| b.is_ascii_digit()) {
                return Err(FormulaError::runtime("日期无效"));
            }
            ss.parse().map_err(|_| FormulaError::runtime("日期无效"))?
        }
        None => 0,
    };
    if hour > 23 || minute > 59 || second > 59 {
        return Err(FormulaError::runtime("日期无效"));
    }

    let dt = LocalDateTime {
        year,
        month,
        day,
        hour,
        minute,
        second,
        ms,
        date_only: false,
    };
    if let Some(src_tz) = explicit_tz_min {
        let epoch = dt.to_epoch_ms(src_tz);
        Ok(LocalDateTime::from_epoch_ms(epoch, tz_offset_min, false))
    } else {
        Ok(dt)
    }
}

pub fn date_shift_dt(mut dt: LocalDateTime, amount: f64, unit: &str, tz_offset_min: i32) -> FResult<LocalDateTime> {
    let kind = unit.strip_suffix('s').unwrap_or(unit);
    let amt = amount.trunc() as i64;
    match kind {
        "year" | "quarter" | "month" => {
            let add_months = amt * match kind {
                "year" => 12,
                "quarter" => 3,
                _ => 1,
            };
            let total_months = (dt.year as i64) * 12 + ((dt.month as i64) - 1) + add_months;
            let new_year = total_months.div_euclid(12) as i32;
            let new_month = (total_months.rem_euclid(12) + 1) as u32;
            let max_day = days_in_month(new_year, new_month);
            dt.year = new_year;
            dt.month = new_month;
            dt.day = dt.day.min(max_day);
            Ok(dt)
        }
        "week" | "day" => {
            let add_days = amt * if kind == "week" { 7 } else { 1 };
            let next_days = days_from_civil(dt.year as i64, dt.month, dt.day) + add_days;
            let (ny, nm, nd) = civil_from_days(next_days);
            dt.year = ny;
            dt.month = nm;
            dt.day = nd;
            Ok(dt)
        }
        "hour" => {
            let epoch = dt.to_epoch_ms(tz_offset_min) + amt * 3_600_000;
            Ok(LocalDateTime::from_epoch_ms(epoch, tz_offset_min, false))
        }
        "minute" => {
            let epoch = dt.to_epoch_ms(tz_offset_min) + amt * 60_000;
            Ok(LocalDateTime::from_epoch_ms(epoch, tz_offset_min, false))
        }
        "second" => {
            let epoch = dt.to_epoch_ms(tz_offset_min) + amt * 1_000;
            Ok(LocalDateTime::from_epoch_ms(epoch, tz_offset_min, false))
        }
        _ => Err(FormulaError::runtime("日期单位无效")),
    }
}

pub fn date_shift_str(raw: &Value, amount: f64, unit: &str, tz_offset_min: i32) -> FResult<String> {
    let dt = parse_date_value(raw, tz_offset_min)?;
    let kind = unit.strip_suffix('s').unwrap_or(unit);
    let shifted = date_shift_dt(dt, amount, unit, tz_offset_min)?;
    if dt.date_only && !matches!(kind, "hour" | "minute" | "second") {
        Ok(shifted.format_calendar())
    } else {
        Ok(shifted.to_iso_utc(tz_offset_min))
    }
}

pub fn date_between(x: &Value, y: &Value, unit: &str, tz_offset_min: i32) -> FResult<f64> {
    let a = parse_date_value(x, tz_offset_min)?;
    let b = parse_date_value(y, tz_offset_min)?;
    let delta = ((a.year - b.year) as i64) * 12 + (a.month as i64) - (b.month as i64);
    if matches!(unit, "years" | "quarters" | "months") {
        let shifted = date_shift_dt(b, delta as f64, "months", tz_offset_min)?;
        let a_ms = a.to_epoch_ms(tz_offset_min);
        let s_ms = shifted.to_epoch_ms(tz_offset_min);
        let adjust = if delta > 0 && a_ms < s_ms {
            1
        } else if delta < 0 && a_ms > s_ms {
            -1
        } else {
            0
        };
        let months = delta - adjust;
        let div = match unit {
            "years" => 12,
            "quarters" => 3,
            _ => 1,
        };
        return Ok((months / div) as f64);
    }
    let ms = a.to_epoch_ms(tz_offset_min) - b.to_epoch_ms(tz_offset_min);
    let div = match unit {
        "seconds" => 1_000,
        "minutes" => 60_000,
        "hours" => 3_600_000,
        "weeks" => 604_800_000,
        _ => 86_400_000,
    };
    Ok((ms / div) as f64)
}

const MONTHS_LONG: [&str; 12] = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAYS_LONG: [&str; 7] = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];
const DAYS_SHORT: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

pub fn format_date(v: &Value, fmt: &str, tz_offset_min: i32) -> FResult<String> {
    let dt = parse_date_value(v, tz_offset_min)?;
    let dow = weekday_sun0(dt.year, dt.month, dt.day);
    let h12 = match dt.hour % 12 {
        0 => 12,
        x => x,
    };
    let mut out = String::with_capacity(fmt.len() + 16);
    let bytes = fmt.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'[' {
            if let Some(rel_end) = fmt[i + 1..].find(']') {
                out.push_str(&fmt[i + 1..i + 1 + rel_end]);
                i += rel_end + 2;
                continue;
            }
        }
        let rest = &fmt[i..];
        let matched: Option<(usize, String)> = if rest.starts_with("YYYY") {
            Some((4, format!("{:04}", dt.year)))
        } else if rest.starts_with("MMMM") {
            Some((4, MONTHS_LONG[(dt.month - 1) as usize].into()))
        } else if rest.starts_with("dddd") {
            Some((4, DAYS_LONG[dow as usize].into()))
        } else if rest.starts_with("MMM") {
            Some((3, MONTHS_SHORT[(dt.month - 1) as usize].into()))
        } else if rest.starts_with("ddd") {
            Some((3, DAYS_SHORT[dow as usize].into()))
        } else if rest.starts_with("YY") {
            let y = format!("{:04}", dt.year);
            Some((2, y[y.len() - 2..].into()))
        } else if rest.starts_with("MM") {
            Some((2, format!("{:02}", dt.month)))
        } else if rest.starts_with("DD") {
            Some((2, format!("{:02}", dt.day)))
        } else if rest.starts_with("HH") {
            Some((2, format!("{:02}", dt.hour)))
        } else if rest.starts_with("hh") {
            Some((2, format!("{:02}", h12)))
        } else if rest.starts_with("mm") {
            Some((2, format!("{:02}", dt.minute)))
        } else if rest.starts_with("ss") {
            Some((2, format!("{:02}", dt.second)))
        } else if rest.starts_with('Y') {
            Some((1, format!("{}", dt.year)))
        } else if rest.starts_with('M') {
            Some((1, format!("{}", dt.month)))
        } else if rest.starts_with('D') {
            Some((1, format!("{}", dt.day)))
        } else if rest.starts_with('H') {
            Some((1, format!("{}", dt.hour)))
        } else if rest.starts_with('h') {
            Some((1, format!("{}", h12)))
        } else if rest.starts_with('A') {
            Some((1, if dt.hour < 12 { "AM" } else { "PM" }.into()))
        } else if rest.starts_with('d') {
            Some((1, format!("{}", dow)))
        } else if rest.starts_with('W') {
            Some((1, format!("{}", iso_week_number(dt.year, dt.month, dt.day))))
        } else {
            None
        };
        if let Some((len, text)) = matched {
            out.push_str(&text);
            i += len;
        } else {
            let ch = rest.chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    Ok(out)
}

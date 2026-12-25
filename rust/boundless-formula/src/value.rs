#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", content = "v")]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    Str(String),
    DateRange { start: String, end: Option<String> },
    PageRef { id: String, name: String },
    List(Vec<Value>),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FormulaError {
    pub message: String,
    pub start: Option<usize>,
    pub end: Option<usize>,
    pub line: Option<usize>,
    pub column: Option<usize>,
}

impl FormulaError {
    pub fn runtime(msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
            start: None,
            end: None,
            line: None,
            column: None,
        }
    }

    pub fn syntax(source: &str, start: usize, end: usize, msg: impl Into<String>) -> Self {
        let mut line = 1usize;
        let mut col = 1usize;
        for (idx, ch) in source.chars().enumerate() {
            if idx >= start {
                break;
            }
            if ch == '\n' {
                line += 1;
                col = 1;
            } else {
                col += 1;
            }
        }
        Self {
            message: msg.into(),
            start: Some(start),
            end: Some(end.max(start + 1)),
            line: Some(line),
            column: Some(col),
        }
    }
}

pub type FResult<T> = Result<T, FormulaError>;

impl Value {
    pub fn from_json(v: &serde_json::Value) -> Self {
        match v {
            serde_json::Value::Null => Value::Null,
            serde_json::Value::Bool(b) => Value::Bool(*b),
            serde_json::Value::Number(n) => Value::Number(n.as_f64().unwrap_or(0.0)),
            serde_json::Value::String(s) => Value::Str(s.clone()),
            serde_json::Value::Array(arr) => Value::List(arr.iter().map(Value::from_json).collect()),
            serde_json::Value::Object(map) => {
                if let Some(true) = map.get("__pageRef").and_then(|x| x.as_bool()) {
                    let id = map.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let name = map.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    return Value::PageRef { id, name };
                }
                if let Some(start) = map.get("start").and_then(|x| x.as_str()) {
                    let end = map.get("end").and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(str::to_string);
                    return Value::DateRange {
                        start: start.to_string(),
                        end,
                    };
                }
                if let Some(name) = map.get("name").and_then(|x| x.as_str()) {
                    return Value::Str(name.to_string());
                }
                Value::Null
            }
        }
    }

    pub fn to_json(&self) -> serde_json::Value {
        match self {
            Value::Null => serde_json::Value::Null,
            Value::Bool(b) => serde_json::Value::Bool(*b),
            Value::Number(n) => {
                if *n == 0.0 {
                    serde_json::json!(0)
                } else if n.fract() == 0.0 && n.abs() < 9_007_199_254_740_991.0 {
                    serde_json::json!(*n as i64)
                } else {
                    serde_json::Number::from_f64(*n)
                        .map(serde_json::Value::Number)
                        .unwrap_or(serde_json::Value::Null)
                }
            }
            Value::Str(s) => serde_json::Value::String(s.clone()),
            Value::DateRange { start, end } => {
                let mut m = serde_json::Map::new();
                m.insert("start".into(), serde_json::Value::String(start.clone()));
                if let Some(e) = end {
                    m.insert("end".into(), serde_json::Value::String(e.clone()));
                }
                serde_json::Value::Object(m)
            }
            Value::PageRef { id, name } => serde_json::json!({
                "__pageRef": true,
                "id": id,
                "name": name,
            }),
            Value::List(items) => serde_json::Value::Array(items.iter().map(Value::to_json).collect()),
        }
    }

    /// JavaScript truthiness matching `engine/formula-engine.ts`
    pub fn truthy(&self) -> bool {
        match self {
            Value::Null => false,
            Value::Bool(b) => *b,
            Value::Number(n) => *n != 0.0 && !n.is_nan(),
            Value::Str(s) => !s.is_empty(),
            Value::DateRange { .. } | Value::PageRef { .. } | Value::List(_) => true,
        }
    }

    /// Exact `empty(x)` matching `x == null || x === 0 || x === false || x === '' || (Array.isArray(x) && !x.length)`
    pub fn is_empty(&self) -> bool {
        match self {
            Value::Null => true,
            Value::Bool(b) => !*b,
            Value::Number(n) => *n == 0.0,
            Value::Str(s) => s.is_empty(),
            Value::List(items) => items.is_empty(),
            Value::DateRange { .. } | Value::PageRef { .. } => false,
        }
    }

    /// Exact `scalar(x)` matching `engine/formula-engine.ts`
    pub fn scalar(&self) -> String {
        match self {
            Value::Null => String::new(),
            Value::Bool(b) => if *b { "true".into() } else { "false".into() },
            Value::Number(n) => format_js_number(*n),
            Value::Str(s) => s.clone(),
            Value::DateRange { start, end } => {
                if let Some(e) = end {
                    if !e.is_empty() {
                        return format!("{start} → {e}");
                    }
                }
                start.clone()
            }
            Value::PageRef { name, .. } => name.clone(),
            Value::List(items) => items.iter().map(Value::scalar).collect::<Vec<_>>().join(", "),
        }
    }

    /// Exact `toNum(x)` matching JS `Number(x)` + `Number.isFinite`
    pub fn to_num(&self) -> FResult<f64> {
        let n = match self {
            Value::Null => 0.0,
            Value::Bool(b) => if *b { 1.0 } else { 0.0 },
            Value::Number(n) => *n,
            Value::Str(s) => parse_js_number_str(s).ok_or_else(|| FormulaError::runtime("需要数字"))?,
            Value::List(items) => {
                if items.is_empty() {
                    0.0
                } else if items.len() == 1 {
                    items[0].to_num()?
                } else {
                    return Err(FormulaError::runtime("需要数字"));
                }
            }
            Value::DateRange { .. } | Value::PageRef { .. } => {
                return Err(FormulaError::runtime("需要数字"));
            }
        };
        if !n.is_finite() {
            return Err(FormulaError::runtime("需要数字"));
        }
        Ok(n)
    }

    pub fn as_list(&self) -> Vec<Value> {
        match self {
            Value::List(items) => items.clone(),
            other => vec![other.clone()],
        }
    }

    pub fn equal_values(&self, other: &Value) -> bool {
        if let (Value::PageRef { id: a, .. }, Value::PageRef { id: b, .. }) = (self, other) {
            return a == b;
        }
        let a = self.compare_key();
        let b = other.compare_key();
        match (a, b) {
            (CompareKey::Null, CompareKey::Null) => true,
            (CompareKey::Bool(x), CompareKey::Bool(y)) => x == y,
            (CompareKey::Num(x), CompareKey::Num(y)) => x == y,
            (CompareKey::Str(x), CompareKey::Str(y)) => x == y,
            (CompareKey::List(x), CompareKey::List(y)) => x == y,
            _ => false,
        }
    }

    /// JS `<`, `<=`, `>`, `>=` semantics on `compareValue(a)` vs `compareValue(b)`
    pub fn js_rel_cmp(&self, other: &Value) -> Option<Ordering> {
        let a = self.compare_key();
        let b = other.compare_key();
        match (&a, &b) {
            (CompareKey::Str(x), CompareKey::Str(y)) => Some(x.cmp(y)),
            _ => {
                let nx = a.to_js_prim_num()?;
                let ny = b.to_js_prim_num()?;
                nx.partial_cmp(&ny)
            }
        }
    }

    fn compare_key(&self) -> CompareKey {
        match self {
            Value::Null => CompareKey::Null,
            Value::Bool(b) => CompareKey::Bool(*b),
            Value::Number(n) => CompareKey::Num(*n),
            Value::Str(s) => CompareKey::Str(s.clone()),
            Value::DateRange { start, .. } => CompareKey::Str(start.clone()),
            Value::PageRef { name, .. } => CompareKey::Str(name.clone()),
            Value::List(items) => CompareKey::List(items.clone()),
        }
    }

    pub fn check_result(self) -> FResult<Self> {
        let mut capacity: i64 = 30000;
        measure_value(&self, &mut capacity)?;
        Ok(self)
    }
}

enum CompareKey {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    List(Vec<Value>),
}

impl CompareKey {
    fn to_js_prim_num(&self) -> Option<f64> {
        match self {
            CompareKey::Null => Some(0.0),
            CompareKey::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
            CompareKey::Num(n) => if n.is_nan() { None } else { Some(*n) },
            CompareKey::Str(s) => parse_js_number_str(s).filter(|x| !x.is_nan()),
            CompareKey::List(items) => {
                if items.is_empty() {
                    Some(0.0)
                } else if items.len() == 1 {
                    items[0].to_num().ok()
                } else {
                    None
                }
            }
        }
    }
}

fn measure_value(v: &Value, capacity: &mut i64) -> FResult<()> {
    match v {
        Value::Number(n) => {
            if !n.is_finite() {
                return Err(FormulaError::runtime("计算结果无效"));
            }
            *capacity -= 1;
        }
        Value::Str(s) => {
            *capacity -= (s.encode_utf16().count() as i64) + 1;
        }
        Value::List(items) => {
            *capacity -= 1;
            if *capacity < 0 {
                return Err(FormulaError::runtime("结果过长"));
            }
            for item in items {
                measure_value(item, capacity)?;
            }
            return Ok(());
        }
        Value::PageRef { name, .. } => {
            *capacity -= 1;
            *capacity -= (name.encode_utf16().count() as i64) + 1;
        }
        Value::DateRange { start, end } => {
            *capacity -= 1;
            *capacity -= (start.encode_utf16().count() as i64) + 1;
            if let Some(e) = end {
                *capacity -= (e.encode_utf16().count() as i64) + 1;
            }
        }
        Value::Null | Value::Bool(_) => {
            *capacity -= 1;
        }
    }
    if *capacity < 0 {
        return Err(FormulaError::runtime("结果过长"));
    }
    Ok(())
}

pub fn parse_js_number_str(s: &str) -> Option<f64> {
    let t = s.trim_matches(|c: char| c.is_whitespace() || c == '\u{FEFF}');
    if t.is_empty() {
        return Some(0.0);
    }
    if let Some(hex) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        if !hex.is_empty() && !hex.starts_with('+') && !hex.starts_with('-') {
            return u128::from_str_radix(hex, 16).ok().map(|v| v as f64);
        }
        return None;
    }
    if let Some(bin) = t.strip_prefix("0b").or_else(|| t.strip_prefix("0B")) {
        if !bin.is_empty() && !bin.starts_with('+') && !bin.starts_with('-') {
            return u128::from_str_radix(bin, 2).ok().map(|v| v as f64);
        }
        return None;
    }
    if let Some(oct) = t.strip_prefix("0o").or_else(|| t.strip_prefix("0O")) {
        if !oct.is_empty() && !oct.starts_with('+') && !oct.starts_with('-') {
            return u128::from_str_radix(oct, 8).ok().map(|v| v as f64);
        }
        return None;
    }
    t.parse::<f64>().ok()
}

pub fn format_js_number(n: f64) -> String {
    if n == 0.0 {
        return "0".into();
    }
    let abs = n.abs();
    if !(1e-6..1e21).contains(&abs) {
        let raw = format!("{n:e}");
        if let Some((mant, exp)) = raw.split_once('e') {
            if exp.starts_with('-') {
                return format!("{mant}e{exp}");
            }
            return format!("{mant}e+{exp}");
        }
        return raw;
    }
    if n.fract() == 0.0 && abs < 1e21 {
        return format!("{}", n as i128);
    }
    format!("{n}")
}

/// JS `Math.round(x)` rounds half toward +Infinity (NOT away from zero like Rust's `f64::round`!)
#[inline]
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

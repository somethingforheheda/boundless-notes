#![forbid(unsafe_code)]

use crate::value::{FResult, FormulaError};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    Number,
    Str,
    Ident,
    Keyword,
    Op,
    Punct,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Token {
    pub kind: TokenKind,
    pub raw: String,
    pub num: Option<f64>,
    pub text: Option<String>,
    pub start: usize, // char offset
    pub end: usize,
}

fn is_keyword(s: &str) -> bool {
    matches!(s, "true" | "false" | "and" | "or" | "not")
}

pub fn op_precedence(op: &str) -> Option<u8> {
    match op {
        "or" | "||" => Some(1),
        "and" | "&&" => Some(2),
        "==" | "!=" | "===" | "!==" | "=" => Some(3),
        ">" | "<" | ">=" | "<=" => Some(4),
        "+" | "-" => Some(5),
        "*" | "/" | "%" => Some(6),
        "^" | "**" => Some(7),
        _ => None,
    }
}

pub fn tokenize(source: &str) -> FResult<Vec<Token>> {
    let trimmed = source.trim();
    let trimmed = trimmed.strip_prefix('=').unwrap_or(trimmed).trim();
    if trimmed.chars().count() > 2000 {
        return Err(FormulaError::syntax(source, 0, source.chars().count(), "公式过长"));
    }

    let chars: Vec<char> = source.chars().collect();
    let len = chars.len();
    let mut pos = 0usize;

    // Skip optional leading whitespace + '='
    while pos < len && chars[pos].is_whitespace() {
        pos += 1;
    }
    if pos < len && chars[pos] == '=' {
        pos += 1;
    }

    let mut tokens = Vec::new();
    while pos < len {
        while pos < len && chars[pos].is_whitespace() {
            pos += 1;
        }
        if pos >= len {
            break;
        }
        let start = pos;
        let ch = chars[pos];

        // Number: \d*\.?\d+(?:[eE][+-]?\d+)?
        if ch.is_ascii_digit() || (ch == '.' && pos + 1 < len && chars[pos + 1].is_ascii_digit()) {
            let mut has_dot = false;
            while pos < len && chars[pos].is_ascii_digit() {
                pos += 1;
            }
            if pos < len && chars[pos] == '.' {
                has_dot = true;
                pos += 1;
                while pos < len && chars[pos].is_ascii_digit() {
                    pos += 1;
                }
            }
            if pos < len && (chars[pos] == 'e' || chars[pos] == 'E') {
                let save = pos;
                pos += 1;
                if pos < len && (chars[pos] == '+' || chars[pos] == '-') {
                    pos += 1;
                }
                let exp_start = pos;
                while pos < len && chars[pos].is_ascii_digit() {
                    pos += 1;
                }
                if pos == exp_start {
                    pos = save;
                }
            }
            let raw: String = chars[start..pos].iter().collect();
            let _ = has_dot;
            let num: f64 = raw.parse().map_err(|_| FormulaError::syntax(source, start, pos, format!("无法识别 {raw}")))?;
            tokens.push(Token {
                kind: TokenKind::Number,
                raw,
                num: Some(num),
                text: None,
                start,
                end: pos,
            });
        } else if ch == '"' || ch == '\'' {
            let quote = ch;
            pos += 1;
            let mut val = String::new();
            let mut closed = false;
            while pos < len {
                let c = chars[pos];
                pos += 1;
                if c == '\\' && pos < len {
                    let next = chars[pos];
                    pos += 1;
                    match next {
                        'n' => val.push('\n'),
                        't' => val.push('\t'),
                        other => val.push(other),
                    }
                } else if c == quote {
                    closed = true;
                    break;
                } else {
                    val.push(c);
                }
            }
            if !closed {
                let preview: String = chars[start..len.min(start + 10)].iter().collect();
                return Err(FormulaError::syntax(source, start, len.min(start + 10), format!("无法识别 {preview}")));
            }
            let raw: String = chars[start..pos].iter().collect();
            tokens.push(Token {
                kind: TokenKind::Str,
                raw,
                num: None,
                text: Some(val),
                start,
                end: pos,
            });
        } else if ch.is_alphabetic() || ch == '_' {
            pos += 1;
            while pos < len && (chars[pos].is_alphanumeric() || chars[pos] == '_') {
                pos += 1;
            }
            let raw: String = chars[start..pos].iter().collect();
            let kind = if is_keyword(&raw) {
                TokenKind::Keyword
            } else {
                TokenKind::Ident
            };
            tokens.push(Token {
                kind,
                raw,
                num: None,
                text: None,
                start,
                end: pos,
            });
        } else {
            // Multi-char operators: >= <= === !== == != && || **
            let sym: Option<&str> = if pos + 2 < len {
                match (chars[pos], chars[pos + 1], chars[pos + 2]) {
                    ('=', '=', '=') => Some("==="),
                    ('!', '=', '=') => Some("!=="),
                    _ => None,
                }
            } else {
                None
            };
            let sym = sym.or_else(|| {
                if pos + 1 < len {
                    match (chars[pos], chars[pos + 1]) {
                        ('>', '=') => Some(">="),
                        ('<', '=') => Some("<="),
                        ('=', '=') => Some("=="),
                        ('!', '=') => Some("!="),
                        ('&', '&') => Some("&&"),
                        ('|', '|') => Some("||"),
                        ('*', '*') => Some("**"),
                        _ => None,
                    }
                } else {
                    None
                }
            });
            let raw = if let Some(s) = sym {
                pos += s.len();
                s.to_string()
            } else if matches!(
                ch,
                '+' | '-' | '*' | '/' | '%' | '^' | '=' | '<' | '>' | '!' | '?' | ':' | '.' | ',' | '(' | ')' | '[' | ']'
            ) {
                pos += 1;
                ch.to_string()
            } else {
                let preview: String = chars[start..len.min(start + 10)].iter().collect();
                return Err(FormulaError::syntax(source, start, len.min(start + 10), format!("无法识别 {preview}")));
            };
            let kind = if op_precedence(&raw).is_some() || matches!(raw.as_str(), "!" | "?" | ":") {
                TokenKind::Op
            } else {
                TokenKind::Punct
            };
            tokens.push(Token {
                kind,
                raw,
                num: None,
                text: None,
                start,
                end: pos,
            });
        }

        if tokens.len() > 440 {
            return Err(FormulaError::syntax(source, start, pos, "公式过长"));
        }
    }

    Ok(tokens)
}

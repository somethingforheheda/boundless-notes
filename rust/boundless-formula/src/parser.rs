#![forbid(unsafe_code)]

use crate::lexer::{op_precedence, tokenize, Token, TokenKind};
use crate::value::{FResult, FormulaError};

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Num(f64, usize, usize),
    Str(String, usize, usize),
    Bool(bool, usize, usize),
    Ident(String, usize, usize),
    Array(Vec<Expr>, usize, usize),
    Unary {
        op: String,
        arg: Box<Expr>,
        start: usize,
        end: usize,
    },
    MemberProp {
        target: Box<Expr>,
        prop_name: String,
        start: usize,
        end: usize,
    },
    Binary {
        op: String,
        left: Box<Expr>,
        right: Box<Expr>,
        start: usize,
        end: usize,
    },
    Ternary {
        cond: Box<Expr>,
        yes: Box<Expr>,
        no: Box<Expr>,
        start: usize,
        end: usize,
    },
    Call {
        name: String,
        args: Vec<Expr>,
        start: usize,
        end: usize,
    },
}

impl Expr {
    pub fn span(&self) -> (usize, usize) {
        match self {
            Expr::Num(_, s, e)
            | Expr::Str(_, s, e)
            | Expr::Bool(_, s, e)
            | Expr::Ident(_, s, e)
            | Expr::Array(_, s, e)
            | Expr::Unary { start: s, end: e, .. }
            | Expr::MemberProp { start: s, end: e, .. }
            | Expr::Binary { start: s, end: e, .. }
            | Expr::Ternary { start: s, end: e, .. }
            | Expr::Call { start: s, end: e, .. } => (*s, *e),
        }
    }
}

pub fn parse(source: &str) -> FResult<Option<Expr>> {
    let tokens = tokenize(source)?;
    if tokens.is_empty() {
        return Ok(None);
    }
    let mut p = Parser {
        source,
        source_len: source.chars().count(),
        tokens,
        i: 0,
    };
    let expr = p.parse_expr(0)?;
    if p.i != p.tokens.len() {
        let extra = &p.tokens[p.i];
        return Err(FormulaError::syntax(source, extra.start, extra.end, "公式末尾多余内容"));
    }
    Ok(Some(expr))
}

struct Parser<'a> {
    source: &'a str,
    source_len: usize,
    tokens: Vec<Token>,
    i: usize,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.i)
    }

    fn eat(&mut self, raw: &str) -> Option<Token> {
        if self.tokens.get(self.i).map(|t| t.raw.as_str()) == Some(raw) {
            let t = self.tokens[self.i].clone();
            self.i += 1;
            Some(t)
        } else {
            None
        }
    }

    fn need(&mut self, raw: &str) -> FResult<Token> {
        if let Some(t) = self.eat(raw) {
            Ok(t)
        } else {
            let at = self.peek().map(|t| t.start).unwrap_or(self.source_len);
            Err(FormulaError::syntax(self.source, at, at + 1, format!("缺少 {raw}")))
        }
    }

    fn parse_args(&mut self, end_tok: &str) -> FResult<(Vec<Expr>, usize)> {
        let mut args = Vec::new();
        if let Some(closed) = self.eat(end_tok) {
            return Ok((args, closed.end));
        }
        loop {
            args.push(self.parse_expr(0)?);
            if self.eat(",").is_none() {
                break;
            }
        }
        let end = self.need(end_tok)?.end;
        Ok((args, end))
    }

    fn parse_expr(&mut self, min_prec: u8) -> FResult<Expr> {
        let t = match self.tokens.get(self.i).cloned() {
            Some(tok) => {
                self.i += 1;
                tok
            }
            None => {
                return Err(FormulaError::syntax(
                    self.source,
                    self.source_len,
                    self.source_len,
                    "表达式不完整",
                ));
            }
        };

        let mut left = if t.kind == TokenKind::Number {
            Expr::Num(t.num.unwrap_or(0.0), t.start, t.end)
        } else if t.kind == TokenKind::Str {
            Expr::Str(t.text.unwrap_or_default(), t.start, t.end)
        } else if t.raw == "(" {
            let inner = self.parse_expr(0)?;
            let _close = self.need(")")?;
            inner
        } else if t.raw == "[" {
            let (items, end) = self.parse_args("]")?;
            Expr::Array(items, t.start, end)
        } else if t.raw == "true" || t.raw == "false" {
            Expr::Bool(t.raw == "true", t.start, t.end)
        } else if matches!(t.raw.as_str(), "!" | "-" | "+")
            || (t.raw == "not" && self.peek().map(|x| x.raw.as_str()) != Some("("))
        {
            let operand = self.parse_expr(8)?;
            let end = operand.span().1;
            Expr::Unary {
                op: t.raw,
                arg: Box::new(operand),
                start: t.start,
                end,
            }
        } else if t.kind == TokenKind::Ident || t.kind == TokenKind::Keyword {
            if self.eat("(").is_some() {
                let (args, end) = self.parse_args(")")?;
                Expr::Call {
                    name: t.raw,
                    args,
                    start: t.start,
                    end,
                }
            } else {
                Expr::Ident(t.raw, t.start, t.end)
            }
        } else {
            return Err(FormulaError::syntax(self.source, t.start, t.end, format!("无法识别 {}", t.raw)));
        };

        // Method chaining & member property access
        while self.eat(".").is_some() {
            let member = match self.tokens.get(self.i).cloned() {
                Some(m) if matches!(m.kind, TokenKind::Ident | TokenKind::Keyword) => {
                    self.i += 1;
                    m
                }
                other => {
                    let at = other.map(|x| x.start).unwrap_or(self.source_len);
                    return Err(FormulaError::syntax(self.source, at, at + 1, "点号后需要函数名或属性名"));
                }
            };
            let start = left.span().0;
            if self.eat("(").is_some() {
                let (mut rest_args, end) = self.parse_args(")")?;
                let mut all_args = Vec::with_capacity(rest_args.len() + 1);
                all_args.push(left);
                all_args.append(&mut rest_args);
                left = Expr::Call {
                    name: member.raw,
                    args: all_args,
                    start,
                    end,
                };
            } else {
                left = Expr::MemberProp {
                    target: Box::new(left),
                    prop_name: member.raw,
                    start,
                    end: member.end,
                };
            }
        }

        // Binary operators
        while let Some(tok) = self.peek().cloned() {
            let Some(prec) = op_precedence(&tok.raw) else {
                break;
            };
            if prec < min_prec {
                break;
            }
            self.i += 1;
            let next_min = prec + if matches!(tok.raw.as_str(), "^" | "**") { 0 } else { 1 };
            let right = self.parse_expr(next_min)?;
            let start = left.span().0;
            let end = right.span().1;
            left = Expr::Binary {
                op: tok.raw,
                left: Box::new(left),
                right: Box::new(right),
                start,
                end,
            };
        }

        // Ternary ?:
        if min_prec == 0 && self.eat("?").is_some() {
            let yes = self.parse_expr(0)?;
            self.need(":")?;
            let no = self.parse_expr(0)?;
            let start = left.span().0;
            let end = no.span().1;
            left = Expr::Ternary {
                cond: Box::new(left),
                yes: Box::new(yes),
                no: Box::new(no),
                start,
                end,
            };
        }

        Ok(left)
    }
}

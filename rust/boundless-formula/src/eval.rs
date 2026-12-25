#![forbid(unsafe_code)]

use crate::builtins::{call_builtin, is_known_builtin, RuntimeContext};
use crate::parser::{parse, Expr};
use crate::value::{FResult, FormulaError, Value};
use std::cmp::Ordering;
use std::collections::HashMap;

pub trait PropResolver {
    fn get_prop(&self, name: &str, record_id: Option<&str>) -> FResult<Value>;
    fn current_id(&self) -> Option<&str> {
        None
    }
}

pub struct MapResolver<'a> {
    pub record_id: Option<&'a str>,
    pub props: &'a HashMap<String, Value>,
    pub related: Option<&'a HashMap<String, HashMap<String, Value>>>,
}

impl<'a> PropResolver for MapResolver<'a> {
    fn get_prop(&self, name: &str, record_id: Option<&str>) -> FResult<Value> {
        if let Some(rid) = record_id {
            if let Some(rel) = self.related {
                if let Some(map) = rel.get(rid) {
                    return map
                        .get(name)
                        .cloned()
                        .ok_or_else(|| FormulaError::runtime(format!("找不到属性 {name}")));
                }
            }
            return Err(FormulaError::runtime(format!("找不到属性 {name}")));
        }
        self.props
            .get(name)
            .cloned()
            .ok_or_else(|| FormulaError::runtime(format!("找不到属性 {name}")))
    }

    fn current_id(&self) -> Option<&str> {
        self.record_id
    }
}

pub struct Budget {
    pub left: i32,
}

impl Budget {
    pub fn new() -> Self {
        Self { left: 30_000 }
    }

    #[inline]
    pub fn tick(&mut self) -> FResult<()> {
        self.left -= 1;
        if self.left < 0 {
            Err(FormulaError::runtime("公式计算量过大"))
        } else {
            Ok(())
        }
    }
}

impl Default for Budget {
    fn default() -> Self {
        Self::new()
    }
}

/// Static validation at compile time matching `compileNode` in `engine/formula-engine.ts`
pub fn validate_ast(expr: &Expr, source: &str) -> FResult<()> {
    match expr {
        Expr::Num(..) | Expr::Str(..) | Expr::Bool(..) | Expr::Ident(..) => Ok(()),
        Expr::Array(items, _, _) => {
            for item in items {
                validate_ast(item, source)?;
            }
            Ok(())
        }
        Expr::Unary { arg, .. } => validate_ast(arg, source),
        Expr::MemberProp { target, .. } => validate_ast(target, source),
        Expr::Binary { left, right, .. } => {
            validate_ast(left, source)?;
            validate_ast(right, source)
        }
        Expr::Ternary { cond, yes, no, .. } => {
            validate_ast(cond, source)?;
            validate_ast(yes, source)?;
            validate_ast(no, source)
        }
        Expr::Call { name, args, start, end } => {
            for a in args {
                validate_ast(a, source)?;
            }
            match name.as_str() {
                "id" => {
                    if args.len() > 1 {
                        return Err(FormulaError::syntax(source, *start, *end, "id 最多接受一个页面"));
                    }
                }
                "prop" => {
                    if args.len() != 1 && args.len() != 2 {
                        return Err(FormulaError::syntax(source, *start, *end, "prop 需要 2 个参数"));
                    }
                }
                "if" => {
                    if args.len() != 3 {
                        return Err(FormulaError::syntax(source, *start, *end, "if 需要 3 个参数"));
                    }
                }
                "ifs" | "and" | "or" => {}
                "let" | "lets" => {
                    if name == "let" && args.len() != 3 {
                        return Err(FormulaError::syntax(source, *start, *end, "let 需要 3 个参数"));
                    }
                    if args.len() < 3 || args.len() % 2 != 1 {
                        return Err(FormulaError::syntax(
                            source,
                            *start,
                            *end,
                            "按变量名、值、最终表达式的顺序填写",
                        ));
                    }
                    for j in (0..args.len() - 1).step_by(2) {
                        if !matches!(args[j], Expr::Ident(..)) {
                            let (s, e) = args[j].span();
                            return Err(FormulaError::syntax(source, s, e, "需要变量名"));
                        }
                    }
                }
                "map" | "filter" | "find" | "findIndex" | "every" | "some" => {
                    if args.len() != 2 {
                        return Err(FormulaError::syntax(
                            source,
                            *start,
                            *end,
                            format!("{name} 需要 2 个参数"),
                        ));
                    }
                }
                other => {
                    if !is_known_builtin(other) {
                        return Err(FormulaError::syntax(
                            source,
                            *start,
                            *end,
                            format!("未知函数 {other}"),
                        ));
                    }
                }
            }
            Ok(())
        }
    }
}

pub fn apply_binary(op: &str, a: Value, b: Value) -> FResult<Value> {
    match op {
        "+" => match (&a, &b) {
            (Value::List(la), Value::List(lb)) => {
                let mut out = Vec::with_capacity(la.len() + lb.len());
                out.extend(la.iter().cloned());
                out.extend(lb.iter().cloned());
                Ok(Value::List(out))
            }
            (Value::Str(_), _) | (_, Value::Str(_)) => Ok(Value::Str(format!("{}{}", a.scalar(), b.scalar()))),
            _ => Ok(Value::Number(a.to_num()? + b.to_num()?)),
        },
        "-" => Ok(Value::Number(a.to_num()? - b.to_num()?)),
        "*" => Ok(Value::Number(a.to_num()? * b.to_num()?)),
        "/" => Ok(Value::Number(a.to_num()? / b.to_num()?)),
        "%" => Ok(Value::Number(a.to_num()? % b.to_num()?)),
        "^" | "**" => Ok(Value::Number(a.to_num()?.powf(b.to_num()?))),
        "=" | "==" | "===" => Ok(Value::Bool(a.equal_values(&b))),
        "!=" | "!==" => Ok(Value::Bool(!a.equal_values(&b))),
        ">" => Ok(Value::Bool(a.js_rel_cmp(&b) == Some(Ordering::Greater))),
        "<" => Ok(Value::Bool(a.js_rel_cmp(&b) == Some(Ordering::Less))),
        ">=" => Ok(Value::Bool(matches!(
            a.js_rel_cmp(&b),
            Some(Ordering::Greater | Ordering::Equal)
        ))),
        "<=" => Ok(Value::Bool(matches!(
            a.js_rel_cmp(&b),
            Some(Ordering::Less | Ordering::Equal)
        ))),
        _ => Err(FormulaError::runtime("运算符无效")),
    }
}

pub fn eval_ast(
    expr: &Expr,
    resolver: &dyn PropResolver,
    scopes: &mut Vec<HashMap<String, Value>>,
    budget: &mut Budget,
    ctx: RuntimeContext,
) -> FResult<Value> {
    match expr {
        Expr::Num(n, _, _) => Value::Number(*n).check_result(),
        Expr::Str(s, _, _) => Value::Str(s.clone()).check_result(),
        Expr::Bool(b, _, _) => Ok(Value::Bool(*b)),
        Expr::Ident(name, _, _) => {
            for scope in scopes.iter().rev() {
                if let Some(v) = scope.get(name) {
                    return Ok(v.clone());
                }
            }
            resolver.get_prop(name, None)?.check_result()
        }
        Expr::Array(items, _, _) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                out.push(eval_ast(item, resolver, scopes, budget, ctx)?);
            }
            Value::List(out).check_result()
        }
        Expr::Unary { op, arg, .. } => {
            let v = eval_ast(arg, resolver, scopes, budget, ctx)?;
            match op.as_str() {
                "-" => Ok(Value::Number(-v.to_num()?)),
                "+" => Ok(Value::Number(v.to_num()?)),
                _ => Ok(Value::Bool(!v.truthy())),
            }
        }
        Expr::MemberProp { target, prop_name, .. } => {
            let tv = eval_ast(target, resolver, scopes, budget, ctx)?;
            match tv {
                Value::PageRef { id, .. } => resolver.get_prop(prop_name, Some(&id))?.check_result(),
                _ => Err(FormulaError::runtime("需要关联页面")),
            }
        }
        Expr::Binary { op, left, right, .. } => {
            if op == "&&" || op == "and" {
                let lv = eval_ast(left, resolver, scopes, budget, ctx)?;
                if !lv.truthy() {
                    return Ok(lv);
                }
                return eval_ast(right, resolver, scopes, budget, ctx);
            }
            if op == "||" || op == "or" {
                let lv = eval_ast(left, resolver, scopes, budget, ctx)?;
                if lv.truthy() {
                    return Ok(lv);
                }
                return eval_ast(right, resolver, scopes, budget, ctx);
            }
            let lv = eval_ast(left, resolver, scopes, budget, ctx)?;
            let rv = eval_ast(right, resolver, scopes, budget, ctx)?;
            apply_binary(op, lv, rv)?.check_result()
        }
        Expr::Ternary { cond, yes, no, .. } => {
            if eval_ast(cond, resolver, scopes, budget, ctx)?.truthy() {
                eval_ast(yes, resolver, scopes, budget, ctx)
            } else {
                eval_ast(no, resolver, scopes, budget, ctx)
            }
        }
        Expr::Call { name, args, .. } => match name.as_str() {
            "id" => {
                if args.is_empty() {
                    Ok(Value::Str(resolver.current_id().unwrap_or("").to_string()))
                } else {
                    match eval_ast(&args[0], resolver, scopes, budget, ctx)? {
                        Value::PageRef { id, .. } => Ok(Value::Str(id)),
                        _ => Ok(Value::Str(String::new())),
                    }
                }
            }
            "prop" => {
                if args.len() == 1 {
                    let key = eval_ast(&args[0], resolver, scopes, budget, ctx)?.scalar();
                    resolver.get_prop(&key, None)?.check_result()
                } else {
                    let page = eval_ast(&args[0], resolver, scopes, budget, ctx)?;
                    let Value::PageRef { id, .. } = page else {
                        return Err(FormulaError::runtime("需要关联页面"));
                    };
                    let key = eval_ast(&args[1], resolver, scopes, budget, ctx)?.scalar();
                    resolver.get_prop(&key, Some(&id))?.check_result()
                }
            }
            "if" => {
                if eval_ast(&args[0], resolver, scopes, budget, ctx)?.truthy() {
                    eval_ast(&args[1], resolver, scopes, budget, ctx)
                } else {
                    eval_ast(&args[2], resolver, scopes, budget, ctx)
                }
            }
            "ifs" => {
                let mut i = 0;
                while i < args.len() {
                    if i == args.len() - 1 {
                        return eval_ast(&args[i], resolver, scopes, budget, ctx);
                    }
                    if eval_ast(&args[i], resolver, scopes, budget, ctx)?.truthy() {
                        return eval_ast(&args[i + 1], resolver, scopes, budget, ctx);
                    }
                    i += 2;
                }
                Ok(Value::Str(String::new()))
            }
            "and" => {
                for a in args {
                    if !eval_ast(a, resolver, scopes, budget, ctx)?.truthy() {
                        return Ok(Value::Bool(false));
                    }
                }
                Ok(Value::Bool(true))
            }
            "or" => {
                for a in args {
                    if eval_ast(a, resolver, scopes, budget, ctx)?.truthy() {
                        return Ok(Value::Bool(true));
                    }
                }
                Ok(Value::Bool(false))
            }
            "let" | "lets" => {
                scopes.push(HashMap::new());
                let res = (|| {
                    for j in (0..args.len() - 1).step_by(2) {
                        let Expr::Ident(var_name, _, _) = &args[j] else {
                            return Err(FormulaError::runtime("需要变量名"));
                        };
                        let val = eval_ast(&args[j + 1], resolver, scopes, budget, ctx)?;
                        scopes.last_mut().unwrap().insert(var_name.clone(), val);
                    }
                    eval_ast(&args[args.len() - 1], resolver, scopes, budget, ctx)
                })();
                scopes.pop();
                res
            }
            "map" | "filter" | "find" | "findIndex" | "every" | "some" => {
                let list_val = eval_ast(&args[0], resolver, scopes, budget, ctx)?;
                let Value::List(values) = list_val else {
                    return Err(FormulaError::runtime(format!("{name} 需要列表")));
                };
                let mut size_acc: usize = 0;
                let mut run_iter = |cur: Value, idx: usize| -> FResult<Value> {
                    budget.tick()?;
                    let mut m = HashMap::with_capacity(2);
                    m.insert("current".into(), cur);
                    m.insert("index".into(), Value::Number(idx as f64));
                    scopes.push(m);
                    let r = eval_ast(&args[1], resolver, scopes, budget, ctx);
                    scopes.pop();
                    let v = r?;
                    if name == "map" {
                        size_acc += match &v {
                            Value::Str(s) => s.encode_utf16().count() + 1,
                            Value::List(l) => l.len() + 1,
                            _ => 1,
                        };
                        if size_acc > 30_000 {
                            return Err(FormulaError::runtime("结果过长"));
                        }
                    }
                    Ok(v)
                };
                let out = match name.as_str() {
                    "map" => {
                        let mut res = Vec::with_capacity(values.len());
                        for (idx, item) in values.into_iter().enumerate() {
                            res.push(run_iter(item, idx)?);
                        }
                        Value::List(res)
                    }
                    "filter" => {
                        let mut res = Vec::new();
                        for (idx, item) in values.into_iter().enumerate() {
                            if run_iter(item.clone(), idx)?.truthy() {
                                res.push(item);
                            }
                        }
                        Value::List(res)
                    }
                    "find" => {
                        let mut found = Value::Null;
                        for (idx, item) in values.into_iter().enumerate() {
                            if run_iter(item.clone(), idx)?.truthy() {
                                found = item;
                                break;
                            }
                        }
                        found
                    }
                    "findIndex" => {
                        let mut found: f64 = -1.0;
                        for (idx, item) in values.into_iter().enumerate() {
                            if run_iter(item, idx)?.truthy() {
                                found = idx as f64;
                                break;
                            }
                        }
                        Value::Number(found)
                    }
                    "every" => {
                        let mut ok = true;
                        for (idx, item) in values.into_iter().enumerate() {
                            if !run_iter(item, idx)?.truthy() {
                                ok = false;
                                break;
                            }
                        }
                        Value::Bool(ok)
                    }
                    _ => {
                        let mut ok = false;
                        for (idx, item) in values.into_iter().enumerate() {
                            if run_iter(item, idx)?.truthy() {
                                ok = true;
                                break;
                            }
                        }
                        Value::Bool(ok)
                    }
                };
                out.check_result()
            }
            other => {
                budget.tick()?;
                let mut evaled = Vec::with_capacity(args.len());
                for a in args {
                    evaled.push(eval_ast(a, resolver, scopes, budget, ctx)?);
                }
                call_builtin(other, &evaled, ctx)?.check_result()
            }
        },
    }
}

pub fn eval_source(source: &str, resolver: &dyn PropResolver, ctx: RuntimeContext) -> FResult<Value> {
    let Some(ast) = parse(source)? else {
        return Ok(Value::Str(String::new()));
    };
    validate_ast(&ast, source)?;
    let mut scopes = Vec::new();
    let mut budget = Budget::new();
    eval_ast(&ast, resolver, &mut scopes, &mut budget, ctx)
}

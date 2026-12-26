#![forbid(unsafe_code)]

//! Batch differential evaluation CLI for cross-checking `boundless-formula` (Rust AST + Bytecode VM)
//! against TypeScript `engine/formula-engine.ts`.

use boundless_formula::builtins::RuntimeContext;
use boundless_formula::bytecode::BytecodeProgram;
use boundless_formula::eval::{eval_source, validate_ast, Budget, MapResolver};
use boundless_formula::parser::parse;
use boundless_formula::value::Value as FValue;
use serde::Deserialize;
use serde_json::{json, Value as JsonValue};
use std::collections::HashMap;
use std::io::Read;

#[derive(Deserialize)]
struct CaseInput {
    id: String,
    source: String,
    #[serde(default)]
    props: HashMap<String, JsonValue>,
    #[serde(default)]
    related: HashMap<String, HashMap<String, JsonValue>>,
    #[serde(default)]
    record_id: Option<String>,
    #[serde(default)]
    now_ms: i64,
    #[serde(default)]
    tz_offset_min: i32,
}

fn to_fvalue(v: &JsonValue) -> FValue {
    if let Some(obj) = v.as_object() {
        if obj.get("__pageRef").and_then(JsonValue::as_bool) == Some(true) {
            return FValue::PageRef {
                id: obj
                    .get("id")
                    .and_then(JsonValue::as_str)
                    .unwrap_or("")
                    .to_string(),
                name: obj
                    .get("name")
                    .and_then(JsonValue::as_str)
                    .unwrap_or("")
                    .to_string(),
            };
        }
    }
    if let Some(arr) = v.as_array() {
        return FValue::List(arr.iter().map(to_fvalue).collect());
    }
    FValue::from_json(v)
}

fn main() {
    let mut raw = String::new();
    std::io::stdin().read_to_string(&mut raw).expect("read stdin");
    let cases: Vec<CaseInput> = serde_json::from_str(&raw).expect("parse cases json");
    let mut results = Vec::with_capacity(cases.len());

    for c in cases {
        let props: HashMap<String, FValue> =
            c.props.iter().map(|(k, v)| (k.clone(), to_fvalue(v))).collect();
        let related: HashMap<String, HashMap<String, FValue>> = c
            .related
            .iter()
            .map(|(rid, m)| {
                (
                    rid.clone(),
                    m.iter().map(|(k, v)| (k.clone(), to_fvalue(v))).collect(),
                )
            })
            .collect();
        let ctx = RuntimeContext::fixed_for_test(
            if c.now_ms != 0 {
                c.now_ms
            } else {
                RuntimeContext::fixed_test_default().now_ms
            },
            c.tz_offset_min,
        );
        let resolver = MapResolver {
            record_id: c.record_id.as_deref(),
            props: &props,
            related: if related.is_empty() {
                None
            } else {
                Some(&related)
            },
        };

        let (ast_ok, ast_val, ast_err) = match eval_source(&c.source, &resolver, ctx) {
            Ok(v) => (true, v.to_json(), None),
            Err(e) => (false, JsonValue::Null, Some(e.message)),
        };

        let (bc_supported, bc_ok, bc_val, bc_err) = match parse(&c.source) {
            Ok(Some(ast)) => {
                if validate_ast(&ast, &c.source).is_ok() {
                    if let Some(bc) = BytecodeProgram::compile(&ast) {
                        let mut budget = Budget::new();
                        match bc.execute(
                            |idx| {
                                let name = &bc.prop_names[idx];
                                props.get(name).cloned().ok_or_else(|| {
                                    boundless_formula::value::FormulaError::runtime(format!(
                                        "找不到属性 {name}"
                                    ))
                                })
                            },
                            &mut budget,
                            ctx,
                        ) {
                            Ok(v) => (true, true, v.to_json(), None),
                            Err(e) => (true, false, JsonValue::Null, Some(e.message)),
                        }
                    } else {
                        (false, ast_ok, ast_val.clone(), ast_err.clone())
                    }
                } else {
                    (false, ast_ok, ast_val.clone(), ast_err.clone())
                }
            }
            _ => (false, ast_ok, ast_val.clone(), ast_err.clone()),
        };

        results.push(json!({
            "id": c.id,
            "ast_ok": ast_ok,
            "ast_val": ast_val,
            "ast_err": ast_err,
            "bc_supported": bc_supported,
            "bc_ok": bc_ok,
            "bc_val": bc_val,
            "bc_err": bc_err,
        }));
    }

    println!("{}", serde_json::to_string(&results).unwrap());
}

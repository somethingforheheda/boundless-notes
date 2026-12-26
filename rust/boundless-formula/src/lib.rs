#![forbid(unsafe_code)]

//! Safe Rust Formula 2.0 parser, bytecode stack VM, and columnar DAG engine
//! matching `engine/formula-engine.ts` semantics for server-side evaluation.

pub mod builtins;
pub mod bytecode;
pub mod date;
pub mod eval;
pub mod graph;
pub mod lexer;
pub mod parser;
pub mod value;

#[cfg(test)]
mod tests {
    use crate::builtins::RuntimeContext;
    use crate::bytecode::BytecodeProgram;
    use crate::eval::{eval_source, validate_ast, Budget, MapResolver};
    use crate::graph::{ColumnDef, FormulaTable};
    use crate::parser::parse;
    use crate::value::Value;
    use std::collections::HashMap;

    #[test]
    fn bytecode_matches_ast_across_core_expressions() {
        let mut props = HashMap::new();
        props.insert("工时".into(), Value::Number(12.0));
        props.insert("单价".into(), Value::Number(85.5));
        props.insert("折扣".into(), Value::Number(0.85));
        props.insert("完成".into(), Value::Bool(true));
        props.insert("状态".into(), Value::Str("进行中".into()));
        props.insert("截止日期".into(), Value::Str("2026-01-31".into()));

        let exprs = [
            "round(prop(\"工时\") * prop(\"单价\") * prop(\"折扣\"), 2)",
            "round(-1.5) + round(2.5)",
            "2 ^ 3 ^ 2",
            "if(prop(\"工时\") > 10, prop(\"单价\") * 2, 1 / 0)",
            "ifs(prop(\"工时\") > 20, \"高\", prop(\"工时\") > 10, \"中\", \"低\")",
            "false && (1 / 0)",
            "true || (1 / 0)",
            "lets(a, prop(\"工时\") * 2, b, a + prop(\"单价\"), round(b / 3, 2))",
            "let(x, 10, let(x, x + 5, x * 2))",
            "dateAdd(prop(\"截止日期\"), 1, \"months\")",
            "dateAdd(\"2024-02-29\", 1, \"years\")",
            "dateBetween(\"2026-03-01\", \"2026-02-01\", \"days\")",
            "dateBetween(\"2026-02-28\", \"2026-01-31\", \"months\")",
            "formatDate(\"2026-01-31\", \"YYYY年MM月DD日 [W]W\")",
            "length(\"无界笔记🚀\")",
            "empty(0) && !empty(prop(\"状态\"))",
        ];
        let ctx = RuntimeContext::fixed_test_default();
        let resolver = MapResolver {
            record_id: Some("r_1"),
            props: &props,
            related: None,
        };
        for src in exprs {
            let ast_val = eval_source(src, &resolver, ctx).unwrap();
            let ast = parse(src).unwrap().unwrap();
            validate_ast(&ast, src).unwrap();
            let bc = BytecodeProgram::compile(&ast).expect(src);
            let mut budget = Budget::new();
            let bc_val = bc
                .execute(
                    |i| Ok(props.get(&bc.prop_names[i]).cloned().unwrap_or(Value::Null)),
                    &mut budget,
                    ctx,
                )
                .unwrap();
            assert_eq!(ast_val, bc_val, "mismatch for {src}");
        }
    }

    #[test]
    fn iterators_and_cross_table_page_refs() {
        let mut props = HashMap::new();
        props.insert(
            "数字".into(),
            Value::List(vec![Value::Number(10.0), Value::Number(20.0), Value::Number(30.0)]),
        );
        props.insert(
            "项目".into(),
            Value::List(vec![
                Value::PageRef { id: "p1".into(), name: "引擎".into() },
                Value::PageRef { id: "p2".into(), name: "界面".into() },
            ]),
        );
        let mut related = HashMap::new();
        let mut p1 = HashMap::new();
        p1.insert("权重".into(), Value::Number(60.0));
        let mut p2 = HashMap::new();
        p2.insert("权重".into(), Value::Number(40.0));
        related.insert("p1".into(), p1);
        related.insert("p2".into(), p2);

        let resolver = MapResolver {
            record_id: Some("r_9"),
            props: &props,
            related: Some(&related),
        };
        let ctx = RuntimeContext::fixed_test_default();
        assert_eq!(
            eval_source("sum(prop(\"数字\").map(current * 2 + index))", &resolver, ctx).unwrap(),
            Value::Number(123.0)
        );
        assert_eq!(
            eval_source("sum(prop(\"项目\").map(current.prop(\"权重\")))", &resolver, ctx).unwrap(),
            Value::Number(100.0)
        );
        assert_eq!(
            eval_source("id() + \":\" + first(prop(\"项目\")).id()", &resolver, ctx).unwrap(),
            Value::Str("r_9:p1".into())
        );
    }

    #[test]
    fn dag_cycle_detection_and_incremental_invalidation() {
        let defs = vec![
            ColumnDef { id: "c_qty".into(), name: "工时".into(), is_number: true, formula: None },
            ColumnDef { id: "c_rate".into(), name: "单价".into(), is_number: true, formula: None },
            ColumnDef { id: "c_total".into(), name: "总额".into(), is_number: false, formula: Some("prop(\"工时\") * prop(\"单价\")".into()) },
            ColumnDef { id: "c_tax".into(), name: "含税".into(), is_number: false, formula: Some("round(prop(\"总额\") * 1.13, 2)".into()) },
            ColumnDef { id: "c_cyc_a".into(), name: "环A".into(), is_number: false, formula: Some("prop(\"环B\") + 1".into()) },
            ColumnDef { id: "c_cyc_b".into(), name: "环B".into(), is_number: false, formula: Some("prop(\"环A\") + 1".into()) },
        ];
        let mut table = FormulaTable::new(defs, 4, RuntimeContext::fixed_test_default());
        table.set_cell(0, 0, Value::Number(10.0));
        table.set_cell(0, 1, Value::Number(50.0));
        assert_eq!(table.eval_cell(0, 3).unwrap(), Value::Number(565.0));

        let affected = table.set_cell(0, 0, Value::Number(20.0));
        assert!(affected.contains(&2) && affected.contains(&3));
        assert_eq!(table.eval_cell(0, 3).unwrap(), Value::Number(1130.0));

        let err = table.eval_cell(0, 4).unwrap_err();
        assert!(err.message.contains("循环引用"), "unexpected: {}", err.message);
    }

    #[test]
    fn unified_edge_case_semantics_match_ts() {
        let props = HashMap::new();
        let resolver = MapResolver {
            record_id: None,
            props: &props,
            related: None,
        };
        let ctx = RuntimeContext::fixed_test_default();
        assert_eq!(eval_source(r#"length(split("🐱",""))"#, &resolver, ctx).unwrap(), Value::Number(1.0));
        assert_eq!(eval_source(r#"replaceAll("🐱","","x")"#, &resolver, ctx).unwrap(), Value::Str("x🐱x".into()));
        assert_eq!(eval_source(r#"replaceAll("","","x")"#, &resolver, ctx).unwrap(), Value::Str("x".into()));
        assert_eq!(eval_source("trim(\"\u{FEFF}abc\")", &resolver, ctx).unwrap(), Value::Str("abc".into()));
        assert_eq!(eval_source("trim(\"\u{0085}abc\")", &resolver, ctx).unwrap(), Value::Str("\u{0085}abc".into()));
        assert_eq!(eval_source("format(0.0000001)", &resolver, ctx).unwrap(), Value::Str("1e-7".into()));
        assert_eq!(eval_source("format(1e21)", &resolver, ctx).unwrap(), Value::Str("1e+21".into()));
        assert_eq!(eval_source("format(1000000000000000100)", &resolver, ctx).unwrap(), Value::Str("1000000000000000100".into()));
        assert_eq!(eval_source("format(12345678901234567000)", &resolver, ctx).unwrap(), Value::Str("12345678901234567000".into()));
        assert_eq!(eval_source(r#"toNumber("0x10")"#, &resolver, ctx).unwrap(), Value::Number(16.0));
        assert_eq!(eval_source(r#"toNumber("0x100000000000000000000000000000000")"#, &resolver, ctx).unwrap(), Value::Number(3.402823669209385e38));
        assert_eq!(eval_source(r#"toNumber("0b101")"#, &resolver, ctx).unwrap(), Value::Number(5.0));
        assert_eq!(eval_source(r#"toNumber("0o17")"#, &resolver, ctx).unwrap(), Value::Number(15.0));
        assert!(eval_source(r#"toNumber("1,234")"#, &resolver, ctx).is_err());
        assert!(eval_source(r#"parseDate("2026-02-30")"#, &resolver, ctx).is_err());
        assert!(eval_source(r#"parseDate("2026-2-30")"#, &resolver, ctx).is_err());
        assert!(eval_source(r#"parseDate("2026/02/30")"#, &resolver, ctx).is_err());
        assert!(eval_source(r#"parseDate("2026-02-30T00:00:00Z")"#, &resolver, ctx).is_err());
        assert!(eval_source(r#"parseDate("2025-02-29")"#, &resolver, ctx).is_err());
        assert_eq!(eval_source(r#"parseDate("2024-02-29")"#, &resolver, ctx).unwrap(), Value::Str("2024-02-29".into()));
        assert_eq!(eval_source(r#"parseDate("2026-2-5")"#, &resolver, ctx).unwrap(), Value::Str("2026-02-05".into()));
        assert_eq!(eval_source(r#"parseDate("2026/02/28")"#, &resolver, ctx).unwrap(), Value::Str("2026-02-28".into()));
        assert!(eval_source(r#"parseDate("2026-12-30T13:15.5Z")"#, &resolver, ctx).is_err());
        assert_eq!(
            eval_source(r#"parseDate("0099-12-31T12:00:00Z")"#, &resolver, ctx).unwrap(),
            Value::Str("0099-12-31T12:00:00.000Z".into())
        );
        assert_eq!(
            eval_source(r#"parseDate("0099-12-31")"#, &resolver, ctx).unwrap(),
            Value::Str("0099-12-31".into())
        );
    }

    #[test]
    fn live_clock_and_injected_timezone_rollover() {
        let props = HashMap::new();
        let resolver = MapResolver {
            record_id: None,
            props: &props,
            related: None,
        };
        // Default context uses real system wall clock (NOT the old hardcoded 2025-12-25 test clock).
        let live_ctx = RuntimeContext::default();
        assert!(live_ctx.now_ms > 1_767_225_600_000, "expected live clock >= 2026-01-01, got {}", live_ctx.now_ms);
        let live_now = eval_source("now()", &resolver, live_ctx).unwrap().scalar();
        assert!(!live_now.starts_with("2025-12-25"), "live now() must not be hardcoded: {live_now}");

        // Deterministic injected clock across UTC midnight: 2026-03-10T23:30:00Z
        // UTC (0) -> 2026-03-10; Asia/Shanghai (+480) -> 2026-03-11.
        let instant_ms = 1_773_185_400_000_i64;
        let utc_ctx = RuntimeContext::fixed_for_test(instant_ms, 0);
        let sh_ctx = RuntimeContext::fixed_for_test(instant_ms, 480);
        assert_eq!(eval_source("today()", &resolver, utc_ctx).unwrap(), Value::Str("2026-03-10".into()));
        assert_eq!(eval_source("today()", &resolver, sh_ctx).unwrap(), Value::Str("2026-03-11".into()));
        assert_eq!(
            eval_source(r#"dateBetween(today(), "2026-03-10", "days")"#, &resolver, utc_ctx).unwrap(),
            Value::Number(0.0)
        );
        assert_eq!(
            eval_source(r#"dateBetween(today(), "2026-03-10", "days")"#, &resolver, sh_ctx).unwrap(),
            Value::Number(1.0)
        );
    }
}

#![forbid(unsafe_code)]

use crate::builtins::RuntimeContext;
use crate::bytecode::BytecodeProgram;
use crate::eval::{eval_ast, validate_ast, Budget, PropResolver};
use crate::parser::{parse, Expr};
use crate::value::{FResult, FormulaError, Value};
use std::collections::{HashMap, HashSet};

/// Extract static column property names referenced by an AST expression.
pub fn extract_dependencies(expr: &Expr) -> Vec<String> {
    let mut deps = Vec::new();
    let mut seen = HashSet::new();
    let mut scopes: Vec<HashSet<String>> = Vec::new();
    collect_deps(expr, &mut scopes, &mut seen, &mut deps);
    deps
}

fn is_bound(scopes: &[HashSet<String>], name: &str) -> bool {
    scopes.iter().rev().any(|s| s.contains(name))
}

fn collect_deps(
    expr: &Expr,
    scopes: &mut Vec<HashSet<String>>,
    seen: &mut HashSet<String>,
    out: &mut Vec<String>,
) {
    match expr {
        Expr::Num(..) | Expr::Str(..) | Expr::Bool(..) => {}
        Expr::Ident(name, _, _) => {
            if !is_bound(scopes, name) && seen.insert(name.clone()) {
                out.push(name.clone());
            }
        }
        Expr::Array(items, _, _) => {
            for item in items {
                collect_deps(item, scopes, seen, out);
            }
        }
        Expr::Unary { arg, .. } => collect_deps(arg, scopes, seen, out),
        Expr::MemberProp { target, .. } => collect_deps(target, scopes, seen, out),
        Expr::Binary { left, right, .. } => {
            collect_deps(left, scopes, seen, out);
            collect_deps(right, scopes, seen, out);
        }
        Expr::Ternary { cond, yes, no, .. } => {
            collect_deps(cond, scopes, seen, out);
            collect_deps(yes, scopes, seen, out);
            collect_deps(no, scopes, seen, out);
        }
        Expr::Call { name, args, .. } => match name.as_str() {
            "prop" if args.len() == 1 => {
                if let Expr::Str(prop_name, _, _) = &args[0] {
                    if seen.insert(prop_name.clone()) {
                        out.push(prop_name.clone());
                    }
                } else {
                    collect_deps(&args[0], scopes, seen, out);
                }
            }
            "let" | "lets" => {
                scopes.push(HashSet::new());
                for j in (0..args.len().saturating_sub(1)).step_by(2) {
                    if j + 1 < args.len() {
                        collect_deps(&args[j + 1], scopes, seen, out);
                    }
                    if let Expr::Ident(v, _, _) = &args[j] {
                        scopes.last_mut().unwrap().insert(v.clone());
                    }
                }
                if let Some(body) = args.last() {
                    collect_deps(body, scopes, seen, out);
                }
                scopes.pop();
            }
            "map" | "filter" | "find" | "findIndex" | "every" | "some" => {
                if let Some(first) = args.first() {
                    collect_deps(first, scopes, seen, out);
                }
                if let Some(second) = args.get(1) {
                    let mut s = HashSet::new();
                    s.insert("current".into());
                    s.insert("index".into());
                    scopes.push(s);
                    collect_deps(second, scopes, seen, out);
                    scopes.pop();
                }
            }
            _ => {
                for a in args {
                    collect_deps(a, scopes, seen, out);
                }
            }
        },
    }
}

#[derive(Debug, Clone)]
pub struct ColumnDef {
    pub id: String,
    pub name: String,
    pub is_number: bool,
    pub formula: Option<String>,
}

pub struct CompiledColumn {
    pub def: ColumnDef,
    pub ast: Option<Expr>,
    pub bytecode: Option<BytecodeProgram>,
    pub parse_err: Option<FormulaError>,
    pub dep_col_indices: Vec<Option<usize>>,
    pub direct_deps: Vec<usize>,
    pub dependents: Vec<usize>,
    pub cycle_error: Option<String>,
}

/// Columnar DAG engine supporting topological evaluation, cycle detection, and incremental invalidation.
pub struct FormulaTable {
    pub columns: Vec<CompiledColumn>,
    pub name_to_idx: HashMap<String, usize>,
    pub id_to_idx: HashMap<String, usize>,
    /// Row-major or columnar raw data: data[col_idx][row_idx]
    pub data: Vec<Vec<Value>>,
    /// Columnar cache for formula columns: cache[col_idx][row_idx]
    pub cache: Vec<Vec<Option<FResult<Value>>>>,
    pub row_count: usize,
    pub ctx: RuntimeContext,
    vm_stack: Vec<Value>,
    vm_locals: Vec<Value>,
}

impl FormulaTable {
    pub fn new(defs: Vec<ColumnDef>, row_count: usize, ctx: RuntimeContext) -> Self {
        let mut name_to_idx = HashMap::with_capacity(defs.len());
        let mut id_to_idx = HashMap::with_capacity(defs.len());
        for (i, d) in defs.iter().enumerate() {
            name_to_idx.insert(d.name.clone(), i);
            id_to_idx.insert(d.id.clone(), i);
        }

        let mut columns = Vec::with_capacity(defs.len());
        for d in defs {
            let mut ast = None;
            let mut bytecode = None;
            let mut parse_err = None;
            let mut dep_col_indices = Vec::new();
            let mut direct_deps = Vec::new();

            if let Some(src) = &d.formula {
                match parse(src) {
                    Ok(Some(expr)) => {
                        if let Err(e) = validate_ast(&expr, src) {
                            parse_err = Some(e);
                        } else {
                            let dep_names = extract_dependencies(&expr);
                            for dn in &dep_names {
                                if let Some(&idx) = name_to_idx.get(dn) {
                                    if !direct_deps.contains(&idx) {
                                        direct_deps.push(idx);
                                    }
                                }
                            }
                            if let Some(bc) = BytecodeProgram::compile(&expr) {
                                dep_col_indices = bc
                                    .prop_names
                                    .iter()
                                    .map(|pn| name_to_idx.get(pn).copied())
                                    .collect();
                                bytecode = Some(bc);
                            }
                            ast = Some(expr);
                        }
                    }
                    Ok(None) => {}
                    Err(e) => parse_err = Some(e),
                }
            }

            columns.push(CompiledColumn {
                def: d,
                ast,
                bytecode,
                parse_err,
                dep_col_indices,
                direct_deps,
                dependents: Vec::new(),
                cycle_error: None,
            });
        }

        // Build reverse adjacency (dependents)
        for i in 0..columns.len() {
            let deps = columns[i].direct_deps.clone();
            for dep in deps {
                columns[dep].dependents.push(i);
            }
        }

        // Detect cycles with readable path
        let n = columns.len();
        for start in 0..n {
            if columns[start].def.formula.is_none() {
                continue;
            }
            let mut path = vec![start];
            let mut visiting = HashSet::new();
            visiting.insert(start);
            if let Some(cycle) = find_cycle(&columns, start, &mut visiting, &mut path) {
                let names: Vec<&str> = cycle.iter().map(|&idx| columns[idx].def.name.as_str()).collect();
                columns[start].cycle_error = Some(format!("检测到循环引用: {}", names.join(" → ")));
            }
        }

        let data = vec![vec![Value::Null; row_count]; n];
        let cache = vec![vec![None; row_count]; n];
        Self {
            columns,
            name_to_idx,
            id_to_idx,
            data,
            cache,
            row_count,
            ctx,
            vm_stack: Vec::with_capacity(16),
            vm_locals: Vec::with_capacity(8),
        }
    }

    pub fn set_cell(&mut self, row: usize, col: usize, val: Value) -> Vec<usize> {
        if col < self.columns.len() && row < self.row_count {
            self.data[col][row] = val;
            return self.invalidate_cell(row, col);
        }
        Vec::new()
    }

    /// Incrementally invalidate only downstream dependent formula columns for `row`.
    pub fn invalidate_cell(&mut self, row: usize, col: usize) -> Vec<usize> {
        let mut affected = Vec::new();
        let mut queue = std::collections::VecDeque::new();
        let mut seen = HashSet::new();
        for &dep in &self.columns[col].dependents {
            if seen.insert(dep) {
                queue.push_back(dep);
            }
        }
        while let Some(c) = queue.pop_front() {
            if row < self.cache[c].len() {
                self.cache[c][row] = None;
            }
            affected.push(c);
            for &next in &self.columns[c].dependents {
                if seen.insert(next) {
                    queue.push_back(next);
                }
            }
        }
        affected
    }

    pub fn eval_cell(&mut self, row: usize, col: usize) -> FResult<Value> {
        if col >= self.columns.len() || row >= self.row_count {
            return Ok(Value::Null);
        }
        if self.columns[col].def.formula.is_none() {
            let v = &self.data[col][row];
            if self.columns[col].def.is_number && v.is_empty() {
                return Ok(Value::Number(0.0));
            }
            return Ok(v.clone());
        }
        if let Some(ref cycle) = self.columns[col].cycle_error {
            return Err(FormulaError::runtime(cycle.clone()));
        }
        if let Some(ref hit) = self.cache[col][row] {
            return hit.clone();
        }
        let mut stack = HashSet::new();
        let res = self.eval_cell_inner(row, col, &mut stack);
        self.cache[col][row] = Some(res.clone());
        res
    }

    fn eval_cell_inner(
        &mut self,
        row: usize,
        col: usize,
        stack: &mut HashSet<usize>,
    ) -> FResult<Value> {
        if self.columns[col].def.formula.is_none() {
            let v = &self.data[col][row];
            if self.columns[col].def.is_number && v.is_empty() {
                return Ok(Value::Number(0.0));
            }
            return Ok(v.clone());
        }
        if let Some(ref cycle) = self.columns[col].cycle_error {
            return Err(FormulaError::runtime(cycle.clone()));
        }
        if let Some(ref hit) = self.cache[col][row] {
            return hit.clone();
        }
        if !stack.insert(col) || stack.len() > 16 {
            return Err(FormulaError::runtime("检测到循环引用"));
        }
        if let Some(ref pe) = self.columns[col].parse_err {
            stack.remove(&col);
            return Err(pe.clone());
        }

        // Pre-resolve dependent formula columns so bytecode execution borrows cleanly
        let deps = self.columns[col].direct_deps.clone();
        for d in deps {
            if self.columns[d].def.formula.is_some() && self.cache[d][row].is_none() {
                let dv = self.eval_cell_inner(row, d, stack);
                self.cache[d][row] = Some(dv);
            }
        }

        let ctx = self.ctx;
        let mut budget = Budget::new();
        let res = if let Some(ref bc) = self.columns[col].bytecode {
            let dep_cols = &self.columns[col].dep_col_indices;
            let prop_names = &bc.prop_names;
            let cols_ref = &self.columns;
            let data_ref = &self.data;
            let cache_ref = &self.cache;
            bc.execute_with_buf(
                |idx| {
                    let Some(target_col) = dep_cols[idx] else {
                        return Err(FormulaError::runtime(format!("找不到属性 {}", prop_names[idx])));
                    };
                    read_resolved_cell(cols_ref, data_ref, cache_ref, row, target_col)
                },
                &mut budget,
                ctx,
                &mut self.vm_stack,
                &mut self.vm_locals,
            )
        } else if let Some(ref ast) = self.columns[col].ast {
            let resolver = TableRowResolver {
                columns: &self.columns,
                name_to_idx: &self.name_to_idx,
                data: &self.data,
                cache: &self.cache,
                row,
            };
            let mut scopes = Vec::new();
            eval_ast(ast, &resolver, &mut scopes, &mut budget, ctx)
        } else {
            Ok(Value::Str(String::new()))
        };
        stack.remove(&col);
        res
    }

    pub fn eval_column_range(&mut self, col: usize, start: usize, end: usize) -> Vec<FResult<Value>> {
        let stop = end.min(self.row_count);
        let mut out = Vec::with_capacity(stop.saturating_sub(start));
        for r in start..stop {
            out.push(self.eval_cell(r, col));
        }
        out
    }
}

fn read_resolved_cell(
    columns: &[CompiledColumn],
    data: &[Vec<Value>],
    cache: &[Vec<Option<FResult<Value>>>],
    row: usize,
    col: usize,
) -> FResult<Value> {
    if columns[col].def.formula.is_some() {
        if let Some(ref cached) = cache[col][row] {
            return cached.clone();
        }
        return Err(FormulaError::runtime("检测到循环引用"));
    }
    let v = &data[col][row];
    if columns[col].def.is_number && v.is_empty() {
        Ok(Value::Number(0.0))
    } else {
        Ok(v.clone())
    }
}

struct TableRowResolver<'a> {
    columns: &'a [CompiledColumn],
    name_to_idx: &'a HashMap<String, usize>,
    data: &'a [Vec<Value>],
    cache: &'a [Vec<Option<FResult<Value>>>],
    row: usize,
}

impl<'a> PropResolver for TableRowResolver<'a> {
    fn get_prop(&self, name: &str, _record_id: Option<&str>) -> FResult<Value> {
        let Some(&col) = self.name_to_idx.get(name) else {
            return Err(FormulaError::runtime(format!("找不到属性 {name}")));
        };
        read_resolved_cell(self.columns, self.data, self.cache, self.row, col)
    }
}

fn find_cycle(
    columns: &[CompiledColumn],
    node: usize,
    visiting: &mut HashSet<usize>,
    path: &mut Vec<usize>,
) -> Option<Vec<usize>> {
    for &dep in &columns[node].direct_deps {
        if let Some(pos) = path.iter().position(|&x| x == dep) {
            let mut cycle = path[pos..].to_vec();
            cycle.push(dep);
            return Some(cycle);
        }
        if visiting.insert(dep) {
            path.push(dep);
            if let Some(c) = find_cycle(columns, dep, visiting, path) {
                return Some(c);
            }
            path.pop();
            visiting.remove(&dep);
        }
    }
    None
}

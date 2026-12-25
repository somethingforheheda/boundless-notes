#![forbid(unsafe_code)]

use crate::builtins::{call_builtin, is_known_builtin, RuntimeContext};
use crate::eval::{apply_binary, Budget};
use crate::parser::Expr;
use crate::value::{js_round, FResult, FormulaError, Value};
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub enum Op {
    PushConst(u16),
    LoadProp(u16),
    LoadLocal(u16),
    StoreLocal(u16),
    Neg,
    Plus,
    Not,
    Add,
    Sub,
    Mul,
    Div,
    Mod,
    Pow,
    Eq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,
    Jump(usize),
    JumpIfFalse(usize),
    JumpIfFalsePeek(usize),
    JumpIfTruePeek(usize),
    ToBool,
    Pop,
    Round1,
    Round2,
    Empty,
    CallBuiltin(u16, u8),
}

#[derive(Debug, Clone)]
pub struct BytecodeProgram {
    pub ops: Vec<Op>,
    pub consts: Vec<Value>,
    pub prop_names: Vec<String>,
    pub builtin_names: Vec<String>,
    pub local_count: usize,
}

impl BytecodeProgram {
    pub fn compile(ast: &Expr) -> Option<Self> {
        let mut c = Compiler {
            ops: Vec::new(),
            consts: Vec::new(),
            prop_names: Vec::new(),
            prop_map: HashMap::new(),
            builtin_names: Vec::new(),
            builtin_map: HashMap::new(),
            local_scopes: Vec::new(),
            local_count: 0,
        };
        if !c.emit(ast) {
            return None;
        }
        Some(Self {
            ops: c.ops,
            consts: c.consts,
            prop_names: c.prop_names,
            builtin_names: c.builtin_names,
            local_count: c.local_count,
        })
    }

    pub fn execute<F>(&self, get_prop: F, budget: &mut Budget, ctx: RuntimeContext) -> FResult<Value>
    where
        F: FnMut(usize) -> FResult<Value>,
    {
        let mut stack = Vec::with_capacity(16);
        let mut locals = Vec::new();
        self.execute_with_buf(get_prop, budget, ctx, &mut stack, &mut locals)
    }

    pub fn execute_with_buf<F>(
        &self,
        mut get_prop: F,
        budget: &mut Budget,
        ctx: RuntimeContext,
        stack: &mut Vec<Value>,
        locals: &mut Vec<Value>,
    ) -> FResult<Value>
    where
        F: FnMut(usize) -> FResult<Value>,
    {
        stack.clear();
        if self.local_count > 0 {
            locals.clear();
            locals.resize(self.local_count, Value::Null);
        }
        let mut pc = 0usize;
        let len = self.ops.len();

        while pc < len {
            match self.ops[pc] {
                Op::PushConst(idx) => {
                    stack.push(self.consts[idx as usize].clone());
                    pc += 1;
                }
                Op::LoadProp(idx) => {
                    let v = get_prop(idx as usize)?.check_result()?;
                    stack.push(v);
                    pc += 1;
                }
                Op::LoadLocal(slot) => {
                    stack.push(locals[slot as usize].clone());
                    pc += 1;
                }
                Op::StoreLocal(slot) => {
                    locals[slot as usize] = stack.pop().unwrap_or(Value::Null);
                    pc += 1;
                }
                Op::Neg => {
                    let v = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Number(-v.to_num()?));
                    pc += 1;
                }
                Op::Plus => {
                    let v = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Number(v.to_num()?));
                    pc += 1;
                }
                Op::Not => {
                    let v = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Bool(!v.truthy()));
                    pc += 1;
                }
                Op::Add => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    let r = match (&a, &b) {
                        (Value::Number(x), Value::Number(y)) => {
                            let s = x + y;
                            if !s.is_finite() {
                                return Err(FormulaError::runtime("计算结果无效"));
                            }
                            Value::Number(s)
                        }
                        _ => apply_binary("+", a, b)?.check_result()?,
                    };
                    stack.push(r);
                    pc += 1;
                }
                Op::Sub => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    let r = a.to_num()? - b.to_num()?;
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Mul => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    let r = a.to_num()? * b.to_num()?;
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Div => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    let r = a.to_num()? / b.to_num()?;
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Mod => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    let r = a.to_num()? % b.to_num()?;
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Pow => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    let r = a.to_num()?.powf(b.to_num()?);
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Eq => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Bool(a.equal_values(&b)));
                    pc += 1;
                }
                Op::Neq => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Bool(!a.equal_values(&b)));
                    pc += 1;
                }
                Op::Lt => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    stack.push(apply_binary("<", a, b)?);
                    pc += 1;
                }
                Op::Lte => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    stack.push(apply_binary("<=", a, b)?);
                    pc += 1;
                }
                Op::Gt => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    stack.push(apply_binary(">", a, b)?);
                    pc += 1;
                }
                Op::Gte => {
                    let b = stack.pop().unwrap_or(Value::Null);
                    let a = stack.pop().unwrap_or(Value::Null);
                    stack.push(apply_binary(">=", a, b)?);
                    pc += 1;
                }
                Op::Jump(target) => pc = target,
                Op::JumpIfFalse(target) => {
                    let v = stack.pop().unwrap_or(Value::Null);
                    if !v.truthy() {
                        pc = target;
                    } else {
                        pc += 1;
                    }
                }
                Op::JumpIfFalsePeek(target) => {
                    let truthy = stack.last().map(Value::truthy).unwrap_or(false);
                    if !truthy {
                        pc = target;
                    } else {
                        pc += 1;
                    }
                }
                Op::JumpIfTruePeek(target) => {
                    let truthy = stack.last().map(Value::truthy).unwrap_or(false);
                    if truthy {
                        pc = target;
                    } else {
                        pc += 1;
                    }
                }
                Op::ToBool => {
                    let v = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Bool(v.truthy()));
                    pc += 1;
                }
                Op::Pop => {
                    stack.pop();
                    pc += 1;
                }
                Op::Round1 => {
                    budget.tick()?;
                    let x = stack.pop().unwrap_or(Value::Null).to_num()?;
                    let r = js_round(x);
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Round2 => {
                    budget.tick()?;
                    let n = stack.pop().unwrap_or(Value::Null).to_num()?;
                    let x = stack.pop().unwrap_or(Value::Null).to_num()?;
                    let p = 10.0_f64.powf(n.clamp(-12.0, 12.0));
                    let r = js_round(x * p) / p;
                    if !r.is_finite() {
                        return Err(FormulaError::runtime("计算结果无效"));
                    }
                    stack.push(Value::Number(r));
                    pc += 1;
                }
                Op::Empty => {
                    budget.tick()?;
                    let v = stack.pop().unwrap_or(Value::Null);
                    stack.push(Value::Bool(v.is_empty()));
                    pc += 1;
                }
                Op::CallBuiltin(fn_idx, argc) => {
                    budget.tick()?;
                    let start = stack.len().saturating_sub(argc as usize);
                    let call_args: Vec<Value> = stack.drain(start..).collect();
                    let name = &self.builtin_names[fn_idx as usize];
                    let res = call_builtin(name, &call_args, ctx)?.check_result()?;
                    stack.push(res);
                    pc += 1;
                }
            }
        }
        Ok(stack.pop().unwrap_or(Value::Str(String::new())))
    }
}

struct Compiler {
    ops: Vec<Op>,
    consts: Vec<Value>,
    prop_names: Vec<String>,
    prop_map: HashMap<String, u16>,
    builtin_names: Vec<String>,
    builtin_map: HashMap<String, u16>,
    local_scopes: Vec<HashMap<String, u16>>,
    local_count: usize,
}

impl Compiler {
    fn add_const(&mut self, v: Value) -> u16 {
        let idx = self.consts.len() as u16;
        self.consts.push(v);
        idx
    }

    fn intern_prop(&mut self, name: &str) -> u16 {
        if let Some(&idx) = self.prop_map.get(name) {
            return idx;
        }
        let idx = self.prop_names.len() as u16;
        self.prop_names.push(name.to_string());
        self.prop_map.insert(name.to_string(), idx);
        idx
    }

    fn intern_builtin(&mut self, name: &str) -> u16 {
        if let Some(&idx) = self.builtin_map.get(name) {
            return idx;
        }
        let idx = self.builtin_names.len() as u16;
        self.builtin_names.push(name.to_string());
        self.builtin_map.insert(name.to_string(), idx);
        idx
    }

    fn lookup_local(&self, name: &str) -> Option<u16> {
        for s in self.local_scopes.iter().rev() {
            if let Some(&slot) = s.get(name) {
                return Some(slot);
            }
        }
        None
    }

    fn emit(&mut self, expr: &Expr) -> bool {
        match expr {
            Expr::Num(n, _, _) => {
                if !n.is_finite() {
                    return false;
                }
                let c = self.add_const(Value::Number(*n));
                self.ops.push(Op::PushConst(c));
                true
            }
            Expr::Str(s, _, _) => {
                if s.encode_utf16().count() > 29_990 {
                    return false;
                }
                let c = self.add_const(Value::Str(s.clone()));
                self.ops.push(Op::PushConst(c));
                true
            }
            Expr::Bool(b, _, _) => {
                let c = self.add_const(Value::Bool(*b));
                self.ops.push(Op::PushConst(c));
                true
            }
            Expr::Ident(name, _, _) => {
                if let Some(slot) = self.lookup_local(name) {
                    self.ops.push(Op::LoadLocal(slot));
                } else {
                    let pid = self.intern_prop(name);
                    self.ops.push(Op::LoadProp(pid));
                }
                true
            }
            Expr::Unary { op, arg, .. } => {
                if !self.emit(arg) {
                    return false;
                }
                match op.as_str() {
                    "-" => self.ops.push(Op::Neg),
                    "+" => self.ops.push(Op::Plus),
                    _ => self.ops.push(Op::Not),
                }
                true
            }
            Expr::Binary { op, left, right, .. } => {
                if op == "&&" || op == "and" {
                    if !self.emit(left) {
                        return false;
                    }
                    let j = self.ops.len();
                    self.ops.push(Op::JumpIfFalsePeek(0));
                    self.ops.push(Op::Pop);
                    if !self.emit(right) {
                        return false;
                    }
                    let end = self.ops.len();
                    self.ops[j] = Op::JumpIfFalsePeek(end);
                    return true;
                }
                if op == "||" || op == "or" {
                    if !self.emit(left) {
                        return false;
                    }
                    let j = self.ops.len();
                    self.ops.push(Op::JumpIfTruePeek(0));
                    self.ops.push(Op::Pop);
                    if !self.emit(right) {
                        return false;
                    }
                    let end = self.ops.len();
                    self.ops[j] = Op::JumpIfTruePeek(end);
                    return true;
                }
                if !self.emit(left) || !self.emit(right) {
                    return false;
                }
                let code = match op.as_str() {
                    "+" => Op::Add,
                    "-" => Op::Sub,
                    "*" => Op::Mul,
                    "/" => Op::Div,
                    "%" => Op::Mod,
                    "^" | "**" => Op::Pow,
                    "=" | "==" | "===" => Op::Eq,
                    "!=" | "!==" => Op::Neq,
                    "<" => Op::Lt,
                    "<=" => Op::Lte,
                    ">" => Op::Gt,
                    ">=" => Op::Gte,
                    _ => return false,
                };
                self.ops.push(code);
                true
            }
            Expr::Ternary { cond, yes, no, .. } => {
                if !self.emit(cond) {
                    return false;
                }
                let j_false = self.ops.len();
                self.ops.push(Op::JumpIfFalse(0));
                if !self.emit(yes) {
                    return false;
                }
                let j_end = self.ops.len();
                self.ops.push(Op::Jump(0));
                let no_pos = self.ops.len();
                self.ops[j_false] = Op::JumpIfFalse(no_pos);
                if !self.emit(no) {
                    return false;
                }
                let end_pos = self.ops.len();
                self.ops[j_end] = Op::Jump(end_pos);
                true
            }
            Expr::Call { name, args, .. } => match name.as_str() {
                "prop" => {
                    if args.len() != 1 {
                        return false;
                    }
                    let Expr::Str(prop_name, _, _) = &args[0] else {
                        return false;
                    };
                    let pid = self.intern_prop(prop_name);
                    self.ops.push(Op::LoadProp(pid));
                    true
                }
                "if" => {
                    if args.len() != 3 {
                        return false;
                    }
                    if !self.emit(&args[0]) {
                        return false;
                    }
                    let j_false = self.ops.len();
                    self.ops.push(Op::JumpIfFalse(0));
                    if !self.emit(&args[1]) {
                        return false;
                    }
                    let j_end = self.ops.len();
                    self.ops.push(Op::Jump(0));
                    let no_pos = self.ops.len();
                    self.ops[j_false] = Op::JumpIfFalse(no_pos);
                    if !self.emit(&args[2]) {
                        return false;
                    }
                    let end_pos = self.ops.len();
                    self.ops[j_end] = Op::Jump(end_pos);
                    true
                }
                "ifs" => {
                    let mut end_jumps = Vec::new();
                    let mut i = 0;
                    while i < args.len() {
                        if i == args.len() - 1 {
                            if !self.emit(&args[i]) {
                                return false;
                            }
                            let end = self.ops.len();
                            for j in end_jumps {
                                self.ops[j] = Op::Jump(end);
                            }
                            return true;
                        }
                        if !self.emit(&args[i]) {
                            return false;
                        }
                        let j_false = self.ops.len();
                        self.ops.push(Op::JumpIfFalse(0));
                        if !self.emit(&args[i + 1]) {
                            return false;
                        }
                        let j_end = self.ops.len();
                        self.ops.push(Op::Jump(0));
                        end_jumps.push(j_end);
                        let next = self.ops.len();
                        self.ops[j_false] = Op::JumpIfFalse(next);
                        i += 2;
                    }
                    let empty_c = self.add_const(Value::Str(String::new()));
                    self.ops.push(Op::PushConst(empty_c));
                    let end = self.ops.len();
                    for j in end_jumps {
                        self.ops[j] = Op::Jump(end);
                    }
                    true
                }
                "and" => {
                    if args.is_empty() {
                        let c = self.add_const(Value::Bool(true));
                        self.ops.push(Op::PushConst(c));
                        return true;
                    }
                    let mut shorts = Vec::new();
                    for (idx, a) in args.iter().enumerate() {
                        if !self.emit(a) {
                            return false;
                        }
                        if idx < args.len() - 1 {
                            let j = self.ops.len();
                            self.ops.push(Op::JumpIfFalsePeek(0));
                            shorts.push(j);
                            self.ops.push(Op::Pop);
                        }
                    }
                    let end = self.ops.len();
                    for j in shorts {
                        self.ops[j] = Op::JumpIfFalsePeek(end);
                    }
                    self.ops.push(Op::ToBool);
                    true
                }
                "or" => {
                    if args.is_empty() {
                        let c = self.add_const(Value::Bool(false));
                        self.ops.push(Op::PushConst(c));
                        return true;
                    }
                    let mut shorts = Vec::new();
                    for (idx, a) in args.iter().enumerate() {
                        if !self.emit(a) {
                            return false;
                        }
                        if idx < args.len() - 1 {
                            let j = self.ops.len();
                            self.ops.push(Op::JumpIfTruePeek(0));
                            shorts.push(j);
                            self.ops.push(Op::Pop);
                        }
                    }
                    let end = self.ops.len();
                    for j in shorts {
                        self.ops[j] = Op::JumpIfTruePeek(end);
                    }
                    self.ops.push(Op::ToBool);
                    true
                }
                "let" | "lets" => {
                    if (name == "let" && args.len() != 3) || args.len() < 3 || args.len() % 2 != 1 {
                        return false;
                    }
                    self.local_scopes.push(HashMap::new());
                    for j in (0..args.len() - 1).step_by(2) {
                        let Expr::Ident(var_name, _, _) = &args[j] else {
                            self.local_scopes.pop();
                            return false;
                        };
                        if !self.emit(&args[j + 1]) {
                            self.local_scopes.pop();
                            return false;
                        }
                        let slot = self.local_count as u16;
                        self.local_count += 1;
                        self.local_scopes.last_mut().unwrap().insert(var_name.clone(), slot);
                        self.ops.push(Op::StoreLocal(slot));
                    }
                    let ok = self.emit(&args[args.len() - 1]);
                    self.local_scopes.pop();
                    ok
                }
                "round" if args.len() == 1 || args.len() == 2 => {
                    for a in args {
                        if !self.emit(a) {
                            return false;
                        }
                    }
                    self.ops.push(if args.len() == 1 { Op::Round1 } else { Op::Round2 });
                    true
                }
                "empty" if args.len() == 1 => {
                    if !self.emit(&args[0]) {
                        return false;
                    }
                    self.ops.push(Op::Empty);
                    true
                }
                other if is_known_builtin(other) && args.len() <= 16 => {
                    for a in args {
                        if !self.emit(a) {
                            return false;
                        }
                    }
                    let bid = self.intern_builtin(other);
                    self.ops.push(Op::CallBuiltin(bid, args.len() as u8));
                    true
                }
                _ => false,
            },
            Expr::Array(..) | Expr::MemberProp { .. } => false,
        }
    }
}

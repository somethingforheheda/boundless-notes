//! Rich text edits are reconstructed from the stored version. No client can
//! submit an encoded Yrs update or read another user's tombstones.
use crate::{common::*, refs};
use html5gum::Token;
use similar::{capture_diff_slices_deadline, Algorithm, DiffOp, DiffTag};
use std::time::Instant;
use yrs::{
    types::{text::YChange, Attrs},
    updates::decoder::Decode,
    Any, Doc, Out, ReadTxn, StateVector, Text, Transact, Update,
};
type Marks = std::collections::BTreeMap<String, String>;
#[derive(Default)]
struct Runs {
    chars: Vec<char>,
    marks: Vec<Arc<Marks>>,
}
pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
pub fn quoted(s: &str) -> String {
    escape(s).replace('"', "&quot;").replace('\'', "&#x27;")
}
fn tags(s: &str) -> bool {
    matches!(
        s,
        "b" | "i"
            | "strong"
            | "em"
            | "s"
            | "del"
            | "strike"
            | "u"
            | "code"
            | "mark"
            | "a"
            | "span"
            | "sub"
            | "sup"
            | "kbd"
    )
}
pub fn text_of(s: &str) -> String {
    if !s.contains(['<', '&']) {
        return s.to_owned();
    }
    let mut text = String::new();
    for tok in refs::tokens(s) {
        match tok {
            Token::String(v) => text += &String::from_utf8_lossy(&v.value),
            Token::StartTag(t) if t.name.as_slice() == b"br" => text.push('\n'),
            _ => (),
        }
    }
    text
}
impl Runs {
    fn new(source: &str, plain: bool) -> Result<Self> {
        let mut out = Self::default();
        let mut active = Arc::new(Marks::new());
        if plain {
            out.push(source, &active);
            return Ok(out);
        }
        let mut stack: HashMap<String, Vec<String>> = HashMap::new();
        let mut mark_bytes = 0;
        for tok in refs::tokens(source) {
            match tok {
                Token::String(v) => out.push(&String::from_utf8_lossy(&v.value), &active),
                Token::StartTag(t) => {
                    let tag = std::str::from_utf8(&t.name).unwrap_or("");
                    if tag == "br" {
                        out.push("\n", &active);
                    }
                    if !tags(tag) || t.self_closing {
                        continue;
                    }
                    let mut attrs = String::new();
                    for (k, v) in &t.attributes {
                        let k = std::str::from_utf8(k).unwrap_or("");
                        let v = std::str::from_utf8(&v.value).unwrap_or("");
                        if v.is_empty() {
                            continue;
                        }
                        let safe = matches!(
                            k,
                            "data-ref"
                                | "data-person"
                                | "data-bl-private"
                                | "data-bl-equation"
                                | "data-mark"
                                | "class"
                        ) && v
                            .bytes()
                            .all(|x| x.is_ascii_alphanumeric() || b"_ -".contains(&x))
                            || tag == "a"
                                && k == "href"
                                && ["https://", "http://", "#/"]
                                    .iter()
                                    .any(|prefix| v.starts_with(prefix))
                            || k == "style"
                                && v.bytes().all(|x| {
                                    x.is_ascii_alphanumeric() || b"-#%(), .:;".contains(&x)
                                })
                                && !v.to_ascii_lowercase().contains("url");
                        if safe {
                            attrs += &format!(" {k}=\"{}\"", quoted(v));
                        }
                    }
                    if attrs.is_empty() {
                        attrs.push(' ')
                    }
                    let layer = stack.entry(tag.into()).or_default();
                    layer.push(attrs);
                    ensure(layer.len() < 128, 409, "文本标记嵌套过多")?;
                    Arc::make_mut(&mut active).insert(tag.into(), layer.join("\u{1f}"));
                }
                Token::EndTag(t) => {
                    let name = std::str::from_utf8(&t.name).unwrap_or("");
                    if let Some(layer) = stack.get_mut(name) {
                        layer.pop();
                        if layer.is_empty() {
                            Arc::make_mut(&mut active).remove(name);
                        } else {
                            Arc::make_mut(&mut active).insert(name.into(), layer.join("\u{1f}"));
                        }
                    }
                }
                _ => (),
            }
            mark_bytes += active.values().map(String::len).sum::<usize>();
            ensure(mark_bytes <= 8 << 20, 409, "文本标记过多，请对照版本处理")?;
        }
        Ok(out)
    }
    fn push(&mut self, text: &str, active: &Arc<Marks>) {
        self.chars.extend(text.chars());
        self.marks.resize(self.chars.len(), active.clone());
    }
    fn end(&self, from: usize, limit: usize) -> usize {
        let mut i = from + 1;
        while i < limit && self.marks[from] == self.marks[i] {
            i += 1;
        }
        i
    }
    fn render(&self) -> String {
        let mut offset = 0;
        let mut buf = String::new();
        while offset < self.chars.len() {
            let end = self.end(offset, self.chars.len());
            emit(
                &mut buf,
                &self.chars[offset..end].iter().collect::<String>(),
                &self.marks[offset],
            );
            offset = end;
        }
        buf
    }
}
fn emit(out: &mut String, part: &str, attrs: &Marks) {
    for (name, mark) in attrs {
        for a in mark.split('\u{1f}') {
            *out += &format!("<{name}{}>", a.trim_end());
        }
    }
    *out += &escape(part).replace('\n', "<br>");
    for (name, mark) in attrs.iter().rev() {
        for _ in mark.split('\u{1f}') {
            *out += &format!("</{name}>");
        }
    }
}
fn ops(a: &[char], b: &[char]) -> Vec<DiffOp> {
    capture_diff_slices_deadline(
        Algorithm::Myers,
        a,
        b,
        Some(Instant::now() + Duration::from_millis(140)),
    )
}
fn apply(d: &Doc, bytes: &[u8]) -> Result<()> {
    let update = Update::decode_v1(bytes).map_err(|_| invalid())?;
    d.transact_mut().apply_update(update).map_err(|_| invalid())
}
fn state(d: &Doc) -> Vec<u8> {
    d.transact()
        .encode_state_as_update_v1(&StateVector::default())
}
fn fork(
    client: u64,
    snapshot: Option<&[u8]>,
    base: &Runs,
    target: &Runs,
    ops: &[DiffOp],
) -> Result<Doc> {
    let d = Doc::with_client_id(client);
    let content = d.get_or_insert_text("text");
    if let Some(bytes) = snapshot {
        apply(&d, bytes)?;
    }
    let mut offsets = vec![0u32];
    let mut n = 0;
    for c in &base.chars {
        n += c.len_utf8() as u32;
        offsets.push(n);
    }
    let mut t = d.transact_mut();
    for op in ops.iter().rev() {
        let (tag, a, b) = op.as_tag_tuple();
        if tag == DiffTag::Equal {
            let mut i = a.start;
            while i < a.end {
                let j = i - a.start + b.start;
                let mut end = i + 1;
                while end < a.end
                    && base.marks[i] == base.marks[end]
                    && target.marks[j] == target.marks[end - a.start + b.start]
                {
                    end += 1;
                }
                let before = &base.marks[i];
                let after = &target.marks[j];
                if before != after {
                    let attrs: Attrs = before
                        .keys()
                        .chain(after.keys())
                        .filter(|k| before.get(*k) != after.get(*k))
                        .map(|k| {
                            (
                                k.as_str().into(),
                                after
                                    .get(k)
                                    .map_or(Any::Null, |v| Any::String(v.as_str().into())),
                            )
                        })
                        .collect();
                    content.format(&mut t, offsets[i], offsets[end] - offsets[i], attrs);
                }
                i = end;
            }
        } else {
            let mut at = offsets[a.start];
            if !a.is_empty() {
                content.remove_range(&mut t, at, offsets[a.end] - at);
            }
            let mut i = b.start;
            while i < b.end {
                let end = target.end(i, b.end);
                let part: String = target.chars[i..end].iter().collect();
                let attrs: Attrs = target.marks[i]
                    .iter()
                    .map(|(k, v)| (k.as_str().into(), Any::String(v.as_str().into())))
                    .collect();
                content.insert_with_attributes(&mut t, at, &part, attrs);
                at += part.len() as u32;
                i = end;
            }
        }
    }
    drop(t);
    Ok(d)
}
fn concurrent(base: &str, mine: &str, theirs: &str, plain: bool) -> Result<String> {
    ensure(
        [base, mine, theirs]
            .iter()
            .all(|s| s.chars().count() < 64000),
        409,
        "文本过长，请对照版本处理",
    )?;
    let b = Runs::new(base, plain)?;
    let a = Runs::new(mine, plain)?;
    let c = Runs::new(theirs, plain)?;
    let left = ops(&b.chars, &a.chars);
    let right = ops(&b.chars, &c.chars);
    let mut cursor = 0;
    for op in &left {
        let (tag, r, inserted) = op.as_tag_tuple();
        if tag == DiffTag::Equal || r.is_empty() {
            continue;
        }
        while cursor < right.len() && right[cursor].old_range().end <= r.start {
            cursor += 1;
        }
        for other in &right[cursor..] {
            let (t, old, ins) = other.as_tag_tuple();
            if old.start >= r.end {
                break;
            }
            if t != DiffTag::Equal && !old.is_empty() && (!inserted.is_empty() || !ins.is_empty()) {
                return Err(err(409, "同一段文字有两份修改，请对照后再保存"));
            }
        }
    }
    let original = fork(2, None, &Runs::default(), &b, &ops(&[], &b.chars))?;
    let snapshot = state(&original);
    let user = fork(4, Some(&snapshot), &b, &a, &left)?;
    let other = fork(3, Some(&snapshot), &b, &c, &right)?;
    apply(&user, &state(&other))?;
    let content = user.get_or_insert_text("text");
    let mut text = String::new();
    for diff in content.diff(&user.transact(), YChange::identity) {
        if let Out::Any(Any::String(part)) = diff.insert {
            if plain {
                text += &part;
                continue;
            }
            let mut marks = Marks::new();
            if let Some(attrs) = diff.attributes {
                for (k, v) in *attrs {
                    if let Any::String(x) = v {
                        marks.insert(k.to_string(), x.to_string());
                    }
                }
            }
            emit(&mut text, &part, &marks);
        }
    }
    Ok(text)
}
pub fn locate(body: &str, quote: &str, pos: Option<usize>) -> Option<usize> {
    if quote.is_empty() {
        return None;
    }
    if let Some(i) = pos {
        if body.chars().count() >= i
            && body
                .chars()
                .skip(i)
                .take(quote.chars().count())
                .eq(quote.chars())
        {
            return Some(i);
        }
    }
    let first = body.find(quote)?;
    let next = first + quote.chars().next()?.len_utf8();
    if body[next..].contains(quote) {
        None
    } else {
        Some(body[..first].chars().count())
    }
}
pub fn shift(old: &str, new: &str, pos: Option<usize>, quote: &str) -> Option<usize> {
    let start = pos?;
    let end = start.checked_add(quote.chars().count())?;
    let a: Vec<_> = old.chars().collect();
    let b: Vec<_> = new.chars().collect();
    if !a.get(start..end)?.iter().copied().eq(quote.chars()) {
        return None;
    }
    if b.starts_with(&a) || a.starts_with(&b) && b.len() >= end {
        return Some(start);
    }
    let moved = start
        .checked_add(b.len())
        .and_then(|i| i.checked_sub(a.len()));
    if a.ends_with(&b) || b.ends_with(&a) {
        return moved.filter(|&i| b[i..].starts_with(&a[start..end]));
    }
    if b.starts_with(&a[..end]) {
        return Some(start);
    }
    if let Some(at) = moved.filter(|&i| b[i..] == a[start..]) {
        return Some(at);
    }
    if a.len().max(b.len()) > 200000 {
        return None;
    }
    for op in ops(&a, &b) {
        let (tag, from, to) = op.as_tag_tuple();
        if tag == DiffTag::Equal && from.start <= start && end <= from.end {
            return Some(to.start + start - from.start);
        }
    }
    None
}
pub fn revise(source: &str, edits: &[(String, String, Option<usize>)]) -> Result<String> {
    let mut original = Runs::new(source, false)?;
    let body: String = original.chars.iter().collect();
    let mut swaps = Vec::new();
    for (quote, replacement, pos) in edits {
        let at = locate(&body, quote, *pos)
            .filter(|i| pos.is_none_or(|v| v == *i))
            .ok_or_else(|| err(409, "原文已变化或选区不唯一"))?;
        swaps.push((at, at + quote.chars().count(), replacement));
    }
    swaps.sort_unstable();
    let mut edge = original.chars.len();
    for (start, end, value) in swaps.into_iter().rev() {
        ensure(end <= edge, 409, "多条建议修改了同一处文字，请逐条处理")?;
        edge = start;
        let mut attrs = (*original.marks[start]).clone();
        for mark in &original.marks[start + 1..end] {
            attrs.retain(|k, v| {
                let Some(other) = mark.get(k) else {
                    return false;
                };
                let prefix = v
                    .split('\u{1f}')
                    .zip(other.split('\u{1f}'))
                    .take_while(|(x, y)| x == y)
                    .map(|(x, _)| x)
                    .collect::<Vec<_>>()
                    .join("\u{1f}");
                *v = prefix;
                !v.is_empty()
            });
        }
        original.chars.splice(start..end, value.chars());
        original.marks.splice(
            start..end,
            std::iter::repeat_n(Arc::new(attrs), value.chars().count()),
        );
    }
    Ok(original.render())
}
pub fn anchors(db: &Db, pid: &str, old: &J, new: &J) -> Result<()> {
    let rows=all(db,"SELECT a.cid,a.bid,a.pos,d.quote FROM anchors a JOIN discussion d ON d.id=a.cid WHERE a.pid=? AND a.pos IS NOT NULL",[pid])?;
    for r in rows {
        let html = |p: &J| {
            p["blocks"]
                .items()
                .iter()
                .find(|b| b["id"] == r["bid"])
                .map(|b| b["html"].s().to_string())
                .unwrap_or_default()
        };
        let before = html(old);
        let after = html(new);
        if before == after {
            continue;
        }
        let at = shift(
            &text_of(&before),
            &text_of(&after),
            Some(r["pos"].n() as usize),
            r["quote"].s(),
        );
        if at != Some(r["pos"].n() as usize) {
            db.execute(
                "UPDATE anchors SET pos=? WHERE cid=?",
                params![at, r["cid"].s()],
            )?;
        }
    }
    Ok(())
}

fn order(old: &[String], mine: &[String], theirs: &[String]) -> Result<Vec<String>> {
    fn shape(v: &[String]) -> J {
        json!({"blocks":v.iter().map(|id|json!({"id":id})).collect::<Vec<_>>()})
    }
    let (v, _) = boundless_core::ai_boundary::merge_page_three_way(
        "",
        &shape(old),
        &shape(theirs),
        &shape(mine),
    )
    .map_err(|_| err(409, "内容顺序同时被修改"))?;
    Ok(v["blocks"]
        .items()
        .iter()
        .map(|b| b["id"].s().to_owned())
        .collect())
}
fn combine(
    base: Option<&J>,
    mine: Option<&J>,
    theirs: Option<&J>,
    key: &str,
    depth: u8,
) -> Result<Option<J>> {
    if mine == theirs || base == theirs {
        return Ok(mine.cloned());
    }
    if mine == base {
        return Ok(theirs.cloned());
    }
    let conflict = || {
        let mut p = err(409, "这里也被其他人改过，请对照后再保存");
        p.1["path"] = key.into();
        p
    };
    let (Some(a), Some(b), Some(c)) = (base, mine, theirs) else {
        return Err(conflict());
    };
    if depth > 65 {
        return Err(conflict());
    }
    let values = [a, b, c];
    if matches!(key, "updated" | "seq") && b.is_i64() && c.is_i64() {
        return Ok(Some(J::from(b.n().max(c.n()))));
    }
    if matches!(key, "html" | "title") && values.iter().all(|v| v.is_string()) {
        return Ok(Some(
            concurrent(a.s(), b.s(), c.s(), key == "title")?.into(),
        ));
    }
    if values.iter().all(|v| v.is_object()) {
        let mut out = json!({});
        let mut seen = HashSet::new();
        for k in [c, b, a].iter().flat_map(|v| v.entries().keys()) {
            if seen.insert(k) {
                if let Some(v) = combine(a.get(k), b.get(k), c.get(k), k, depth + 1)? {
                    out[k] = v;
                }
            }
        }
        return Ok(Some(out));
    }
    if values.iter().all(|v| v.is_array()) {
        if values
            .iter()
            .all(|v| v.items().iter().all(|x| ident(x["id"].s())))
        {
            let [x, y, z] = values.map(|v| {
                v.items()
                    .iter()
                    .map(|r| (r["id"].s(), r))
                    .collect::<indexmap::IndexMap<_, _>>()
            });
            if x.len() != a.items().len()
                || y.len() != b.items().len()
                || z.len() != c.items().len()
            {
                return Err(conflict());
            }
            let mut merged = HashMap::new();
            for k in x.keys().chain(y.keys()).chain(z.keys()) {
                if !merged.contains_key(*k) {
                    if let Some(item) = combine(
                        x.get(k).copied(),
                        y.get(k).copied(),
                        z.get(k).copied(),
                        k,
                        depth + 1,
                    )? {
                        merged.insert(*k, item);
                    }
                }
            }
            let [a, b, c] = [x, y, z].map(|m| {
                m.keys()
                    .filter(|k| merged.contains_key(**k))
                    .map(|k| k.to_string())
                    .collect::<Vec<_>>()
            });
            let ids = order(&a, &b, &c)?;
            ensure(ids.len() == merged.len(), 409, "内容顺序同时被修改")?;
            return Ok(Some(J::Array(
                ids.iter()
                    .map(|k| merged.remove(k.as_str()).ok_or_else(conflict))
                    .collect::<Result<_>>()?,
            )));
        }
        if matches!(
            key,
            "order" | "templates" | "favorites" | "columnOrder" | "hidden"
        ) && values
            .iter()
            .all(|v| v.items().iter().all(|x| ident(x.s())))
        {
            let orig = string_set(a);
            let one = string_set(b);
            let two = string_set(c);
            let [a, b, c] = values.map(|v| {
                map_strings(v)
                    .filter(|k| !orig.contains(k) || one.contains(k) && two.contains(k))
                    .map(str::to_owned)
                    .collect::<Vec<_>>()
            });
            return Ok(Some(json!(order(&a, &b, &c)?)));
        }
    }
    Err(conflict())
}
pub fn merge(a: &J, b: &J, c: &J) -> Result<J> {
    combine(Some(a), Some(b), Some(c), "", 0)?.ok_or_else(invalid)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nested_spans_and_hidden_chart_inputs() {
        let base = r#"<span data-mark="red" class="color-red fg-mark">外层 <span data-mark="yellow" class="color-yellow bg-mark">内层</span> 后半段</span>"#;
        let merged = concurrent(
            base,
            &base.replace("外层", "外层A"),
            &base.replace("后半段", "后半段B"),
            false,
        )
        .unwrap();
        assert!(merged.contains("外层A ") && merged.contains("后半段B</span>"));
        assert!(
            merged.contains("color-yellow bg-mark")
                && merged.matches("color-red fg-mark").count() >= 2
        );
        let revised = revise(base, &[("内层".into(), "新内层".into(), None)]).unwrap();
        assert!(revised.contains("color-yellow bg-mark") && revised.contains("后半段</span>"));
        let cross = revise(base, &[("外层 内层".into(), "合并词".into(), None)]).unwrap();
        assert!(
            cross.contains("合并词")
                && cross.contains("后半段")
                && cross.contains("color-red fg-mark")
        );
        let mut view = json!({"layout":"chart","group":"visible","subGroup":"hidden","chartValue":"hidden","chartAgg":"avg","widths":{"hidden":120}});
        crate::projection::safe_view(&mut view, &HashSet::from(["hidden"]));
        assert_eq!(
            view,
            json!({"layout":"chart","group":"visible","widths":{}})
        );
    }
    #[test]
    fn merge_text() {
        assert_eq!(
            concurrent("中文", "🌱中文", "中文🍐", false).unwrap(),
            "🌱中文🍐"
        );
        assert!(concurrent("中文", "<b>中文</b>", "中文啊", false)
            .unwrap()
            .starts_with("<b>中"));
        assert_eq!(concurrent("A中B", "AxB", "AyB", false).unwrap_err().0, 409);
        assert_eq!(shift("🌱abc", "🌱中abc", Some(2), "bc"), Some(3));
    }
    #[test]
    fn order_uses_same_rules_as_personal() {
        let p = |s: &str| json!({"blocks":s.chars().map(|c|json!({"id":c.to_string()})).collect::<Vec<_>>()});
        assert_eq!(merge(&p("ABC"), &p("AC"), &p("CAB")).unwrap(), p("CA"));
        assert_eq!(
            merge(&p("ABC"), &p("AXYBC"), &p("CAB")).unwrap(),
            p("CAXYB")
        );
        assert!(merge(&p("ABC"), &p("ACB"), &p("BAC")).is_err());
    }
}

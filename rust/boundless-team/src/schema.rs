//! Validate user-editable JSON before authorization overlays and again before saving.
use crate::common::*;
fn strings(j: &J, keys: &[&str]) -> bool {
    keys.iter().all(|k| j[*k].is_null() || j[*k].is_string())
}
fn ids(j: &J) -> bool {
    j.is_array() && j.items().iter().all(|v| ident(v.s()))
}
fn size(j: &J) -> bool {
    j.as_f64().is_some_and(|f| f > 0. && f <= 100000.)
}
fn media(j: &J) -> bool {
    j.is_object() && strings(j, &["asset", "url", "name", "mime", "uploadId"])
}
fn check(ok: bool, msg: &str) -> Result<()> {
    ensure(ok, 422, msg)
}
pub fn validate(j: &J, depth: u8) -> Result<()> {
    check(depth < 64, "嵌套层级过多")?;
    match j {
        J::Object(o) => {
            for (k, v) in o {
                check(!reserved(k), "字段名称无效")?;
                validate(v, depth + 1)?;
            }
        }
        J::Array(a) => {
            for v in a {
                validate(v, depth + 1)?;
            }
        }
        J::String(s) => check(
            s.chars().count() < 8000000 && !s.contains('\0'),
            "内容块过长或包含无效字符",
        )?,
        J::Number(n) => check(n.as_f64().is_some_and(|v| v.abs() < 1e300), "数值无效")?,
        _ => (),
    };
    Ok(())
}
fn unique(j: &J) -> Result<()> {
    let mut seen = HashSet::new();
    check(
        j.is_array()
            && j.items().iter().all(|v| {
                let id = v["id"].s();
                ident(id) && seen.insert(id)
            }),
        "内容 ID 无效或重复",
    )
}
fn filter(v: &J, n: u8) -> bool {
    n <= 3
        && v.is_array()
        && v.items().iter().all(|f| {
            f.get("filters").map_or_else(
                || ident(f["col"].s()) && f["op"].is_string(),
                |z| filter(z, n + 1),
            )
        })
}
pub fn view(v: &J) -> Result<()> {
    check(
        matches!(
            v["layout"].s(),
            "table" | "board" | "list" | "gallery" | "calendar" | "timeline" | "chart" | "form"
        ) && v["name"].is_string()
            && ids(&v["hidden"])
            && v.get("columnOrder").is_none_or(ids)
            && filter(&v["filters"], 0)
            && v.get("colors").is_none_or(|x| filter(x, 0))
            && v["sorts"].is_array()
            && v["sorts"].items().iter().all(|s| ident(s["col"].s()))
            && ["widths", "wrap", "calc"].iter().all(|k| v[*k].is_object())
            && v["widths"].entries().values().all(size)
            && v["calc"].entries().values().all(J::is_string),
        "视图设置无效",
    )
}
fn table(b: &J) -> Result<()> {
    let w = b["widths"].items();
    let cells = b["cells"].items();
    check(
        !w.is_empty()
            && w.iter().all(size)
            && !cells.is_empty()
            && cells
                .iter()
                .all(|row| row.items().len() == w.len() && row.items().iter().all(J::is_string)),
        "表格结构无效",
    )?;
    let mut seen = HashSet::new();
    check(b.get("merges").is_none_or(J::is_array), "合并区域无效")?;
    for a in b["merges"].items() {
        let [Some(t), Some(d), Some(l), Some(r)] =
            ["top", "bottom", "left", "right"].map(|k| a[k].as_u64().map(|x| x as usize))
        else {
            return Err(err(422, "合并区域无效"));
        };
        check(
            t <= d && d < cells.len() && l <= r && r < w.len() && (t != d || l != r),
            "合并区域超出表格范围",
        )?;
        for i in t..=d {
            for j in l..=r {
                check(seen.insert(i * w.len() + j), "合并区域重叠")?;
            }
        }
    }
    Ok(())
}
pub fn page(p: &J) -> Result<()> {
    check(
        p["title"].is_string()
            && p["props"].is_object()
            && strings(p, &["icon", "font", "parent", "db"])
            && ["parent", "db"]
                .iter()
                .all(|k| p[*k].is_null() || ident(p[*k].s()))
            && ["created", "updated"].iter().all(|k| {
                p[*k]
                    .as_f64()
                    .is_some_and(|x| (0.0..8640000000000000.).contains(&x))
            })
            && (!p["cover"].yes() || p["cover"].is_string() || media(&p["cover"]))
            && p.get("comments").is_none_or(J::is_array),
        "页面结构不正确",
    )?;
    unique(&p["blocks"])?;
    for b in p["blocks"].items() {
        check(
            ident(b["type"].s())
                && b.get("html").is_none_or(J::is_string)
                && b.get("depth")
                    .is_none_or(|v| v.as_u64().is_some_and(|n| n <= 32))
                && strings(
                    b,
                    &[
                        "caption", "alt", "url", "href", "name", "icon", "language", "color",
                    ],
                )
                && (!b["media"].yes() || media(&b["media"])),
            "内容块无效",
        )?;
        match b["type"].s() {
            "database" => {
                unique(&b["views"])?;
                check(ident(b["db"].s()) && b["views"].yes(), "数据库视图无效")?;
                for v in b["views"].items() {
                    view(v)?;
                }
            }
            "page" | "link" => check(ident(b["page"].s()), "页面链接无效")?,
            "table" => table(b)?,
            _ => (),
        }
    }
    Ok(())
}
pub fn database(d: &J) -> Result<()> {
    unique(&d["columns"])?;
    check(
        ident(d["page"].s())
            && d["title"].is_string()
            && d["columns"]
                .items()
                .iter()
                .filter(|c| c["type"] == "title")
                .count()
                == 1
            && d["seq"].as_u64().is_some_and(|n| n < 1 << 53),
        "数据库结构无效",
    )?;
    for c in d["columns"].items() {
        check(
            matches!(
                c["type"].s(),
                "title"
                    | "text"
                    | "number"
                    | "select"
                    | "status"
                    | "multi"
                    | "date"
                    | "check"
                    | "url"
                    | "email"
                    | "phone"
                    | "file"
                    | "formula"
                    | "relation"
                    | "rollup"
                    | "created"
                    | "updated"
                    | "id"
                    | "person"
            ) && c["options"].is_array()
                && c["name"].is_string()
                && strings(
                    c,
                    &[
                        "target", "mirror", "rel", "prop", "formula", "expr", "format", "style",
                    ],
                )
                && c["options"]
                    .items()
                    .iter()
                    .all(|o| o["name"].is_string() && strings(o, &["color"]))
                && c.get("width").is_none_or(size),
            "数据库属性无效",
        )?;
    }
    let mut seen = HashSet::new();
    for k in ["order", "templates"] {
        check(
            ids(&d[k]) && map_strings(&d[k]).all(|s| seen.insert(s)),
            "记录顺序无效",
        )?;
    }
    Ok(())
}
pub fn cell(c: &J, v: &J) -> Result<()> {
    if v.is_null() {
        return Ok(());
    }
    let ok = match c["type"].s() {
        "relation" | "person" => ids(v),
        "file" => v.is_array() && v.items().iter().all(media),
        "multi" => v.is_array() && v.items().iter().all(J::is_string),
        "check" => v.is_boolean(),
        "number" => v == "" || v.is_number(),
        "date" if v.is_object() => v["start"].is_string() && strings(v, &["end"]),
        "created" | "updated" | "id" | "formula" | "rollup" => !v.is_object(),
        _ => v.is_string(),
    };
    check(ok, &format!("「{}」的值与属性类型不符", c["name"].s()))
}
pub fn record(kind: &str, data: &J) -> Result<()> {
    if kind == "pages" {
        page(data)
    } else {
        database(data)
    }
}

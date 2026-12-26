//! Data-only Markdown converter shared by the MCP read and write paths.
use crate::{
    common::*,
    refs,
    rich::{quoted, text_of},
};
use html5gum::Token;
pub fn id() -> String {
    hex::encode(rand::random::<[u8; 16]>())
}
pub fn escape(s: &str) -> String {
    quoted(s).replace("\r\n", "\n").replace('\n', "<br>")
}
fn inline(s: &str) -> String {
    static MARKS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?://[^\s)<>]+)\)").unwrap()
    });
    let mut result = String::new();
    let mut end = 0;
    for m in MARKS.captures_iter(s) {
        let span = m.get(0).unwrap();
        result += &escape(&s[end..span.start()]);
        if m.get(5).is_some() {
            result += &format!(
                r#"<a href="{}" target="_blank" rel="noopener noreferrer">{}</a>"#,
                escape(&m[6]),
                escape(&m[5])
            );
        } else {
            for (i, tag) in ["code", "strong", "s", "em"].iter().enumerate() {
                if let Some(v) = m.get(i + 1) {
                    result += &format!("<{tag}>{}</{tag}>", escape(v.as_str()));
                    break;
                }
            }
        }
        end = span.end();
    }
    result += &escape(&s[end..]);
    result
}
pub fn block(kind: &str, html: &str) -> J {
    json!({"id":id(),"type":kind,"html":html})
}
pub fn blocks(source: &str) -> Result<Vec<J>> {
    static LINE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?:(?:[-*+] )?\[([ xX])\]\s*|(#{1,6})\s+|(\d+[.)])\s+|([-*+] )|(>)\s*|(-{3,}|\*{3,})$)").unwrap()
    });
    static HEAD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*\|[ :|\-]+\|\s*$").unwrap());
    let mut lines = source.lines().peekable();
    let mut result = vec![];
    while let Some(original) = lines.next() {
        ensure(result.len() < 100000, 413, "内容块过多")?;
        let mut expanded = String::new();
        let mut n = 0;
        for c in original.chars() {
            if c == '\t' {
                let len = 2 - n % 2;
                expanded.push_str(&" ".repeat(len));
                n += len;
            } else {
                expanded.push(c);
                n += 1;
            }
        }
        let line = expanded.trim_start();
        let depth = (expanded[..expanded.len() - line.len()].chars().count() / 2).min(8);
        if let Some(lang) = line.strip_prefix("```") {
            let body = lines
                .by_ref()
                .take_while(|s| !s.trim().starts_with("```"))
                .collect::<Vec<_>>()
                .join("\n");
            let mut b = block("code", &escape(&body));
            b.merge(json!({"depth":depth,"language":if lang.trim().is_empty(){"Plain text"}else{lang.trim()}}));
            result.push(b);
        } else if line.starts_with('|') && lines.peek().is_some_and(|v| HEAD.is_match(v)) {
            lines.next();
            let mut rows = vec![line];
            while let Some(v) = lines.next_if(|s| s.trim_start().starts_with('|')) {
                rows.push(v);
            }
            let mut cells = rows
                .iter()
                .map(|s| {
                    s.trim()
                        .trim_matches('|')
                        .split('|')
                        .map(|x| inline(x.trim()))
                        .collect::<Vec<_>>()
                })
                .collect::<Vec<_>>();
            let width = cells.iter().map(Vec::len).max().unwrap_or(1);
            ensure(
                cells.len().saturating_mul(width) <= 1_000_000,
                413,
                "表格过大",
            )?;
            for row in &mut cells {
                row.resize(width, String::new());
            }
            let mut b = block("table", "");
            b.merge(json!({"cells":cells,"widths":vec![160;width],"header":true,"first":false}));
            result.push(b);
        } else {
            let mut kind = "text";
            let mut content = line;
            let mut checked = None;
            if let Some(m) = LINE.captures(line) {
                content = &line[m.get(0).unwrap().end()..];
                if let Some(x) = m.get(1) {
                    kind = "todo";
                    checked = Some(x.as_str() != " ");
                } else if let Some(t) = m.get(2) {
                    kind = match t.len() {
                        1 => "h1",
                        2 => "h2",
                        _ => "h3",
                    };
                } else if m.get(3).is_some() {
                    kind = "number"
                } else if m.get(4).is_some() {
                    kind = "bullet"
                } else if m.get(5).is_some() {
                    kind = "quote"
                } else {
                    kind = "divider"
                }
            }
            let mut b = block(kind, &inline(content));
            b["depth"] = depth.into();
            if let Some(done) = checked {
                b["checked"] = done.into();
            }
            result.push(b);
        }
    }
    Ok(result)
}
pub fn new_page(title: &str, icon: &str, md: &str) -> Result<J> {
    let stamp = now();
    let mut content = blocks(md)?;
    if content.is_empty() {
        content.push(block("text", ""));
    }
    Ok(
        json!({"id":id(),"parent":null,"title":title,"icon":icon,"created":stamp,"updated":stamp,"blocks":content,"props":{}}),
    )
}
fn marker(tag: &[u8]) -> &'static str {
    match tag {
        b"b" | b"strong" => "**",
        b"i" | b"em" => "*",
        b"s" | b"del" | b"strike" => "~~",
        b"code" => "`",
        _ => "",
    }
}
fn text_md(s: &str) -> String {
    if !s.contains(['&', '<']) {
        return s.to_owned();
    }
    let mut out = String::new();
    let mut urls = vec![];
    for t in refs::tokens(s) {
        match t {
            Token::StartTag(t) => match t.name.as_slice() {
                b"br" => out.push('\n'),
                b"a" => {
                    urls.push(refs::attr(&t, "href").to_owned());
                    out.push('[');
                }
                name => out += marker(name),
            },
            Token::EndTag(t) if t.name.as_slice() == b"a" => {
                if let Some(url) = urls.pop() {
                    out += &format!("]({url})");
                }
            }
            Token::EndTag(t) => out += marker(&t.name),
            Token::String(t) => out += &String::from_utf8_lossy(&t.value),
            _ => (),
        }
    }
    out
}
pub fn block_meta(doc: &J, b: &J) -> J {
    let mut out = json!({"id":b["id"],"type":b["type"],"text":text_of(b["html"].s())});
    for k in [
        "checked", "depth", "columns", "side", "language", "caption", "media", "alt", "emoji",
        "url", "name", "page", "db", "linked", "closed",
    ] {
        if let Some(v) = b.get(k) {
            out[k] = v.clone();
        }
    }
    match b["type"].s(){
 "table"=>out.merge(json!({"cells":b["cells"].items().iter().map(|r|r.items().iter().map(|v|text_of(v.s())).collect::<Vec<_>>()).collect::<Vec<_>>(),"merges":b.get("merges").cloned().unwrap_or_else(||json!([])),"header":b["header"].yes(),"first_column":b["first"].yes()})),
 "database" if doc["dbs"].get(b["db"].s()).is_some()=>out.merge(json!({"database_id":b["db"],"title":doc["dbs"][b["db"].s()]["title"]})),
 "page"|"link"=>out["text"]=doc["pages"][b["page"].s()]["title"].s().into(),
 _=>()
 }
    out
}
pub fn block_md(doc: &J, b: &J) -> String {
    let txt = b["html"].s();
    let prefix = match b["type"].s() {
        "h1" => "# ",
        "h2" => "## ",
        "h3" => "### ",
        "quote" => "> ",
        "bullet" | "toggle" => "- ",
        "number" => "1. ",
        "divider" => "---",
        "todo" if b["checked"].yes() => "- [x] ",
        "todo" => "- [ ] ",
        "callout" => &format!("> {} ", opt(b, "emoji", "💡")),
        "code" => return format!("```{}\n{}\n```", b["language"].s(), text_of(txt)),
        "table" => {
            let mut rows = b["cells"]
                .items()
                .iter()
                .map(|r| {
                    format!(
                        "| {} |",
                        r.items()
                            .iter()
                            .map(|x| text_md(x.s()).replace('|', "\\|").replace('\n', "<br>"))
                            .collect::<Vec<_>>()
                            .join(" | ")
                    )
                })
                .collect::<Vec<_>>();
            if !rows.is_empty() {
                rows.insert(
                    1,
                    format!(
                        "| {} |",
                        vec!["---"; b["cells"][0].items().len()].join(" | ")
                    ),
                );
            }
            return rows.join("\n");
        }
        "page" | "link" => {
            return format!(
                "[{}](#/{})",
                doc["pages"][b["page"].s()]["title"].s(),
                b["page"].s()
            )
        }
        "database" => {
            return format!(
                "[Database: {}](boundless:database/{})",
                doc["dbs"][b["db"].s()]["title"].s(),
                b["db"].s()
            )
        }
        "bookmark" => return format!("[{}]({})", b["name"].s(), b["url"].s()),
        _ if b["media"].yes() => {
            let m = &b["media"];
            let url = if m["url"].yes() {
                m["url"].s().to_owned()
            } else {
                format!("/api/assets/{}", m["asset"].s())
            };
            return format!(
                "{}[{}]({url})",
                if b["type"] == "image" { "!" } else { "" },
                if b["caption"].yes() {
                    b["caption"].s()
                } else {
                    m["name"].s()
                }
            );
        }
        _ => "",
    };
    format!(
        "{}{}{}",
        "  ".repeat(b["depth"].n().clamp(0, 8) as usize),
        prefix,
        text_md(txt)
    )
}

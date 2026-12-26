use crate::{
    auth::account,
    common::*,
    projection::project_page,
    refs::MARK,
    rich::{locate, shift, text_of},
    scope::Scope,
};
const PREFS: [&str; 7] = [
    "mentions",
    "replies",
    "comments",
    "edits",
    "reminders",
    "requests",
    "agents",
];
fn setting(kind: &str) -> &str {
    match kind {
        "mention" | "assigned" => "mentions",
        "reply" => "replies",
        "comment" | "suggestion" | "accepted" | "rejected" => "comments",
        "edited" => "edits",
        "reminder" => "reminders",
        "shared" | "request" => "requests",
        "agent" => "agents",
        _ => "",
    }
}
pub fn notify_prefs(p: &J) -> J {
    let mut out = json!({});
    for k in PREFS {
        out[k] = J::Bool(p["notify"][k] != false);
    }
    out
}
pub fn update_prefs(s: &Scope, m: &J) -> Result<J> {
    ensure(m["prefs"].is_object(), 422, "通知设置格式无效")?;
    let mut p = prefs(s.db, &s.u.id)?;
    let mut opts = notify_prefs(&p);
    for k in PREFS {
        if let Some(v) = m["prefs"].get(k) {
            ensure(v.is_boolean(), 422, "通知开关格式无效")?;
            opts[k] = v.clone();
        }
    }
    p["notify"] = opts.clone();
    set_prefs(s.db, &s.u.id, &p)?;
    Ok(json!({"notifyPrefs":opts}))
}
pub fn notify(
    s: &Scope,
    pid: &str,
    person: &str,
    kind: &str,
    cid: Option<&str>,
    msg: &str,
    due: i64,
) -> Result<()> {
    let sender = &s.u.id;
    let db = s.db;
    if person.is_empty() || person == sender && kind != "reminder" {
        return Ok(());
    }
    if kind=="edited"&&db.execute("UPDATE inbox SET created=? WHERE id=(SELECT id FROM inbox WHERE user=? AND sender=? AND pid=? AND kind='edited' AND seen=0 AND archived=0 AND created>? LIMIT 1)",params![now(),person,sender,pid,now()-300000])?>0{return Ok(())}
    let Some(user) = maybe::<String>(
        db,
        "SELECT prefs FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'",
        [person],
    )?
    else {
        return Ok(());
    };
    if parse(&user)?["notify"][setting(kind)] == false {
        return Ok(());
    }
    db.execute(
        "INSERT INTO inbox(id,user,pid,cid,sender,kind,created,due,msg) VALUES(?,?,?,?,?,?,?,?,?)",
        params![uid(), person, pid, cid, sender, kind, now(), due, msg],
    )?;
    Ok(())
}
pub fn upcoming(s: &Scope) -> Result<J> {
    if s.u.public() {
        return Ok(json!([]));
    }
    let mut rows=all(s.db,"SELECT id,pid,due,msg FROM inbox WHERE user=? AND kind='reminder' AND archived=0 AND due>? ORDER BY due LIMIT 100",params![s.u.id,now()])?;
    rows.retain(|r| s.role(r["pid"].s()) > 0 && !s.hidden(r["pid"].s()));
    Ok(J::Array(rows))
}
pub fn inbox(s: &Scope) -> Result<J> {
    if s.u.public() {
        return Ok(json!([]));
    }
    let db = s.db;
    let mut out = vec![];
    let rows=all(db,"SELECT i.*,CASE WHEN i.sender IS NULL OR i.sender='' THEN '自动任务' ELSE coalesce(u.name,'已移除用户') END AS name FROM inbox i LEFT JOIN users u ON u.id=i.sender WHERE i.user=? AND i.due<=? ORDER BY MAX(i.due,i.created) DESC LIMIT 250",params![s.u.id,now()])?;
    let mut visible: HashMap<String, HashSet<String>> = HashMap::new();
    for mut r in rows {
        if r["kind"] == "agent" {
            if let Some(chat)=maybe::<String>(db,"SELECT c.id FROM job_notices n JOIN chats c ON n.chat=c.id WHERE n.notice=? AND c.user=?",params![r["id"].s(),s.u.id])?{r["chat"]=chat.into();}
        }
        let pid = r["pid"].s();
        if if pid.is_empty() {
            !r["chat"].yes()
        } else {
            s.role(pid) == 0 || s.hidden(pid)
        } {
            continue;
        }
        if r["cid"].yes() {
            let Some(c) = one(
                db,
                "SELECT body,bid FROM discussion WHERE id=? AND pid=?",
                [r["cid"].s(), pid],
            )?
            else {
                continue;
            };
            if c["bid"].yes() {
                if !visible.contains_key(pid) {
                    let page = project_page(s, raw(db, "pages", pid)?)?;
                    visible.insert(
                        pid.into(),
                        page["blocks"]
                            .items()
                            .iter()
                            .map(|b| b["id"].s().into())
                            .collect(),
                    );
                }
                if !visible[pid].contains(c["bid"].s()) {
                    continue;
                }
            }
            r["msg"] = short(c["body"].s(), 160).into();
        }
        out.push(r);
    }
    Ok(J::Array(out))
}
fn mentions(p: &J) -> HashSet<String> {
    static PAT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)<span\b[^>]*\bdata-person=["']([a-f0-9]{24})["']"#).unwrap()
    });
    p["blocks"]
        .items()
        .iter()
        .flat_map(|b| PAT.captures_iter(b["html"].s()))
        .map(|m| m[1].to_owned())
        .collect()
}
pub fn notify_edits(s: &Scope, pages: &J, before: &J) -> Result<()> {
    let mut current = None;
    for (id, p) in pages.entries() {
        if p.is_null() {
            continue;
        }
        if s.cat.pages.contains_key(id) {
            for r in all(
                s.db,
                "SELECT user FROM watch WHERE pid=? AND mode='all'",
                [id],
            )? {
                notify(s, id, r["user"].s(), "edited", None, "", 0)?;
            }
        }
        if s.u.public() {
            continue;
        }
        let old = &before[id];
        let mut added = mentions(p);
        let prior = mentions(old);
        added.retain(|k| !prior.contains(k));
        let did = p["db"].s();
        if added.is_empty() && (did.is_empty() || p["props"] == old["props"]) {
            continue;
        }
        if current.is_none() {
            current = Some(Scope::new(s.site, s.db, s.u.clone())?);
        }
        let Some(view) = &current else {
            return Err(internal());
        };
        if view.hidden(id) {
            continue;
        }
        let mut cols: HashMap<String, Vec<String>> = HashMap::new();
        if !did.is_empty() {
            for (key, col) in view.columns(did)?.iter() {
                if col["type"] != "person" {
                    continue;
                }
                let prev = string_set(&old["props"][key]);
                for person in map_strings(&p["props"][key]).filter(|i| !prev.contains(i)) {
                    cols.entry(person.to_owned()).or_default().push(key.clone());
                }
            }
        }
        let people = added
            .iter()
            .chain(cols.keys())
            .collect::<std::collections::BTreeSet<_>>();
        for who in people.into_iter().take(80) {
            if who == &s.u.id
                || !found(
                    s.db,
                    "SELECT 1 FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'",
                    [who],
                )?
            {
                continue;
            }
            let other = view.for_user(account(s.db, who)?)?;
            if other.role(id) == 0 {
                continue;
            }
            if added.contains(who) {
                notify(s, id, who, "mention", None, "在正文中提到了你", 0)?;
            }
            if cols
                .get(who)
                .is_some_and(|v| v.iter().any(|k| other.column(did, k) > 0))
            {
                notify(s, id, who, "assigned", None, "此记录已分配给你", 0)?;
            }
        }
    }
    Ok(())
}

fn people(s: &Scope, pid: &str) -> Result<Vec<J>> {
    if s.u.public() {
        return Ok(vec![]);
    }
    let mut result = Vec::new();
    for r in all(s.db,"SELECT id,name,json_extract(prefs,'$.portrait') AS portrait FROM users WHERE disabled=0 AND kind!='anonymous' AND id!=?",[&s.u.id])?{
 if s.for_user(account(s.db,r["id"].s())?)?.role(pid)>0{result.push(r);}
 }
    Ok(result)
}
fn block<'a>(p: &'a J, bid: &str) -> Option<&'a J> {
    p["blocks"].items().iter().find(|b| b["id"] == bid)
}
fn discussion(s: &Scope, pid: &str) -> Result<J> {
    need(s.role(pid) > 0)?;
    let db = s.db;
    let u = &s.u;
    let orig = raw(db, "pages", pid)?;
    let view = project_page(s, orig.clone())?;
    let mut skip = HashSet::new();
    let mut data = vec![];
    let sql="SELECT d.*,p.link,a.cid AS anchored,a.pos FROM discussion d LEFT JOIN public_discussions p ON d.id=p.cid LEFT JOIN anchors a ON a.cid=d.id WHERE d.pid=? ORDER BY d.rowid";
    for mut r in all(db, sql, [pid])? {
        if u.public() && r["link"] != u.share {
            continue;
        }
        let b = block(&view, r["bid"].s());
        if r["bid"].yes() && b.is_none() || skip.contains(r["parent"].s()) {
            skip.insert(r["id"].s().to_owned());
            continue;
        }
        let mut prop = if r["proposal"].yes() {
            parse(r["proposal"].s())?
        } else {
            J::Null
        };
        prop.drop_key("before");
        if let Some(b) = b.filter(|_| r["quote"].yes()) {
            let text = text_of(b["html"].s());
            let pos = r["pos"].as_u64().map(|x| x as usize);
            let protected = b["html"].s().contains(MARK);
            let offset = if r["anchored"].yes() && pos.is_none() {
                None
            } else if protected {
                let original = block(&orig, r["bid"].s()).ok_or_else(denied)?;
                shift(&text_of(original["html"].s()), &text, pos, r["quote"].s())
            } else if r["anchored"].yes() {
                pos
            } else {
                locate(&text, r["quote"].s(), None)
            };
            r["offset"] = json!(offset);
            if offset.is_none() && protected {
                r["quote"] = "受保护的内容".into();
                prop = J::Null;
            }
        }
        let author = r["author"].s().to_owned();
        if u.public() && author != u.id {
            r["author"] = short(&digest(format!("{}|{}", u.share, author)), 24).into();
        }
        let p = one(
            db,
            "SELECT name,kind,json_extract(prefs,'$.portrait') AS portrait FROM users WHERE id=?",
            [&author],
        )?
        .unwrap_or_default();
        let (name, picture) = if p["kind"] == "anonymous" {
            (p["name"].s().into(), guest_art(&author))
        } else if u.public() {
            (
                format!("协作者·{}", short(r["author"].s(), 3)),
                "collaborator".into(),
            )
        } else if p.is_object() {
            (p["name"].s().into(), p["portrait"].s().into())
        } else {
            ("已移除用户".into(), String::new())
        };
        let mut reactions = json!({});
        for (k, v) in parse(r["reactions"].s())?.entries() {
            reactions[k] =
                json!({"count":v.items().len(),"mine":v.items().iter().any(|id|id==&u.id)});
        }
        r.merge(json!({"published":r["link"].yes(),"name":name,"portrait":picture,"proposal":prop,"reactions":reactions}));
        for k in ["pos", "anchored", "link"] {
            r.drop_key(k);
        }
        data.push(r);
    }
    let watch = maybe::<String>(
        db,
        "SELECT mode FROM watch WHERE pid=? AND user=?",
        [pid, &u.id],
    )?
    .unwrap_or_else(|| "mentions".into());
    Ok(json!({"items":data,"people":people(s,pid)?,"watch":watch}))
}
fn new_comment(s: &Scope, pid: &str, m: &J) -> Result<J> {
    let db = s.db;
    let u = &s.u;
    let parent = m["parent"].as_str().filter(|id| !id.is_empty());
    let mut bid = m["block"].as_str().unwrap_or_default().to_owned();
    let quote = if m.get("quote").is_some() {
        text(&m["quote"], 6000, true)?
    } else {
        ""
    };
    let body = text(&m["body"], 6000, false)?;
    let mut link = if u.public() {
        Some(u.share.clone())
    } else {
        None
    };
    if let Some(id) = parent {
        link = maybe(db, "SELECT link FROM public_discussions WHERE cid=?", [id])?;
        need(!u.public() || link.as_ref() == Some(&u.share))?;
        let root = one(
            db,
            "SELECT bid,resolved FROM discussion WHERE id=? AND pid=? AND parent IS NULL",
            [id, pid],
        )?
        .filter(|r| !r["resolved"].yes())
        .ok_or_else(|| err(409, "讨论已结束"))?;
        bid = root["bid"].s().into();
    }
    let mut prop = None;
    let mut anchor = None;
    if !bid.is_empty() {
        let orig = raw(db, "pages", pid)?;
        let p = project_page(s, orig.clone())?;
        let b = block(&p, &bid).ok_or_else(denied)?;
        let visible = text_of(b["html"].s());
        if !quote.is_empty() {
            ensure(visible.contains(quote), 409, "选区已更新，请重新选择")?;
            let at = locate(&visible, quote, m["offset"].as_u64().map(|n| n as usize))
                .ok_or_else(|| err(409, "无法定位这段文字，请重新选中原文"))?;
            let original = block(&orig, &bid).ok_or_else(denied)?;
            anchor = shift(&visible, &text_of(original["html"].s()), Some(at), quote);
            ensure(
                anchor.is_some(),
                409,
                "受保护的内容无法添加引用，请调整选区",
            )?;
        }
        if let Some(v) = m.get("replacement") {
            ensure(
                !quote.is_empty() && parent.is_none(),
                422,
                "请先选中要修改的文字",
            )?;
            prop = Some(dump(
                &json!({"text":text(v,6000,true)?,"status":"pending","before":digest(b["html"].s())}),
            ));
        }
    } else {
        need(quote.is_empty() && m.get("replacement").is_none())?;
    }
    let cid = uid();
    let stamp = now();
    db.execute("INSERT INTO discussion(id,pid,author,bid,quote,body,created,updated,parent,proposal) VALUES(?,?,?,?,?,?,?,?,?,?)",params![cid,pid,u.id,(!bid.is_empty()).then_some(&bid),quote,body,stamp,stamp,parent,prop])?;
    if let Some(n) = anchor {
        db.execute(
            "INSERT INTO anchors VALUES(?,?,?,?)",
            params![cid, pid, bid, n],
        )?;
    }
    if let Some(link) = link {
        db.execute("INSERT INTO public_discussions VALUES(?,?)", [&cid, &link])?;
    }
    let mut recipients = HashMap::new();
    let kind = if prop.is_some() {
        "suggestion"
    } else {
        "comment"
    };
    for r in all(
        db,
        "SELECT user FROM watch WHERE pid=? AND mode IN ('all','comments')",
        [pid],
    )? {
        recipients.insert(r["user"].s().to_owned(), kind);
    }
    let owner = &s.cat.pages[pid].owner;
    if !found(
        db,
        "SELECT 1 FROM watch WHERE pid=? AND user=? AND mode='off'",
        [pid, owner],
    )? {
        recipients.insert(owner.clone(), kind);
    }
    if let Some(id) = parent {
        for r in all(
            db,
            "SELECT author FROM discussion WHERE id=? OR parent=?",
            [id, id],
        )? {
            recipients.insert(r["author"].s().into(), "reply");
        }
    }
    if !u.public() && body.contains('@') {
        let mut people = people(s, pid)?;
        people.sort_by_key(|r| std::cmp::Reverse(r["name"].s().chars().count()));
        let mut taken = vec![];
        for r in people {
            let name = r["name"].s();
            if name.is_empty() {
                continue;
            }
            for (pos, t) in body.match_indices(&format!("@{name}")) {
                if body.as_bytes()[..pos]
                    .last()
                    .is_some_and(|c| c.is_ascii_alphanumeric() || b"._%+-".contains(c))
                {
                    continue;
                }
                let end = pos + t.len();
                if taken.iter().any(|&(a, b)| pos < b && a < end) {
                    continue;
                }
                taken.push((pos, end));
                recipients.insert(r["id"].s().into(), "mention");
                break;
            }
        }
    }
    for (id, typ) in recipients {
        notify(s, pid, &id, typ, Some(&cid), "", 0)?;
    }
    Ok(json!({"id":cid}))
}
fn review(s: &Scope, pid: &str, m: &J) -> Result<J> {
    need(s.can_write(pid) && !s.u.public())?;
    let ids = m.get("ids").cloned().unwrap_or_else(|| json!([m["id"]]));
    ensure(
        (1..=100).contains(&ids.items().len())
            && map_strings(&ids).all(ident)
            && string_set(&ids).len() == ids.items().len(),
        422,
        "请选择 1 至 100 条建议",
    )?;
    let visible = discussion(s, pid)?;
    let mut p = project_page(s, raw(s.db, "pages", pid)?)?;
    let mut edits = HashMap::<String, Vec<_>>::new();
    for id in map_strings(&ids) {
        let item = visible["items"]
            .items()
            .iter()
            .find(|i| i["id"] == id)
            .ok_or_else(denied)?;
        let c = one(
            s.db,
            "SELECT * FROM discussion WHERE id=? AND pid=?",
            [id, pid],
        )?
        .ok_or_else(denied)?;
        let mut prop = if c["proposal"].yes() {
            parse(c["proposal"].s())?
        } else {
            J::Null
        };
        ensure(prop["status"] == "pending", 409, "该建议已处理")?;
        let status = if m["accept"].yes() {
            ensure(
                item["proposal"].yes()
                    && item["offset"].is_u64()
                    && block(&p, c["bid"].s()).is_some(),
                409,
                "原文已更新，无法直接接受建议",
            )?;
            edits.entry(c["bid"].s().into()).or_default().push((
                c["quote"].s().to_string(),
                prop["text"].s().to_string(),
                Some(item["offset"].n() as usize),
            ));
            "accepted"
        } else {
            "rejected"
        };
        prop["status"] = status.into();
        s.db.execute(
            "UPDATE discussion SET proposal=?,resolved=1 WHERE id=?",
            [dump(&prop), id.to_owned()],
        )?;
        notify(s, pid, c["author"].s(), status, Some(id), "", 0)?;
    }
    if !edits.is_empty() {
        for b in p["blocks"].list_mut()? {
            if let Some(swaps) = edits.get(b["id"].s()) {
                b["html"] = crate::rich::revise(b["html"].s(), swaps)?.into();
            }
        }
        p["updated"] = now().into();
        crate::store::save(
            s,
            &json!({"delta":{"pages":{(pid):p}},"versions":{"pages":{(pid):s.cat.page_rev(pid).ok_or_else(denied)?}},"label":"接受建议"}),
            true,
        )?;
    }
    Ok(json!({"count":ids.items().len()}))
}
pub fn comments(s: &Scope, cmd: &str, m: &J) -> Result<J> {
    let u = &s.u;
    let db = s.db;
    let pid = m["page"].s();
    let id = m["id"].s();
    if cmd == "inbox" {
        need(!u.public())?;
        if m["archiveRead"].yes() {
            db.execute(
                "UPDATE inbox SET archived=1 WHERE user=? AND seen=1 AND archived=0",
                [&u.id],
            )?;
        } else if !id.is_empty() {
            if !m["archive"].is_null() {
                db.execute(
                    "UPDATE inbox SET archived=? WHERE user=? AND id=?",
                    params![m["archive"].yes(), u.id, id],
                )?;
            } else if id == "all" {
                db.execute(
                    "UPDATE inbox SET seen=1 WHERE user=? AND due<=?",
                    params![u.id, now()],
                )?;
            } else {
                db.execute(
                    "UPDATE inbox SET seen=? WHERE user=? AND id=?",
                    params![m["seen"] != false, u.id, id],
                )?;
            }
        }
        return Ok(json!({"inbox":inbox(s)?}));
    }
    need(s.role(pid) > 0)?;
    match cmd {
        "discussion" => return discussion(s, pid),
        "watch" => {
            let mode = m["mode"].s();
            need(!u.public() && matches!(mode, "all" | "comments" | "mentions" | "off"))?;
            db.execute(
                "INSERT OR REPLACE INTO watch VALUES(?,?,?)",
                [pid, &u.id, mode],
            )?;
            return Ok(json!({}));
        }
        "reminder" => {
            let due = m["due"].n();
            need(!u.public() && (now()..253402300799000).contains(&due))?;
            notify(
                s,
                pid,
                &u.id,
                "reminder",
                None,
                text(&m["text"], 500, false)?,
                due,
            )?;
            return Ok(json!({}));
        }
        _ => (),
    }
    need(s.role(pid) >= COMMENT)?;
    if cmd == "comment" {
        return new_comment(s, pid, m);
    }
    if cmd == "review" {
        return review(s, pid, m);
    }
    let c = one(
        db,
        "SELECT * FROM discussion WHERE id=? AND pid=?",
        [id, pid],
    )?
    .ok_or_else(denied)?;
    need(
        discussion(s, pid)?["items"]
            .items()
            .iter()
            .any(|r| r["id"] == id),
    )?;
    match cmd {
        "reaction" => {
            let emoji = text(&m["emoji"], 10, false)?;
            need(matches!(
                emoji,
                "👍" | "❤️" | "🎉" | "👀" | "👏" | "😊" | "✅"
            ))?;
            let mut reacts = parse(c["reactions"].s())?;
            if !reacts[emoji].is_array() {
                reacts[emoji] = json!([]);
            }
            let list = reacts[emoji].list_mut()?;
            if list.iter().any(|v| v == &u.id) {
                list.retain(|v| v != &u.id)
            } else {
                list.push(u.id.clone().into())
            }
            if list.is_empty() {
                reacts.drop_key(emoji);
            }
            db.execute(
                "UPDATE discussion SET reactions=? WHERE id=?",
                params![dump(&reacts), id],
            )?;
        }
        "edit-comment" => {
            need(c["author"] == u.id)?;
            db.execute(
                "UPDATE discussion SET body=?,updated=? WHERE id=?",
                params![text(&m["body"], 6000, false)?, now(), id],
            )?;
        }
        "delete-comment" => {
            need(s.role(pid) == FULL || c["author"] == u.id)?;
            if s.role(pid) != FULL && found(db, "SELECT 1 FROM discussion WHERE parent=?", [id])? {
                db.execute(
                    "UPDATE discussion SET body='评论已删除',quote='',proposal=NULL WHERE id=?",
                    [id],
                )?;
                db.execute("DELETE FROM anchors WHERE cid=?", [id])?;
            } else {
                db.execute("DELETE FROM inbox WHERE cid IN (SELECT id FROM discussion WHERE id=? OR parent=?)",[id,id])?;
                db.execute("DELETE FROM discussion WHERE id=? OR parent=?", [id, id])?;
            }
        }
        "resolve" => {
            need(c["author"] == u.id || s.can_write(pid) && !u.public())?;
            db.execute(
                "UPDATE discussion SET resolved=? WHERE id=?",
                params![m.get("done").is_none_or(J::yes), id],
            )?;
        }
        _ => return Err(err(422, "不支持的操作")),
    }
    Ok(json!({}))
}

//! Only the account-independent page index may be reused across requests.
//! It is tied to a committed (access epoch, revision), never to a timer.
use crate::{auth::Actor, common::*, site::Site};
use indexmap::IndexMap;
use std::cell::RefCell;
#[derive(Clone, PartialEq)]
pub struct Page {
    pub owner: String,
    pub dbid: String,
    pub parent: String,
    pub space: String,
    pub inherit: bool,
    pub trash: bool,
}
#[derive(Clone)]
pub struct Table {
    pub page: String,
    pub rev: i64,
}
pub struct Catalog {
    pub epoch: i64,
    pub rev: i64,
    // Structural data is shared by snapshots while a normal text edit
    // only copies one contiguous revision vector, not every page ID, owner
    // and parent string. Slots match the insertion order in pages.
    pub pages: Arc<IndexMap<String, Page>>,
    pub page_revs: Vec<i64>,
    pub dbs: IndexMap<String, Table>,
    pub rules: HashMap<String, J>,
    pub assignments: HashMap<String, Vec<String>>,
    pub ai_private: HashSet<String>,
}
fn field(r: &rusqlite::Row<'_>, idx: usize) -> rusqlite::Result<String> {
    Ok(r.get::<_, Option<String>>(idx)?.unwrap_or_default())
}
impl Catalog {
    pub fn page_rev(&self, key: &str) -> Option<i64> {
        self.pages.get_index_of(key).map(|i| self.page_revs[i])
    }
    fn read(site: &Site, db: &Db) -> Result<Arc<Self>> {
        let epoch = meta(db, "access")?.parse::<i64>().map_err(|_| internal())?;
        let rev = current(db)?;
        let key = (epoch, rev);
        let mut lock = site.catalog.lock().map_err(|_| internal())?;
        let cache = lock.as_ref();
        if let Some(old) = cache.filter(|c| (c.epoch, c.rev) == key) {
            return Ok(old.clone());
        }
        let prev = cache.filter(|c| c.epoch == epoch && c.rev < rev);
        let since = prev.map_or(-1, |v| v.rev);
        let mut pages = prev.map(|v| v.pages.clone()).unwrap_or_default();
        let mut page_revs = prev.map(|v| v.page_revs.clone()).unwrap_or_default();
        let mut dbs = prev.map(|v| v.dbs.clone()).unwrap_or_default();
        // Without an index hint SQLite can choose to scan every page in
        // sidebar order just to find a single edited block.
        let mut st = db.prepare_cached(if prev.is_some(){
            "SELECT id,owner,dbid,parent,space,inherit,trash,rev FROM pages INDEXED BY rev_page_index WHERE rev>? ORDER BY sort,rowid"
        }else{
            "SELECT id,owner,dbid,parent,space,inherit,trash,rev FROM pages WHERE rev>? ORDER BY sort,rowid"
        })?;
        let mut rows = st.query([since])?;

        while let Some(r) = rows.next()? {
            let id: String = r.get(0)?;
            let p = Page {
                owner: field(r, 1)?,
                dbid: field(r, 2)?,
                parent: field(r, 3)?,
                space: field(r, 4)?,
                inherit: r.get(5)?,
                trash: r.get(6)?,
            };

            let last = r.get(7)?;
            if let Some((slot, _, previous)) = pages.get_full(&id) {
                if previous != &p {
                    Arc::make_mut(&mut pages).insert(id, p);
                }
                page_revs[slot] = last;
            } else {
                Arc::make_mut(&mut pages).insert(id, p);
                page_revs.push(last);
            }
        }
        let mut st = db.prepare_cached("SELECT id,page,rev FROM dbs WHERE rev>? ORDER BY rowid")?;
        let mut rows = st.query([since])?;
        while let Some(r) = rows.next()? {
            dbs.insert(
                r.get(0)?,
                Table {
                    page: r.get(1)?,
                    rev: r.get(2)?,
                },
            );
        }
        let mut rules = HashMap::new();
        let mut assignments = prev.map(|p| p.assignments.clone()).unwrap_or_default();
        for row in all(db, "SELECT dbid,data FROM rules", [])? {
            let rule = parse(row["data"].s())?;
            let did = row["dbid"].s();
            let col = rule["person"].s();
            if !col.is_empty() {
                let mut q=db.prepare_cached("SELECT p.id,coalesce(c.user,p.owner),p.data FROM pages p LEFT JOIN creators c ON c.pid=p.id WHERE p.dbid=? AND p.rev>?")?;
                let mut rows = q.query(params![did, since])?;
                while let Some(r) = rows.next()? {
                    let who = if col == "@creator" {
                        vec![r.get(1)?]
                    } else {
                        let p = parse(r.get_ref(2)?.as_str().map_err(|_| internal())?)?;
                        map_strings(&p["props"][col]).map(str::to_owned).collect()
                    };
                    assignments.insert(r.get(0)?, who);
                }
            }
            rules.insert(did.to_owned(), rule);
        }
        let mut ai_private = HashSet::new();
        for x in db
            .prepare_cached("SELECT pid FROM ai_private")?
            .query_map([], |r| r.get(0))?
        {
            ai_private.insert(x?);
        }
        let index = Arc::new(Self {
            epoch,
            rev,
            pages,
            page_revs,
            dbs,
            rules,
            assignments,
            ai_private,
        });
        // Only read transactions may publish. A rolled-back transaction must never be observable.
        if matches!(
            db.transaction_state(None)?,
            rusqlite::TransactionState::Read
        ) && lock.as_ref().is_none_or(|v| (v.epoch, v.rev) < key)
        {
            *lock = Some(index.clone());
        }
        Ok(index)
    }
}
#[derive(Default)]
pub struct Visibility {
    pub pages: HashSet<String>,
    pub dbs: HashSet<String>,
}
pub struct Scope<'a> {
    pub visible: Option<Visibility>,
    pub db: &'a Db,
    pub site: &'a Site,
    pub u: Actor,
    pub cat: Arc<Catalog>,
    pub spaces: HashMap<String, i64>,
    pub grants: HashMap<String, i64>,
    pub link: J,
    pub outgoing: HashSet<String>,
    pub published: HashMap<String, i64>,
    roles: RefCell<HashMap<String, i64>>,
    cols: RefCell<HashMap<String, Arc<IndexMap<String, J>>>>,
}
impl<'a> Scope<'a> {
    pub fn new(site: &'a Site, db: &'a Db, u: Actor) -> Result<Self> {
        Self::from_catalog(site, db, u, Catalog::read(site, db)?, None)
    }
    pub fn for_user(&self, u: Actor) -> Result<Self> {
        Self::from_catalog(self.site, self.db, u, self.cat.clone(), None)
    }
    pub fn preview(&self, link: J) -> Result<Self> {
        Self::from_catalog(
            self.site,
            self.db,
            Actor {
                id: "preview-anonymous".into(),
                name: "访客".into(),
                kind: "anonymous".into(),
                ..Default::default()
            },
            self.cat.clone(),
            Some(link),
        )
    }
    fn from_catalog(
        site: &'a Site,
        db: &'a Db,
        u: Actor,
        cat: Arc<Catalog>,
        preview: Option<J>,
    ) -> Result<Self> {
        let mut spaces = HashMap::new();
        let mut grants: HashMap<String, i64> = HashMap::new();
        let mut outgoing = HashSet::new();
        let mut published = HashMap::new();
        if u.member() {
            for x in db
                .prepare_cached("SELECT space,role FROM membership WHERE user=?")?
                .query_map([&u.id], |r| Ok((r.get(0)?, r.get(1)?)))?
            {
                let (k, v) = x?;
                spaces.insert(k, v);
            }
            let out="SELECT DISTINCT a.pid FROM acl a CROSS JOIN pages p ON a.pid=p.id WHERE p.owner=? AND a.subject!=p.owner AND a.role>0 AND (a.subject='members' OR EXISTS(SELECT 1 FROM users u WHERE u.id=a.subject AND u.disabled=0 AND u.kind!='anonymous') OR EXISTS(SELECT 1 FROM spaces s WHERE s.id=a.subject))";
            for r in db.prepare_cached(out)?.query_map([&u.id], |r| r.get(0))? {
                outgoing.insert(r?);
            }
            for r in db.prepare_cached("SELECT l.pid,l.expires FROM links l CROSS JOIN pages p ON p.id=l.pid WHERE p.owner=? AND l.expires>?")?.query_map(params![u.id,now()],|r|Ok((r.get(0)?,r.get(1)?)))?{let (k,v)=r?;published.insert(k,v);}
        }
        let link = if u.public() {
            if let Some(link) = preview {
                link
            } else {
                one(db,"SELECT id,pid,role,children,records,uploads FROM links WHERE id=? AND expires>?",params![u.share,now()])?.ok_or_else(||err(410,"分享链接已关闭或过期"))?
            }
        } else {
            let mut q = db.prepare_cached("SELECT pid,subject,role FROM acl")?;
            let mut rows = q.query([])?;
            while let Some(r) = rows.next()? {
                let sub: String = r.get(1)?;
                if sub == u.id || spaces.contains_key(&sub) || sub == "members" && u.member() {
                    let entry = grants.entry(r.get(0)?).or_default();
                    *entry = (*entry).max(r.get(2)?);
                }
            }
            J::Null
        };
        let s = Self {
            visible: None,
            site,
            db,
            u,
            cat,
            link,
            spaces,
            grants,
            outgoing,
            published,
            roles: RefCell::default(),
            cols: RefCell::default(),
        };
        if s.u.public() {
            let pid = s.link["pid"].s();
            ensure(
                s.cat.pages.contains_key(pid) && !s.hidden(pid),
                410,
                "页面已移除",
            )?;
        }
        Ok(s)
    }
    pub fn hidden(&self, pid: &str) -> bool {
        let mut chain = self.cat.pages.get(pid);
        for _ in 0..=140 {
            let Some(p) = chain else {
                return false;
            };
            if p.trash {
                return true;
            }
            if p.parent.is_empty() {
                return false;
            }
            chain = self.cat.pages.get(&p.parent);
        }
        true
    }
    pub fn role(&self, pid: &str) -> i64 {
        if self
            .visible
            .as_ref()
            .is_some_and(|p| !p.pages.contains(pid))
        {
            return 0;
        }
        self.resolve(pid, 0)
    }
    fn resolve(&self, pid: &str, depth: u8) -> i64 {
        if pid.is_empty() || depth > 140 {
            return 0;
        }
        let Some(r) = self.cat.pages.get(pid) else {
            return 0;
        };
        if !self.u.public() && r.owner == self.u.id && self.u.member() {
            return FULL;
        }
        if let Some(v) = self.roles.borrow().get(pid) {
            return *v;
        }
        self.roles.borrow_mut().insert(pid.to_owned(), 0);
        let mut role = if self.u.public() {
            if r.trash {
                0
            } else if self.link["pid"] == pid {
                self.link["role"].n()
            } else if r.inherit
                && self.link[if r.dbid.is_empty() {
                    "children"
                } else {
                    "records"
                }]
                .yes()
            {
                self.resolve(&r.parent, depth + 1)
            } else {
                0
            }
        } else {
            let inherited = if r.parent.is_empty() {
                self.spaces.get(&r.space).copied().unwrap_or(0)
            } else if r.inherit {
                self.resolve(&r.parent, depth + 1)
            } else {
                0
            };
            inherited
                .max(self.grants.get(pid).copied().unwrap_or(0))
                .min(if self.u.member() { FULL } else { EDIT })
        };
        if role < FULL {
            if let Some(rule) = self.cat.rules.get(&r.dbid).filter(|v| v["person"].yes()) {
                if self.assigned(pid)
                    && !self.u.public()
                    && (rule["person"] != "@creator" || role != 0)
                {
                    role = role.max(rule["assigned"].as_i64().unwrap_or(CONTENT));
                } else if rule["onlyAssigned"].yes() && !self.grants.contains_key(pid) {
                    role = 0;
                }
            }
            if role != 0 && (r.trash || !r.parent.is_empty() && self.hidden(&r.parent)) {
                role = 0;
            }
        }
        self.roles.borrow_mut().insert(pid.to_owned(), role);
        role
    }
    pub fn assigned(&self, id: &str) -> bool {
        self.cat
            .assignments
            .get(id)
            .is_some_and(|ids| ids.contains(&self.u.id))
    }
    pub fn db_role(&self, did: &str) -> i64 {
        if self.visible.as_ref().is_some_and(|p| !p.dbs.contains(did)) {
            return 0;
        }
        let Some(d) = self.cat.dbs.get(did) else {
            return 0;
        };
        if self.u.public() && (!self.link["records"].yes() || self.hidden(&d.page)) {
            return 0;
        }
        self.resolve(&d.page, 0)
    }
    pub fn column(&self, did: &str, key: &str) -> i64 {
        let Some(d) = self.cat.dbs.get(did) else {
            return FULL;
        };
        if self.resolve(&d.page, 0) == FULL {
            return FULL;
        }
        let Some(rule) = self.cat.rules.get(did) else {
            return EDIT;
        };
        let c = &rule["columns"][key];
        let mut level = c["default"].as_i64().unwrap_or(EDIT);
        for subject in std::iter::once(&self.u.id).chain(self.spaces.keys()) {
            level = level.max(c["grants"][subject].n());
        }
        level.min(if rule["person"] == key { VIEW } else { EDIT })
    }
    pub fn columns(&self, did: &str) -> Result<Arc<IndexMap<String, J>>> {
        if let Some(cols) = self.cols.borrow().get(did) {
            return Ok(cols.clone());
        }
        let data = raw(self.db, "dbs", did)?;
        let cols = Arc::new(
            data["columns"]
                .items()
                .iter()
                .map(|c| (c["id"].s().to_string(), c.clone()))
                .collect::<IndexMap<_, _>>(),
        );
        self.cols.borrow_mut().insert(did.into(), cols.clone());
        Ok(cols)
    }
    pub fn can_write(&self, pid: &str) -> bool {
        self.role(pid)
            >= if self.cat.pages.get(pid).is_some_and(|p| !p.dbid.is_empty()) {
                CONTENT
            } else {
                EDIT
            }
    }
    pub fn can_upload(&self) -> bool {
        (!self.u.public() || self.link["uploads"].yes())
            && (self.u.member() || self.cat.pages.keys().any(|k| self.can_write(k)))
    }
    pub fn ai_ok(&self, pid: &str) -> bool {
        if self.u.public() || self.role(pid) == 0 || self.hidden(pid) {
            return false;
        }
        if self.cat.ai_private.is_empty() {
            return true;
        }
        let mut p = pid;
        while let Some(r) = self.cat.pages.get(p) {
            if self.cat.ai_private.contains(p) {
                return false;
            }
            p = &r.parent;
        }
        true
    }
    pub fn area(&self, pid: &str) -> String {
        let mut cur = pid;
        let mut shared = false;
        for _ in 0..=140 {
            let Some(p) = self.cat.pages.get(cur) else {
                break;
            };
            if self.spaces.contains_key(&p.space) {
                return p.space.clone();
            }
            shared |= self.outgoing.contains(cur) || self.published.contains_key(cur);
            if !p.inherit || self.role(&p.parent) == 0 {
                return if shared || p.owner != self.u.id {
                    "shared"
                } else {
                    "mine"
                }
                .into();
            }
            cur = &p.parent;
        }
        "shared".into()
    }
}

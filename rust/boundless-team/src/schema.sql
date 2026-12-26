-- Mirrors the existing Python team schema. No migration needed.
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
INSERT OR IGNORE INTO meta VALUES ('access','1'),('name','无界笔记');
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
 salt BLOB, verifier BLOB, scheme TEXT, disabled INTEGER DEFAULT 0, created INTEGER,
 prefs TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS sessions (
 sid TEXT PRIMARY KEY, user TEXT, expires INTEGER, issued INTEGER, share TEXT DEFAULT '', agent TEXT);
CREATE INDEX IF NOT EXISTS sess_owner ON sessions(user);
CREATE TABLE IF NOT EXISTS invites (
 hash TEXT PRIMARY KEY, creator TEXT, pid TEXT, kind TEXT, role INTEGER, expires INTEGER, created INTEGER, team TEXT);
CREATE TABLE IF NOT EXISTS spaces (
 id TEXT PRIMARY KEY, name TEXT, owner TEXT, visibility TEXT, kind TEXT, default_role INTEGER);
CREATE TABLE IF NOT EXISTS membership (space TEXT,user TEXT,role INTEGER,PRIMARY KEY(space,user));
CREATE TABLE IF NOT EXISTS space_requests (space TEXT,user TEXT,created INTEGER,PRIMARY KEY(space,user));
CREATE TABLE IF NOT EXISTS creators (pid TEXT PRIMARY KEY,user TEXT);
CREATE TABLE IF NOT EXISTS public_discussions (cid TEXT PRIMARY KEY,link TEXT);
CREATE TABLE IF NOT EXISTS acl (pid TEXT, subject TEXT, role INTEGER, PRIMARY KEY(pid,subject));
CREATE TABLE IF NOT EXISTS links (
 id TEXT PRIMARY KEY, hash TEXT UNIQUE, creator TEXT, pid TEXT UNIQUE, role INTEGER,
 children INTEGER, records INTEGER, uploads INTEGER, expires INTEGER, created INTEGER, url BLOB);
CREATE TABLE IF NOT EXISTS requests (pid TEXT,user TEXT,created INTEGER,PRIMARY KEY(pid,user));
CREATE TABLE IF NOT EXISTS pages (
 id TEXT PRIMARY KEY, parent TEXT, dbid TEXT, owner TEXT, space TEXT, inherit INTEGER DEFAULT 1,
 trash INTEGER DEFAULT 0, sort INTEGER, rev INTEGER, data TEXT);
CREATE INDEX IF NOT EXISTS parent_index ON pages(parent);
CREATE INDEX IF NOT EXISTS row_index ON pages(dbid);
CREATE INDEX IF NOT EXISTS sort_index ON pages(sort);
CREATE INDEX IF NOT EXISTS rev_page_index ON pages(rev);
CREATE TABLE IF NOT EXISTS dbs (id TEXT PRIMARY KEY, page TEXT, rev INTEGER, data TEXT);
CREATE INDEX IF NOT EXISTS rev_db_index ON dbs(rev);
CREATE TABLE IF NOT EXISTS rules (dbid TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS events (
 rev INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, stamp INTEGER, label TEXT);
CREATE TABLE IF NOT EXISTS versions (
 kind TEXT, id TEXT, rev INTEGER, data BLOB, PRIMARY KEY(kind,id,rev));
CREATE TABLE IF NOT EXISTS rich (
 pid TEXT,bid TEXT,rev INTEGER,epoch INTEGER,state BLOB, PRIMARY KEY(pid,bid,rev));
CREATE TABLE IF NOT EXISTS receipts (uid TEXT, request TEXT, fingerprint TEXT, result TEXT, PRIMARY KEY(uid,request));
CREATE TABLE IF NOT EXISTS public_usage (link TEXT,size INTEGER,stamp INTEGER);
CREATE INDEX IF NOT EXISTS link_usage ON public_usage(link,stamp);
CREATE INDEX IF NOT EXISTS expired_usage ON public_usage(stamp);
CREATE TABLE IF NOT EXISTS job_notices (notice TEXT PRIMARY KEY,chat TEXT);
CREATE TABLE IF NOT EXISTS media (asset TEXT, user TEXT, stamp INTEGER, PRIMARY KEY(asset,user));
CREATE TABLE IF NOT EXISTS refs (pid TEXT,asset TEXT,PRIMARY KEY(pid,asset));
CREATE INDEX IF NOT EXISTS asset_index ON refs(asset);
CREATE TABLE IF NOT EXISTS version_refs (pid TEXT,asset TEXT,rev INTEGER,PRIMARY KEY(pid,asset,rev));
CREATE INDEX IF NOT EXISTS version_asset_index ON version_refs(asset);
CREATE TABLE IF NOT EXISTS discussion (
 id TEXT PRIMARY KEY,pid TEXT,author TEXT,bid TEXT,quote TEXT,body TEXT,created INTEGER,
 updated INTEGER,parent TEXT,resolved INTEGER DEFAULT 0,reactions TEXT DEFAULT '{}',proposal TEXT);
CREATE INDEX IF NOT EXISTS thread_index ON discussion(pid);
CREATE TABLE IF NOT EXISTS anchors (cid TEXT PRIMARY KEY,pid TEXT,bid TEXT,pos INTEGER);
CREATE INDEX IF NOT EXISTS anchor_blocks ON anchors(pid,bid);
CREATE TRIGGER IF NOT EXISTS anchor_cleanup AFTER DELETE ON discussion BEGIN
    DELETE FROM anchors WHERE cid=OLD.id;
    DELETE FROM public_discussions WHERE cid=OLD.id;
END;
CREATE TABLE IF NOT EXISTS watch (pid TEXT, user TEXT, mode TEXT, PRIMARY KEY(pid,user));
CREATE TABLE IF NOT EXISTS inbox (
 id TEXT PRIMARY KEY, user TEXT, pid TEXT, cid TEXT, sender TEXT, kind TEXT, created INTEGER,
 seen INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, due INTEGER DEFAULT 0, msg TEXT);
CREATE INDEX IF NOT EXISTS notify_index ON inbox(user,created);
CREATE TRIGGER IF NOT EXISTS job_notice_cleanup AFTER DELETE ON inbox BEGIN
    DELETE FROM job_notices WHERE notice=OLD.id;
END;
CREATE TABLE IF NOT EXISTS apikeys (hash TEXT PRIMARY KEY,user TEXT,name TEXT,scope INTEGER,created INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS providers (id TEXT PRIMARY KEY,user TEXT,name TEXT,base TEXT,secret BLOB,models TEXT,updated INTEGER);
CREATE TABLE IF NOT EXISTS ai_prefs (user TEXT PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS skills (id TEXT PRIMARY KEY,user TEXT,name TEXT,prompt TEXT,options TEXT,edited INTEGER);
CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY,user TEXT,name TEXT,pinned INTEGER DEFAULT 0,data BLOB,edited INTEGER);
CREATE TABLE IF NOT EXISTS portrait_images (
    user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version TEXT NOT NULL, png BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_page_consent (
    user TEXT NOT NULL, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    pid TEXT NOT NULL, access INTEGER NOT NULL, audience TEXT NOT NULL,
    PRIMARY KEY(user,chat,pid)
);
CREATE TABLE IF NOT EXISTS ai_attempts (
    id TEXT PRIMARY KEY, user TEXT NOT NULL, chat TEXT NOT NULL, started INTEGER NOT NULL,
    mode TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_attempt_chat ON ai_attempts(chat,started);
CREATE INDEX IF NOT EXISTS ai_attempt_expiry ON ai_attempts(started);
CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY,user TEXT,created INTEGER,data BLOB);
CREATE TABLE IF NOT EXISTS model_usage (user TEXT,agent TEXT,category TEXT,stamp INTEGER);
CREATE INDEX IF NOT EXISTS usage_user_index ON model_usage(user,stamp);
CREATE INDEX IF NOT EXISTS usage_expiry_index ON model_usage(stamp);
CREATE TABLE IF NOT EXISTS ai_undo (id TEXT PRIMARY KEY,user TEXT,created INTEGER,data BLOB);
CREATE TABLE IF NOT EXISTS plan_chat (id TEXT PRIMARY KEY,user TEXT,chat TEXT);
CREATE TABLE IF NOT EXISTS ai_private (pid TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY,user TEXT,name TEXT,settings TEXT,updated INTEGER);
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY,agent TEXT,created INTEGER,status TEXT,info TEXT,done INTEGER);
CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY,user TEXT,action TEXT,target TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT DEFAULT '',
  owner TEXT NOT NULL,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_clients(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_requests(
    id TEXT PRIMARY KEY, browser TEXT NOT NULL, client TEXT NOT NULL, redirect TEXT NOT NULL,
    resource TEXT NOT NULL, challenge TEXT NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_codes(
    hash TEXT PRIMARY KEY, client TEXT NOT NULL, redirect TEXT NOT NULL, user TEXT NOT NULL,
    connection TEXT NOT NULL, resource TEXT NOT NULL, challenge TEXT NOT NULL,
    expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS oauth_tokens(
    access TEXT PRIMARY KEY, refresh TEXT UNIQUE NOT NULL, user TEXT NOT NULL, client TEXT NOT NULL,
    connection TEXT NOT NULL, resource TEXT NOT NULL, expires INTEGER NOT NULL, deadline INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS oauth_token_connection ON oauth_tokens(connection);
CREATE INDEX IF NOT EXISTS oauth_code_connection ON oauth_codes(connection);
CREATE INDEX IF NOT EXISTS oauth_token_deadline ON oauth_tokens(deadline);
CREATE INDEX IF NOT EXISTS oauth_pending_expiry ON oauth_requests(expires);
CREATE INDEX IF NOT EXISTS oauth_code_expiry ON oauth_codes(expires);

CREATE TABLE IF NOT EXISTS mcp_grants (
 id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT NOT NULL, client TEXT NOT NULL,
 token_hash TEXT UNIQUE, grant_json TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mcp_grant_user ON mcp_grants(user);
CREATE TRIGGER IF NOT EXISTS mcp_pat_delete AFTER DELETE ON apikeys BEGIN
 DELETE FROM mcp_grants WHERE token_hash=OLD.hash;
END;

CREATE TABLE IF NOT EXISTS mcp_actions (
 id TEXT PRIMARY KEY, user TEXT NOT NULL, tool TEXT NOT NULL, status TEXT NOT NULL,
 created INTEGER NOT NULL, updated INTEGER NOT NULL, data BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_by_user ON mcp_actions(user,created);
CREATE TABLE IF NOT EXISTS mcp_uploads (
 user TEXT NOT NULL, client TEXT NOT NULL, asset TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(user,client,asset)
);
CREATE TABLE IF NOT EXISTS agent_runs (
        id TEXT PRIMARY KEY, agent TEXT NOT NULL, runner TEXT NOT NULL,
        started INTEGER NOT NULL, status TEXT NOT NULL, done INTEGER, chat TEXT, plan TEXT
    );
CREATE INDEX IF NOT EXISTS runs_agent ON agent_runs(agent,started);
CREATE INDEX IF NOT EXISTS runs_runner ON agent_runs(runner,started);
CREATE INDEX IF NOT EXISTS runs_plan ON agent_runs(plan);

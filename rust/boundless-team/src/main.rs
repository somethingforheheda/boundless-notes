#![forbid(unsafe_code)]
//! Rust HTTP server for the existing Boundless team database.
mod admin;
mod auth;
mod common;
mod dispatch;
mod files;
mod grants;
mod http;
mod live;
mod markdown;
mod mcp;
mod oauth;
mod overlay;
mod preferences;
mod projection;
mod reach;
mod refs;
mod review;
mod rich;
mod schema;
mod scope;
mod sharing;
mod site;
mod social;
mod store;
mod tool_api;
mod tool_db;
mod tool_scope;
mod tool_write;
mod worker;
mod workspaces;

use common::*;
use site::{Config, Site};
use tokio::{
    net::TcpListener,
    signal::unix::{signal, SignalKind},
};
#[cfg(target_env = "musl")]
#[global_allocator]
static ALLOC: mimalloc::MiMalloc = mimalloc::MiMalloc;
fn main() {
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(10)
        .enable_all()
        .build()
        .expect("runtime");
    if let Err(Problem(code, _)) = rt.block_on(run()) {
        eprintln!("Team startup or service failure ({code}). Check arguments, paths, assets, worker status and database.");
        std::process::exit(1);
    }
}
async fn run() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let mut web = 29664u16;
    let mut cli = None;
    let mut origin = String::new();
    let mut data = PathBuf::from(".team-data");
    let mut base = std::env::current_dir()?;
    let mut lab = false;
    let mut python = None;
    let mut launcher = None;
    while let Some(key) = args.next() {
        if key == "--lab" {
            lab = true;
            continue;
        }
        let value = args.next().ok_or_else(invalid)?;
        match key.as_str() {
            "--ai-python" => python = Some(PathBuf::from(value)),
            "--worker-launcher" => launcher = Some(PathBuf::from(value)),
            "--port" | "--web-port" => web = value.parse().map_err(|_| invalid())?,
            "--cli-port" => cli = Some(value.parse::<u16>().map_err(|_| invalid())?),
            "--origin" => origin = value.trim_end_matches('/').to_ascii_lowercase(),
            "--data" => data = PathBuf::from(value),
            "--root" => base = PathBuf::from(value),
            _ => return Err(invalid()),
        }
    }
    need(web >= 1024 && cli.is_none_or(|p| p >= 1024 && p != web))?;
    let local = format!("http://127.0.0.1:{web}");
    if origin.is_empty() {
        origin = local.clone();
    }
    let secure = origin.starts_with("https://");
    let parsed = origin.parse::<axum::http::Uri>().map_err(|_| invalid())?;
    let host = parsed.authority().ok_or_else(invalid)?.as_str().to_string();
    if secure {
        need(
            !lab && cli.is_some()
                && origin == format!("https://{host}")
                && host
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b".:-".contains(&b))
                && host.split(':').next().is_some_and(|s| {
                    s.split('.').all(|v| {
                        !v.is_empty() && v.len() <= 63 && !v.starts_with('-') && !v.ends_with('-')
                    })
                }),
        )?;
    } else {
        need(origin == local || lab && origin == "http://testserver")?;
    }
    let service = match python {
        Some(python) => Some(worker::Worker {
            python,
            launcher,
            dir: worker::PrivateDir::new()?,
        }),
        None => None,
    };
    let socket = service.as_ref().map(|svc| svc.dir.socket());
    let base = base.canonicalize()?;
    let cfg = Config {
        origin,
        host,
        secure,
        web,
        cli,
        remote_mcp: std::env::var("BOUNDLESS_REMOTE_MCP").as_deref() != Ok("0"),
        lab,
        base,
        max_file: std::env::var("INK_MAX_FILE_BYTES")
            .map_or(Ok(0), |s| s.parse().map_err(|_| invalid()))?,
        socket,
    };
    let site = Site::open(data, String::new(), !secure)?;
    if secure {
        let db = site.db()?;
        need(
            found(
                &db,
                "SELECT 1 FROM users WHERE kind='owner' AND disabled=0 AND verifier IS NOT NULL",
                [],
            )? && !found(&db, "SELECT 1 FROM meta WHERE k='claim'", [])?,
        )?;
    }
    let app = http::App::init(cfg, site)?;
    let stop = tokio_util::sync::CancellationToken::new();
    let web = TcpListener::bind(("127.0.0.1", app.cfg.web)).await?;
    let cli = match app.cfg.cli {
        Some(p) => Some(TcpListener::bind(("127.0.0.1", p)).await?),
        None => None,
    };
    let mut term = signal(SignalKind::terminate())?;
    let mut int = signal(SignalKind::interrupt())?;
    let handle = if let Some(worker) = service {
        Some(worker.start(app.clone(), stop.clone()).await?)
    } else {
        None
    };
    let mut tasks = tokio::task::JoinSet::new();
    for (listen, cli) in [(Some(web), false), (cli, true)] {
        if let Some(listener) = listen {
            let shutdown = stop.clone();
            let routes = http::routes(app.clone(), cli);
            tasks.spawn(async move {
                axum::serve(listener, routes)
                    .with_graceful_shutdown(shutdown.cancelled_owned())
                    .await
            });
        }
    }
    println!("Boundless Team · Rust · ready");
    tokio::select! {_=term.recv()=>(),_=int.recv()=>(),_=tasks.join_next()=>return Err(internal())}
    stop.cancel();
    let _ = tokio::time::timeout(Duration::from_secs(15), async {
        while tasks.join_next().await.is_some() {}
    })
    .await;
    if let Some(t) = handle {
        let _ = t.await;
    }
    Ok(())
}

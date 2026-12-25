#![forbid(unsafe_code)]

use boundless_core::server::{serve_standalone, ServerConfig};
use boundless_core::store::{now_ms, Limits, Store};
use std::env;
use std::path::PathBuf;

#[tokio::main]
async fn main() {
    let args: Vec<String> = env::args().collect();
    let mode = args.get(1).cloned().unwrap_or_else(|| "private".into());
    let mut port: u16 = if mode == "browser" { 18643 } else { 18644 };
    let mut data_dir = PathBuf::from("./data");
    let mut web_dir = PathBuf::from("./public");
    let mut web_host: Option<String> = None;
    let mut web_port: u16 = 18645;
    let mut public_bind = false;
    let mut ai_url: Option<String> = env::var("BOUNDLESS_AI_URL").ok().filter(|s| !s.is_empty());
    let mut backup_out: Option<PathBuf> = None;

    let mut i = 2;
    while i < args.len() {
        match args[i].as_str() {
            "--port" if i + 1 < args.len() => {
                port = args[i + 1].parse().expect("valid --port");
                i += 2;
            }
            "--data" if i + 1 < args.len() => {
                data_dir = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--web" if i + 1 < args.len() => {
                web_dir = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--web-host" if i + 1 < args.len() => {
                web_host = Some(args[i + 1].clone());
                i += 2;
            }
            "--web-port" if i + 1 < args.len() => {
                web_port = args[i + 1].parse().expect("valid --web-port");
                i += 2;
            }
            "--public-bind" if i + 1 < args.len() => {
                public_bind = args[i + 1] == "0.0.0.0";
                i += 2;
            }
            "--ai-url" if i + 1 < args.len() => {
                ai_url = Some(args[i + 1].clone());
                i += 2;
            }
            "--out" if i + 1 < args.len() => {
                backup_out = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            _ => i += 1,
        }
    }

    let limits = Limits::from_env();
    if mode == "backup" {
        let store = Store::open(data_dir.clone(), limits).expect("open store for backup");
        let target = backup_out.unwrap_or_else(|| {
            data_dir
                .join("backups")
                .join(format!("rust-backup-{}", now_ms()))
        });
        let info = store.backup_snapshot(&target).expect("backup snapshot");
        println!("{}", serde_json::to_string_pretty(&info).unwrap());
        return;
    }

    let cfg = ServerConfig {
        mode,
        port,
        data_dir,
        web_dir,
        web_host,
        web_port,
        public_bind,
        ai_url,
        limits,
    };
    if let Err(err) = serve_standalone(cfg).await {
        eprintln!("{err}");
        std::process::exit(2);
    }
}

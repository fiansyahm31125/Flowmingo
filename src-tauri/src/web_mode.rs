use crate::mcp::{McpSharedState, WORKSPACE_UPDATED_EVENT, normalize_workspace_state};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    net::{Ipv4Addr, Ipv6Addr, SocketAddr, SocketAddrV4, SocketAddrV6, TcpListener as StdTcpListener},
    path::{Path, PathBuf},
    sync::{
        Arc, RwLock,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, State};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{Mutex, broadcast, watch},
    time::timeout,
};

pub const DEFAULT_WEB_MODE_PORT: u16 = 4325;
const FALLBACK_PORT_SPAN: u16 = 20;
const MAX_HEADER_BYTES: usize = 64 * 1024;
const MAX_BODY_BYTES: usize = 16 * 1024 * 1024;
const IO_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct WebModeConfig {
    #[serde(default)]
    enabled: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebModeStatus {
    pub enabled: bool,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub bind_address: &'static str,
}

impl WebModeStatus {
    fn inactive() -> Self {
        Self {
            enabled: false,
            port: None,
            url: None,
            bind_address: "127.0.0.1",
        }
    }

    fn active(port: u16) -> Self {
        Self {
            enabled: true,
            port: Some(port),
            url: Some(format!("http://localhost:{port}")),
            bind_address: "127.0.0.1",
        }
    }
}

struct RunningWebMode {
    port: u16,
    shutdown_tx: watch::Sender<bool>,
    task: tauri::async_runtime::JoinHandle<()>,
}

pub struct WebModeManager {
    config_path: PathBuf,
    mcp_state: Arc<McpSharedState>,
    app: RwLock<Option<AppHandle>>,
    version: AtomicU64,
    events: broadcast::Sender<u64>,
    running: Mutex<Option<RunningWebMode>>,
    config: Mutex<WebModeConfig>,
}

impl WebModeManager {
    pub fn load(config_path: PathBuf, mcp_state: Arc<McpSharedState>) -> Arc<Self> {
        let config = std::fs::read(&config_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<WebModeConfig>(&bytes).ok())
            .unwrap_or_default();
        let (events, _) = broadcast::channel(64);
        Arc::new(Self {
            config_path,
            mcp_state,
            app: RwLock::new(None),
            version: AtomicU64::new(1),
            events,
            running: Mutex::new(None),
            config: Mutex::new(config),
        })
    }

    pub fn attach_app(&self, app: AppHandle) {
        if let Ok(mut guard) = self.app.write() {
            *guard = Some(app);
        }
    }

    pub async fn persisted_enabled(&self) -> bool {
        self.config.lock().await.enabled
    }

    pub fn notify_workspace_changed(&self) {
        let next = self.version.fetch_add(1, Ordering::SeqCst) + 1;
        let _ = self.events.send(next);
    }

    pub async fn status(&self) -> WebModeStatus {
        match self.running.lock().await.as_ref() {
            Some(active) => WebModeStatus::active(active.port),
            None => WebModeStatus::inactive(),
        }
    }

    pub async fn start(self: &Arc<Self>) -> Result<WebModeStatus, String> {
        {
            let guard = self.running.lock().await;
            if let Some(active) = guard.as_ref() {
                return Ok(WebModeStatus::active(active.port));
            }
        }

        let preferred_port = std::env::var("FLOWMINGO_WEB_PORT")
            .ok()
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(DEFAULT_WEB_MODE_PORT);

        let (std_listener, port) = bind_loopback_port(preferred_port)?;
        std_listener
            .set_nonblocking(true)
            .map_err(|e| format!("Gagal mengatur non-blocking Web Mode: {e}"))?;
        let listener = TcpListener::from_std(std_listener)
            .map_err(|e| format!("Gagal memulai listener Web Mode: {e}"))?;

        // `localhost` often resolves to ::1 first on Windows; listen there too
        // (best effort) so browsers never hit "connection refused".
        let listener_v6 = bind_loopback_v6(port);

        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let mgr = Arc::clone(self);

        let task = tauri::async_runtime::spawn(async move {
            loop {
                tokio::select! {
                    _ = shutdown_rx.changed() => {
                        if *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    accepted = accept_any(&listener, listener_v6.as_ref()) => {
                        match accepted {
                            Ok((stream, _)) => {
                                let conn_mgr = Arc::clone(&mgr);
                                let conn_rx = shutdown_rx.clone();
                                tauri::async_runtime::spawn(async move {
                                    let _ = handle_connection(conn_mgr, stream, conn_rx).await;
                                });
                            }
                            Err(_) => {
                                tokio::time::sleep(Duration::from_millis(50)).await;
                            }
                        }
                    }
                }
            }
        });

        {
            let mut guard = self.running.lock().await;
            *guard = Some(RunningWebMode {
                port,
                shutdown_tx,
                task,
            });
        }
        self.save_enabled(true).await;
        Ok(WebModeStatus::active(port))
    }

    pub async fn stop(&self) -> WebModeStatus {
        let existing = self.running.lock().await.take();
        if let Some(active) = existing {
            let _ = active.shutdown_tx.send(true);
            active.task.abort();
        }
        self.save_enabled(false).await;
        WebModeStatus::inactive()
    }

    async fn save_enabled(&self, enabled: bool) {
        let mut cfg = self.config.lock().await;
        cfg.enabled = enabled;
        let _ = crate::write_json_atomic(&self.config_path, &*cfg);
    }

    fn load_asset(&self, asset_path: &str) -> Option<(Vec<u8>, Option<String>)> {
        let clean = sanitize_asset_path(asset_path)?;
        if let Ok(guard) = self.app.read()
            && let Some(app) = guard.as_ref()
            && let Some(asset) = app.asset_resolver().get(clean.clone())
        {
            return Some((asset.bytes, Some(asset.mime_type)));
        }

        // Dev fallback: serve from ../dist when running `cargo tauri dev`
        let dev_dist = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("dist")
            .join(&clean);
        if dev_dist.is_file()
            && let Ok(bytes) = std::fs::read(&dev_dist)
        {
            return Some((bytes, None));
        }
        None
    }
}

fn bind_loopback_v6(port: u16) -> Option<TcpListener> {
    let addr = SocketAddrV6::new(Ipv6Addr::LOCALHOST, port, 0, 0);
    let std_listener = StdTcpListener::bind(addr).ok()?;
    std_listener.set_nonblocking(true).ok()?;
    TcpListener::from_std(std_listener).ok()
}

async fn accept_any(
    v4: &TcpListener,
    v6: Option<&TcpListener>,
) -> std::io::Result<(TcpStream, SocketAddr)> {
    match v6 {
        Some(v6) => tokio::select! {
            r = v4.accept() => r,
            r = v6.accept() => r,
        },
        None => v4.accept().await,
    }
}

fn bind_loopback_port(preferred: u16) -> Result<(StdTcpListener, u16), String> {
    for offset in 0..=FALLBACK_PORT_SPAN {
        let port = preferred.saturating_add(offset);
        let addr = SocketAddrV4::new(Ipv4Addr::LOCALHOST, port);
        if let Ok(listener) = StdTcpListener::bind(addr) {
            return Ok((listener, port));
        }
    }
    Err(format!(
        "Tidak dapat membuka port Web Mode ({preferred}..={}).",
        preferred.saturating_add(FALLBACK_PORT_SPAN)
    ))
}

pub fn sanitize_asset_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('/');
    let path_str = if trimmed.is_empty() { "index.html" } else { trimmed };
    let mut parts = Vec::new();
    for seg in path_str.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." || seg.contains('\\') || seg.contains('\0') {
            return None;
        }
        parts.push(seg);
    }
    if parts.is_empty() {
        Some("index.html".to_owned())
    } else {
        Some(parts.join("/"))
    }
}

pub fn resolve_mime_type(path: &str, hinted: Option<&str>) -> &'static str {
    if let Some(h) = hinted {
        if h.starts_with("text/html") {
            return "text/html; charset=utf-8";
        }
        if h.starts_with("application/javascript") || h.starts_with("text/javascript") {
            return "application/javascript; charset=utf-8";
        }
        if h.starts_with("text/css") {
            return "text/css; charset=utf-8";
        }
    }
    match Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        _ => "application/octet-stream",
    }
}

struct WebRequest {
    method: String,
    path: String,
    host: Option<String>,
    origin: Option<String>,
    content_type: Option<String>,
    body: Vec<u8>,
}

fn host_is_loopback(host: &str) -> bool {
    let h = host.trim().to_ascii_lowercase();
    let name = if let Some(rest) = h.strip_prefix('[') {
        rest.split(']').next().unwrap_or("")
    } else {
        h.split(':').next().unwrap_or("")
    };
    matches!(name, "127.0.0.1" | "localhost" | "::1")
}

/// Browsers attach `Origin` to cross-site writes; only loopback pages may talk to us.
fn origin_is_trusted(origin: Option<&str>) -> bool {
    match origin {
        None => true,
        Some(o) => {
            let o = o.trim();
            let rest = o
                .strip_prefix("http://")
                .or_else(|| o.strip_prefix("https://"))
                .unwrap_or("");
            host_is_loopback(rest.split('/').next().unwrap_or(""))
        }
    }
}

async fn read_http_request(stream: &mut TcpStream) -> Result<WebRequest, String> {
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 4096];
    let header_end;

    loop {
        let n = timeout(IO_TIMEOUT, stream.read(&mut tmp))
            .await
            .map_err(|_| "timeout".to_owned())?
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("eof".to_owned());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
        if buf.len() > MAX_HEADER_BYTES {
            return Err("header too large".to_owned());
        }
    }

    let header_text = String::from_utf8_lossy(&buf[..header_end]);
    let mut lines = header_text.lines();
    let req_line = lines.next().ok_or("empty request")?;
    let mut req_parts = req_line.split_whitespace();
    let method = req_parts.next().unwrap_or("GET").to_ascii_uppercase();
    let raw_target = req_parts.next().unwrap_or("/");
    let path = raw_target.split('?').next().unwrap_or("/").to_owned();

    let mut content_len: usize = 0;
    let mut host = None;
    let mut origin = None;
    let mut content_type = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            if key.eq_ignore_ascii_case("content-length") {
                content_len = v.trim().parse::<usize>().unwrap_or(0);
            } else if key.eq_ignore_ascii_case("host") {
                host = Some(v.trim().to_owned());
            } else if key.eq_ignore_ascii_case("origin") {
                origin = Some(v.trim().to_owned());
            } else if key.eq_ignore_ascii_case("content-type") {
                content_type = Some(v.trim().to_ascii_lowercase());
            }
        }
    }
    if content_len > MAX_BODY_BYTES {
        return Err("body too large".to_owned());
    }

    let mut body = buf[header_end..].to_vec();
    while body.len() < content_len {
        let n = timeout(IO_TIMEOUT, stream.read(&mut tmp))
            .await
            .map_err(|_| "timeout".to_owned())?
            .map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(content_len);
    Ok(WebRequest {
        method,
        path,
        host,
        origin,
        content_type,
        body,
    })
}

async fn write_http_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    extra_headers: &[(&str, &str)],
    body: &[u8],
    head_only: bool,
) -> Result<(), String> {
    let mut header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n",
        body.len()
    );
    for (k, v) in extra_headers {
        header.push_str(&format!("{k}: {v}\r\n"));
    }
    header.push_str("\r\n");
    stream
        .write_all(header.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    if !head_only && !body.is_empty() {
        stream.write_all(body).await.map_err(|e| e.to_string())?;
    }
    let _ = stream.flush().await;
    Ok(())
}

async fn write_json(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    payload: &Value,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(payload).unwrap_or_else(|_| b"{}".to_vec());
    write_http_response(
        stream,
        status,
        reason,
        "application/json; charset=utf-8",
        &[("Cache-Control", "no-store")],
        &bytes,
        false,
    )
    .await
}

async fn handle_sse(
    manager: Arc<WebModeManager>,
    mut stream: TcpStream,
    mut shutdown_rx: watch::Receiver<bool>,
) -> Result<(), String> {
    let headers = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\nX-Content-Type-Options: nosniff\r\n\r\n";
    stream
        .write_all(headers.as_bytes())
        .await
        .map_err(|e| e.to_string())?;

    let mut rx = manager.events.subscribe();
    let v = manager.version.load(Ordering::SeqCst);
    let init = format!("event: ready\ndata: {}\n\n", json!({ "version": v }));
    stream
        .write_all(init.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    let _ = stream.flush().await;

    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    heartbeat.tick().await;

    loop {
        tokio::select! {
            _ = shutdown_rx.changed() => {
                if *shutdown_rx.borrow() {
                    break;
                }
            }
            _ = heartbeat.tick() => {
                if stream.write_all(b": ping\n\n").await.is_err() {
                    break;
                }
                let _ = stream.flush().await;
            }
            msg = rx.recv() => {
                match msg {
                    Ok(ver) => {
                        let chunk = format!("event: workspace\ndata: {}\n\n", json!({ "version": ver }));
                        if stream.write_all(chunk.as_bytes()).await.is_err() {
                            break;
                        }
                        let _ = stream.flush().await;
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        let ver = manager.version.load(Ordering::SeqCst);
                        let chunk = format!("event: workspace\ndata: {}\n\n", json!({ "version": ver }));
                        if stream.write_all(chunk.as_bytes()).await.is_err() {
                            break;
                        }
                        let _ = stream.flush().await;
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }
    Ok(())
}

async fn handle_connection(
    manager: Arc<WebModeManager>,
    mut stream: TcpStream,
    shutdown_rx: watch::Receiver<bool>,
) -> Result<(), String> {
    let WebRequest {
        method,
        path,
        host,
        origin,
        content_type,
        body,
    } = read_http_request(&mut stream).await?;
    let head_only = method == "HEAD";

    // Block DNS rebinding (foreign Host) and cross-site requests (foreign Origin).
    if !host.as_deref().map(host_is_loopback).unwrap_or(true)
        || !origin_is_trusted(origin.as_deref())
    {
        return write_json(
            &mut stream,
            403,
            "Forbidden",
            &json!({ "error": "Permintaan ditolak." }),
        )
        .await;
    }

    match (method.as_str(), path.as_str()) {
        ("GET", "/api/health") => {
            let mcp = manager.mcp_state.status();
            write_json(
                &mut stream,
                200,
                "OK",
                &json!({
                    "ok": true,
                    "mode": "web",
                    "version": env!("CARGO_PKG_VERSION"),
                    "mcpPort": mcp.port,
                    "mcpRunning": mcp.running
                }),
            )
            .await
        }
        ("GET", "/api/mcp-status") => {
            let mcp = manager.mcp_state.status();
            let val = serde_json::to_value(mcp).unwrap_or_else(|_| json!({}));
            write_json(&mut stream, 200, "OK", &val).await
        }
        ("GET", "/api/state") => {
            let snapshot = manager
                .mcp_state
                .state
                .lock()
                .map(|g| g.clone())
                .unwrap_or_else(|_| json!({}));
            write_json(&mut stream, 200, "OK", &snapshot).await
        }
        ("POST", "/api/state") => {
            // A JSON content type forces a CORS preflight for any cross-site caller.
            if !content_type
                .as_deref()
                .is_some_and(|c| c.starts_with("application/json"))
            {
                return write_json(
                    &mut stream,
                    415,
                    "Unsupported Media Type",
                    &json!({ "error": "Content-Type harus application/json." }),
                )
                .await;
            }
            let parsed: Value = match serde_json::from_slice(&body) {
                Ok(v) => v,
                Err(_) => {
                    return write_json(
                        &mut stream,
                        400,
                        "Bad Request",
                        &json!({ "error": "Payload JSON tidak valid." }),
                    )
                    .await;
                }
            };
            let normalized = normalize_workspace_state(parsed);
            // Identical state = echo of our own broadcast; persisting/notifying again
            // would bounce between the browser tab and the desktop window forever.
            let unchanged = manager
                .mcp_state
                .state
                .lock()
                .map(|g| *g == normalized)
                .unwrap_or(false);
            if unchanged {
                return write_json(&mut stream, 200, "OK", &json!({ "ok": true })).await;
            }
            if let Ok(mut guard) = manager.mcp_state.state.lock() {
                *guard = normalized.clone();
                let _ = manager.mcp_state.persist_locked(&guard);
            }
            if let Ok(app_guard) = manager.app.read()
                && let Some(app) = app_guard.as_ref()
            {
                let _ = app.emit(WORKSPACE_UPDATED_EVENT, normalized.clone());
            }
            manager.notify_workspace_changed();
            write_json(&mut stream, 200, "OK", &json!({ "ok": true })).await
        }
        ("GET", "/api/events") => handle_sse(manager, stream, shutdown_rx).await,
        ("GET" | "HEAD", _) => {
            let Some(asset_path) = sanitize_asset_path(&path) else {
                return write_http_response(
                    &mut stream,
                    404,
                    "Not Found",
                    "text/plain; charset=utf-8",
                    &[],
                    b"Not Found",
                    head_only,
                )
                .await;
            };

            let loaded = manager.load_asset(&asset_path).or_else(|| {
                if !asset_path.contains('.') {
                    manager.load_asset("index.html")
                } else {
                    None
                }
            });

            let Some((bytes, hinted_mime)) = loaded else {
                return write_http_response(
                    &mut stream,
                    404,
                    "Not Found",
                    "text/plain; charset=utf-8",
                    &[],
                    b"Not Found",
                    head_only,
                )
                .await;
            };

            let resolved = if asset_path.contains('.') {
                asset_path.as_str()
            } else {
                "index.html"
            };
            let mime = resolve_mime_type(resolved, hinted_mime.as_deref());
            let cache = if resolved == "index.html" {
                "no-cache"
            } else {
                "public, max-age=31536000, immutable"
            };

            write_http_response(
                &mut stream,
                200,
                "OK",
                mime,
                &[("Cache-Control", cache)],
                &bytes,
                head_only,
            )
            .await
        }
        _ => {
            write_json(
                &mut stream,
                405,
                "Method Not Allowed",
                &json!({ "error": "Method tidak didukung." }),
            )
            .await
        }
    }
}

#[tauri::command]
pub async fn get_web_mode_status(
    manager: State<'_, Arc<WebModeManager>>,
) -> Result<WebModeStatus, String> {
    Ok(manager.status().await)
}

#[tauri::command]
pub async fn set_web_mode(
    enabled: bool,
    manager: State<'_, Arc<WebModeManager>>,
) -> Result<WebModeStatus, String> {
    if enabled {
        manager.start().await
    } else {
        Ok(manager.stop().await)
    }
}

#[tauri::command]
pub async fn open_web_mode_url(
    manager: State<'_, Arc<WebModeManager>>,
) -> Result<(), String> {
    let status = manager.status().await;
    let Some(url) = status.url else {
        return Err("Mode Web belum aktif.".to_owned());
    };
    crate::browser::open_url(&url)
}

#[cfg(test)]
mod tests {
    #[test]
    fn rejects_foreign_host_and_origin() {
        assert!(host_is_loopback("localhost:4325"));
        assert!(host_is_loopback("[::1]:4325"));
        assert!(!host_is_loopback("rebind.example:4325"));
        assert!(origin_is_trusted(None));
        assert!(origin_is_trusted(Some("http://127.0.0.1:4325")));
        assert!(!origin_is_trusted(Some("https://evil.example")));
        assert!(!origin_is_trusted(Some("null")));
    }

    use super::*;

    #[tokio::test(flavor = "current_thread")]
    async fn loopback_listener_accepts_ipv4_and_ipv6_localhost() {
        let (std_listener, port) = bind_loopback_port(47_610).expect("bind v4");
        std_listener.set_nonblocking(true).unwrap();
        let v4 = TcpListener::from_std(std_listener).unwrap();
        let v6 = bind_loopback_v6(port);

        let client = tokio::spawn(async move {
            TcpStream::connect(("127.0.0.1", port)).await.expect("connect v4");
        });
        let (_, peer) = accept_any(&v4, v6.as_ref()).await.expect("accept v4");
        assert!(peer.is_ipv4());
        client.await.unwrap();

        if let Some(v6_listener) = v6.as_ref() {
            let client = tokio::spawn(async move {
                TcpStream::connect(("::1", port)).await.expect("connect v6");
            });
            let (_, peer) = accept_any(&v4, Some(v6_listener)).await.expect("accept v6");
            assert!(peer.is_ipv6());
            client.await.unwrap();
        }
    }

    #[test]
    fn sanitize_asset_path_blocks_traversal_and_defaults_to_index() {
        assert_eq!(sanitize_asset_path("/"), Some("index.html".to_owned()));
        assert_eq!(
            sanitize_asset_path("/assets/index.js"),
            Some("assets/index.js".to_owned())
        );
        assert_eq!(sanitize_asset_path("/../secret.txt"), None);
        assert_eq!(sanitize_asset_path("/foo\\bar"), None);
    }

    #[test]
    fn resolve_mime_type_maps_web_assets() {
        assert_eq!(resolve_mime_type("index.html", None), "text/html; charset=utf-8");
        assert_eq!(
            resolve_mime_type("assets/app.js", None),
            "application/javascript; charset=utf-8"
        );
        assert_eq!(resolve_mime_type("assets/app.css", None), "text/css; charset=utf-8");
        assert_eq!(resolve_mime_type("font.woff2", None), "font/woff2");
    }
}

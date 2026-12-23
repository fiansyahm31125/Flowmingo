#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod drive;
mod mcp;
mod browser;
mod web_mode;

use mcp::{McpServerStatus, McpSharedState};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, LogicalSize, Manager, WebviewWindow, WindowEvent,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowBounds {
    width: f64,
    height: f64,
    user_resized: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ProjectFileEntry {
    relative_path: String,
    extension: String,
    language: String,
    size_bytes: u64,
    line_count: usize,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectScanResult {
    root_path: String,
    project_name: String,
    mode: String,
    total_files: usize,
    total_bytes: u64,
    ignored_sensitive_count: usize,
    detected_stacks: Vec<String>,
    files: Vec<ProjectFileEntry>,
}

const DEFAULT_WIDTH: f64 = 1120.0;
const DEFAULT_HEIGHT: f64 = 760.0;
const MIN_WIDTH: f64 = 860.0;
const MIN_HEIGHT: f64 = 620.0;
const MAX_SCAN_DEPTH: usize = 6;
const MAX_SCAN_FILES: usize = 400;
const MAX_FILE_READ_BYTES: u64 = 64 * 1024;
const RELEASE_REPO: &str = "fiansyahm31125/flowmingo-releases";

fn state_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("flowmingo_state.json"))
        .map_err(|error| error.to_string())
}

fn state_backup_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("flowmingo_state.backup.json"))
        .map_err(|error| error.to_string())
}

fn state_pre_update_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("flowmingo_state.pre-update.json"))
        .map_err(|error| error.to_string())
}

fn read_json_value(path: &Path) -> Option<Value> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn load_state_with_fallback(
    primary: &Path,
    backup: &Path,
    pre_update: &Path,
) -> Option<Value> {
    read_json_value(primary)
        .or_else(|| read_json_value(backup))
        .or_else(|| read_json_value(pre_update))
}

fn save_state_with_backup(primary: &Path, backup: &Path, state: &Value) -> Result<(), String> {
    if primary.is_file() {
        let _ = fs::copy(primary, backup);
    }
    write_json_atomic(primary, state)
}

fn window_bounds_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("window-bounds-v1.json"))
        .map_err(|error| error.to_string())
}

pub(crate) fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or("State path has no parent directory.")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
    serde_json::to_writer_pretty(&mut file, value).map_err(|error| error.to_string())?;
    file.as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    file.persist(path).map_err(|error| error.to_string())?;
    Ok(())
}

fn compute_proper_window_size(work_w: u32, work_h: u32, scale_factor: f64) -> (f64, f64) {
    let scale = if scale_factor > 0.1 { scale_factor } else { 1.0 };
    let avail_w = work_w as f64 / scale;
    let avail_h = work_h as f64 / scale;
    let max_w = (avail_w - 32.0).max(MIN_WIDTH);
    let max_h = (avail_h - 32.0).max(MIN_HEIGHT);
    let w = DEFAULT_WIDTH.min(max_w).max(MIN_WIDTH).round();
    let h = DEFAULT_HEIGHT.min(max_h).max(MIN_HEIGHT).round();
    (w, h)
}

fn clamp_bounds_to_work_area(
    width: f64,
    height: f64,
    work_w: u32,
    work_h: u32,
    scale_factor: f64,
) -> (f64, f64) {
    let scale = if scale_factor > 0.1 { scale_factor } else { 1.0 };
    let avail_w = (work_w as f64 / scale - 16.0).max(MIN_WIDTH);
    let avail_h = (work_h as f64 / scale - 16.0).max(MIN_HEIGHT);
    (
        width.clamp(MIN_WIDTH, avail_w).round(),
        height.clamp(MIN_HEIGHT, avail_h).round(),
    )
}

fn load_window_bounds(path: &Path) -> WindowBounds {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Windows only: lower or restore WebView2's memory target. Low makes the browser/renderer
/// processes trim their working set (like Edge's sleeping tabs); restored on focus.
#[cfg(windows)]
fn set_webview_low_memory(win: &WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        ICoreWebView2_19,
    };
    use windows::core::Interface;
    let _ = win.with_webview(move |webview| unsafe {
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                let level = if low {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                };
                let _ = core19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

#[cfg(not(windows))]
fn set_webview_low_memory(_win: &WebviewWindow, _low: bool) {}

fn restore_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        set_webview_low_memory(&win, false);
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn apply_proper_window_bounds(win: &WebviewWindow, bounds: &WindowBounds) -> (f64, f64, f64) {
    if let Ok(Some(monitor)) = win.current_monitor() {
        let work = monitor.work_area();
        let scale = monitor.scale_factor();
        let (auto_w, auto_h) = compute_proper_window_size(work.size.width, work.size.height, scale);
        let (target_w, target_h) =
            if bounds.user_resized && bounds.width >= MIN_WIDTH && bounds.height >= MIN_HEIGHT {
                clamp_bounds_to_work_area(
                    bounds.width,
                    bounds.height,
                    work.size.width,
                    work.size.height,
                    scale,
                )
            } else {
                (auto_w, auto_h)
            };
        let _ = win.set_size(LogicalSize::new(target_w, target_h));
        let _ = win.center();
        return (target_w, target_h, scale);
    }
    (DEFAULT_WIDTH, DEFAULT_HEIGHT, 1.0)
}

fn is_ignored_dir(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | ".next"
            | ".venv"
            | "venv"
            | "__pycache__"
            | ".turbo"
            | ".cache"
    )
}

pub(crate) fn is_sensitive_path(path: &Path) -> bool {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if file_name.is_empty() {
        return false;
    }

    if file_name == ".env"
        || file_name.starts_with(".env.")
        || file_name.starts_with("id_rsa")
        || file_name.starts_with("id_ed25519")
        || file_name.starts_with("secrets.")
    {
        return true;
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    matches!(ext.as_str(), "pem" | "key" | "p12" | "pfx" | "jks")
}

fn infer_language(path: &Path) -> (&'static str, String) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let lang = match ext.as_str() {
        "ts" | "mts" | "cts" => "TypeScript",
        "tsx" => "React TSX",
        "js" | "mjs" | "cjs" => "JavaScript",
        "jsx" => "React JSX",
        "rs" => "Rust",
        "py" => "Python",
        "go" => "Go",
        "html" | "htm" => "HTML",
        "css" | "scss" => "CSS",
        "json" => "JSON",
        "toml" => "TOML",
        "yaml" | "yml" => "YAML",
        "md" | "mdx" => "Markdown",
        "sql" => "SQL",
        "sh" | "ps1" => "Shell",
        _ => "Teks",
    };
    (lang, ext)
}

fn detect_stack_from_entry(rel_path: &str, stacks: &mut BTreeSet<String>) {
    let lower = rel_path.to_ascii_lowercase();
    let file_name = Path::new(&lower)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");

    match file_name {
        "package.json" => {
            stacks.insert("Node.js".to_owned());
        }
        "cargo.toml" => {
            stacks.insert("Rust".to_owned());
        }
        "tauri.conf.json" => {
            stacks.insert("Tauri v2".to_owned());
        }
        "tsconfig.json" => {
            stacks.insert("TypeScript".to_owned());
        }
        "vite.config.ts" | "vite.config.js" => {
            stacks.insert("Vite".to_owned());
        }
        "pyproject.toml" | "requirements.txt" => {
            stacks.insert("Python".to_owned());
        }
        "go.mod" => {
            stacks.insert("Go".to_owned());
        }
        _ => {}
    }

    if lower.ends_with(".tsx") || lower.ends_with(".jsx") {
        stacks.insert("React".to_owned());
    }
}

fn count_lines_bounded(path: &Path, size_bytes: u64) -> usize {
    if size_bytes > 512 * 1024 {
        return 0;
    }
    match fs::read(path) {
        Ok(bytes) => {
            if bytes.is_empty() {
                return 0;
            }
            if bytes.iter().take(512).any(|&b| b == 0) {
                return 0;
            }
            bytes.iter().filter(|&&b| b == b'\n').count() + 1
        }
        Err(_) => 0,
    }
}

fn walk_project_dir(
    root: &Path,
    dir: &Path,
    depth: usize,
    files: &mut Vec<ProjectFileEntry>,
    ignored_sensitive_count: &mut usize,
    total_bytes: &mut u64,
    stacks: &mut BTreeSet<String>,
) {
    if depth > MAX_SCAN_DEPTH || files.len() >= MAX_SCAN_FILES {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    let mut sorted: Vec<fs::DirEntry> = entries.flatten().collect();
    sorted.sort_by_key(|e| e.file_name());

    for entry in sorted {
        if files.len() >= MAX_SCAN_FILES {
            break;
        }
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().into_owned();

        if let Ok(meta) = entry.metadata() {
            if meta.is_dir() {
                if !is_ignored_dir(&file_name) {
                    walk_project_dir(
                        root,
                        &path,
                        depth + 1,
                        files,
                        ignored_sensitive_count,
                        total_bytes,
                        stacks,
                    );
                }
            } else if meta.is_file() {
                if is_sensitive_path(&path) {
                    *ignored_sensitive_count += 1;
                    continue;
                }
                let rel = path
                    .strip_prefix(root)
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
                    .unwrap_or_else(|_| file_name.clone());

                detect_stack_from_entry(&rel, stacks);
                let size_bytes = meta.len();
                *total_bytes += size_bytes;
                let (language, extension) = infer_language(&path);
                let line_count = count_lines_bounded(&path, size_bytes);

                files.push(ProjectFileEntry {
                    relative_path: rel,
                    extension,
                    language: language.to_owned(),
                    size_bytes,
                    line_count,
                });
            }
        }
    }
}

fn scan_directory_impl(root_path: &str, mode: &str) -> Result<ProjectScanResult, String> {
    let trimmed = root_path.trim();
    if trimmed.is_empty() {
        return Err("Path folder proyek tidak boleh kosong.".to_owned());
    }

    let root = PathBuf::from(trimmed);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Folder proyek tidak ditemukan: {trimmed}"));
    }

    let canonical_root = fs::canonicalize(&root).unwrap_or(root);
    let project_name = canonical_root
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Proyek Lokal")
        .to_owned();

    let mut files = Vec::new();
    let mut ignored_sensitive_count = 0usize;
    let mut total_bytes = 0u64;
    let mut stacks = BTreeSet::new();

    walk_project_dir(
        &canonical_root,
        &canonical_root,
        0,
        &mut files,
        &mut ignored_sensitive_count,
        &mut total_bytes,
        &mut stacks,
    );

    let normalized_mode = if mode == "full" { "full" } else { "basic" };

    Ok(ProjectScanResult {
        root_path: canonical_root.to_string_lossy().into_owned(),
        project_name,
        mode: normalized_mode.to_owned(),
        total_files: files.len(),
        total_bytes,
        ignored_sensitive_count,
        detected_stacks: stacks.into_iter().collect(),
        files,
    })
}

fn read_project_file_impl(root_path: &str, relative_path: &str) -> Result<String, String> {
    let root = fs::canonicalize(Path::new(root_path.trim()))
        .map_err(|_| "Folder proyek tidak valid.".to_owned())?;

    let rel_clean = relative_path.trim();
    if rel_clean.is_empty() {
        return Err("Path file tidak boleh kosong.".to_owned());
    }

    let candidate = root.join(rel_clean);
    let canonical_target = fs::canonicalize(&candidate)
        .map_err(|_| format!("File tidak ditemukan: {rel_clean}"))?;

    if !canonical_target.starts_with(&root) {
        return Err("Akses ditolak: path file berada di luar folder proyek.".to_owned());
    }

    if is_sensitive_path(&canonical_target) {
        return Err(
            "File sensitif (.env / key / secrets) diblokir oleh kebijakan privasi Flowmingo."
                .to_owned(),
        );
    }

    let meta = fs::metadata(&canonical_target)
        .map_err(|error| format!("Gagal membaca metadata file: {error}"))?;
    if !meta.is_file() {
        return Err("Target bukan file reguler.".to_owned());
    }

    let bytes = fs::read(&canonical_target)
        .map_err(|error| format!("Gagal membaca isi file: {error}"))?;
    if bytes.iter().take(512).any(|&b| b == 0) {
        return Err("File biner tidak ditampilkan di pratinjau teks.".to_owned());
    }

    let max_len = MAX_FILE_READ_BYTES as usize;
    if bytes.len() > max_len {
        let truncated = String::from_utf8_lossy(&bytes[..max_len]).into_owned();
        Ok(format!(
            "{truncated}\n\n// ... [Dipotong pada 64 KB untuk menjaga konteks tetap ringkas]"
        ))
    } else {
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

#[tauri::command]
fn reset_window_size(app: AppHandle) -> Result<(), String> {
    let path = window_bounds_path(&app)?;
    let _ = write_json_atomic(&path, &WindowBounds::default());
    if let Some(win) = app.get_webview_window("main") {
        if win.is_maximized().unwrap_or(false) {
            let _ = win.unmaximize();
        }
        apply_proper_window_bounds(&win, &WindowBounds::default());
    }
    Ok(())
}

#[tauri::command]
fn load_state(app: AppHandle) -> Result<Option<Value>, String> {
    if let Some(shared) = app.try_state::<Arc<McpSharedState>>() {
        let primary = &shared.primary_path;
        let backup = &shared.backup_path;
        let pre_update = state_pre_update_path(&app)?;
        if let Some(disk_val) = load_state_with_fallback(primary, backup, &pre_update) {
            let mut guard = shared.state.lock().unwrap_or_else(|e| e.into_inner());
            *guard = mcp::normalize_workspace_state(disk_val.clone());
            return Ok(Some(guard.clone()));
        }
        return Ok(None);
    }
    let primary = state_path(&app)?;
    let backup = state_backup_path(&app)?;
    let pre_update = state_pre_update_path(&app)?;
    Ok(load_state_with_fallback(&primary, &backup, &pre_update))
}

#[tauri::command]
fn save_state(app: AppHandle, state: Value) -> Result<(), String> {
    let normalized = mcp::normalize_workspace_state(state);
    if let Some(shared) = app.try_state::<Arc<McpSharedState>>() {
        let res = {
            let mut guard = shared.state.lock().unwrap_or_else(|e| e.into_inner());
            if *guard == normalized {
                // Nothing changed (e.g. echo of a Web Mode refresh): skip disk write and broadcast.
                return Ok(());
            }
            *guard = normalized.clone();
            shared.persist_locked(&guard)
        };
        if let Some(web_mgr) = app.try_state::<Arc<web_mode::WebModeManager>>() {
            web_mgr.notify_workspace_changed();
        }
        return res;
    }
    let primary = state_path(&app)?;
    let backup = state_backup_path(&app)?;
    save_state_with_backup(&primary, &backup, &normalized)
}

#[tauri::command]
fn backup_before_update(app: AppHandle, state: Value) -> Result<(), String> {
    let normalized = mcp::normalize_workspace_state(state);
    let pre_update = state_pre_update_path(&app)?;
    write_json_atomic(&pre_update, &normalized)?;
    if let Some(shared) = app.try_state::<Arc<McpSharedState>>() {
        let mut guard = shared.state.lock().unwrap_or_else(|e| e.into_inner());
        *guard = normalized.clone();
        return shared.persist_locked(&guard);
    }
    let primary = state_path(&app)?;
    let backup = state_backup_path(&app)?;
    save_state_with_backup(&primary, &backup, &normalized)
}

#[tauri::command]
fn get_mcp_status(app: AppHandle) -> Result<McpServerStatus, String> {
    if let Some(shared) = app.try_state::<Arc<McpSharedState>>() {
        Ok(shared.status())
    } else {
        Ok(McpServerStatus {
            running: false,
            port: mcp::DEFAULT_MCP_PORT,
            endpoint: format!("http://127.0.0.1:{}/mcp", mcp::DEFAULT_MCP_PORT),
            data_path: String::new(),
        })
    }
}

#[tauri::command]
async fn fetch_release_notes() -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .user_agent("Flowmingo-Desktop-Updater")
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|error| format!("Gagal membuat HTTP client: {error}"))?;

    let releases_url = format!("https://api.github.com/repos/{RELEASE_REPO}/releases");
    let response = client
        .get(&releases_url)
        .query(&[("per_page", "8")])
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| "Tidak dapat memuat catatan rilis dari GitHub (mode offline).".to_owned())?;

    if !response.status().is_success() {
        return Err(format!(
            "GitHub API mengembalikan status {}.",
            response.status()
        ));
    }

    let releases: Vec<Value> = response
        .json()
        .await
        .map_err(|_| "Gagal membaca data catatan rilis.".to_owned())?;

    let items: Vec<Value> = releases
        .into_iter()
        .filter(|rel| rel["draft"] != true)
        .map(|rel| {
            json!({
                "tag": rel["tag_name"].as_str().unwrap_or_default(),
                "name": rel["name"].as_str().unwrap_or_default(),
                "body": rel["body"].as_str().unwrap_or_default(),
                "publishedAt": rel["published_at"].as_str().unwrap_or_default(),
                "url": rel["html_url"].as_str().unwrap_or_default(),
            })
        })
        .collect();

    Ok(Value::Array(items))
}

#[tauri::command]
fn scan_project_directory(root_path: String, mode: String) -> Result<ProjectScanResult, String> {
    scan_directory_impl(&root_path, &mode)
}

#[tauri::command]
fn read_project_file(root_path: String, relative_path: String) -> Result<String, String> {
    read_project_file_impl(&root_path, &relative_path)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AttachmentPreviewPayload {
    file_name: String,
    resolved_path: String,
    mime_type: String,
    kind: String,
    size_bytes: u64,
    data_url: Option<String>,
    text_content: Option<String>,
    too_large: bool,
}

fn detect_attachment_mime(path: &Path) -> (&'static str, &'static str) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => ("image/png", "image"),
        "jpg" | "jpeg" => ("image/jpeg", "image"),
        "gif" => ("image/gif", "image"),
        "webp" => ("image/webp", "image"),
        "svg" => ("image/svg+xml", "image"),
        "bmp" => ("image/bmp", "image"),
        "ico" => ("image/x-icon", "image"),
        "mp4" | "m4v" => ("video/mp4", "video"),
        "webm" => ("video/webm", "video"),
        "mov" => ("video/quicktime", "video"),
        "ogv" => ("video/ogg", "video"),
        "mp3" => ("audio/mpeg", "audio"),
        "wav" => ("audio/wav", "audio"),
        "ogg" => ("audio/ogg", "audio"),
        "m4a" => ("audio/mp4", "audio"),
        "pdf" => ("application/pdf", "pdf"),
        _ => ("text/plain", "text"),
    }
}

fn resolve_attachment_target(root_path: &str, file_path: &str) -> Result<PathBuf, String> {
    let raw = file_path.trim();
    if raw.is_empty() {
        return Err("Path berkas tidak boleh kosong.".to_owned());
    }
    let candidate = Path::new(raw);
    let target = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else if !root_path.trim().is_empty() {
        let root = fs::canonicalize(Path::new(root_path.trim()))
            .map_err(|_| "Folder proyek tidak valid.".to_owned())?;
        let joined = root.join(raw);
        let canon = fs::canonicalize(&joined)
            .map_err(|_| format!("File tidak ditemukan: {raw}"))?;
        if !canon.starts_with(&root) {
            return Err("Akses ditolak: path file berada di luar folder proyek.".to_owned());
        }
        canon
    } else {
        fs::canonicalize(candidate).map_err(|_| format!("File tidak ditemukan: {raw}"))?
    };

    let canon = fs::canonicalize(&target).map_err(|_| format!("File tidak ditemukan: {raw}"))?;
    if is_sensitive_path(&canon) {
        return Err("File sensitif (.env / key / secrets) diblokir oleh kebijakan privasi Flowmingo.".to_owned());
    }
    Ok(canon)
}

#[tauri::command]
fn read_project_attachment(root_path: String, file_path: String) -> Result<AttachmentPreviewPayload, String> {
    use base64::Engine;
    let canon = resolve_attachment_target(&root_path, &file_path)?;
    let meta = fs::metadata(&canon).map_err(|e| format!("Gagal membaca metadata: {e}"))?;
    if !meta.is_file() {
        return Err("Target bukan file reguler.".to_owned());
    }
    let size_bytes = meta.len();
    let (mime_type, kind) = detect_attachment_mime(&canon);
    let file_name = canon
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_owned();
    let resolved_path = canon.to_string_lossy().into_owned();

    const MAX_PREVIEW_BYTES: u64 = 25 * 1024 * 1024;
    if size_bytes > MAX_PREVIEW_BYTES {
        return Ok(AttachmentPreviewPayload {
            file_name,
            resolved_path,
            mime_type: mime_type.to_owned(),
            kind: kind.to_owned(),
            size_bytes,
            data_url: None,
            text_content: None,
            too_large: true,
        });
    }

    let bytes = fs::read(&canon).map_err(|e| format!("Gagal membaca isi file: {e}"))?;
    if kind == "text" {
        if bytes.iter().take(512).any(|&b| b == 0) {
            return Ok(AttachmentPreviewPayload {
                file_name,
                resolved_path,
                mime_type: "application/octet-stream".to_owned(),
                kind: "binary".to_owned(),
                size_bytes,
                data_url: None,
                text_content: None,
                too_large: false,
            });
        }
        let text = String::from_utf8_lossy(&bytes).into_owned();
        return Ok(AttachmentPreviewPayload {
            file_name,
            resolved_path,
            mime_type: mime_type.to_owned(),
            kind: kind.to_owned(),
            size_bytes,
            data_url: None,
            text_content: Some(text),
            too_large: false,
        });
    }

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(AttachmentPreviewPayload {
        file_name,
        resolved_path,
        mime_type: mime_type.to_owned(),
        kind: kind.to_owned(),
        size_bytes,
        data_url: Some(format!("data:{mime_type};base64,{b64}")),
        text_content: None,
        too_large: false,
    })
}

#[tauri::command]
fn open_attachment_externally(root_path: String, file_path: String) -> Result<(), String> {
    let canon = resolve_attachment_target(&root_path, &file_path)?;
    open::that(&canon).map_err(|e| format!("Gagal membuka file di aplikasi default: {e}"))
}

fn sanitize_filename(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "catatan".to_owned()
    } else {
        trimmed.to_owned()
    }
}

#[tauri::command]
fn import_obsidian_vault(folder_path: String) -> Result<Vec<Value>, String> {
    let root = PathBuf::from(&folder_path);
    if !root.is_dir() {
        return Err("Folder Obsidian Vault tidak ditemukan.".into());
    }
    let mut wikis = Vec::new();
    let mut stack = vec![(root.clone(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        if depth > 4 || wikis.len() >= 150 {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || is_ignored_dir(&name) || is_sensitive_path(&path) {
                continue;
            }
            if path.is_dir() {
                stack.push((path, depth + 1));
            } else if path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            {
                let Ok(meta) = fs::metadata(&path) else {
                    continue;
                };
                if meta.len() > 256 * 1024 {
                    continue;
                }
                let Ok(content) = fs::read_to_string(&path) else {
                    continue;
                };
                let title = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Catatan")
                    .trim()
                    .to_owned();
                let rel_folder = path
                    .parent()
                    .and_then(|p| p.strip_prefix(&root).ok())
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
                    .unwrap_or_default();
                let slug = mcp::slugify(&title);
                wikis.push(json!({
                    "slug": slug,
                    "title": title,
                    "content": content,
                    "folder": rel_folder,
                    "tags": ["obsidian"],
                    "source": "user",
                    "updatedAt": "imported",
                }));
                if wikis.len() >= 150 {
                    break;
                }
            }
        }
    }
    Ok(wikis)
}

#[tauri::command]
fn export_obsidian_vault(folder_path: String, wikis: Vec<Value>) -> Result<usize, String> {
    let root = PathBuf::from(&folder_path);
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let mut count = 0usize;
    for w in wikis {
        let title = w["title"]
            .as_str()
            .or_else(|| w["slug"].as_str())
            .unwrap_or("Catatan");
        let content = w["content"].as_str().unwrap_or("");
        let folder_rel = w["folder"].as_str().unwrap_or("").trim();
        let mut target_dir = root.clone();
        if !folder_rel.is_empty() {
            for seg in folder_rel.split('/') {
                let clean_seg = sanitize_filename(seg);
                if !clean_seg.is_empty() && clean_seg != "." && clean_seg != ".." {
                    target_dir = target_dir.join(clean_seg);
                }
            }
            fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
        }
        let filename = format!("{}.md", sanitize_filename(title));
        let dest = target_dir.join(filename);
        fs::write(&dest, content).map_err(|e| e.to_string())?;
        count += 1;
    }
    Ok(count)
}

#[tauri::command]
fn export_skill_to_dir(
    target_dir: String,
    skill_slug: String,
    skill_markdown: String,
) -> Result<String, String> {
    let clean_slug = mcp::slugify(&skill_slug);
    let skill_dir = PathBuf::from(&target_dir).join(&clean_slug);
    fs::create_dir_all(&skill_dir).map_err(|e| e.to_string())?;
    let dest = skill_dir.join("SKILL.md");
    fs::write(&dest, skill_markdown).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
        set_webview_low_memory(&win, true);
    }
    Ok(())
}

fn main() {
    let quitting = Arc::new(AtomicBool::new(false));
    let quitting_setup = Arc::clone(&quitting);
    let quitting_run = Arc::clone(&quitting);

    let app = tauri::Builder::default()
        .manage(drive::GoogleLogin::default())
        .manage(drive::CloudWorkspace::default())
        .manage(drive::DriveWrites::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(move |app| {
            let primary = state_path(app.handle())
                .map_err(|e| std::io::Error::other(e))?;
            let backup = state_backup_path(app.handle())
                .map_err(|e| std::io::Error::other(e))?;
            let pre_update = state_pre_update_path(app.handle())
                .map_err(|e| std::io::Error::other(e))?;
            let initial = load_state_with_fallback(&primary, &backup, &pre_update)
                .unwrap_or_else(|| json!({}));
            let mcp_shared = Arc::new(McpSharedState::new(initial, primary, backup));
            app.manage(Arc::clone(&mcp_shared));
            mcp::start_mcp_server(Arc::clone(&mcp_shared), app.handle().clone());

            let web_mode_cfg = app.path().app_data_dir()?.join("web-mode-v1.json");
            let web_mode_mgr = web_mode::WebModeManager::load(web_mode_cfg, Arc::clone(&mcp_shared));
            web_mode_mgr.attach_app(app.handle().clone());
            let web_mode_boot = Arc::clone(&web_mode_mgr);
            tauri::async_runtime::spawn(async move {
                if web_mode_boot.persisted_enabled().await {
                    let _ = web_mode_boot.start().await;
                }
            });
            app.manage(web_mode_mgr);

            let quitting = Arc::clone(&quitting_setup);
            let quitting_tray = Arc::clone(&quitting);

            // System Tray: keeps MCP & Web Mode running in background like Komodoro.
            let open_item =
                MenuItem::with_id(app, "open", "Buka Flowmingo", true, None::<&str>)?;
            let web_item = MenuItem::with_id(
                app,
                "open_web",
                "Buka di Browser (Web Mode)",
                true,
                None::<&str>,
            )?;
            let toggle_web_item = MenuItem::with_id(
                app,
                "toggle_web",
                "Mulai / Hentikan Web Mode",
                true,
                None::<&str>,
            )?;
            let sep_item = PredefinedMenuItem::separator(app)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "Keluar Sepenuhnya", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[&open_item, &web_item, &toggle_web_item, &sep_item, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&tray_menu)
                .tooltip("Flowmingo — Berjalan di latar belakang (MCP aktif)")
                .show_menu_on_left_click(false)
                .on_menu_event(move |app_handle, event| match event.id().as_ref() {
                    "open" => restore_main_window(app_handle),
                    "open_web" => {
                        if let Some(mgr) = app_handle.try_state::<Arc<web_mode::WebModeManager>>() {
                            let mgr = Arc::clone(mgr.inner());
                            tauri::async_runtime::spawn(async move {
                                let status = mgr.status().await;
                                let url = match status.url {
                                    Some(u) => Some(u),
                                    None => mgr.start().await.ok().and_then(|s| s.url),
                                };
                                if let Some(target) = url {
                                    let _ = browser::open_url(&target);
                                }
                            });
                        }
                    }
                    "toggle_web" => {
                        if let Some(mgr) = app_handle.try_state::<Arc<web_mode::WebModeManager>>() {
                            let mgr = Arc::clone(mgr.inner());
                            let handle = app_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                let active = mgr.status().await.enabled;
                                let next_tip = if active {
                                    let _ = mgr.stop().await;
                                    "Flowmingo — MCP aktif · Web Mode OFF"
                                } else {
                                    let _ = mgr.start().await;
                                    "Flowmingo — MCP aktif · Web Mode ON"
                                };
                                if let Some(tray) = handle.tray_by_id("main-tray") {
                                    let _ = tray.set_tooltip(Some(next_tip));
                                }
                            });
                        }
                    }
                    "quit" => {
                        quitting_tray.store(true, Ordering::SeqCst);
                        app_handle.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        restore_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            if let Some(main_win) = app.get_webview_window("main") {
                let bounds_file = app.path().app_data_dir()?.join("window-bounds-v1.json");
                let saved = load_window_bounds(&bounds_file);
                let (init_w, init_h, scale) = apply_proper_window_bounds(&main_win, &saved);
                let state_bounds = Arc::new(Mutex::new((saved, init_w, init_h, scale)));
                let programmatic_until =
                    Arc::new(Mutex::new(Instant::now() + Duration::from_millis(600)));
                let was_maximized =
                    Arc::new(AtomicBool::new(main_win.is_maximized().unwrap_or(false)));
                let win_ref = main_win.clone();
                let bounds_file_ev = bounds_file.clone();
                let quitting_win = Arc::clone(&quitting);

                main_win.on_window_event(move |event| {
                    // Close to system tray instead of exiting so background MCP/Web services stay alive.
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        if !quitting_win.load(Ordering::SeqCst) {
                            api.prevent_close();
                            let _ = win_ref.hide();
                            set_webview_low_memory(&win_ref, true);
                        }
                        return;
                    }
                    // Ask WebView2 to trim its memory while the window is in the background.
                    if let WindowEvent::Focused(focused) = event {
                        set_webview_low_memory(&win_ref, !*focused);
                    }
                    if let WindowEvent::Resized(phys) = event {
                        if phys.width == 0 || phys.height == 0 {
                            return;
                        }
                        let is_max = win_ref.is_maximized().unwrap_or(false);
                        if is_max {
                            was_maximized.store(true, Ordering::SeqCst);
                            return;
                        }
                        if was_maximized.swap(false, Ordering::SeqCst) {
                            if let Ok(mut until) = programmatic_until.lock() {
                                *until = Instant::now() + Duration::from_millis(500);
                            }
                            if let Ok(mut guard) = state_bounds.lock() {
                                let (nw, nh, nscale) =
                                    apply_proper_window_bounds(&win_ref, &guard.0);
                                guard.1 = nw;
                                guard.2 = nh;
                                guard.3 = nscale;
                            }
                            return;
                        }
                        let in_cooldown = programmatic_until
                            .lock()
                            .is_ok_and(|until| Instant::now() < *until);
                        if in_cooldown {
                            return;
                        }
                        if let Ok(mut guard) = state_bounds.lock() {
                            let cur_scale = win_ref.scale_factor().unwrap_or(guard.3);
                            let lw = (phys.width as f64 / cur_scale).round();
                            let lh = (phys.height as f64 / cur_scale).round();
                            if lw >= MIN_WIDTH
                                && lh >= MIN_HEIGHT
                                && ((lw - guard.1).abs() > 6.0 || (lh - guard.2).abs() > 6.0)
                            {
                                guard.0 = WindowBounds {
                                    width: lw,
                                    height: lh,
                                    user_resized: true,
                                };
                                guard.1 = lw;
                                guard.2 = lh;
                                guard.3 = cur_scale;
                                let _ = write_json_atomic(&bounds_file_ev, &guard.0);
                            }
                        }
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hide_to_tray,
            load_state,
            save_state,
            backup_before_update,
            get_mcp_status,
            fetch_release_notes,
            reset_window_size,
            scan_project_directory,
            read_project_file,
            read_project_attachment,
            open_attachment_externally,
            import_obsidian_vault,
            export_obsidian_vault,
            export_skill_to_dir,
            drive::google_oauth_status,
            drive::google_save_oauth_config,
            drive::google_login,
            drive::google_restore_session,
            drive::google_set_local_mode,
            drive::google_profile,
            drive::google_drive_connected,
            drive::google_logout,
            drive::drive_load_workspace,
            drive::drive_save_workspace,
            drive::drive_list_wiki_shares,
            drive::drive_share_wikis,
            drive::drive_revoke_wiki_share,
            drive::drive_read_shared_wikis,
            drive::drive_push_shared_wikis,
            drive::drive_upload_comparison_image,
            web_mode::get_web_mode_status,
            web_mode::set_web_mode,
            web_mode::open_web_mode_url
        ])
        .build(tauri::generate_context!())
        .expect("error while building Flowmingo");

    app.run(move |_app_handle, event| {
        if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none() && !quitting_run.load(Ordering::SeqCst) {
                api.prevent_exit();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compute_proper_window_size_respects_work_area() {
        let (w_fhd, h_fhd) = compute_proper_window_size(1920, 1040, 1.0);
        assert_eq!(w_fhd, 1120.0);
        assert_eq!(h_fhd, 760.0);

        let (w_small, h_small) = compute_proper_window_size(1024, 700, 1.0);
        assert_eq!(w_small, 992.0);
        assert_eq!(h_small, 668.0);
    }

    #[test]
    fn load_state_recovers_from_backup_when_primary_corrupt() {
        let dir = tempfile::tempdir().expect("tempdir");
        let primary = dir.path().join("flowmingo_state.json");
        let backup = dir.path().join("flowmingo_state.backup.json");
        let pre_update = dir.path().join("flowmingo_state.pre-update.json");

        let saved = json!({ "selectedAgent": "antigravity", "privacyMode": "basic" });
        save_state_with_backup(&primary, &backup, &saved).expect("initial save");
        let updated = json!({ "selectedAgent": "cursor", "privacyMode": "full" });
        save_state_with_backup(&primary, &backup, &updated).expect("second save");

        fs::write(&primary, "{corrupt json").expect("corrupt primary");
        let recovered = load_state_with_fallback(&primary, &backup, &pre_update)
            .expect("should recover from backup");
        assert_eq!(recovered["selectedAgent"], "antigravity");

        write_json_atomic(&pre_update, &updated).expect("pre-update snapshot");
        fs::write(&backup, "broken").expect("corrupt backup");
        let recovered_pre = load_state_with_fallback(&primary, &backup, &pre_update)
            .expect("should recover from pre-update snapshot");
        assert_eq!(recovered_pre["selectedAgent"], "cursor");
    }

    #[test]
    fn scanner_excludes_sensitive_and_heavy_directories() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path();

        fs::write(root.join("package.json"), r#"{"name":"demo"}"#).unwrap();
        fs::write(root.join(".env"), "SECRET=123").unwrap();
        fs::write(root.join(".env.local"), "TOKEN=abc").unwrap();
        fs::write(root.join("private.key"), "KEY").unwrap();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src/App.tsx"), "export function App() { return null; }\n").unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::write(root.join("node_modules/pkg/index.js"), "module.exports = 1;").unwrap();

        let result = scan_directory_impl(root.to_str().unwrap(), "basic").expect("scan ok");
        assert_eq!(result.ignored_sensitive_count, 3);
        assert_eq!(result.total_files, 2);
        assert!(result.detected_stacks.contains(&"Node.js".to_owned()));
        assert!(result.detected_stacks.contains(&"React".to_owned()));
        assert!(!result.files.iter().any(|f| f.relative_path.contains("node_modules")));
        assert!(!result.files.iter().any(|f| f.relative_path.contains(".env")));
    }

    #[test]
    fn read_project_file_blocks_traversal_and_sensitive_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path();
        fs::write(root.join(".env"), "API_KEY=secret").unwrap();
        fs::write(root.join("notes.txt"), "hello flowmingo").unwrap();

        let env_err = read_project_file_impl(root.to_str().unwrap(), ".env")
            .expect_err("must reject .env");
        assert!(env_err.contains("sensitif"));

        let trav_err = read_project_file_impl(root.to_str().unwrap(), "../outside.txt")
            .expect_err("must reject traversal");
        assert!(!trav_err.is_empty());

        let ok = read_project_file_impl(root.to_str().unwrap(), "notes.txt")
            .expect("safe file readable");
        assert_eq!(ok, "hello flowmingo");

        fs::write(root.join("preview.png"), [0x89, 0x50, 0x4E, 0x47]).unwrap();
        let img = read_project_attachment(
            root.to_str().unwrap().to_owned(),
            "preview.png".to_owned(),
        )
        .expect("image attachment readable");
        assert_eq!(img.kind, "image");
        assert_eq!(img.mime_type, "image/png");
        assert!(img.data_url.as_deref().unwrap_or("").starts_with("data:image/png;base64,"));

        let env_att = read_project_attachment(
            root.to_str().unwrap().to_owned(),
            ".env".to_owned(),
        )
        .expect_err("must reject .env attachment");
        assert!(env_att.contains("sensitif"));
    }

    #[test]
    fn tauri_config_has_valid_updater_plugin_config() {
        let raw = include_str!("../tauri.conf.json");
        let cfg: Value = serde_json::from_str(raw).expect("valid tauri.conf.json");
        assert_eq!(
            cfg["bundle"]["createUpdaterArtifacts"],
            json!(true),
            "bundle.createUpdaterArtifacts must be true for automatic updates"
        );
        let updater = cfg["plugins"]["updater"]
            .as_object()
            .expect("plugins.updater must be an object (non-null) when tauri-plugin-updater is registered");
        let pubkey = updater
            .get("pubkey")
            .and_then(|v| v.as_str())
            .expect("plugins.updater.pubkey must be a string");
        assert!(
            pubkey.trim().len() > 20,
            "plugins.updater.pubkey must be a non-empty minisign key"
        );
        let endpoints = updater
            .get("endpoints")
            .and_then(|v| v.as_array())
            .expect("plugins.updater.endpoints must be an array");
        assert!(
            endpoints.iter().any(|e| {
                e.as_str() == Some("https://github.com/fiansyahm31125/flowmingo-releases/releases/latest/download/latest.json")
            }),
            "plugins.updater.endpoints must include flowmingo-releases latest.json"
        );
    }

    #[test]
    fn capabilities_include_window_control_permissions() {
        let raw = include_str!("../capabilities/default.json");
        let cap: Value = serde_json::from_str(raw).expect("valid capabilities/default.json");
        let permissions = cap["permissions"]
            .as_array()
            .expect("permissions array")
            .iter()
            .filter_map(|p| p.as_str())
            .collect::<Vec<_>>();

        for required in [
            "core:window:allow-minimize",
            "core:window:allow-toggle-maximize",
            "core:window:allow-close",
            "core:window:allow-start-dragging",
            "core:window:allow-is-maximized",
        ] {
            assert!(
                permissions.contains(&required),
                "capabilities/default.json must allow {required}"
            );
        }
    }
}

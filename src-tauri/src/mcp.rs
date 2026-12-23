use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};

pub const DEFAULT_MCP_PORT: u16 = 4319;
pub const MAX_MCP_PORT: u16 = 4329;
pub const WORKSPACE_UPDATED_EVENT: &str = "flowmingo://workspace-updated";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub running: bool,
    pub port: u16,
    pub endpoint: String,
    pub data_path: String,
}

pub struct McpSharedState {
    pub state: Mutex<Value>,
    pub primary_path: PathBuf,
    pub backup_path: PathBuf,
    pub port: Mutex<u16>,
    pub running: Mutex<bool>,
}

impl McpSharedState {
    pub fn new(initial_state: Value, primary_path: PathBuf, backup_path: PathBuf) -> Self {
        Self {
            state: Mutex::new(normalize_workspace_state(initial_state)),
            primary_path,
            backup_path,
            port: Mutex::new(DEFAULT_MCP_PORT),
            running: Mutex::new(false),
        }
    }

    pub fn persist_locked(&self, state: &Value) -> Result<(), String> {
        if self.primary_path.is_file() {
            let _ = fs::copy(&self.primary_path, &self.backup_path);
        }
        crate::write_json_atomic(&self.primary_path, state)
    }

    pub fn status(&self) -> McpServerStatus {
        let port = *self.port.lock().unwrap_or_else(|e| e.into_inner());
        let running = *self.running.lock().unwrap_or_else(|e| e.into_inner());
        McpServerStatus {
            running,
            port,
            endpoint: format!("http://127.0.0.1:{port}/mcp"),
            data_path: self.primary_path.to_string_lossy().into_owned(),
        }
    }
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe as i64 + era * 400 + i64::from(m <= 2);
    (y, m, d)
}

/// Current UTC time as ISO-8601 (`2026-12-16T08:30:00.000Z`), matching `new Date().toISOString()`.
fn now_iso_stamp() -> String {
    let dur = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let secs = dur.as_secs();
    let (y, m, d) = civil_from_days((secs / 86_400) as i64);
    let rem = secs % 86_400;
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60,
        dur.subsec_millis()
    )
}

pub fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_dash = false;
    for ch in input.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "item".to_owned()
    } else {
        out
    }
}

fn normalize_status(raw: Option<&str>) -> &'static str {
    match raw
        .unwrap_or("belum")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "selesai" | "done" | "completed" | "finished" => "selesai",
        "proses" | "in_progress" | "progress" | "doing" | "wip" => "proses",
        _ => "belum",
    }
}

pub fn extract_wikilinks(markdown: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut seen = BTreeSet::new();
    let mut rest = markdown;
    while let Some(start) = rest.find("[[") {
        let after_open = &rest[start + 2..];
        let Some(end) = after_open.find("]]") else {
            break;
        };
        let raw_inner = &after_inner_target(&after_open[..end]);
        let trimmed = raw_inner.trim();
        if !trimmed.is_empty() {
            let key = trimmed.to_ascii_lowercase();
            if seen.insert(key) {
                links.push(trimmed.to_owned());
            }
        }
        rest = &after_open[end + 2..];
    }
    links
}

fn after_inner_target(inner: &str) -> String {
    inner
        .split('|')
        .next()
        .unwrap_or("")
        .split('#')
        .next()
        .unwrap_or("")
        .to_owned()
}

pub fn normalize_workspace_state(mut val: Value) -> Value {
    if !val.is_object() {
        val = json!({});
    }
    let obj = val.as_object_mut().expect("object");
    if !obj.contains_key("projectName") || !obj["projectName"].is_string() {
        obj.insert("projectName".to_owned(), json!("Proyek Aktif"));
    }
    if !obj.contains_key("rootPath") || !obj["rootPath"].is_string() {
        obj.insert("rootPath".to_owned(), json!(""));
    }
    if !obj.contains_key("selectedAgent") || !obj["selectedAgent"].is_string() {
        obj.insert("selectedAgent".to_owned(), json!("antigravity"));
    }
    if !obj.contains_key("features") || !obj["features"].is_array() {
        obj.insert("features".to_owned(), json!([]));
    }
    if !obj.contains_key("wikis") || !obj["wikis"].is_array() {
        obj.insert("wikis".to_owned(), json!([]));
    }
    if !obj.contains_key("wikiFolders") || !obj["wikiFolders"].is_array() {
        obj.insert("wikiFolders".to_owned(), json!([]));
    }
    if !obj.contains_key("skills") || !obj["skills"].is_array() {
        obj.insert("skills".to_owned(), json!([]));
    }
    if !obj.contains_key("mcpLogs") || !obj["mcpLogs"].is_array() {
        obj.insert("mcpLogs".to_owned(), json!([]));
    }
    let settings = normalize_mcp_settings(obj.get("mcpSettings").unwrap_or(&Value::Null));
    obj.insert("mcpSettings".to_owned(), settings);
    val
}

fn append_mcp_log(state: &mut Value, tool: &str, summary: String) {
    append_mcp_log_with_status(state, tool, summary, "ok");
}

fn append_mcp_log_with_status(state: &mut Value, tool: &str, summary: String, status: &str) {
    let entry = json!({
        "id": new_item_id("mcp"),
        "tool": tool,
        "summary": summary,
        "status": status,
        "timestamp": now_iso_stamp(),
    });
    if let Some(arr) = state["mcpLogs"].as_array_mut() {
        arr.insert(0, entry);
        if arr.len() > 30 {
            arr.truncate(30);
        }
    }
}

fn build_graph_payload(state: &Value) -> Value {
    let features = state["features"].as_array().cloned().unwrap_or_default();
    let wikis = state["wikis"].as_array().cloned().unwrap_or_default();

    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    let mut modules = BTreeSet::new();

    for f in &features {
        let id = f["id"].as_str().unwrap_or_default();
        let title = f["title"].as_str().unwrap_or("Fitur");
        let module = f["module"].as_str().unwrap_or("Umum").trim();
        let status = normalize_status(f["status"].as_str());
        if !id.is_empty() {
            nodes.push(json!({
                "id": format!("feature:{id}"),
                "kind": "feature",
                "label": title,
                "status": status,
                "module": module,
            }));
            if !module.is_empty() {
                modules.insert(module.to_owned());
                edges.push(json!({
                    "source": format!("module:{}", slugify(module)),
                    "target": format!("feature:{id}"),
                    "kind": "module",
                }));
            }
            if let Some(wiki_slug) = f["wikiSlug"].as_str().filter(|s| !s.is_empty()) {
                edges.push(json!({
                    "source": format!("feature:{id}"),
                    "target": format!("wiki:{wiki_slug}"),
                    "kind": "docs",
                }));
            }
            if let Some(parent_id) = f["parentId"]
                .as_str()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                edges.push(json!({
                    "source": format!("feature:{}", slugify(parent_id)),
                    "target": format!("feature:{id}"),
                    "kind": "hierarchy",
                }));
            }
            if let Some(rels) = f["relatedFeatureIds"].as_array() {
                for r in rels {
                    if let Some(rel_id) = r.as_str().filter(|s| !s.is_empty()) {
                        edges.push(json!({
                            "source": format!("feature:{id}"),
                            "target": format!("feature:{rel_id}"),
                            "kind": "related",
                        }));
                    }
                }
            }
        }
    }

    for m in modules {
        nodes.push(json!({
            "id": format!("module:{}", slugify(&m)),
            "kind": "module",
            "label": m,
        }));
    }

    for w in &wikis {
        let slug = w["slug"].as_str().unwrap_or_default();
        let title = w["title"].as_str().unwrap_or(slug);
        let content = w["content"].as_str().unwrap_or_default();
        if !slug.is_empty() {
            nodes.push(json!({
                "id": format!("wiki:{slug}"),
                "kind": "wiki",
                "label": title,
            }));
            for link_target in extract_wikilinks(content) {
                let target_slug = slugify(&link_target);
                edges.push(json!({
                    "source": format!("wiki:{slug}"),
                    "target": format!("wiki:{target_slug}"),
                    "kind": "wikilink",
                }));
            }
        }
    }

    json!({
        "nodes": nodes,
        "edges": edges,
    })
}

// ---------------------------------------------------------------------------
// Tool catalog & permissions (single source: mcp/tools.json, shared with the
// Node stdio bridge and the frontend permission panel).
// ---------------------------------------------------------------------------

static TOOLS_JSON: &str = include_str!("../../mcp/tools.json");

fn catalog() -> &'static Value {
    static CATALOG: OnceLock<Value> = OnceLock::new();
    CATALOG.get_or_init(|| serde_json::from_str(TOOLS_JSON).expect("mcp/tools.json harus JSON valid"))
}

fn scope_defs() -> &'static [Value] {
    catalog()["scopes"].as_array().map(Vec::as_slice).unwrap_or(&[])
}

fn tool_catalog() -> &'static [Value] {
    catalog()["tools"].as_array().map(Vec::as_slice).unwrap_or(&[])
}

fn tool_meta(name: &str) -> Option<&'static Value> {
    tool_catalog().iter().find(|t| t["name"].as_str() == Some(name))
}

fn normalize_mcp_settings(raw: &Value) -> Value {
    let enabled = raw["enabled"].as_bool().unwrap_or(true);
    let mut perms = serde_json::Map::new();
    for scope in scope_defs() {
        let id = scope["id"].as_str().unwrap_or_default();
        let has_write = scope["hasWrite"].as_bool().unwrap_or(false);
        let saved = &raw["permissions"][id];
        let read = saved["read"]
            .as_bool()
            .unwrap_or_else(|| scope["defaultRead"].as_bool().unwrap_or(false));
        let write = has_write
            && read
            && saved["write"]
                .as_bool()
                .unwrap_or_else(|| scope["defaultWrite"].as_bool().unwrap_or(false));
        perms.insert(id.to_owned(), json!({ "read": read, "write": write }));
    }
    json!({ "enabled": enabled, "permissions": perms })
}

fn scope_allowed(state: &Value, scope: &str, write: bool) -> bool {
    let settings = &state["mcpSettings"];
    if !settings["enabled"].as_bool().unwrap_or(true) {
        return false;
    }
    let perm = &settings["permissions"][scope];
    let read = perm["read"].as_bool().unwrap_or(false);
    read && (!write || perm["write"].as_bool().unwrap_or(false))
}

fn tool_allowed(state: &Value, meta: &Value) -> bool {
    scope_allowed(
        state,
        meta["scope"].as_str().unwrap_or_default(),
        meta["access"].as_str() == Some("write"),
    )
}

fn scope_label(scope: &str) -> String {
    scope_defs()
        .iter()
        .find(|s| s["id"].as_str() == Some(scope))
        .and_then(|s| s["label"].as_str())
        .unwrap_or(scope)
        .to_owned()
}

fn tool_definitions(state: &Value) -> Value {
    let tools: Vec<Value> = tool_catalog()
        .iter()
        .filter(|t| tool_allowed(state, t))
        .map(|t| {
            json!({
                "name": t["name"],
                "description": t["description"],
                "inputSchema": t["inputSchema"],
                "annotations": {
                    "readOnlyHint": t["access"].as_str() == Some("read"),
                    "destructiveHint": t["risky"].as_bool().unwrap_or(false),
                },
            })
        })
        .collect();
    Value::Array(tools)
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

fn arg_str<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args[key].as_str().map(str::trim).filter(|s| !s.is_empty())
}

fn str_list(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_owned()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn opt_str_value(v: &Value) -> Value {
    v.as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| json!(s))
        .unwrap_or(Value::Null)
}

fn new_item_id(prefix: &str) -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}-{millis:x}{n:x}")
}

fn today_ymd() -> String {
    now_iso_stamp().chars().take(10).collect()
}

fn normalize_folder(raw: &str) -> Option<String> {
    let parts: Vec<&str> = raw
        .trim()
        .split(['/', '\\'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn remap_folder_path(current: &str, old_prefix: &str, new_prefix: &str) -> String {
    if current == old_prefix {
        new_prefix.to_owned()
    } else if let Some(rest) = current.strip_prefix(&format!("{old_prefix}/")) {
        format!("{new_prefix}/{rest}")
    } else {
        current.to_owned()
    }
}

fn ensure_string_in_array(state: &mut Value, key: &str, value: &str) {
    if !state[key].is_array() {
        state[key] = json!([]);
    }
    if let Some(arr) = state[key].as_array_mut() {
        if !arr.iter().any(|v| v.as_str() == Some(value)) {
            arr.push(json!(value));
        }
    }
}

fn normalize_checklist(items: &[Value]) -> Vec<Value> {
    items
        .iter()
        .filter_map(|v| {
            let text = v["text"].as_str().or_else(|| v["title"].as_str())?.trim().to_owned();
            if text.is_empty() {
                return None;
            }
            let mut obj = v.as_object().cloned().unwrap_or_default();
            obj.remove("title");
            let id = v["id"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .unwrap_or_else(|| new_item_id("cl"));
            obj.insert("id".to_owned(), json!(id));
            obj.insert("text".to_owned(), json!(text));
            obj.insert("done".to_owned(), json!(v["done"].as_bool().unwrap_or(false)));
            Some(Value::Object(obj))
        })
        .collect()
}

fn find_feature_index(state: &Value, id: Option<&str>, title: Option<&str>) -> Option<usize> {
    let features = state["features"].as_array()?;
    if let Some(raw) = id.map(str::trim).filter(|s| !s.is_empty()) {
        let slug = slugify(raw);
        if let Some(i) = features
            .iter()
            .position(|f| f["id"].as_str() == Some(raw) || f["id"].as_str() == Some(slug.as_str()))
        {
            return Some(i);
        }
    }
    if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
        return features
            .iter()
            .position(|f| f["title"].as_str().is_some_and(|ft| ft.trim().eq_ignore_ascii_case(t)));
    }
    None
}

fn require_feature_index(state: &Value, args: &Value, id_key: &str) -> Result<usize, String> {
    let id = arg_str(args, id_key);
    let title = if id_key == "id" { arg_str(args, "title") } else { None };
    find_feature_index(state, id, title).ok_or_else(|| {
        format!("Fitur '{}' tidak ditemukan.", id.or(title).unwrap_or(""))
    })
}

fn descendant_ids(state: &Value, root_id: &str) -> Vec<String> {
    let features = state["features"].as_array().cloned().unwrap_or_default();
    let mut out = Vec::new();
    let mut stack = vec![root_id.to_owned()];
    while let Some(current) = stack.pop() {
        for f in &features {
            let pid = f["parentId"].as_str().unwrap_or("").trim();
            if !pid.is_empty() && (pid == current || slugify(pid) == current) {
                if let Some(fid) = f["id"].as_str() {
                    if fid != root_id && !out.iter().any(|x| x == fid) {
                        out.push(fid.to_owned());
                        stack.push(fid.to_owned());
                    }
                }
            }
        }
    }
    out
}

fn wiki_index(state: &Value, raw: &str) -> Option<usize> {
    let slug = slugify(raw);
    let wikis = state["wikis"].as_array()?;
    wikis
        .iter()
        .position(|w| w["slug"].as_str() == Some(raw.trim()) || w["slug"].as_str() == Some(slug.as_str()))
        .or_else(|| {
            wikis
                .iter()
                .position(|w| w["title"].as_str().is_some_and(|t| t.trim().eq_ignore_ascii_case(raw.trim())))
        })
}

fn skill_index(state: &Value, raw: &str) -> Option<usize> {
    let slug = slugify(raw);
    let skills = state["skills"].as_array()?;
    skills
        .iter()
        .position(|s| s["id"].as_str() == Some(raw.trim()) || s["id"].as_str() == Some(slug.as_str()))
        .or_else(|| {
            skills
                .iter()
                .position(|s| s["name"].as_str().is_some_and(|n| n.trim().eq_ignore_ascii_case(raw.trim())))
        })
}

// ---------------------------------------------------------------------------
// Projects (managed list + saved snapshots)
// ---------------------------------------------------------------------------

fn default_project(state: &Value) -> Value {
    let name = state["projectName"].as_str().unwrap_or("Proyek Aktif");
    json!({
        "id": slugify(name),
        "name": name,
        "description": "Proyek default workspace",
        "color": "#F97316",
        "rootPath": state["rootPath"].as_str().unwrap_or(""),
        "updatedAt": now_iso_stamp(),
    })
}

fn managed_projects(state: &Value) -> Vec<Value> {
    match state["projects"].as_array() {
        Some(arr) if !arr.is_empty() => arr.clone(),
        _ => vec![default_project(state)],
    }
}

fn materialize_projects(state: &mut Value) {
    let list = managed_projects(state);
    state["projects"] = Value::Array(list);
}

fn project_index(projects: &[Value], raw: &str) -> Option<usize> {
    let slug = slugify(raw);
    projects
        .iter()
        .position(|p| p["id"].as_str() == Some(raw.trim()) || p["id"].as_str() == Some(slug.as_str()))
        .or_else(|| {
            projects
                .iter()
                .position(|p| p["name"].as_str().is_some_and(|n| n.trim().eq_ignore_ascii_case(raw.trim())))
        })
}

fn project_stats(state: &Value, project_id: &str) -> Value {
    let feats: Vec<&Value> = state["features"]
        .as_array()
        .map(|a| a.iter().filter(|f| f["projectId"].as_str() == Some(project_id)).collect())
        .unwrap_or_default();
    let total = feats.len();
    let done = feats
        .iter()
        .filter(|f| normalize_status(f["status"].as_str()) == "selesai")
        .count();
    let in_progress = feats
        .iter()
        .filter(|f| normalize_status(f["status"].as_str()) == "proses")
        .count();
    let percent = if total == 0 { 0 } else { (done * 100 + total / 2) / total };
    json!({ "features": total, "selesai": done, "proses": in_progress, "percentDone": percent })
}

fn current_snapshot(state: &Value) -> Value {
    json!({
        "id": slugify(state["projectName"].as_str().unwrap_or("proyek")),
        "projectName": state["projectName"],
        "rootPath": state["rootPath"],
        "selectedAgent": state["selectedAgent"],
        "features": state["features"],
        "wikis": state["wikis"],
        "skills": state["skills"],
        "mcpLogs": state["mcpLogs"],
        "updatedAt": now_iso_stamp(),
    })
}

/// Fields that belong to the whole app (not a single project) and survive a project switch.
fn carry_app_fields(prev: &Value, next: &mut serde_json::Map<String, Value>) {
    for key in ["appearance", "mcpSettings", "skillCategories"] {
        if let Some(v) = prev.get(key) {
            if !v.is_null() {
                next.insert(key.to_owned(), v.clone());
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Upserts (merge: fields the caller omits are kept)
// ---------------------------------------------------------------------------

fn resolve_parent_id(args: &Value, self_id: &str) -> Value {
    let raw_parent = arg_str(args, "parentId")
        .map(slugify)
        .or_else(|| arg_str(args, "parentTitle").map(slugify));
    match raw_parent {
        Some(pid) if !pid.is_empty() && pid != self_id => json!(pid),
        _ => Value::Null,
    }
}

fn upsert_feature_with_parent(state: &mut Value, args: &Value, parent: Option<&Value>) -> Value {
    let title = arg_str(args, "title").unwrap_or("Fitur Tanpa Nama").to_owned();
    let candidate_id = arg_str(args, "id").map(slugify).unwrap_or_else(|| slugify(&title));
    let idx = find_feature_index(state, Some(&candidate_id), Some(&title));
    let is_new = idx.is_none();
    let mut obj = idx
        .and_then(|i| state["features"][i].as_object().cloned())
        .unwrap_or_default();

    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or(candidate_id);
    obj.insert("id".to_owned(), json!(id));
    obj.insert("title".to_owned(), json!(title));

    if let Some(d) = args["description"].as_str() {
        obj.insert("description".to_owned(), json!(d.trim()));
    } else if is_new {
        obj.insert("description".to_owned(), json!(""));
    }

    if let Some(m) = arg_str(args, "module") {
        obj.insert("module".to_owned(), json!(m));
    } else if is_new {
        let inherited = parent
            .and_then(|p| p["module"].as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Umum");
        obj.insert("module".to_owned(), json!(inherited));
    }

    if args["status"].is_string() {
        obj.insert("status".to_owned(), json!(normalize_status(args["status"].as_str())));
    } else if is_new {
        obj.insert("status".to_owned(), json!("belum"));
    }

    if let Some(p) = parent {
        let pid = p["id"].as_str().unwrap_or("");
        obj.insert(
            "parentId".to_owned(),
            if pid.is_empty() || pid == id { Value::Null } else { json!(pid) },
        );
    } else if args.get("parentId").is_some() || args.get("parentTitle").is_some() {
        obj.insert("parentId".to_owned(), resolve_parent_id(args, &id));
    } else if is_new {
        obj.insert("parentId".to_owned(), Value::Null);
    }

    if let Some(v) = args.get("projectId") {
        obj.insert("projectId".to_owned(), opt_str_value(v));
    } else if is_new {
        let inherited = parent
            .map(|p| p["projectId"].clone())
            .filter(Value::is_string)
            .unwrap_or(Value::Null);
        obj.insert("projectId".to_owned(), inherited);
    }

    if args["files"].is_array() {
        obj.insert("files".to_owned(), json!(str_list(&args["files"])));
    } else if is_new {
        obj.insert("files".to_owned(), json!([]));
    }

    if let Some(v) = args.get("wikiSlug") {
        let slug = v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(slugify);
        obj.insert("wikiSlug".to_owned(), slug.map(Value::from).unwrap_or(Value::Null));
    } else if is_new {
        obj.insert("wikiSlug".to_owned(), Value::Null);
    }

    if args["relatedFeatureIds"].is_array() {
        let rel: Vec<String> = str_list(&args["relatedFeatureIds"]).iter().map(|s| slugify(s)).collect();
        obj.insert("relatedFeatureIds".to_owned(), json!(rel));
    } else if is_new {
        obj.insert("relatedFeatureIds".to_owned(), json!([]));
    }

    for key in ["startDate", "dueDate"] {
        if let Some(v) = args.get(key) {
            match v.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                Some(s) => {
                    obj.insert(key.to_owned(), json!(s));
                }
                None => {
                    obj.remove(key);
                }
            }
        }
    }

    if let Some(v) = args.get("priority") {
        let pr = v
            .as_str()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| matches!(s.as_str(), "rendah" | "sedang" | "tinggi"));
        match pr {
            Some(p) => {
                obj.insert("priority".to_owned(), json!(p));
            }
            None => {
                obj.remove("priority");
            }
        }
    }

    if let Some(arr) = args["checklist"].as_array() {
        obj.insert("checklist".to_owned(), Value::Array(normalize_checklist(arr)));
    } else if is_new {
        obj.insert("checklist".to_owned(), json!([]));
    }

    if is_new {
        obj.insert("source".to_owned(), json!("mcp"));
    }
    obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));

    let item = Value::Object(obj);
    match idx {
        Some(i) => state["features"][i] = item.clone(),
        None => {
            if let Some(arr) = state["features"].as_array_mut() {
                arr.push(item.clone());
            }
        }
    }
    item
}

fn upsert_feature_tree_in_state(state: &mut Value, args: &Value, parent: Option<&Value>) -> (Value, usize) {
    let item = upsert_feature_with_parent(state, args, parent);
    let mut count = 1usize;
    if let Some(children) = args["children"].as_array() {
        for child in children {
            if arg_str(child, "title").is_some() {
                let (_, sub_count) = upsert_feature_tree_in_state(state, child, Some(&item));
                count += sub_count;
            }
        }
    }
    (item, count)
}

fn upsert_wiki_in_state(state: &mut Value, args: &Value) -> Value {
    let title = arg_str(args, "title").unwrap_or("Catatan").to_owned();
    let slug = arg_str(args, "slug").map(slugify).unwrap_or_else(|| slugify(&title));
    let idx = state["wikis"]
        .as_array()
        .and_then(|arr| arr.iter().position(|w| w["slug"].as_str() == Some(slug.as_str())));
    let is_new = idx.is_none();
    let mut obj = idx
        .and_then(|i| state["wikis"][i].as_object().cloned())
        .unwrap_or_default();

    obj.insert("slug".to_owned(), json!(slug));
    obj.insert("title".to_owned(), json!(title));
    if let Some(c) = args["content"].as_str() {
        obj.insert("content".to_owned(), json!(c));
    } else if is_new {
        obj.insert("content".to_owned(), json!(""));
    }
    if let Some(v) = args.get("folder") {
        match v.as_str().and_then(normalize_folder) {
            Some(f) => {
                ensure_string_in_array(state, "wikiFolders", &f);
                obj.insert("folder".to_owned(), json!(f));
            }
            None => {
                obj.remove("folder");
            }
        }
    }
    if args["tags"].is_array() {
        obj.insert("tags".to_owned(), json!(str_list(&args["tags"])));
    } else if is_new {
        obj.insert("tags".to_owned(), json!([]));
    }
    if is_new {
        obj.insert("source".to_owned(), json!("mcp"));
    }
    obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));

    let page = Value::Object(obj);
    match idx {
        Some(i) => state["wikis"][i] = page.clone(),
        None => {
            if let Some(arr) = state["wikis"].as_array_mut() {
                arr.push(page.clone());
            }
        }
    }
    page
}

fn upsert_skill_in_state(state: &mut Value, args: &Value) -> Value {
    let name = arg_str(args, "name").unwrap_or("skill-baru").to_owned();
    let id = arg_str(args, "id").map(slugify).unwrap_or_else(|| slugify(&name));
    let idx = state["skills"]
        .as_array()
        .and_then(|arr| arr.iter().position(|s| s["id"].as_str() == Some(id.as_str())));
    let is_new = idx.is_none();
    let mut obj = idx
        .and_then(|i| state["skills"][i].as_object().cloned())
        .unwrap_or_default();

    obj.insert("id".to_owned(), json!(id));
    obj.insert("name".to_owned(), json!(name));
    if let Some(v) = args.get("category") {
        match v.as_str().and_then(normalize_folder) {
            Some(cat) => {
                if cat != "Umum" {
                    ensure_string_in_array(state, "skillCategories", &cat);
                }
                obj.insert("category".to_owned(), json!(cat));
            }
            None => {
                obj.remove("category");
            }
        }
    }
    if let Some(d) = args["description"].as_str() {
        obj.insert("description".to_owned(), json!(d.trim()));
    } else if is_new {
        obj.insert("description".to_owned(), json!(""));
    }
    if let Some(ins) = args["instructions"].as_str() {
        obj.insert("instructions".to_owned(), json!(ins));
    } else if is_new {
        obj.insert("instructions".to_owned(), json!(""));
    }
    for key in ["triggers", "tags", "linkedModules"] {
        if args[key].is_array() {
            obj.insert(key.to_owned(), json!(str_list(&args[key])));
        } else if is_new {
            obj.insert(key.to_owned(), json!([]));
        }
    }
    if is_new {
        obj.insert("source".to_owned(), json!("mcp"));
    }
    obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));

    let skill = Value::Object(obj);
    match idx {
        Some(i) => state["skills"][i] = skill.clone(),
        None => {
            if let Some(arr) = state["skills"].as_array_mut() {
                arr.push(skill.clone());
            }
        }
    }
    skill
}

fn char_snippet(content: &str, needle_lower: &str) -> String {
    let lower = content.to_lowercase();
    let Some(byte_pos) = lower.find(needle_lower) else {
        return content.chars().take(160).collect();
    };
    // Map byte offset in lowercased text to a char offset (lowercasing can change byte length).
    let char_pos = lower[..byte_pos].chars().count();
    let start = char_pos.saturating_sub(70);
    let snippet: String = content.chars().skip(start).take(160).collect();
    let prefix = if start > 0 { "…" } else { "" };
    format!("{prefix}{}", snippet.replace('\n', " "))
}

// ---------------------------------------------------------------------------
// Tool execution
// ---------------------------------------------------------------------------

type ToolResult = Result<(Value, bool), String>;

fn read_ok(v: Value) -> ToolResult {
    Ok((v, false))
}

fn execute_tool(name: &str, args: &Value, state: &mut Value) -> ToolResult {
    match name {
        // ----- workspace -----
        "get_workspace" => read_ok(json!({
            "projectName": state["projectName"],
            "rootPath": state["rootPath"],
            "selectedAgent": state["selectedAgent"],
            "counts": {
                "features": state["features"].as_array().map_or(0, Vec::len),
                "wikis": state["wikis"].as_array().map_or(0, Vec::len),
                "skills": state["skills"].as_array().map_or(0, Vec::len),
                "projects": managed_projects(state).len(),
                "savedProjects": state["savedProjects"].as_array().map_or(0, Vec::len),
            },
        })),
        "get_summary" => {
            let today = arg_str(args, "today").map(str::to_owned).unwrap_or_else(today_ymd);
            let pid = arg_str(args, "projectId");
            let feats: Vec<Value> = state["features"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter(|f| pid.is_none_or(|p| f["projectId"].as_str() == Some(p)))
                .collect();
            let mut by_status = [0usize; 3];
            let mut cl_done = 0usize;
            let mut cl_total = 0usize;
            let mut overdue = Vec::new();
            let mut high_open = Vec::new();
            for f in &feats {
                let st = normalize_status(f["status"].as_str());
                by_status[match st { "selesai" => 2, "proses" => 1, _ => 0 }] += 1;
                if let Some(cl) = f["checklist"].as_array() {
                    cl_total += cl.len();
                    cl_done += cl.iter().filter(|c| c["done"].as_bool() == Some(true)).count();
                }
                let brief = json!({
                    "id": f["id"], "title": f["title"], "status": st,
                    "dueDate": f["dueDate"], "priority": f["priority"],
                });
                if st != "selesai" {
                    if f["dueDate"].as_str().is_some_and(|d| !d.is_empty() && d < today.as_str()) {
                        overdue.push(brief.clone());
                    }
                    if f["priority"].as_str() == Some("tinggi") {
                        high_open.push(brief);
                    }
                }
            }
            let total = feats.len();
            let percent = if total == 0 { 0 } else { (by_status[2] * 100 + total / 2) / total };
            read_ok(json!({
                "projectName": state["projectName"],
                "projectId": pid,
                "today": today,
                "total": total,
                "byStatus": { "belum": by_status[0], "proses": by_status[1], "selesai": by_status[2] },
                "percentDone": percent,
                "checklist": { "done": cl_done, "total": cl_total },
                "overdue": overdue,
                "highPriorityOpen": high_open,
            }))
        }
        "update_workspace" => {
            let mut changed = Vec::new();
            if let Some(pn) = arg_str(args, "projectName") {
                state["projectName"] = json!(pn);
                changed.push("nama");
            }
            if let Some(rp) = args["rootPath"].as_str() {
                state["rootPath"] = json!(rp.trim());
                changed.push("folder");
            }
            if let Some(agent) = arg_str(args, "selectedAgent") {
                const AGENTS: [&str; 9] = [
                    "antigravity", "claude-code", "cursor", "codex", "gemini-cli",
                    "windsurf", "github-copilot", "opencode", "lainnya",
                ];
                if !AGENTS.contains(&agent) {
                    return Err(format!("Agent '{agent}' tidak dikenal."));
                }
                state["selectedAgent"] = json!(agent);
                changed.push("agent");
            }
            if changed.is_empty() {
                return Err("Tidak ada field yang diubah.".to_owned());
            }
            append_mcp_log(state, "update_workspace", format!("Workspace diperbarui ({})", changed.join(", ")));
            Ok((json!({
                "projectName": state["projectName"],
                "rootPath": state["rootPath"],
                "selectedAgent": state["selectedAgent"],
            }), true))
        }

        // ----- projects -----
        "list_projects" => {
            let projects: Vec<Value> = managed_projects(state)
                .into_iter()
                .map(|mut p| {
                    let pid = p["id"].as_str().unwrap_or_default().to_owned();
                    p["stats"] = project_stats(state, &pid);
                    p
                })
                .collect();
            let unassigned = state["features"]
                .as_array()
                .map_or(0, |a| a.iter().filter(|f| !f["projectId"].is_string()).count());
            read_ok(json!({ "total": projects.len(), "projects": projects, "featuresWithoutProject": unassigned }))
        }
        "get_project" => {
            let raw = arg_str(args, "id").ok_or("Parameter 'id' wajib diisi.")?;
            let projects = managed_projects(state);
            let i = project_index(&projects, raw).ok_or_else(|| format!("Proyek '{raw}' tidak ditemukan."))?;
            let mut p = projects[i].clone();
            let pid = p["id"].as_str().unwrap_or_default().to_owned();
            p["stats"] = project_stats(state, &pid);
            p["features"] = Value::Array(
                state["features"]
                    .as_array()
                    .map(|a| a.iter().filter(|f| f["projectId"].as_str() == Some(pid.as_str())).cloned().collect())
                    .unwrap_or_default(),
            );
            read_ok(p)
        }
        "upsert_project" => {
            let name = arg_str(args, "name").ok_or("Parameter 'name' wajib diisi.")?.to_owned();
            materialize_projects(state);
            let projects = state["projects"].as_array().cloned().unwrap_or_default();
            let idx = arg_str(args, "id")
                .and_then(|id| project_index(&projects, id))
                .or_else(|| if arg_str(args, "id").is_none() { project_index(&projects, &name) } else { None });
            let is_new = idx.is_none();
            let mut obj = idx.and_then(|i| projects[i].as_object().cloned()).unwrap_or_default();
            if is_new {
                let base = arg_str(args, "id").map(slugify).unwrap_or_else(|| slugify(&name));
                let id = if projects.iter().any(|p| p["id"].as_str() == Some(base.as_str())) {
                    new_item_id(&base)
                } else {
                    base
                };
                obj.insert("id".to_owned(), json!(id));
                obj.insert("description".to_owned(), json!(""));
                obj.insert("color".to_owned(), json!("#F97316"));
            }
            obj.insert("name".to_owned(), json!(name));
            if let Some(d) = args["description"].as_str() {
                obj.insert("description".to_owned(), json!(d.trim()));
            }
            if let Some(c) = arg_str(args, "color") {
                obj.insert("color".to_owned(), json!(c));
            }
            if let Some(rp) = args["rootPath"].as_str() {
                obj.insert("rootPath".to_owned(), json!(rp.trim()));
            }
            obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));
            let item = Value::Object(obj);
            match idx {
                Some(i) => state["projects"][i] = item.clone(),
                None => {
                    if let Some(arr) = state["projects"].as_array_mut() {
                        arr.push(item.clone());
                    }
                }
            }
            append_mcp_log(state, "upsert_project", format!("Proyek '{name}'{}", if is_new { " ditambahkan" } else { " diperbarui" }));
            Ok((item, true))
        }
        "delete_project" => {
            let raw = arg_str(args, "id").ok_or("Parameter 'id' wajib diisi.")?;
            materialize_projects(state);
            let projects = state["projects"].as_array().cloned().unwrap_or_default();
            let i = project_index(&projects, raw).ok_or_else(|| format!("Proyek '{raw}' tidak ditemukan."))?;
            if projects.len() <= 1 {
                return Err("Proyek terakhir tidak bisa dihapus.".to_owned());
            }
            let removed = projects[i].clone();
            let pid = removed["id"].as_str().unwrap_or_default().to_owned();
            if let Some(arr) = state["projects"].as_array_mut() {
                arr.remove(i);
            }
            let mut released = 0usize;
            if let Some(arr) = state["features"].as_array_mut() {
                for f in arr.iter_mut() {
                    if f["projectId"].as_str() == Some(pid.as_str()) {
                        f["projectId"] = Value::Null;
                        released += 1;
                    }
                }
            }
            append_mcp_log(state, "delete_project", format!("Proyek '{}' dihapus ({released} fitur dilepas)", removed["name"].as_str().unwrap_or(&pid)));
            Ok((json!({ "deleted": removed, "releasedFeatures": released }), true))
        }
        "assign_feature_project" => {
            let i = require_feature_index(state, args, "featureId")?;
            let target = match args.get("projectId").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                Some(raw) => {
                    let projects = managed_projects(state);
                    let pi = project_index(&projects, raw).ok_or_else(|| format!("Proyek '{raw}' tidak ditemukan."))?;
                    materialize_projects(state);
                    projects[pi]["id"].clone()
                }
                None => Value::Null,
            };
            let fid = state["features"][i]["id"].as_str().unwrap_or_default().to_owned();
            let mut ids = vec![fid.clone()];
            if args["includeChildren"].as_bool().unwrap_or(true) {
                ids.extend(descendant_ids(state, &fid));
            }
            let now = now_iso_stamp();
            if let Some(arr) = state["features"].as_array_mut() {
                for f in arr.iter_mut() {
                    if f["id"].as_str().is_some_and(|id| ids.iter().any(|x| x == id)) {
                        f["projectId"] = target.clone();
                        f["updatedAt"] = json!(now);
                    }
                }
            }
            append_mcp_log(state, "assign_feature_project", format!("{} fitur -> proyek {}", ids.len(), target.as_str().unwrap_or("(tanpa proyek)")));
            Ok((json!({ "featureIds": ids, "projectId": target }), true))
        }

        // ----- saved projects -----
        "list_saved_projects" => {
            let list: Vec<Value> = state["savedProjects"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .map(|p| json!({
                    "id": p["id"], "projectName": p["projectName"], "rootPath": p["rootPath"],
                    "selectedAgent": p["selectedAgent"],
                    "features": p["features"].as_array().map_or(0, Vec::len),
                    "wikis": p["wikis"].as_array().map_or(0, Vec::len),
                    "updatedAt": p["updatedAt"],
                }))
                .collect();
            read_ok(json!({ "activeProject": state["projectName"], "total": list.len(), "savedProjects": list }))
        }
        "switch_project" => {
            let raw = arg_str(args, "id").ok_or("Parameter 'id' wajib diisi.")?;
            let list = state["savedProjects"].as_array().cloned().unwrap_or_default();
            let slug = slugify(raw);
            let target = list
                .iter()
                .find(|p| {
                    p["id"].as_str() == Some(raw)
                        || p["id"].as_str() == Some(slug.as_str())
                        || p["projectName"].as_str().is_some_and(|n| n.trim().eq_ignore_ascii_case(raw))
                })
                .cloned()
                .ok_or_else(|| format!("Proyek tersimpan '{raw}' tidak ditemukan."))?;
            let snapshot = current_snapshot(state);
            let target_id = target["id"].as_str().unwrap_or_default().to_owned();
            let snap_id = snapshot["id"].as_str().unwrap_or_default().to_owned();
            let mut saved = vec![snapshot];
            saved.extend(list.into_iter().filter(|p| {
                let id = p["id"].as_str().unwrap_or_default();
                id != target_id && id != snap_id
            }));
            let wikis = target["wikis"].as_array().cloned().unwrap_or_default();
            let mut folders: Vec<String> = Vec::new();
            for w in &wikis {
                if let Some(f) = w["folder"].as_str().filter(|s| !s.is_empty()) {
                    if !folders.iter().any(|x| x == f) {
                        folders.push(f.to_owned());
                    }
                }
            }
            let mut next = serde_json::Map::new();
            next.insert("projectName".to_owned(), target["projectName"].clone());
            next.insert("rootPath".to_owned(), target["rootPath"].clone());
            next.insert("selectedAgent".to_owned(), target["selectedAgent"].clone());
            next.insert("features".to_owned(), target["features"].clone());
            next.insert("wikis".to_owned(), Value::Array(wikis));
            next.insert("wikiFolders".to_owned(), json!(folders));
            next.insert("skills".to_owned(), target["skills"].clone());
            next.insert("mcpLogs".to_owned(), target["mcpLogs"].clone());
            next.insert("savedProjects".to_owned(), Value::Array(saved));
            carry_app_fields(state, &mut next);
            *state = normalize_workspace_state(Value::Object(next));
            let pname = state["projectName"].as_str().unwrap_or_default().to_owned();
            append_mcp_log(state, "switch_project", format!("Berpindah ke proyek '{pname}'"));
            Ok((json!({ "activeProject": pname, "rootPath": state["rootPath"] }), true))
        }
        "create_project" => {
            let pname = arg_str(args, "name").ok_or("Parameter 'name' wajib diisi.")?.to_owned();
            let snapshot = current_snapshot(state);
            let snap_id = snapshot["id"].as_str().unwrap_or_default().to_owned();
            let new_id = slugify(&pname);
            let mut saved = vec![snapshot];
            saved.extend(
                state["savedProjects"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|p| {
                        let id = p["id"].as_str().unwrap_or_default();
                        id != snap_id && id != new_id
                    }),
            );
            let mut next = serde_json::Map::new();
            next.insert("projectName".to_owned(), json!(pname));
            next.insert("rootPath".to_owned(), json!(args["rootPath"].as_str().unwrap_or("").trim()));
            next.insert("selectedAgent".to_owned(), state["selectedAgent"].clone());
            next.insert("features".to_owned(), json!([]));
            next.insert("wikis".to_owned(), json!([{
                "slug": "welcome",
                "title": "Welcome",
                "content": format!("# {pname}\n\nCatatan awal untuk proyek *{pname}*. Tulis tautan [[arsitektur]] untuk membuat halaman wiki baru.\n"),
                "tags": ["welcome"],
                "source": "mcp",
                "updatedAt": now_iso_stamp(),
            }]));
            next.insert("wikiFolders".to_owned(), json!([]));
            next.insert("skills".to_owned(), state["skills"].clone());
            next.insert("mcpLogs".to_owned(), json!([]));
            next.insert("savedProjects".to_owned(), Value::Array(saved));
            carry_app_fields(state, &mut next);
            *state = normalize_workspace_state(Value::Object(next));
            append_mcp_log(state, "create_project", format!("Proyek baru '{pname}' dibuat"));
            Ok((json!({ "activeProject": pname, "rootPath": state["rootPath"] }), true))
        }
        "delete_saved_project" => {
            let raw = arg_str(args, "id").ok_or("Parameter 'id' wajib diisi.")?;
            let slug = slugify(raw);
            let arr = state["savedProjects"].as_array_mut().expect("savedProjects");
            let pos = arr
                .iter()
                .position(|p| {
                    p["id"].as_str() == Some(raw)
                        || p["id"].as_str() == Some(slug.as_str())
                        || p["projectName"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(raw))
                })
                .ok_or_else(|| format!("Proyek tersimpan '{raw}' tidak ditemukan."))?;
            let removed = arr.remove(pos);
            let removed_name = removed["projectName"].as_str().unwrap_or("").to_owned();
            let removed_id = removed["id"].clone();
            append_mcp_log(state, "delete_saved_project", format!("Proyek tersimpan '{removed_name}' dihapus"));
            Ok((json!({ "deleted": removed_id, "projectName": removed_name }), true))
        }

        // ----- features -----
        "list_features" => {
            let status_filter = args["status"].as_str().map(|s| normalize_status(Some(s)));
            let module_filter = arg_str(args, "module").map(str::to_ascii_lowercase);
            let parent_filter = args["parentId"].as_str().map(|s| s.trim().to_owned());
            let project_filter = arg_str(args, "projectId");
            let priority_filter = arg_str(args, "priority").map(str::to_ascii_lowercase);
            let query = arg_str(args, "query").map(str::to_lowercase);
            let items: Vec<Value> = state["features"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter(|f| {
                    let ok_status = status_filter.is_none_or(|st| normalize_status(f["status"].as_str()) == st);
                    let ok_mod = module_filter
                        .as_ref()
                        .is_none_or(|m| f["module"].as_str().unwrap_or("").to_ascii_lowercase().contains(m));
                    let ok_parent = parent_filter.as_ref().is_none_or(|raw_pid| {
                        let current = f["parentId"].as_str().unwrap_or("").trim();
                        if raw_pid.is_empty() || raw_pid.eq_ignore_ascii_case("root") {
                            current.is_empty()
                        } else {
                            !current.is_empty() && slugify(current) == slugify(raw_pid)
                        }
                    });
                    let ok_project = project_filter.is_none_or(|p| {
                        let current = f["projectId"].as_str().unwrap_or("").trim();
                        if p.eq_ignore_ascii_case("none") { current.is_empty() } else { current == p }
                    });
                    let ok_priority = priority_filter.as_ref().is_none_or(|p| f["priority"].as_str() == Some(p.as_str()));
                    let ok_query = query.as_ref().is_none_or(|q| {
                        f["title"].as_str().unwrap_or("").to_lowercase().contains(q)
                            || f["description"].as_str().unwrap_or("").to_lowercase().contains(q)
                    });
                    ok_status && ok_mod && ok_parent && ok_project && ok_priority && ok_query
                })
                .collect();
            read_ok(json!({ "projectName": state["projectName"], "total": items.len(), "features": items }))
        }
        "get_feature" => {
            let i = require_feature_index(state, args, "id")?;
            let mut f = state["features"][i].clone();
            let fid = f["id"].as_str().unwrap_or_default().to_owned();
            let children: Vec<Value> = state["features"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter(|c| c["parentId"].as_str().is_some_and(|p| p == fid || slugify(p) == fid))
                        .map(|c| json!({ "id": c["id"], "title": c["title"], "status": c["status"] }))
                        .collect()
                })
                .unwrap_or_default();
            f["children"] = Value::Array(children);
            if let Some(ws) = f["wikiSlug"].as_str().filter(|s| !s.is_empty()) {
                if let Some(wi) = wiki_index(state, ws) {
                    f["wiki"] = state["wikis"][wi].clone();
                }
            }
            read_ok(f)
        }
        "upsert_feature" => {
            if arg_str(args, "title").is_none() {
                return Err("Parameter 'title' wajib diisi.".to_owned());
            }
            let parent = arg_str(args, "parentId")
                .or_else(|| arg_str(args, "parentTitle"))
                .and_then(|raw| find_feature_index(state, Some(raw), Some(raw)))
                .map(|i| state["features"][i].clone());
            // An explicit parent that already exists lets the new item inherit module/project.
            let (item, count) = match parent {
                Some(ref p) if args.get("parentId").is_some() || args.get("parentTitle").is_some() => {
                    upsert_feature_tree_in_state(state, args, Some(p))
                }
                _ => upsert_feature_tree_in_state(state, args, None),
            };
            let sub_info = if count > 1 { format!(" + {} sub-fitur", count - 1) } else { String::new() };
            append_mcp_log(
                state,
                "upsert_feature",
                format!("Fitur '{}' ({}){sub_info}", item["title"].as_str().unwrap_or(""), item["status"].as_str().unwrap_or("belum")),
            );
            Ok((item, true))
        }
        "set_feature_status" => {
            let status = normalize_status(args["status"].as_str());
            let i = require_feature_index(state, args, "id")?;
            state["features"][i]["status"] = json!(status);
            state["features"][i]["updatedAt"] = json!(now_iso_stamp());
            let updated = state["features"][i].clone();
            append_mcp_log(state, "set_feature_status", format!("Status '{}' -> {status}", updated["title"].as_str().unwrap_or("Fitur")));
            Ok((updated, true))
        }
        "delete_feature" => {
            let i = require_feature_index(state, args, "id")?;
            let removed = state["features"][i].clone();
            let fid = removed["id"].as_str().unwrap_or_default().to_owned();
            let cascade = args["cascade"].as_bool().unwrap_or(false);
            let mut gone = vec![fid.clone()];
            if cascade {
                gone.extend(descendant_ids(state, &fid));
            }
            let new_parent = removed["parentId"].clone();
            if let Some(arr) = state["features"].as_array_mut() {
                arr.retain(|f| !f["id"].as_str().is_some_and(|id| gone.iter().any(|g| g == id)));
                for f in arr.iter_mut() {
                    if !cascade && f["parentId"].as_str().is_some_and(|p| p == fid || slugify(p) == fid) {
                        f["parentId"] = new_parent.clone();
                    }
                    if let Some(rel) = f["relatedFeatureIds"].as_array_mut() {
                        rel.retain(|r| !r.as_str().is_some_and(|id| gone.iter().any(|g| g == id)));
                    }
                }
            }
            append_mcp_log(state, "delete_feature", format!("Fitur '{}' dihapus ({} item)", removed["title"].as_str().unwrap_or(&fid), gone.len()));
            Ok((json!({ "deletedIds": gone }), true))
        }
        "upsert_checklist_item" => {
            let i = require_feature_index(state, args, "featureId")?;
            let item_id = arg_str(args, "itemId").map(str::to_owned);
            if !state["features"][i]["checklist"].is_array() {
                state["features"][i]["checklist"] = json!([]);
            }
            let list = state["features"][i]["checklist"].as_array_mut().expect("checklist");
            let pos = item_id.as_ref().and_then(|id| list.iter().position(|c| c["id"].as_str() == Some(id.as_str())));
            let entry = match pos {
                Some(p) => &mut list[p],
                None => {
                    let text = arg_str(args, "text").ok_or("Parameter 'text' wajib untuk item baru.")?;
                    list.push(json!({
                        "id": item_id.clone().unwrap_or_else(|| new_item_id("cl")),
                        "text": text,
                        "done": false,
                    }));
                    list.last_mut().expect("pushed")
                }
            };
            if let Some(t) = arg_str(args, "text") {
                entry["text"] = json!(t);
            }
            if let Some(d) = args["done"].as_bool() {
                entry["done"] = json!(d);
            }
            for key in ["startDate", "dueDate"] {
                if let Some(v) = args.get(key) {
                    match v.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                        Some(s) => entry[key] = json!(s),
                        None => {
                            if let Some(o) = entry.as_object_mut() {
                                o.remove(key);
                            }
                        }
                    }
                }
            }
            let saved = entry.clone();
            state["features"][i]["updatedAt"] = json!(now_iso_stamp());
            let title = state["features"][i]["title"].as_str().unwrap_or("").to_owned();
            append_mcp_log(state, "upsert_checklist_item", format!("Checklist '{}' pada '{title}'", saved["text"].as_str().unwrap_or("")));
            Ok((saved, true))
        }
        "toggle_checklist_item" | "delete_checklist_item" => {
            let i = require_feature_index(state, args, "featureId")?;
            let item_id = arg_str(args, "itemId").ok_or("Parameter 'itemId' wajib diisi.")?.to_owned();
            let list = state["features"][i]["checklist"]
                .as_array_mut()
                .ok_or("Fitur ini belum punya checklist.")?;
            let pos = list
                .iter()
                .position(|c| c["id"].as_str() == Some(item_id.as_str()))
                .ok_or_else(|| format!("Item checklist '{item_id}' tidak ditemukan."))?;
            let (payload, summary) = if name == "delete_checklist_item" {
                let removed = list.remove(pos);
                let s = format!("Checklist '{}' dihapus", removed["text"].as_str().unwrap_or(""));
                (json!({ "deleted": removed }), s)
            } else {
                let next = args["done"].as_bool().unwrap_or(!list[pos]["done"].as_bool().unwrap_or(false));
                list[pos]["done"] = json!(next);
                let s = format!("Checklist '{}' -> {}", list[pos]["text"].as_str().unwrap_or(""), if next { "selesai" } else { "belum" });
                (list[pos].clone(), s)
            };
            state["features"][i]["updatedAt"] = json!(now_iso_stamp());
            append_mcp_log(state, name, summary);
            Ok((payload, true))
        }
        "sync_project_structure" => {
            if let Some(pn) = arg_str(args, "projectName") {
                state["projectName"] = json!(pn);
            }
            if let Some(rp) = arg_str(args, "rootPath") {
                state["rootPath"] = json!(rp);
            }
            let mut f_count = 0usize;
            if let Some(arr) = args["features"].as_array() {
                for entry in arr {
                    if arg_str(entry, "title").is_some() {
                        let (_, count) = upsert_feature_tree_in_state(state, entry, None);
                        f_count += count;
                    }
                }
            }
            let mut w_count = 0usize;
            if let Some(arr) = args["wikis"].as_array() {
                for entry in arr {
                    if arg_str(entry, "title").is_some() {
                        upsert_wiki_in_state(state, entry);
                        w_count += 1;
                    }
                }
            }
            append_mcp_log(state, "sync_project_structure", format!("Sinkronisasi {f_count} fitur & {w_count} halaman wiki"));
            Ok((json!({ "syncedFeatures": f_count, "syncedWikis": w_count, "projectName": state["projectName"] }), true))
        }

        // ----- wiki -----
        "list_wiki" => {
            let folder = args["folder"].as_str().and_then(normalize_folder);
            let summaries: Vec<Value> = state["wikis"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter(|w| {
                    folder.as_ref().is_none_or(|f| {
                        w["folder"].as_str().and_then(normalize_folder).is_some_and(|wf| {
                            wf == *f || wf.starts_with(&format!("{f}/"))
                        })
                    })
                })
                .map(|w| json!({
                    "slug": w["slug"], "title": w["title"], "folder": w["folder"],
                    "tags": w["tags"], "source": w["source"], "updatedAt": w["updatedAt"],
                }))
                .collect();
            read_ok(json!({ "total": summaries.len(), "wikis": summaries }))
        }
        "get_wiki" => {
            let raw = args["slug"].as_str().unwrap_or("");
            let i = wiki_index(state, raw).ok_or_else(|| format!("Halaman wiki '{}' tidak ditemukan.", slugify(raw)))?;
            read_ok(state["wikis"][i].clone())
        }
        "search_wiki" => {
            let q = arg_str(args, "query").ok_or("Parameter 'query' wajib diisi.")?.to_lowercase();
            let limit = args["limit"].as_u64().unwrap_or(20).clamp(1, 100) as usize;
            let hits: Vec<Value> = state["wikis"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter_map(|w| {
                    let title = w["title"].as_str().unwrap_or("");
                    let content = w["content"].as_str().unwrap_or("");
                    let tag_hit = str_list(&w["tags"]).iter().any(|t| t.to_lowercase().contains(&q));
                    let title_hit = title.to_lowercase().contains(&q);
                    let content_hit = content.to_lowercase().contains(&q);
                    if !(tag_hit || title_hit || content_hit) {
                        return None;
                    }
                    Some(json!({
                        "slug": w["slug"], "title": title, "folder": w["folder"],
                        "snippet": char_snippet(content, &q),
                    }))
                })
                .take(limit)
                .collect();
            read_ok(json!({ "query": q, "total": hits.len(), "results": hits }))
        }
        "list_wiki_folders" => {
            let mut folders = str_list(&state["wikiFolders"]);
            for w in state["wikis"].as_array().cloned().unwrap_or_default() {
                if let Some(f) = w["folder"].as_str().filter(|s| !s.is_empty()) {
                    if !folders.iter().any(|x| x == f) {
                        folders.push(f.to_owned());
                    }
                }
            }
            read_ok(json!({ "folders": folders }))
        }
        "upsert_wiki_folder" => {
            let folder = args["folder"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'folder' wajib diisi.")?;
            ensure_string_in_array(state, "wikiFolders", &folder);
            append_mcp_log(state, "upsert_wiki_folder", format!("Folder wiki '{folder}' dibuat"));
            Ok((json!({ "folder": folder }), true))
        }
        "rename_wiki_folder" => {
            let old_name = args["oldName"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'oldName' wajib diisi.")?;
            let new_name = args["newName"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'newName' wajib diisi.")?;
            if old_name == new_name {
                return Ok((json!({ "oldName": old_name, "newName": new_name, "updatedWikis": 0 }), false));
            }
            let prefix = format!("{old_name}/");
            let rename_path = |p: &str| -> String {
                if p == old_name {
                    new_name.clone()
                } else if let Some(rest) = p.strip_prefix(&prefix) {
                    format!("{new_name}/{rest}")
                } else {
                    p.to_owned()
                }
            };
            let mut next_folders: Vec<String> = Vec::new();
            for f in str_list(&state["wikiFolders"]) {
                let mapped = rename_path(&f);
                if !next_folders.contains(&mapped) {
                    next_folders.push(mapped);
                }
            }
            if !next_folders.contains(&new_name) {
                next_folders.push(new_name.clone());
            }
            state["wikiFolders"] = json!(next_folders);
            let mut updated_wikis = 0usize;
            if let Some(wikis) = state["wikis"].as_array_mut() {
                for w in wikis.iter_mut() {
                    if let Some(cur) = w["folder"].as_str().map(str::to_owned) {
                        if cur == old_name || cur.starts_with(&prefix) {
                            w["folder"] = json!(rename_path(&cur));
                            w["updatedAt"] = json!(now_iso_stamp());
                            updated_wikis += 1;
                        }
                    }
                }
            }
            append_mcp_log(state, "rename_wiki_folder", format!("Folder wiki '{old_name}' -> '{new_name}' ({updated_wikis} halaman)"));
            Ok((json!({ "oldName": old_name, "newName": new_name, "updatedWikis": updated_wikis }), true))
        }
        "delete_wiki_folder" => {
            let folder = args["folder"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'folder' wajib diisi.")?;
            let delete_pages = args["deletePages"].as_bool().unwrap_or(false);
            let prefix = format!("{folder}/");
            let next_folders: Vec<String> = str_list(&state["wikiFolders"])
                .into_iter()
                .filter(|f| f != &folder && !f.starts_with(&prefix))
                .collect();
            state["wikiFolders"] = json!(next_folders);
            let mut affected = 0usize;
            if delete_pages {
                let mut removed_slugs: Vec<String> = Vec::new();
                if let Some(wikis) = state["wikis"].as_array_mut() {
                    wikis.retain(|w| {
                        let hit = w["folder"].as_str().is_some_and(|f| f == folder || f.starts_with(&prefix));
                        if hit {
                            if let Some(s) = w["slug"].as_str() {
                                removed_slugs.push(s.to_owned());
                            }
                            affected += 1;
                        }
                        !hit
                    });
                }
                if let Some(feats) = state["features"].as_array_mut() {
                    for f in feats.iter_mut() {
                        if f["wikiSlug"].as_str().is_some_and(|s| removed_slugs.iter().any(|r| r == s)) {
                            f["wikiSlug"] = Value::Null;
                        }
                    }
                }
            } else if let Some(wikis) = state["wikis"].as_array_mut() {
                for w in wikis.iter_mut() {
                    if w["folder"].as_str().is_some_and(|f| f == folder || f.starts_with(&prefix)) {
                        if let Some(obj) = w.as_object_mut() {
                            obj.remove("folder");
                            obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));
                        }
                        affected += 1;
                    }
                }
            }
            append_mcp_log(
                state,
                "delete_wiki_folder",
                format!("Folder wiki '{folder}' dihapus ({affected} halaman {})", if delete_pages { "dihapus" } else { "ke root" }),
            );
            Ok((json!({ "deleted": folder, "deletePages": delete_pages, "affectedWikis": affected }), true))
        }
        "upsert_wiki" => {
            if arg_str(args, "title").is_none() {
                return Err("Parameter 'title' wajib diisi.".to_owned());
            }
            let page = upsert_wiki_in_state(state, args);
            append_mcp_log(state, "upsert_wiki", format!("Wiki '{}'", page["title"].as_str().unwrap_or("")));
            Ok((page, true))
        }
        "move_wiki" => {
            let raw = arg_str(args, "slug").ok_or("Parameter 'slug' wajib diisi.")?;
            let i = wiki_index(state, raw).ok_or_else(|| format!("Halaman wiki '{raw}' tidak ditemukan."))?;
            let folder = args["folder"].as_str().and_then(normalize_folder);
            match &folder {
                Some(f) => {
                    ensure_string_in_array(state, "wikiFolders", f);
                    state["wikis"][i]["folder"] = json!(f);
                }
                None => {
                    if let Some(o) = state["wikis"][i].as_object_mut() {
                        o.remove("folder");
                    }
                }
            }
            state["wikis"][i]["updatedAt"] = json!(now_iso_stamp());
            let page = state["wikis"][i].clone();
            append_mcp_log(state, "move_wiki", format!("Wiki '{}' -> {}", page["title"].as_str().unwrap_or(""), folder.as_deref().unwrap_or("(root)")));
            Ok((json!({ "slug": page["slug"], "folder": page["folder"] }), true))
        }
        "delete_wiki" => {
            let raw = arg_str(args, "slug").ok_or("Parameter 'slug' wajib diisi.")?;
            let i = wiki_index(state, raw).ok_or_else(|| format!("Halaman wiki '{raw}' tidak ditemukan."))?;
            let removed = state["wikis"].as_array_mut().expect("wikis").remove(i);
            let slug = removed["slug"].as_str().unwrap_or_default().to_owned();
            if let Some(arr) = state["features"].as_array_mut() {
                for f in arr.iter_mut() {
                    if f["wikiSlug"].as_str() == Some(slug.as_str()) {
                        f["wikiSlug"] = Value::Null;
                    }
                }
            }
            append_mcp_log(state, "delete_wiki", format!("Wiki '{}' dihapus", removed["title"].as_str().unwrap_or(&slug)));
            Ok((json!({ "deleted": slug }), true))
        }

        // ----- skills -----
        "list_skills" => {
            let cat = args["category"]
                .as_str()
                .and_then(normalize_folder)
                .map(|c| c.to_lowercase());
            let summaries: Vec<Value> = state["skills"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter(|s| {
                    cat.as_ref().is_none_or(|c| {
                        s["category"]
                            .as_str()
                            .and_then(normalize_folder)
                            .is_some_and(|sc| {
                                let scl = sc.to_lowercase();
                                scl == *c || scl.starts_with(&format!("{c}/"))
                            })
                    })
                })
                .map(|s| json!({
                    "id": s["id"], "name": s["name"], "category": s["category"],
                    "description": s["description"], "triggers": s["triggers"],
                    "tags": s["tags"], "linkedModules": s["linkedModules"],
                }))
                .collect();
            read_ok(json!({ "total": summaries.len(), "skills": summaries }))
        }
        "get_skill" => {
            let raw = args["id"].as_str().unwrap_or("");
            let i = skill_index(state, raw).ok_or_else(|| format!("Skill '{}' tidak ditemukan.", slugify(raw)))?;
            read_ok(state["skills"][i].clone())
        }
        "list_skill_categories" => {
            let mut cats = str_list(&state["skillCategories"]);
            for s in state["skills"].as_array().cloned().unwrap_or_default() {
                if let Some(c) = s["category"].as_str().filter(|x| !x.is_empty()) {
                    if !cats.iter().any(|x| x == c) {
                        cats.push(c.to_owned());
                    }
                }
            }
            read_ok(json!({ "categories": cats }))
        }
        "upsert_skill_category" => {
            let name = args["name"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'name' wajib diisi.")?;
            ensure_string_in_array(state, "skillCategories", &name);
            append_mcp_log(state, "upsert_skill_category", format!("Kategori skill '{name}' dibuat"));
            Ok((json!({ "name": name }), true))
        }
        "rename_skill_category" => {
            let old_name = args["oldName"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'oldName' wajib diisi.")?;
            let new_name = args["newName"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'newName' wajib diisi.")?;
            if old_name == "Umum" {
                return Err("Kategori bawaan 'Umum' tidak bisa diubah namanya.".to_owned());
            }
            if old_name == new_name {
                return Ok((json!({ "oldName": old_name, "newName": new_name, "updatedSkills": 0 }), false));
            }
            let prefix = format!("{old_name}/");
            let cur = str_list(&state["skillCategories"]);
            let had_old = cur.iter().any(|c| c == &old_name || c.starts_with(&prefix));
            let mut next_cats: Vec<String> = Vec::new();
            for c in cur {
                let mapped = remap_folder_path(&c, &old_name, &new_name);
                if !next_cats.contains(&mapped) {
                    next_cats.push(mapped);
                }
            }
            if !had_old && !next_cats.contains(&new_name) {
                next_cats.push(new_name.clone());
            }
            state["skillCategories"] = json!(next_cats);
            let mut updated_skills = 0usize;
            if let Some(skills) = state["skills"].as_array_mut() {
                for s in skills.iter_mut() {
                    let cur_cat = s["category"]
                        .as_str()
                        .and_then(normalize_folder)
                        .unwrap_or_else(|| "Umum".to_owned());
                    if cur_cat == old_name || cur_cat.starts_with(&prefix) {
                        s["category"] = json!(remap_folder_path(&cur_cat, &old_name, &new_name));
                        s["updatedAt"] = json!(now_iso_stamp());
                        updated_skills += 1;
                    }
                }
            }
            append_mcp_log(state, "rename_skill_category", format!("Kategori skill '{old_name}' -> '{new_name}' ({updated_skills} skill)"));
            Ok((json!({ "oldName": old_name, "newName": new_name, "updatedSkills": updated_skills }), true))
        }
        "delete_skill_category" => {
            let name = args["name"]
                .as_str()
                .and_then(normalize_folder)
                .ok_or("Parameter 'name' wajib diisi.")?;
            if name == "Umum" {
                return Err("Kategori bawaan 'Umum' tidak bisa dihapus.".to_owned());
            }
            let move_to = args["moveTo"]
                .as_str()
                .and_then(normalize_folder)
                .unwrap_or_else(|| "Umum".to_owned());
            let prefix = format!("{name}/");
            let next_cats: Vec<String> = str_list(&state["skillCategories"])
                .into_iter()
                .filter(|c| c != &name && !c.starts_with(&prefix))
                .collect();
            state["skillCategories"] = json!(next_cats);
            if move_to != "Umum" {
                ensure_string_in_array(state, "skillCategories", &move_to);
            }
            let mut moved_skills = 0usize;
            if let Some(skills) = state["skills"].as_array_mut() {
                for s in skills.iter_mut() {
                    let cur_cat = s["category"]
                        .as_str()
                        .and_then(normalize_folder)
                        .unwrap_or_else(|| "Umum".to_owned());
                    if cur_cat == name || cur_cat.starts_with(&prefix) {
                        s["category"] = json!(move_to);
                        s["updatedAt"] = json!(now_iso_stamp());
                        moved_skills += 1;
                    }
                }
            }
            append_mcp_log(state, "delete_skill_category", format!("Kategori skill '{name}' dihapus ({moved_skills} skill -> '{move_to}')"));
            Ok((json!({ "deleted": name, "moveTo": move_to, "movedSkills": moved_skills }), true))
        }
        "upsert_skill" => {
            if arg_str(args, "name").is_none() {
                return Err("Parameter 'name' wajib diisi.".to_owned());
            }
            let skill = upsert_skill_in_state(state, args);
            append_mcp_log(state, "upsert_skill", format!("Skill '{}'", skill["name"].as_str().unwrap_or("")));
            Ok((skill, true))
        }
        "move_skill" => {
            let raw = arg_str(args, "id").ok_or("Parameter 'id' wajib diisi.")?;
            let i = skill_index(state, raw).ok_or_else(|| format!("Skill '{raw}' tidak ditemukan."))?;
            let cat = args["category"]
                .as_str()
                .and_then(normalize_folder)
                .unwrap_or_else(|| "Umum".to_owned());
            if cat != "Umum" {
                ensure_string_in_array(state, "skillCategories", &cat);
            }
            let skill = &mut state["skills"][i];
            skill["category"] = json!(cat);
            skill["updatedAt"] = json!(now_iso_stamp());
            let sid = skill["id"].clone();
            let scat = skill["category"].clone();
            let sname = skill["name"].as_str().unwrap_or("").to_owned();
            append_mcp_log(state, "move_skill", format!("Skill '{sname}' -> '{cat}'"));
            Ok((json!({ "id": sid, "category": scat }), true))
        }
        "delete_skill" => {
            let raw = arg_str(args, "id").ok_or("Parameter 'id' wajib diisi.")?;
            let i = skill_index(state, raw).ok_or_else(|| format!("Skill '{raw}' tidak ditemukan."))?;
            let removed = state["skills"].as_array_mut().expect("skills").remove(i);
            append_mcp_log(state, "delete_skill", format!("Skill '{}' dihapus", removed["name"].as_str().unwrap_or("")));
            Ok((json!({ "deleted": removed["id"] }), true))
        }

        // ----- graph / files / logs -----
        "get_graph" => read_ok(build_graph_payload(state)),
        "scan_project" => {
            let root = state["rootPath"].as_str().unwrap_or("").trim().to_owned();
            if root.is_empty() {
                return Err("Folder repo proyek aktif belum diatur (rootPath kosong).".to_owned());
            }
            let scan = crate::scan_directory_impl(&root, "basic")?;
            read_ok(serde_json::to_value(scan).map_err(|e| e.to_string())?)
        }
        "read_project_file" => {
            let root = state["rootPath"].as_str().unwrap_or("").trim().to_owned();
            if root.is_empty() {
                return Err("Folder repo proyek aktif belum diatur (rootPath kosong).".to_owned());
            }
            let rel = arg_str(args, "relativePath").ok_or("Parameter 'relativePath' wajib diisi.")?;
            let content = crate::read_project_file_impl(&root, rel)?;
            read_ok(json!({ "relativePath": rel, "content": content }))
        }
        "list_mcp_logs" => {
            let limit = args["limit"].as_u64().unwrap_or(30).clamp(1, 100) as usize;
            let logs: Vec<Value> = state["mcpLogs"].as_array().cloned().unwrap_or_default().into_iter().take(limit).collect();
            read_ok(json!({ "total": logs.len(), "logs": logs }))
        }
        "list_screen_comparisons" => {
            let screen_filter = arg_str(args, "screenId");
            let mod_filter = arg_str(args, "module").map(str::to_lowercase);
            let min_sim = args["minSimilarity"].as_f64();
            let max_sim = args["maxSimilarity"].as_f64();
            let mut items: Vec<Value> = Vec::new();
            for scr in state["screens"].as_array().into_iter().flatten() {
                if let Some(sf) = screen_filter {
                    let id_ok = scr["id"].as_str() == Some(sf) || scr["slug"].as_str() == Some(sf);
                    if !id_ok {
                        continue;
                    }
                }
                if let Some(ref mf) = mod_filter {
                    let m = scr["module"].as_str().unwrap_or("").to_lowercase();
                    if !m.contains(mf) {
                        continue;
                    }
                }
                for ast in scr["assets"].as_array().into_iter().flatten() {
                    let score = ast["similarityScore"].as_f64();
                    if let Some(min_s) = min_sim {
                        if score.is_none_or(|v| v < min_s) {
                            continue;
                        }
                    }
                    if let Some(max_s) = max_sim {
                        if score.is_none_or(|v| v > max_s) {
                            continue;
                        }
                    }
                    let has_before = ast["dataUrl"].as_str().is_some_and(|x| !x.is_empty())
                        || ast["externalUrl"].as_str().is_some_and(|x| !x.is_empty());
                    let has_after = ast["afterDataUrl"].as_str().is_some_and(|x| !x.is_empty())
                        || ast["afterExternalUrl"].as_str().is_some_and(|x| !x.is_empty());
                    items.push(json!({
                        "screenId": scr["id"],
                        "title": scr["title"],
                        "module": scr["module"],
                        "type": scr["type"],
                        "status": scr["status"],
                        "fidelityGoal": scr["fidelityGoal"],
                        "figmaFrameUrl": scr["figmaFrameUrl"],
                        "figmaNodeId": scr["figmaNodeId"],
                        "assetId": ast["id"],
                        "label": ast["label"],
                        "state": ast["state"],
                        "viewport": ast["viewport"],
                        "hasBefore": has_before,
                        "hasAfter": has_after,
                        "beforeCaption": ast["beforeCaption"],
                        "afterCaption": ast["afterCaption"],
                        "driveCompareUrl": ast["driveCompareUrl"],
                        "similarityScore": score,
                        "similarityUpdatedAt": ast["similarityUpdatedAt"],
                    }));
                }
            }
            read_ok(json!({ "total": items.len(), "comparisons": items }))
        }
        "list_screen_flows" => {
            let mod_filter = arg_str(args, "module").map(str::to_lowercase);
            let mut nodes: Vec<Value> = Vec::new();
            let mut edges: Vec<Value> = Vec::new();
            for scr in state["screens"].as_array().into_iter().flatten() {
                if let Some(ref mf) = mod_filter {
                    let m = scr["module"].as_str().unwrap_or("").to_lowercase();
                    if !m.contains(mf) {
                        continue;
                    }
                }
                let sid = scr["id"].as_str().unwrap_or("").to_string();
                if let Some(pid) = scr["parentScreenId"].as_str().filter(|p| !p.is_empty()) {
                    edges.push(json!({
                        "source": pid,
                        "target": sid,
                        "kind": "parent",
                        "label": scr["triggerLabel"],
                    }));
                }
                let links = scr["flowLinks"].as_array().cloned().unwrap_or_default();
                for link in &links {
                    if let Some(tid) = link["targetScreenId"].as_str().filter(|t| !t.is_empty()) {
                        edges.push(json!({
                            "id": link["id"],
                            "source": sid,
                            "target": tid,
                            "kind": "flow",
                            "label": link["label"],
                        }));
                    }
                }
                nodes.push(json!({
                    "id": scr["id"],
                    "slug": scr["slug"],
                    "title": scr["title"],
                    "module": scr["module"],
                    "type": scr["type"],
                    "status": scr["status"],
                    "parentScreenId": scr["parentScreenId"],
                    "figmaFrameUrl": scr["figmaFrameUrl"],
                    "figmaNodeId": scr["figmaNodeId"],
                    "position": scr["position"],
                    "flowLinks": links,
                }));
            }
            read_ok(json!({
                "totalScreens": nodes.len(),
                "totalEdges": edges.len(),
                "screens": nodes,
                "edges": edges
            }))
        }
        "upsert_screen_flow" => {
            let src_ref = arg_str(args, "sourceScreenId")
                .ok_or("Parameter 'sourceScreenId' wajib diisi.")?;
            let tgt_ref = arg_str(args, "targetScreenId")
                .ok_or("Parameter 'targetScreenId' wajib diisi.")?;
            let screens = state["screens"]
                .as_array()
                .ok_or("Belum ada daftar screen di workspace.")?;
            let src_idx = screens
                .iter()
                .position(|x| x["id"].as_str() == Some(src_ref) || x["slug"].as_str() == Some(src_ref))
                .ok_or_else(|| format!("Screen asal '{src_ref}' tidak ditemukan."))?;
            let tgt_id = screens
                .iter()
                .find(|x| x["id"].as_str() == Some(tgt_ref) || x["slug"].as_str() == Some(tgt_ref))
                .and_then(|x| x["id"].as_str())
                .map(str::to_string)
                .ok_or_else(|| format!("Screen tujuan '{tgt_ref}' tidak ditemukan."))?;
            let src_id = screens[src_idx]["id"].as_str().unwrap_or("").to_string();
            let src_title = screens[src_idx]["title"].as_str().unwrap_or("").to_string();
            if src_id == tgt_id {
                return Err("Screen asal dan tujuan tidak boleh sama.".to_string());
            }
            let label = args["label"].as_str().map(|s| s.trim().to_string());
            let now = now_iso_stamp();
            let arr = state["screens"][src_idx]
                .as_object_mut()
                .ok_or("Format screen tidak valid.")?;
            let links = arr
                .entry("flowLinks")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .ok_or("Format flowLinks tidak valid.")?;
            let (link_val, updated) = if let Some(ex) = links
                .iter_mut()
                .find(|l| l["targetScreenId"].as_str() == Some(tgt_id.as_str()))
            {
                if let Some(lbl) = label {
                    ex["label"] = json!(lbl);
                }
                (ex.clone(), true)
            } else {
                let id = new_item_id("flw");
                let created = json!({
                    "id": id,
                    "targetScreenId": tgt_id,
                    "label": label.unwrap_or_default()
                });
                links.push(created.clone());
                (created, false)
            };
            arr.insert("updatedAt".to_string(), json!(now));
            append_mcp_log(
                state,
                "upsert_screen_flow",
                format!("Flow '{}' -> '{}' {}", src_title, tgt_id, if updated { "diperbarui" } else { "dibuat" }),
            );
            Ok((
                json!({
                    "sourceScreenId": src_id,
                    "targetScreenId": tgt_id,
                    "link": link_val,
                    "updated": updated
                }),
                true,
            ))
        }
        "remove_screen_flow" => {
            let src_ref = arg_str(args, "sourceScreenId")
                .ok_or("Parameter 'sourceScreenId' wajib diisi.")?;
            let tgt_ref = arg_str(args, "targetScreenId")
                .ok_or("Parameter 'targetScreenId' wajib diisi.")?;
            let screens = state["screens"]
                .as_array()
                .ok_or("Belum ada daftar screen di workspace.")?;
            let src_idx = screens
                .iter()
                .position(|x| x["id"].as_str() == Some(src_ref) || x["slug"].as_str() == Some(src_ref))
                .ok_or_else(|| format!("Screen asal '{src_ref}' tidak ditemukan."))?;
            let tgt_id = screens
                .iter()
                .find(|x| x["id"].as_str() == Some(tgt_ref) || x["slug"].as_str() == Some(tgt_ref))
                .and_then(|x| x["id"].as_str())
                .unwrap_or(tgt_ref)
                .to_string();
            let src_id = screens[src_idx]["id"].as_str().unwrap_or("").to_string();
            let now = now_iso_stamp();
            let mut removed = 0usize;
            if let Some(obj) = state["screens"][src_idx].as_object_mut() {
                if let Some(links) = obj.get_mut("flowLinks").and_then(Value::as_array_mut) {
                    let before = links.len();
                    links.retain(|l| l["targetScreenId"].as_str() != Some(tgt_id.as_str()));
                    removed = before.saturating_sub(links.len());
                }
                if removed > 0 {
                    obj.insert("updatedAt".to_string(), json!(now));
                }
            }
            if removed > 0 {
                append_mcp_log(
                    state,
                    "remove_screen_flow",
                    format!("Flow '{}' -> '{}' dihapus", src_id, tgt_id),
                );
            }
            Ok((
                json!({
                    "sourceScreenId": src_id,
                    "targetScreenId": tgt_id,
                    "removed": removed
                }),
                removed > 0,
            ))
        }
        "clear_mcp_logs" => {
            let cleared = state["mcpLogs"].as_array().map_or(0, Vec::len);
            state["mcpLogs"] = json!([]);
            Ok((json!({ "cleared": cleared }), true))
        }
        _ => Err(format!("Tool MCP tidak dikenal: {name}")),
    }
}

fn resource_entries() -> Vec<(&'static str, &'static str, &'static str)> {
    vec![
        ("flowmingo://workspace", "Info Workspace Aktif", "workspace"),
        ("flowmingo://projects", "Daftar Proyek", "projects"),
        ("flowmingo://features", "Daftar Fitur Proyek", "features"),
        ("flowmingo://wiki", "Semua Halaman Wiki", "wiki"),
        ("flowmingo://skills", "Semua Skill Proyek (SKILL.md)", "skills"),
        ("flowmingo://graph", "Knowledge Graph Fitur & Wiki", "graph"),
    ]
}

/// Processes a single JSON-RPC 2.0 MCP message. Returns `(Option<response>, did_mutate)`.
pub fn handle_mcp_jsonrpc(req: &Value, state: &mut Value) -> (Option<Value>, bool) {
    *state = normalize_workspace_state(state.clone());
    let id = req.get("id").cloned();
    let method = req["method"].as_str().unwrap_or("");

    // Notifications have no id and expect no JSON-RPC response body
    if method.starts_with("notifications/") || id.is_none() && method == "initialized" {
        return (None, false);
    }
    let rid = id.unwrap_or(Value::Null);

    let response = match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": rid,
            "result": {
                "protocolVersion": "2025-03-26",
                "capabilities": {
                    "tools": { "listChanged": true },
                    "resources": { "subscribe": false, "listChanged": false }
                },
                "serverInfo": {
                    "name": "flowmingo-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        }),
        "ping" => json!({ "jsonrpc": "2.0", "id": rid, "result": {} }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": rid,
            "result": { "tools": tool_definitions(state) }
        }),
        "tools/call" => {
            let tool_name = req["params"]["name"].as_str().unwrap_or("");
            let args = &req["params"]["arguments"];
            if let Some(meta) = tool_meta(tool_name) {
                if !tool_allowed(state, meta) {
                    let scope = meta["scope"].as_str().unwrap_or_default();
                    let write = meta["access"].as_str() == Some("write");
                    let msg = if !state["mcpSettings"]["enabled"].as_bool().unwrap_or(true) {
                        "Akses MCP sedang dimatikan di Flowmingo › MCP.".to_owned()
                    } else {
                        format!(
                            "Akses '{}' ({}) dimatikan di Flowmingo › MCP › Akses Fitur MCP.",
                            scope_label(scope),
                            if write { "tulis" } else { "baca" }
                        )
                    };
                    append_mcp_log_with_status(state, tool_name, format!("Ditolak: {msg}"), "denied");
                    return (
                        Some(json!({
                            "jsonrpc": "2.0",
                            "id": rid,
                            "result": { "isError": true, "content": [{ "type": "text", "text": msg }] }
                        })),
                        true,
                    );
                }
            }
            match execute_tool(tool_name, args, state) {
                Ok((payload, mutated)) => {
                    let pretty = serde_json::to_string_pretty(&payload).unwrap_or_default();
                    return (
                        Some(json!({
                            "jsonrpc": "2.0",
                            "id": rid,
                            "result": {
                                "content": [{ "type": "text", "text": pretty }],
                                "structuredContent": payload
                            }
                        })),
                        mutated,
                    );
                }
                Err(err_msg) => json!({
                    "jsonrpc": "2.0",
                    "id": rid,
                    "result": { "isError": true, "content": [{ "type": "text", "text": err_msg }] }
                }),
            }
        }
        "resources/list" => {
            let resources: Vec<Value> = resource_entries()
                .into_iter()
                .filter(|(_, _, scope)| scope_allowed(state, scope, false))
                .map(|(uri, name, _)| json!({ "uri": uri, "name": name, "mimeType": "application/json" }))
                .collect();
            json!({ "jsonrpc": "2.0", "id": rid, "result": { "resources": resources } })
        }
        "resources/read" => {
            let uri = req["params"]["uri"].as_str().unwrap_or("");
            let entry = resource_entries().into_iter().find(|(u, _, _)| *u == uri);
            let payload = match entry {
                Some((_, _, scope)) if scope_allowed(state, scope, false) => match uri {
                    "flowmingo://workspace" => execute_tool("get_workspace", &json!({}), state).map(|r| r.0).unwrap_or(Value::Null),
                    "flowmingo://projects" => Value::Array(managed_projects(state)),
                    "flowmingo://features" => state["features"].clone(),
                    "flowmingo://wiki" => state["wikis"].clone(),
                    "flowmingo://skills" => state["skills"].clone(),
                    _ => build_graph_payload(state),
                },
                Some(_) => {
                    return (
                        Some(json!({
                            "jsonrpc": "2.0",
                            "id": rid,
                            "error": { "code": -32603, "message": format!("Akses resource {uri} dimatikan di Flowmingo › MCP.") }
                        })),
                        false,
                    );
                }
                None => {
                    return (
                        Some(json!({
                            "jsonrpc": "2.0",
                            "id": rid,
                            "error": { "code": -32602, "message": format!("Resource tidak dikenal: {uri}") }
                        })),
                        false,
                    );
                }
            };
            let text = serde_json::to_string_pretty(&payload).unwrap_or_default();
            json!({
                "jsonrpc": "2.0",
                "id": rid,
                "result": { "contents": [{ "uri": uri, "mimeType": "application/json", "text": text }] }
            })
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": rid,
            "error": { "code": -32601, "message": format!("Method tidak didukung: {method}") }
        }),
    };

    (Some(response), false)
}


/// True when `host` (optionally with `:port`) is a loopback name. Blocks DNS-rebinding
/// pages that reach 127.0.0.1 under an attacker-controlled hostname.
fn is_loopback_host(host: &str) -> bool {
    let h = host.trim().to_ascii_lowercase();
    let name = if let Some(rest) = h.strip_prefix('[') {
        rest.split(']').next().unwrap_or("")
    } else {
        h.split(':').next().unwrap_or("")
    };
    matches!(name, "127.0.0.1" | "localhost" | "::1")
}

/// True when an `Origin` header comes from a loopback page (or is absent, as with
/// non-browser MCP clients). Any other website origin is refused.
fn is_trusted_origin(origin: Option<&str>) -> bool {
    match origin {
        None => true,
        Some(o) => {
            let o = o.trim();
            if o.is_empty() || o.eq_ignore_ascii_case("null") {
                return false;
            }
            let rest = o
                .strip_prefix("http://")
                .or_else(|| o.strip_prefix("https://"))
                .unwrap_or(o);
            is_loopback_host(rest.split('/').next().unwrap_or(""))
        }
    }
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

struct HttpRequest {
    method: String,
    path: String,
    host: Option<String>,
    origin: Option<String>,
    body: Vec<u8>,
}

fn read_http_request(stream: &mut TcpStream) -> Option<HttpRequest> {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(10)));
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    let header_end = loop {
        let n = stream.read(&mut tmp).ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if buf.len() > 64 * 1024 {
            return None;
        }
    };

    let header_str = String::from_utf8_lossy(&buf[..header_end]).into_owned();
    let mut lines = header_str.lines();
    let request_line = lines.next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_owned();
    let path = parts.next()?.to_owned();

    let mut content_length: usize = 0;
    let mut host: Option<String> = None;
    let mut origin: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            if key.eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse().unwrap_or(0);
            } else if key.eq_ignore_ascii_case("host") {
                host = Some(v.trim().to_owned());
            } else if key.eq_ignore_ascii_case("origin") {
                origin = Some(v.trim().to_owned());
            }
        }
    }
    // Workspace payloads are small; refuse absurd bodies instead of buffering them.
    if content_length > 32 * 1024 * 1024 {
        return None;
    }

    let body_start = header_end + 4;
    let mut body = buf[body_start..].to_vec();
    while body.len() < content_length {
        let n = stream.read(&mut tmp).ok()?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(content_length);

    Some(HttpRequest {
        method,
        path,
        host,
        origin,
        body,
    })
}

fn handle_client(mut stream: TcpStream, shared: &Arc<McpSharedState>, app: &AppHandle) {
    let Some(HttpRequest {
        method,
        path,
        host,
        origin,
        body,
    }) = read_http_request(&mut stream)
    else {
        return;
    };

    // The MCP endpoint can read and modify the whole workspace: only loopback callers.
    let host_ok = host.as_deref().map(is_loopback_host).unwrap_or(true);
    if !host_ok || !is_trusted_origin(origin.as_deref()) {
        write_http_response(&mut stream, "403 Forbidden", "text/plain", b"Forbidden");
        return;
    }

    if method == "OPTIONS" {
        write_http_response(&mut stream, "204 No Content", "text/plain", b"");
        return;
    }

    if method == "GET" && path == "/health" {
        let status = shared.status();
        let bytes = serde_json::to_vec(&status).unwrap_or_default();
        write_http_response(&mut stream, "200 OK", "application/json", &bytes);
        return;
    }

    if method == "POST" && (path == "/mcp" || path == "/") {
        let Ok(req) = serde_json::from_slice::<Value>(&body) else {
            let err = json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": "Invalid JSON payload" }
            });
            let bytes = serde_json::to_vec(&err).unwrap_or_default();
            write_http_response(&mut stream, "400 Bad Request", "application/json", &bytes);
            return;
        };

        let (resp_opt, mutated, snapshot_opt) = {
            let mut guard = shared.state.lock().unwrap_or_else(|e| e.into_inner());
            let (resp_opt, mutated) = handle_mcp_jsonrpc(&req, &mut guard);
            let snapshot_opt = if mutated {
                let _ = shared.persist_locked(&guard);
                Some(guard.clone())
            } else {
                None
            };
            (resp_opt, mutated, snapshot_opt)
        };

        if mutated {
            if let Some(snapshot) = snapshot_opt {
                let _ = app.emit(WORKSPACE_UPDATED_EVENT, snapshot);
            }
            if let Some(web_mgr) = app.try_state::<Arc<crate::web_mode::WebModeManager>>() {
                web_mgr.notify_workspace_changed();
            }
        }

        if let Some(resp) = resp_opt {
            let bytes = serde_json::to_vec(&resp).unwrap_or_default();
            write_http_response(&mut stream, "200 OK", "application/json", &bytes);
        } else {
            write_http_response(&mut stream, "202 Accepted", "application/json", b"");
        }
        return;
    }

    write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not Found");
}

pub fn start_mcp_server(shared: Arc<McpSharedState>, app: AppHandle) {
    // Watch flowmingo_state.json for external writes (e.g. stdio flowmingo-mcp.mjs)
    // so both Desktop and Web Mode update instantly without pressing F5.
    {
        let watch_shared = Arc::clone(&shared);
        let watch_app = app.clone();
        std::thread::spawn(move || {
            let mut last_mtime = std::fs::metadata(&watch_shared.primary_path)
                .and_then(|m| m.modified())
                .ok();
            loop {
                std::thread::sleep(std::time::Duration::from_millis(1500));
                let cur_mtime = std::fs::metadata(&watch_shared.primary_path)
                    .and_then(|m| m.modified())
                    .ok();
                if cur_mtime.is_none() || cur_mtime == last_mtime {
                    continue;
                }
                last_mtime = cur_mtime;
                let Ok(bytes) = std::fs::read(&watch_shared.primary_path) else {
                    continue;
                };
                let Ok(raw_val) = serde_json::from_slice::<Value>(&bytes) else {
                    continue;
                };
                let normalized = normalize_workspace_state(raw_val);
                let changed_snapshot = {
                    let mut guard = watch_shared.state.lock().unwrap_or_else(|e| e.into_inner());
                    if *guard == normalized {
                        None
                    } else {
                        *guard = normalized.clone();
                        Some(normalized)
                    }
                };
                if let Some(snapshot) = changed_snapshot {
                    let _ = watch_app.emit(WORKSPACE_UPDATED_EVENT, snapshot);
                    if let Some(web_mgr) =
                        watch_app.try_state::<Arc<crate::web_mode::WebModeManager>>()
                    {
                        web_mgr.notify_workspace_changed();
                    }
                }
            }
        });
    }

    std::thread::spawn(move || {
        let mut listener_opt = None;
        let mut bound_port = DEFAULT_MCP_PORT;

        for port in DEFAULT_MCP_PORT..=MAX_MCP_PORT {
            if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
                bound_port = port;
                listener_opt = Some(listener);
                break;
            }
        }

        let Some(listener) = listener_opt else {
            return;
        };

        if let Ok(mut p) = shared.port.lock() {
            *p = bound_port;
        }
        if let Ok(mut r) = shared.running.lock() {
            *r = true;
        }

        for stream in listener.incoming().flatten() {
            let shared_ref = Arc::clone(&shared);
            let app_ref = app.clone();
            std::thread::spawn(move || {
                handle_client(stream, &shared_ref, &app_ref);
            });
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn rejects_non_loopback_host_and_origin() {
        assert!(is_loopback_host("127.0.0.1:4319"));
        assert!(is_loopback_host("localhost:4319"));
        assert!(is_loopback_host("[::1]:4319"));
        assert!(!is_loopback_host("evil.example:4319"));
        assert!(!is_loopback_host("127.0.0.1.evil.example"));
        assert!(is_trusted_origin(None));
        assert!(is_trusted_origin(Some("http://localhost:4325")));
        assert!(!is_trusted_origin(Some("https://evil.example")));
        assert!(!is_trusted_origin(Some("null")));
    }

    use super::*;

    #[test]
    fn mcp_initialize_and_tools_list_return_expected_tools() {
        let mut state = normalize_workspace_state(json!({}));
        let init_req = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} });
        let (init_resp, mutated) = handle_mcp_jsonrpc(&init_req, &mut state);
        assert!(!mutated);
        let init_val = init_resp.expect("initialize response");
        assert_eq!(init_val["result"]["serverInfo"]["name"], "flowmingo-mcp");

        let list_req = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" });
        let (list_resp, _) = handle_mcp_jsonrpc(&list_req, &mut state);
        let tools = list_resp.unwrap()["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|t| t["name"].as_str().map(str::to_owned))
            .collect::<Vec<_>>();
        assert!(tools.contains(&"list_features".to_owned()));
        assert!(tools.contains(&"upsert_feature".to_owned()));
        assert!(tools.contains(&"set_feature_status".to_owned()));
        assert!(tools.contains(&"sync_project_structure".to_owned()));
        assert!(tools.contains(&"upsert_wiki".to_owned()));
        assert!(tools.contains(&"get_graph".to_owned()));
    }

    #[test]
    fn mcp_sync_project_structure_and_status_toggle_mutate_store() {
        let mut state = normalize_workspace_state(json!({}));
        let sync_req = json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "sync_project_structure",
                "arguments": {
                    "projectName": "TokoAPI",
                    "features": [
                        {
                            "title": "Autentikasi JWT",
                            "module": "Auth",
                            "status": "belum",
                            "files": ["src/auth.rs"]
                        }
                    ]
                }
            }
        });
        let (_, mutated) = handle_mcp_jsonrpc(&sync_req, &mut state);
        assert!(mutated);
        assert_eq!(state["projectName"], "TokoAPI");
        assert_eq!(state["features"][0]["status"], "belum");

        let status_req = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "set_feature_status",
                "arguments": {
                    "id": "autentikasi-jwt",
                    "status": "selesai"
                }
            }
        });
        let (_, mutated2) = handle_mcp_jsonrpc(&status_req, &mut state);
        assert!(mutated2);
        assert_eq!(state["features"][0]["status"], "selesai");
    }

    #[test]
    fn mcp_upsert_wiki_and_get_graph_extracts_wikilinks() {
        let mut state = normalize_workspace_state(json!({}));
        let wiki_req = json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {
                "name": "upsert_wiki",
                "arguments": {
                    "title": "Arsitektur Auth",
                    "content": "Menggunakan [[Token JWT]] dan [[Middleware Guard|Guard]].",
                    "tags": ["auth", "keamanan"]
                }
            }
        });
        let (_, mutated) = handle_mcp_jsonrpc(&wiki_req, &mut state);
        assert!(mutated);

        let graph_req = json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "tools/call",
            "params": {
                "name": "get_graph",
                "arguments": {}
            }
        });
        let (resp, _) = handle_mcp_jsonrpc(&graph_req, &mut state);
        let structured = &resp.unwrap()["result"]["structuredContent"];
        let edges = structured["edges"].as_array().unwrap();
        assert!(edges.iter().any(|e| {
            e["source"] == "wiki:arsitektur-auth" && e["target"] == "wiki:token-jwt"
        }));
        assert!(edges.iter().any(|e| {
            e["source"] == "wiki:arsitektur-auth" && e["target"] == "wiki:middleware-guard"
        }));
    }

    #[test]
    fn mcp_sync_nested_children_and_hierarchy_graph_edges() {
        let mut state = normalize_workspace_state(json!({}));
        let sync_req = json!({
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {
                "name": "sync_project_structure",
                "arguments": {
                    "features": [
                        {
                            "title": "Sistem Auth",
                            "module": "Security",
                            "status": "proses",
                            "children": [
                                {
                                    "title": "Login Google OAuth",
                                    "status": "selesai",
                                    "files": ["src/oauth.rs"]
                                }
                            ]
                        }
                    ]
                }
            }
        });
        let (sync_resp, mutated) = handle_mcp_jsonrpc(&sync_req, &mut state);
        assert!(mutated);
        assert_eq!(sync_resp.unwrap()["result"]["structuredContent"]["syncedFeatures"], 2);

        let upsert_sub = json!({
            "jsonrpc": "2.0",
            "id": 8,
            "method": "tools/call",
            "params": {
                "name": "upsert_feature",
                "arguments": {
                    "title": "Refresh Token",
                    "parentId": "sistem-auth",
                    "module": "Security",
                    "status": "belum"
                }
            }
        });
        let (_, mutated_sub) = handle_mcp_jsonrpc(&upsert_sub, &mut state);
        assert!(mutated_sub);

        let features = state["features"].as_array().unwrap();
        let oauth = features.iter().find(|f| f["id"] == "login-google-oauth").unwrap();
        let refresh = features.iter().find(|f| f["id"] == "refresh-token").unwrap();
        assert_eq!(oauth["parentId"], "sistem-auth");
        assert_eq!(refresh["parentId"], "sistem-auth");

        let graph_req = json!({
            "jsonrpc": "2.0",
            "id": 9,
            "method": "tools/call",
            "params": { "name": "get_graph", "arguments": {} }
        });
        let (graph_resp, _) = handle_mcp_jsonrpc(&graph_req, &mut state);
        let edges = graph_resp.unwrap()["result"]["structuredContent"]["edges"]
            .as_array()
            .unwrap()
            .clone();
        assert!(edges.iter().any(|e| {
            e["source"] == "feature:sistem-auth"
                && e["target"] == "feature:login-google-oauth"
                && e["kind"] == "hierarchy"
        }));
        assert!(edges.iter().any(|e| {
            e["source"] == "feature:sistem-auth"
                && e["target"] == "feature:refresh-token"
                && e["kind"] == "hierarchy"
        }));
    }

    #[test]
    fn mcp_upsert_list_and_get_skill_progressive_disclosure() {
        let mut state = normalize_workspace_state(json!({}));
        let upsert_req = json!({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {
                "name": "upsert_skill",
                "arguments": {
                    "name": "rust-safety",
                    "description": "Aturan keamanan Rust",
                    "triggers": ["audit rust"],
                    "instructions": "## Langkah\n1. Cek unwrap()",
                    "tags": ["rust"]
                }
            }
        });
        let (_, mutated) = handle_mcp_jsonrpc(&upsert_req, &mut state);
        assert!(mutated);

        let list_req = json!({
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": { "name": "list_skills", "arguments": {} }
        });
        let (list_resp, _) = handle_mcp_jsonrpc(&list_req, &mut state);
        let skills = list_resp.unwrap()["result"]["structuredContent"]["skills"]
            .as_array()
            .unwrap()
            .clone();
        assert_eq!(skills.len(), 1);
        assert!(skills[0].get("instructions").is_none());

        let get_req = json!({
            "jsonrpc": "2.0",
            "id": 12,
            "method": "tools/call",
            "params": { "name": "get_skill", "arguments": { "id": "rust-safety" } }
        });
        let (get_resp, _) = handle_mcp_jsonrpc(&get_req, &mut state);
        assert_eq!(
            get_resp.unwrap()["result"]["structuredContent"]["instructions"],
            "## Langkah\n1. Cek unwrap()"
        );
    }

    fn call(state: &mut Value, name: &str, args: Value) -> (Value, bool) {
        let req = json!({ "jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": { "name": name, "arguments": args } });
        let (resp, mutated) = handle_mcp_jsonrpc(&req, state);
        (resp.expect("response")["result"].clone(), mutated)
    }

    fn listed_tools(state: &mut Value) -> Vec<String> {
        let req = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
        let (resp, _) = handle_mcp_jsonrpc(&req, state);
        resp.unwrap()["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|t| t["name"].as_str().map(str::to_owned))
            .collect()
    }

    #[test]
    fn catalog_tools_all_have_a_handler_and_known_scope() {
        let scopes: Vec<&str> = scope_defs().iter().filter_map(|s| s["id"].as_str()).collect();
        let mut state = normalize_workspace_state(json!({}));
        for t in tool_catalog() {
            let name = t["name"].as_str().unwrap();
            assert!(scopes.contains(&t["scope"].as_str().unwrap()), "{name} scope");
            if let Err(e) = execute_tool(name, &json!({}), &mut state) {
                assert!(!e.starts_with("Tool MCP tidak dikenal"), "{name} tanpa handler");
            }
        }
    }

    #[test]
    fn permissions_filter_tools_list_and_deny_calls() {
        let mut state = normalize_workspace_state(json!({}));
        let tools = listed_tools(&mut state);
        assert!(tools.contains(&"list_projects".to_owned()));
        assert!(tools.contains(&"list_saved_projects".to_owned()));
        // defaults: saved-project writes and file access are off
        assert!(!tools.contains(&"switch_project".to_owned()));
        assert!(!tools.contains(&"read_project_file".to_owned()));

        state["mcpSettings"]["permissions"]["wiki"] = json!({ "read": true, "write": false });
        let tools = listed_tools(&mut state);
        assert!(tools.contains(&"get_wiki".to_owned()));
        assert!(!tools.contains(&"upsert_wiki".to_owned()));
        let (res, mutated) = call(&mut state, "upsert_wiki", json!({ "title": "X", "content": "y" }));
        assert_eq!(res["isError"], true);
        assert!(mutated, "denial is logged");
        assert_eq!(state["mcpLogs"][0]["status"], "denied");
        assert!(state["wikis"].as_array().unwrap().is_empty());

        state["mcpSettings"]["enabled"] = json!(false);
        assert!(listed_tools(&mut state).is_empty());
    }

    #[test]
    fn upsert_feature_merges_instead_of_overwriting() {
        let mut state = normalize_workspace_state(json!({
            "features": [{
                "id": "login", "title": "Login", "description": "lama", "module": "Auth",
                "status": "proses", "projectId": "web", "priority": "tinggi", "dueDate": "2026-12-31",
                "checklist": [{ "id": "c1", "text": "form", "done": true }],
                "files": ["a.ts"], "relatedFeatureIds": [], "source": "user", "updatedAt": "x"
            }]
        }));
        let (res, _) = call(&mut state, "upsert_feature", json!({ "title": "Login", "status": "selesai" }));
        assert!(res["isError"].is_null());
        let f = &state["features"][0];
        assert_eq!(f["status"], "selesai");
        assert_eq!(f["projectId"], "web");
        assert_eq!(f["priority"], "tinggi");
        assert_eq!(f["description"], "lama");
        assert_eq!(f["source"], "user");
        assert_eq!(f["checklist"][0]["id"], "c1");
        assert_eq!(state["features"].as_array().unwrap().len(), 1);
        assert!(f["updatedAt"].as_str().unwrap().ends_with('Z'));
    }

    #[test]
    fn projects_crud_and_feature_assignment() {
        let mut state = normalize_workspace_state(json!({ "projectName": "Toko" }));
        let (res, _) = call(&mut state, "list_projects", json!({}));
        assert_eq!(res["structuredContent"]["projects"][0]["id"], "toko");

        call(&mut state, "upsert_project", json!({ "name": "Mobile App", "color": "#00FF00" }));
        call(&mut state, "upsert_feature", json!({ "title": "Checkout", "children": [{ "title": "Bayar" }] }));
        let (res, _) = call(&mut state, "assign_feature_project", json!({ "featureId": "checkout", "projectId": "mobile-app" }));
        assert!(res["isError"].is_null(), "{res}");
        let (res, _) = call(&mut state, "list_features", json!({ "projectId": "mobile-app" }));
        assert_eq!(res["structuredContent"]["total"], 2);

        let (res, _) = call(&mut state, "delete_project", json!({ "id": "mobile-app" }));
        assert_eq!(res["structuredContent"]["releasedFeatures"], 2);
        let (res, _) = call(&mut state, "delete_project", json!({ "id": "toko" }));
        assert_eq!(res["isError"], true, "last project cannot be deleted");
    }

    #[test]
    fn checklist_and_delete_feature_reparents_children() {
        let mut state = normalize_workspace_state(json!({}));
        call(&mut state, "upsert_feature", json!({ "title": "Root", "children": [{ "title": "Mid", "children": [{ "title": "Leaf" }] }] }));
        let (res, _) = call(&mut state, "upsert_checklist_item", json!({ "featureId": "mid", "text": "tulis tes" }));
        let item_id = res["structuredContent"]["id"].as_str().unwrap().to_owned();
        let (res, _) = call(&mut state, "toggle_checklist_item", json!({ "featureId": "mid", "itemId": item_id }));
        assert_eq!(res["structuredContent"]["done"], true);

        call(&mut state, "delete_feature", json!({ "id": "mid" }));
        let leaf = state["features"].as_array().unwrap().iter().find(|f| f["id"] == "leaf").unwrap().clone();
        assert_eq!(leaf["parentId"], "root");

        call(&mut state, "delete_feature", json!({ "id": "root", "cascade": true }));
        assert!(state["features"].as_array().unwrap().is_empty());
    }

    #[test]
    fn switch_and_create_project_keep_mcp_settings() {
        let mut state = normalize_workspace_state(json!({ "projectName": "A" }));
        state["mcpSettings"]["permissions"]["savedProjects"] = json!({ "read": true, "write": true });
        call(&mut state, "upsert_feature", json!({ "title": "Fitur A" }));
        let (res, _) = call(&mut state, "create_project", json!({ "name": "B" }));
        assert!(res["isError"].is_null(), "{res}");
        assert_eq!(state["projectName"], "B");
        assert!(state["features"].as_array().unwrap().is_empty());
        assert_eq!(state["mcpSettings"]["permissions"]["savedProjects"]["write"], true);

        call(&mut state, "switch_project", json!({ "id": "a" }));
        assert_eq!(state["projectName"], "A");
        assert_eq!(state["features"][0]["title"], "Fitur A");
        let (res, _) = call(&mut state, "list_saved_projects", json!({}));
        assert_eq!(res["structuredContent"]["savedProjects"][0]["projectName"], "B");
    }

    #[test]
    fn wiki_search_move_delete_and_summary() {
        let mut state = normalize_workspace_state(json!({}));
        call(&mut state, "upsert_wiki", json!({ "title": "Arsitektur", "content": "Memakai Tauri dan React." }));
        let (res, _) = call(&mut state, "search_wiki", json!({ "query": "tauri" }));
        assert_eq!(res["structuredContent"]["total"], 1);
        call(&mut state, "move_wiki", json!({ "slug": "arsitektur", "folder": "Docs" }));
        assert_eq!(state["wikis"][0]["folder"], "Docs");
        call(&mut state, "upsert_wiki", json!({ "title": "Arsitektur", "tags": ["x"] }));
        assert_eq!(state["wikis"][0]["content"], "Memakai Tauri dan React.");
        call(&mut state, "delete_wiki", json!({ "slug": "arsitektur" }));
        assert!(state["wikis"].as_array().unwrap().is_empty());

        call(&mut state, "upsert_feature", json!({ "title": "Telat", "dueDate": "2020-01-01", "priority": "tinggi" }));
        let (res, _) = call(&mut state, "get_summary", json!({ "today": "2026-01-01" }));
        assert_eq!(res["structuredContent"]["overdue"][0]["id"], "telat");
        assert_eq!(res["structuredContent"]["highPriorityOpen"][0]["id"], "telat");
    }

    #[test]
    fn iso_stamp_format() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20_819), (2027, 1, 1));
        assert_eq!(now_iso_stamp().len(), 24);
    }
}

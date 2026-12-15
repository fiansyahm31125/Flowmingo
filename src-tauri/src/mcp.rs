use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter};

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

fn now_iso_stamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("ts-{secs}")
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
    val
}

fn append_mcp_log(state: &mut Value, tool: &str, summary: String) {
    let entry = json!({
        "id": format!("mcp-{}", SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)),
        "tool": tool,
        "summary": summary,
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

fn tool_definitions() -> Value {
    json!([
        {
            "name": "list_features",
            "description": "Daftar fitur di proyek Flowmingo dalam struktur root -> sub-fitur beserta status (belum/proses/selesai), parentId, modul, dan berkas terkait.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "status": { "type": "string", "enum": ["belum", "proses", "selesai"] },
                    "module": { "type": "string" },
                    "parentId": { "type": "string", "description": "Filter berdasarkan ID induk, atau 'root' untuk fitur utama saja." }
                }
            }
        },
        {
            "name": "upsert_feature",
            "description": "Tambah atau perbarui satu fitur (root atau sub-fitur dengan parentId/parentTitle, serta mendukung array children bersarang) pada struktur proyek Flowmingo.",
            "inputSchema": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "id": { "type": "string" },
                    "title": { "type": "string" },
                    "description": { "type": "string" },
                    "module": { "type": "string" },
                    "status": { "type": "string", "enum": ["belum", "proses", "selesai"] },
                    "parentId": { "type": "string", "description": "ID fitur root/induk jika ini sub-fitur." },
                    "parentTitle": { "type": "string", "description": "Judul fitur root/induk (otomatis dislugifikasi menjadi parentId)." },
                    "children": { "type": "array", "items": { "type": "object" }, "description": "Daftar sub-fitur bersarang di bawah fitur ini." },
                    "files": { "type": "array", "items": { "type": "string" } },
                    "wikiSlug": { "type": "string" },
                    "relatedFeatureIds": { "type": "array", "items": { "type": "string" } },
                    "startDate": { "type": "string", "description": "Tanggal mulai YYYY-MM-DD." },
                    "dueDate": { "type": "string", "description": "Tenggat waktu YYYY-MM-DD." },
                    "priority": { "type": "string", "enum": ["rendah", "sedang", "tinggi"] },
                    "checklist": { "type": "array", "items": { "type": "object" }, "description": "Daftar sub-task checklist bertanggal." }
                }
            }
        },
        {
            "name": "set_feature_status",
            "description": "Ubah status fitur (belum, proses, atau selesai) berdasarkan id atau judul fitur.",
            "inputSchema": {
                "type": "object",
                "required": ["status"],
                "properties": {
                    "id": { "type": "string" },
                    "title": { "type": "string" },
                    "status": { "type": "string", "enum": ["belum", "proses", "selesai"] }
                }
            }
        },
        {
            "name": "sync_project_structure",
            "description": "Isi atau sinkronkan pohon struktur fitur (mendukung parentId maupun array children bersarang untuk root -> sub-fitur) dan halaman wiki dari codebase proyek yang sudah ada sekaligus.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectName": { "type": "string" },
                    "rootPath": { "type": "string" },
                    "features": { "type": "array", "items": { "type": "object" } },
                    "wikis": { "type": "array", "items": { "type": "object" } }
                }
            }
        },
        {
            "name": "list_wiki",
            "description": "Daftar seluruh halaman Wiki proyek beserta tag dan sumbernya.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "get_wiki",
            "description": "Baca isi halaman Wiki Markdown berdasarkan slug atau judul.",
            "inputSchema": {
                "type": "object",
                "required": ["slug"],
                "properties": {
                    "slug": { "type": "string" }
                }
            }
        },
        {
            "name": "upsert_wiki",
            "description": "Buat atau perbarui halaman Wiki bergaya Obsidian (mendukung [[Wikilink]]) untuk dokumentasi proyek.",
            "inputSchema": {
                "type": "object",
                "required": ["title", "content"],
                "properties": {
                    "slug": { "type": "string" },
                    "title": { "type": "string" },
                    "content": { "type": "string" },
                    "tags": { "type": "array", "items": { "type": "string" } }
                }
            }
        },
        {
            "name": "get_graph",
            "description": "Ambil graf hubungan antar fitur, modul, skill, dan [[Wikilink]] di proyek.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_skills",
            "description": "Daftar ringkas seluruh Skill (SKILL.md) proyek beserta trigger dan deskripsinya (progressive disclosure).",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "get_skill",
            "description": "Baca instruksi lengkap SKILL.md berdasarkan id atau nama skill.",
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": { "id": { "type": "string" } }
            }
        },
        {
            "name": "upsert_skill",
            "description": "Buat atau perbarui Skill (SKILL.md) proyek agar dapat dipakai semua coding agent.",
            "inputSchema": {
                "type": "object",
                "required": ["name", "instructions"],
                "properties": {
                    "id": { "type": "string" },
                    "name": { "type": "string" },
                    "description": { "type": "string" },
                    "triggers": { "type": "array", "items": { "type": "string" } },
                    "instructions": { "type": "string" },
                    "tags": { "type": "array", "items": { "type": "string" } },
                    "linkedModules": { "type": "array", "items": { "type": "string" } }
                }
            }
        }
    ])
}

fn resolve_parent_id(
    args: &Value,
    self_id: &str,
    inherited_parent_id: Option<&str>,
) -> Value {
    let raw_parent = inherited_parent_id
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            args["parentId"]
                .as_str()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .map(|s| slugify(&s))
        })
        .or_else(|| {
            args["parentTitle"]
                .as_str()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .map(|s| slugify(&s))
        });

    match raw_parent {
        Some(pid) if !pid.is_empty() && pid != self_id => json!(pid),
        _ => Value::Null,
    }
}

fn upsert_feature_with_parent(
    state: &mut Value,
    args: &Value,
    inherited_parent_id: Option<&str>,
    inherited_module: Option<&str>,
) -> Value {
    let title = args["title"].as_str().unwrap_or("Fitur Tanpa Nama").trim();
    let raw_id = args["id"].as_str().map(|s| s.trim()).filter(|s| !s.is_empty());
    let id = raw_id
        .map(|s| slugify(s))
        .unwrap_or_else(|| slugify(title));
    let description = args["description"].as_str().unwrap_or("").trim().to_owned();
    let module = args["module"]
        .as_str()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .or_else(|| inherited_module.map(|s| s.trim()).filter(|s| !s.is_empty()))
        .unwrap_or("Umum")
        .to_owned();
    let status = normalize_status(args["status"].as_str());
    let parent_val = resolve_parent_id(args, &id, inherited_parent_id);
    let files = args["files"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_owned()))
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let wiki_slug = args["wikiSlug"]
        .as_str()
        .map(|s| slugify(s))
        .unwrap_or_default();
    let related = args["relatedFeatureIds"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(slugify))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let start_date = args["startDate"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let due_date = args["dueDate"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let priority = args["priority"]
        .as_str()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "rendah" | "sedang" | "tinggi"));
    let checklist = args["checklist"].as_array().cloned().unwrap_or_default();

    let mut item_obj = serde_json::Map::new();
    item_obj.insert("id".to_owned(), json!(id));
    item_obj.insert("title".to_owned(), json!(title));
    item_obj.insert("description".to_owned(), json!(description));
    item_obj.insert("module".to_owned(), json!(module));
    item_obj.insert("status".to_owned(), json!(status));
    item_obj.insert("parentId".to_owned(), parent_val);
    item_obj.insert("files".to_owned(), json!(files));
    item_obj.insert(
        "wikiSlug".to_owned(),
        if wiki_slug.is_empty() {
            Value::Null
        } else {
            json!(wiki_slug)
        },
    );
    item_obj.insert("relatedFeatureIds".to_owned(), json!(related));
    if let Some(sd) = start_date {
        item_obj.insert("startDate".to_owned(), json!(sd));
    }
    if let Some(dd) = due_date {
        item_obj.insert("dueDate".to_owned(), json!(dd));
    }
    if let Some(pr) = priority {
        item_obj.insert("priority".to_owned(), json!(pr));
    }
    if !checklist.is_empty() {
        item_obj.insert("checklist".to_owned(), Value::Array(checklist));
    }
    item_obj.insert("source".to_owned(), json!("mcp"));
    item_obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));
    let item = Value::Object(item_obj);

    let features = state["features"].as_array_mut().expect("features array");
    if let Some(existing) = features.iter_mut().find(|f| {
        f["id"].as_str() == Some(id.as_str())
            || f["title"]
                .as_str()
                .is_some_and(|t| t.eq_ignore_ascii_case(title))
    }) {
        *existing = item.clone();
    } else {
        features.push(item.clone());
    }
    item
}

fn upsert_feature_tree_in_state(
    state: &mut Value,
    args: &Value,
    inherited_parent_id: Option<&str>,
    inherited_module: Option<&str>,
) -> (Value, usize) {
    let item = upsert_feature_with_parent(state, args, inherited_parent_id, inherited_module);
    let mut count = 1usize;
    let current_id = item["id"].as_str().unwrap_or("").to_owned();
    let current_module = item["module"].as_str().unwrap_or("Umum").to_owned();

    if let Some(children) = args["children"].as_array() {
        for child in children {
            if child["title"].as_str().is_some_and(|t| !t.trim().is_empty()) {
                let (_, sub_count) = upsert_feature_tree_in_state(
                    state,
                    child,
                    Some(current_id.as_str()),
                    Some(current_module.as_str()),
                );
                count += sub_count;
            }
        }
    }

    (item, count)
}

fn upsert_wiki_in_state(state: &mut Value, args: &Value) -> Value {
    let title = args["title"].as_str().unwrap_or("Catatan").trim();
    let slug = args["slug"]
        .as_str()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(slugify)
        .unwrap_or_else(|| slugify(title));
    let content = args["content"].as_str().unwrap_or("").to_owned();
    let folder = args["folder"]
        .as_str()
        .map(|s| s.trim().replace('\\', "/"))
        .map(|s| s.trim_matches('/').to_owned())
        .filter(|s| !s.is_empty());
    let tags = args["tags"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_owned()))
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let mut page_obj = serde_json::Map::new();
    page_obj.insert("slug".to_owned(), json!(slug));
    page_obj.insert("title".to_owned(), json!(title));
    page_obj.insert("content".to_owned(), json!(content));
    if let Some(ref f) = folder {
        page_obj.insert("folder".to_owned(), json!(f));
    }
    page_obj.insert("tags".to_owned(), json!(tags));
    page_obj.insert("source".to_owned(), json!("mcp"));
    page_obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));
    let page = Value::Object(page_obj);

    if let Some(ref f) = folder {
        if let Some(folders) = state["wikiFolders"].as_array_mut() {
            if !folders.iter().any(|v| v.as_str() == Some(f.as_str())) {
                folders.push(json!(f));
            }
        }
    }

    let wikis = state["wikis"].as_array_mut().expect("wikis array");
    if let Some(existing) = wikis.iter_mut().find(|w| w["slug"].as_str() == Some(slug.as_str())) {
        *existing = page.clone();
    } else {
        wikis.push(page.clone());
    }
    page
}

fn upsert_skill_in_state(state: &mut Value, args: &Value) -> Value {
    let name = args["name"].as_str().unwrap_or("skill-baru").trim();
    let id = args["id"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(slugify)
        .unwrap_or_else(|| slugify(name));
    let category = args["category"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let description = args["description"].as_str().unwrap_or("").trim().to_owned();
    let instructions = args["instructions"].as_str().unwrap_or("").to_owned();
    let str_vec = |key: &str| {
        args[key]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.trim().to_owned()))
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    };
    let mut skill_obj = serde_json::Map::new();
    skill_obj.insert("id".to_owned(), json!(id));
    skill_obj.insert("name".to_owned(), json!(name));
    if let Some(cat) = category {
        skill_obj.insert("category".to_owned(), json!(cat));
    }
    skill_obj.insert("description".to_owned(), json!(description));
    skill_obj.insert("triggers".to_owned(), json!(str_vec("triggers")));
    skill_obj.insert("instructions".to_owned(), json!(instructions));
    skill_obj.insert("tags".to_owned(), json!(str_vec("tags")));
    skill_obj.insert("linkedModules".to_owned(), json!(str_vec("linkedModules")));
    skill_obj.insert("source".to_owned(), json!("mcp"));
    skill_obj.insert("updatedAt".to_owned(), json!(now_iso_stamp()));
    let skill = Value::Object(skill_obj);
    let skills = state["skills"].as_array_mut().expect("skills array");
    if let Some(existing) = skills.iter_mut().find(|s| s["id"].as_str() == Some(id.as_str())) {
        *existing = skill.clone();
    } else {
        skills.push(skill.clone());
    }
    skill
}

fn execute_tool(name: &str, args: &Value, state: &mut Value) -> Result<(Value, bool), String> {
    match name {
        "list_features" => {
            let status_filter = args["status"].as_str().map(|s| normalize_status(Some(s)));
            let module_filter = args["module"].as_str().map(|s| s.trim().to_ascii_lowercase());
            let parent_filter = args["parentId"].as_str().map(|s| s.trim().to_owned());
            let items: Vec<Value> = state["features"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter(|f| {
                    let ok_status = status_filter
                        .is_none_or(|st| normalize_status(f["status"].as_str()) == st);
                    let ok_mod = module_filter.as_ref().is_none_or(|m| {
                        f["module"]
                            .as_str()
                            .unwrap_or("")
                            .to_ascii_lowercase()
                            .contains(m)
                    });
                    let ok_parent = parent_filter.as_ref().is_none_or(|raw_pid| {
                        let current_pid = f["parentId"].as_str().unwrap_or("").trim();
                        if raw_pid.is_empty() || raw_pid.eq_ignore_ascii_case("root") {
                            current_pid.is_empty()
                        } else {
                            !current_pid.is_empty() && slugify(current_pid) == slugify(raw_pid)
                        }
                    });
                    ok_status && ok_mod && ok_parent
                })
                .collect();
            Ok((
                json!({
                    "projectName": state["projectName"],
                    "total": items.len(),
                    "features": items,
                }),
                false,
            ))
        }
        "upsert_feature" => {
            let title = args["title"].as_str().unwrap_or("").trim();
            if title.is_empty() {
                return Err("Parameter 'title' wajib diisi.".to_owned());
            }
            let (item, count) = upsert_feature_tree_in_state(state, args, None, None);
            let sub_info = if count > 1 {
                format!(" + {} sub-fitur", count - 1)
            } else {
                String::new()
            };
            append_mcp_log(
                state,
                "upsert_feature",
                format!(
                    "Fitur '{}' ({}){sub_info}",
                    title,
                    item["status"].as_str().unwrap_or("belum")
                ),
            );
            Ok((item, true))
        }
        "set_feature_status" => {
            let status = normalize_status(args["status"].as_str());
            let target_id = args["id"].as_str().map(slugify);
            let target_title = args["title"].as_str().map(|s| s.trim().to_ascii_lowercase());
            let features = state["features"].as_array_mut().expect("features array");
            let found = features.iter_mut().find(|f| {
                target_id
                    .as_ref()
                    .is_some_and(|id| f["id"].as_str() == Some(id.as_str()))
                    || target_title.as_ref().is_some_and(|t| {
                        f["title"]
                            .as_str()
                            .is_some_and(|ft| ft.to_ascii_lowercase() == *t)
                    })
            });
            let Some(item) = found else {
                return Err("Fitur tidak ditemukan untuk id/title tersebut.".to_owned());
            };
            item["status"] = json!(status);
            item["updatedAt"] = json!(now_iso_stamp());
            let updated = item.clone();
            let title_label = updated["title"].as_str().unwrap_or("Fitur").to_owned();
            append_mcp_log(
                state,
                "set_feature_status",
                format!("Status '{}' -> {}", title_label, status),
            );
            Ok((updated, true))
        }
        "sync_project_structure" => {
            if let Some(pn) = args["projectName"].as_str().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                state["projectName"] = json!(pn);
            }
            if let Some(rp) = args["rootPath"].as_str().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                state["rootPath"] = json!(rp);
            }
            let mut f_count = 0usize;
            if let Some(arr) = args["features"].as_array() {
                for entry in arr {
                    if entry["title"].as_str().is_some_and(|t| !t.trim().is_empty()) {
                        let (_, count) = upsert_feature_tree_in_state(state, entry, None, None);
                        f_count += count;
                    }
                }
            }
            let mut w_count = 0usize;
            if let Some(arr) = args["wikis"].as_array() {
                for entry in arr {
                    if entry["title"].as_str().is_some_and(|t| !t.trim().is_empty()) {
                        upsert_wiki_in_state(state, entry);
                        w_count += 1;
                    }
                }
            }
            append_mcp_log(
                state,
                "sync_project_structure",
                format!("Sinkronisasi {f_count} fitur & {w_count} halaman wiki"),
            );
            Ok((
                json!({
                    "syncedFeatures": f_count,
                    "syncedWikis": w_count,
                    "projectName": state["projectName"],
                }),
                true,
            ))
        }
        "list_wiki" => {
            let summaries: Vec<Value> = state["wikis"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .map(|w| {
                    json!({
                        "slug": w["slug"],
                        "title": w["title"],
                        "tags": w["tags"],
                        "source": w["source"],
                        "updatedAt": w["updatedAt"],
                    })
                })
                .collect();
            Ok((json!({ "total": summaries.len(), "wikis": summaries }), false))
        }
        "get_wiki" => {
            let needle = slugify(args["slug"].as_str().unwrap_or(""));
            let wikis = state["wikis"].as_array().cloned().unwrap_or_default();
            let page = wikis
                .into_iter()
                .find(|w| w["slug"].as_str() == Some(needle.as_str()))
                .ok_or_else(|| format!("Halaman wiki '{needle}' tidak ditemukan."))?;
            Ok((page, false))
        }
        "upsert_wiki" => {
            let title = args["title"].as_str().unwrap_or("").trim();
            if title.is_empty() {
                return Err("Parameter 'title' wajib diisi.".to_owned());
            }
            let page = upsert_wiki_in_state(state, args);
            append_mcp_log(state, "upsert_wiki", format!("Wiki '{}'", title));
            Ok((page, true))
        }
        "get_graph" => Ok((build_graph_payload(state), false)),
        "list_skills" => {
            let summaries: Vec<Value> = state["skills"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .map(|s| {
                    json!({
                        "id": s["id"],
                        "name": s["name"],
                        "description": s["description"],
                        "triggers": s["triggers"],
                        "tags": s["tags"],
                        "linkedModules": s["linkedModules"],
                    })
                })
                .collect();
            Ok((json!({ "total": summaries.len(), "skills": summaries }), false))
        }
        "get_skill" => {
            let needle = slugify(args["id"].as_str().unwrap_or(""));
            let skills = state["skills"].as_array().cloned().unwrap_or_default();
            let found = skills
                .into_iter()
                .find(|s| s["id"].as_str() == Some(needle.as_str()))
                .ok_or_else(|| format!("Skill '{needle}' tidak ditemukan."))?;
            Ok((found, false))
        }
        "upsert_skill" => {
            let name = args["name"].as_str().unwrap_or("").trim();
            if name.is_empty() {
                return Err("Parameter 'name' wajib diisi.".to_owned());
            }
            let skill = upsert_skill_in_state(state, args);
            append_mcp_log(state, "upsert_skill", format!("Skill '{}'", name));
            Ok((skill, true))
        }
        _ => Err(format!("Tool MCP tidak dikenal: {name}")),
    }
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

    let response = match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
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
        "ping" => json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": {}
        }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": {
                "tools": tool_definitions()
            }
        }),
        "tools/call" => {
            let tool_name = req["params"]["name"].as_str().unwrap_or("");
            let args = &req["params"]["arguments"];
            match execute_tool(tool_name, args, state) {
                Ok((payload, mutated)) => {
                    let pretty = serde_json::to_string_pretty(&payload).unwrap_or_default();
                    return (
                        Some(json!({
                            "jsonrpc": "2.0",
                            "id": id.unwrap_or(Value::Null),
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
                    "id": id.unwrap_or(Value::Null),
                    "result": {
                        "isError": true,
                        "content": [{ "type": "text", "text": err_msg }]
                    }
                }),
            }
        }
        "resources/list" => json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": {
                "resources": [
                    { "uri": "flowmingo://features", "name": "Daftar Fitur Proyek", "mimeType": "application/json" },
                    { "uri": "flowmingo://wiki", "name": "Semua Halaman Wiki", "mimeType": "application/json" },
                    { "uri": "flowmingo://skills", "name": "Semua Skill Proyek (SKILL.md)", "mimeType": "application/json" },
                    { "uri": "flowmingo://graph", "name": "Knowledge Graph Fitur & Wiki", "mimeType": "application/json" }
                ]
            }
        }),
        "resources/read" => {
            let uri = req["params"]["uri"].as_str().unwrap_or("");
            let payload = match uri {
                "flowmingo://features" => state["features"].clone(),
                "flowmingo://wiki" => state["wikis"].clone(),
                "flowmingo://skills" => state["skills"].clone(),
                "flowmingo://graph" => build_graph_payload(state),
                _ => {
                    return (
                        Some(json!({
                            "jsonrpc": "2.0",
                            "id": id.unwrap_or(Value::Null),
                            "error": { "code": -32602, "message": format!("Resource tidak dikenal: {uri}") }
                        })),
                        false,
                    );
                }
            };
            let text = serde_json::to_string_pretty(&payload).unwrap_or_default();
            json!({
                "jsonrpc": "2.0",
                "id": id.unwrap_or(Value::Null),
                "result": {
                    "contents": [{ "uri": uri, "mimeType": "application/json", "text": text }]
                }
            })
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "error": { "code": -32601, "message": format!("Method tidak didukung: {method}") }
        }),
    };

    (Some(response), false)
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Accept, Mcp-Session-Id\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn read_http_request(stream: &mut TcpStream) -> Option<(String, String, Vec<u8>)> {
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
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse().unwrap_or(0);
            }
        }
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

    Some((method, path, body))
}

fn handle_client(mut stream: TcpStream, shared: &Arc<McpSharedState>, app: &AppHandle) {
    let Some((method, path, body)) = read_http_request(&mut stream) else {
        return;
    };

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
}

use crate::mcp::{self, McpSharedState, WORKSPACE_UPDATED_EVENT};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::{Client, Method, Response, StatusCode, Url};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    net::Ipv4Addr,
    path::PathBuf,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::Mutex,
    time::timeout,
};

const FILES: &str = "https://www.googleapis.com/drive/v3/files";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const SHARED_DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive";
const WORKSPACE_LIMIT: usize = 24 * 1024 * 1024;
const WORKSPACE_FORMAT: &str = "flowmingo-workspace-v1";
const WORKSPACE_FILE_NAME: &str = "Flowmingo Workspace.json";
const WIKI_SHARE_FORMAT: &str = "flowmingo-wiki-share-v1";
const WIKI_SHARES_TAG: &str = "wiki-shares-v1";
const WIKI_SHARES_FILE_NAME: &str = "Flowmingo Wiki Shares.json";
const SHARED_WIKI_FILE_NAME: &str = "Flowmingo Shared Wiki.json";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleProfile {
    pub sub: String,
    pub name: Option<String>,
    pub email: String,
    #[serde(alias = "email_verified")]
    pub email_verified: bool,
    pub picture: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthStatus {
    pub configured: bool,
    pub source: String,
    pub client_id_preview: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalOAuthConfig {
    client_id: String,
    #[serde(default)]
    client_secret: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PersistedGoogleSession {
    mode: String,
    #[serde(default)]
    profile: Option<GoogleProfile>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    expires_at_epoch: Option<u64>,
    #[serde(default)]
    shared_access: bool,
}

#[derive(Default)]
pub struct GoogleLogin {
    signing_in: Mutex<()>,
    refreshing: Mutex<()>,
    drive: Mutex<Option<DriveSession>>,
    profile: Mutex<Option<GoogleProfile>>,
}

#[derive(Clone)]
struct DriveSession {
    token: String,
    refresh_token: Option<String>,
    expires_at_epoch: u64,
    shared_access: bool,
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

impl DriveSession {
    fn from_token(
        token: &Value,
        access: &str,
        prior_refresh: Option<String>,
        shared_access: bool,
    ) -> Self {
        let refresh_token = token["refresh_token"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .or(prior_refresh);
        let ttl = token["expires_in"].as_u64().unwrap_or(3600).clamp(1, 7200);
        Self {
            token: access.to_owned(),
            refresh_token,
            expires_at_epoch: now_unix_secs().saturating_add(ttl),
            shared_access,
        }
    }

    fn is_usable(&self) -> bool {
        !self.token.is_empty() && now_unix_secs().saturating_add(120) < self.expires_at_epoch
    }
}

#[derive(Default)]
pub struct CloudWorkspace(Mutex<Option<WorkspaceSession>>);

#[derive(Default)]
pub struct DriveWrites(Mutex<()>);

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WikiSharePairing {
    pub email: String,
    pub role: String,
    pub wiki_slugs: Vec<String>,
    pub file_id: String,
    pub updated_at: String,
}

struct WorkspaceSession {
    account_sub: String,
    nonce: String,
    baseline: Option<(String, String)>,
}

struct PrivateDriveFile {
    id: String,
    etag: Option<reqwest::header::HeaderValue>,
    digest: String,
    data: Value,
}

#[derive(Deserialize)]
struct DriveFileRef {
    id: String,
}

#[derive(Deserialize)]
struct DriveFileList {
    files: Vec<DriveFileRef>,
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .user_agent("Flowmingo")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "Tidak dapat memulai klien HTTPS.".into())
}

async fn read_body(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    if !response.status().is_success() {
        let code = response.status().as_u16();
        let mut err_bytes = Vec::new();
        while let Ok(Some(chunk)) = response.chunk().await {
            let remaining = 4096usize.saturating_sub(err_bytes.len());
            if remaining == 0 {
                break;
            }
            err_bytes.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
        }
        if let Ok(json_err) = serde_json::from_slice::<Value>(&err_bytes) {
            if let Some(msg) = json_err["error"]["message"]
                .as_str()
                .or_else(|| json_err["error_description"].as_str())
                .map(str::trim)
                .filter(|m| !m.is_empty())
            {
                let short = if msg.len() > 220 { &msg[..220] } else { msg };
                return Err(format!("HTTP {code}: {short}"));
            }
        }
        if let Ok(raw_text) = std::str::from_utf8(&err_bytes) {
            let trimmed = raw_text.trim();
            if !trimmed.is_empty() && !trimmed.starts_with('<') {
                let short = if trimmed.len() > 160 { &trimmed[..160] } else { trimmed };
                return Err(format!("HTTP {code}: {short}"));
            }
        }
        return Err(format!("Layanan Google mengembalikan HTTP {code}."));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Gagal membaca respons HTTPS.".to_owned())?
    {
        if chunk.len() > limit.saturating_sub(bytes.len()) {
            return Err("Respons Google Drive terlalu besar (melebihi batas).".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn read_json<T: DeserializeOwned>(response: Response, limit: usize) -> Result<T, String> {
    let bytes = read_body(response, limit).await?;
    serde_json::from_slice(&bytes).map_err(|_| "Respons JSON dari layanan Google tidak valid.".into())
}

fn oauth_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("google_oauth_config.json"))
        .map_err(|e| e.to_string())
}

fn session_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("google_session.json"))
        .map_err(|e| e.to_string())
}

fn load_persisted_session(app: &AppHandle) -> Option<PersistedGoogleSession> {
    let path = session_path(app).ok()?;
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice::<PersistedGoogleSession>(&bytes).ok()
}

fn save_persisted_session(
    app: &AppHandle,
    mode: &str,
    profile: Option<&GoogleProfile>,
    drive: Option<&DriveSession>,
) {
    let Ok(path) = session_path(app) else {
        return;
    };
    let payload = PersistedGoogleSession {
        mode: mode.to_owned(),
        profile: profile.cloned(),
        refresh_token: drive.and_then(|d| d.refresh_token.clone()),
        access_token: drive.map(|d| d.token.clone()).filter(|t| !t.is_empty()),
        expires_at_epoch: drive.map(|d| d.expires_at_epoch),
        shared_access: drive.is_some_and(|d| d.shared_access),
    };
    let _ = crate::write_json_atomic(&path, &payload);
}

fn clear_persisted_session(app: &AppHandle) {
    if let Ok(path) = session_path(app) {
        let _ = fs::remove_file(path);
    }
}

pub(crate) fn mask_client_id(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() <= 16 {
        return trimmed.to_owned();
    }
    format!("{}...{}", &trimmed[..8], &trimmed[trimmed.len() - 8..])
}

fn resolve_oauth_config(app: &AppHandle) -> Option<(String, Option<String>, &'static str)> {
    let env_id = std::env::var("FLOWMINGO_GOOGLE_CLIENT_ID")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    let env_secret = std::env::var("FLOWMINGO_GOOGLE_CLIENT_SECRET")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    if let Some(id) = env_id {
        return Some((id, env_secret, "env"));
    }

    let emb_id = option_env!("FLOWMINGO_GOOGLE_CLIENT_ID")
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    let emb_secret = option_env!("FLOWMINGO_GOOGLE_CLIENT_SECRET")
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    if let Some(id) = emb_id {
        return Some((id, emb_secret, "embedded"));
    }

    if let Ok(path) = oauth_config_path(app) {
        if let Ok(bytes) = fs::read(path) {
            if let Ok(cfg) = serde_json::from_slice::<LocalOAuthConfig>(&bytes) {
                let id = cfg.client_id.trim().to_owned();
                let secret = cfg
                    .client_secret
                    .map(|s| s.trim().to_owned())
                    .filter(|s| !s.is_empty());
                if !id.is_empty() {
                    return Some((id, secret, "local"));
                }
            }
        }
    }

    // Fallback: reuse Desktop OAuth env vars already configured on the machine (e.g. PostDove)
    let fallback_id = std::env::var("POSTDOVE_GOOGLE_CLIENT_ID")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    let fallback_secret = std::env::var("POSTDOVE_GOOGLE_CLIENT_SECRET")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    if let Some(id) = fallback_id {
        return Some((id, fallback_secret, "env"));
    }

    None
}

pub(crate) fn random_token() -> Result<String, String> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| "Gagal membuat token keamanan OAuth.".to_owned())?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub(crate) async fn loopback_request(socket: &mut TcpStream) -> Option<Url> {
    timeout(Duration::from_secs(2), async {
        let mut headers = Vec::new();
        let mut chunk = [0; 1024];
        while !headers.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
            let count = socket.read(&mut chunk).await.ok()?;
            if count == 0 || headers.len() + count > 8192 {
                return None;
            }
            headers.extend_from_slice(&chunk[..count]);
        }
        let line = std::str::from_utf8(&headers).ok()?.lines().next()?;
        let mut words = line.split_whitespace();
        if words.next()? != "GET" {
            return None;
        }
        let path = words.next()?;
        if !path.starts_with('/') || path.starts_with("//") {
            return None;
        }
        Url::parse(&format!("http://127.0.0.1{path}")).ok()
    })
    .await
    .ok()
    .flatten()
}

async fn callback(listener: TcpListener, expected_state: &str) -> Result<String, String> {
    loop {
        let (mut socket, _) = listener
            .accept()
            .await
            .map_err(|_| "Gagal menerima callback login Google.".to_owned())?;
        let query = loopback_request(&mut socket).await.and_then(|url| {
            if url.path() != "/oauth/google" {
                return None;
            }
            let fields = url
                .query_pairs()
                .into_owned()
                .collect::<HashMap<_, _>>();
            (fields.get("state").map(String::as_str) == Some(expected_state)).then_some(fields)
        });
        let (status, message) = if query.is_some() {
            (
                "200 OK",
                "Login Google berhasil. Silakan kembali ke aplikasi Flowmingo.",
            )
        } else {
            (
                "400 Bad Request",
                "Callback login Google tidak sesuai sesi aktif Flowmingo.",
            )
        };
        let reply = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{message}",
            message.len()
        );
        let _ = timeout(Duration::from_secs(2), socket.write_all(reply.as_bytes())).await;
        if let Some(mut fields) = query {
            return fields
                .remove("code")
                .ok_or_else(|| "Otorisasi Google dibatalkan atau ditolak.".to_owned());
        }
    }
}

async fn google_authorize(app: &AppHandle, scope: &str, force_consent: bool) -> Result<Value, String> {
    let (id, secret, _) = resolve_oauth_config(app).ok_or_else(|| {
        "Google OAuth belum dikonfigurasi. Isi Client ID Google Desktop OAuth atau atur secret FLOWMINGO_GOOGLE_CLIENT_ID."
            .to_owned()
    })?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|_| "Gagal membuka port callback login lokal.".to_owned())?;
    let redirect = format!(
        "http://127.0.0.1:{}/oauth/google",
        listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .port()
    );
    let state = random_token()?;
    let verifier = random_token()?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    url.query_pairs_mut().extend_pairs([
        ("client_id", id.as_str()),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("scope", scope),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
        ("access_type", "offline"),
        (
            "prompt",
            if force_consent {
                "select_account consent"
            } else {
                "select_account"
            },
        ),
    ]);
    crate::browser::open_url(url.as_str())
        .map_err(|e| format!("Gagal membuka browser untuk login Google. {e}"))?;
    let code = timeout(Duration::from_secs(180), callback(listener, &state))
        .await
        .map_err(|_| "Waktu login Google habis. Silakan coba lagi.".to_owned())??;

    let mut form = vec![
        ("client_id", id),
        ("redirect_uri", redirect),
        ("grant_type", "authorization_code".into()),
        ("code", code),
        ("code_verifier", verifier),
    ];
    if let Some(secret) = secret {
        form.push(("client_secret", secret));
    }
    let response = http_client()?
        .post("https://oauth2.googleapis.com/token")
        .form(&form)
        .send()
        .await
        .map_err(|_| "Gagal menukar kode otorisasi Google.".to_owned())?;
    read_json(response, 32_000).await
}

impl GoogleLogin {
    async fn hydrate_from_disk_if_empty(&self, app: &AppHandle) {
        if self.drive.lock().await.is_some() && self.profile.lock().await.is_some() {
            return;
        }
        let Some(saved) = load_persisted_session(app) else {
            return;
        };
        if saved.mode != "drive" {
            return;
        }
        if let Some(prof) = saved.profile {
            let mut pguard = self.profile.lock().await;
            if pguard.is_none() {
                *pguard = Some(prof);
            }
        }
        let mut dguard = self.drive.lock().await;
        if dguard.is_none()
            && (saved.refresh_token.is_some()
                || saved.access_token.as_ref().is_some_and(|t| !t.is_empty()))
        {
            *dguard = Some(DriveSession {
                token: saved.access_token.unwrap_or_default(),
                refresh_token: saved.refresh_token,
                expires_at_epoch: saved.expires_at_epoch.unwrap_or(0),
                shared_access: saved.shared_access,
            });
        }
    }

    pub(crate) async fn drive_token(&self, app: &AppHandle) -> Result<String, String> {
        self.drive_token_inner(app, false).await
    }

    pub(crate) async fn drive_force_refresh_token(&self, app: &AppHandle) -> Result<String, String> {
        self.drive_token_inner(app, true).await
    }

    async fn drive_token_inner(&self, app: &AppHandle, force: bool) -> Result<String, String> {
        self.hydrate_from_disk_if_empty(app).await;
        if !force {
            let guard = self.drive.lock().await;
            if let Some(session) = guard.as_ref() {
                if session.is_usable() {
                    return Ok(session.token.clone());
                }
            } else {
                return Err("Hubungkan akun Google Drive terlebih dahulu.".into());
            }
        }

        let _refresh_guard = self.refreshing.lock().await;
        self.hydrate_from_disk_if_empty(app).await;

        let (refresh, shared_access) = {
            let guard = self.drive.lock().await;
            let Some(session) = guard.as_ref() else {
                return Err("Hubungkan akun Google Drive terlebih dahulu.".into());
            };
            if !force && session.is_usable() {
                return Ok(session.token.clone());
            }
            (session.refresh_token.clone(), session.shared_access)
        };

        let Some(refresh_token) = refresh else {
            return Err("TOKEN_REVOKED: Sesi Google Drive kedaluwarsa. Klik Hubungkan Ulang Google Drive.".into());
        };
        let (id, secret, _) = resolve_oauth_config(app)
            .ok_or_else(|| "Konfigurasi Google OAuth tidak tersedia untuk menyegarkan token.".to_owned())?;
        let mut form = vec![
            ("client_id", id),
            ("grant_type", "refresh_token".into()),
            ("refresh_token", refresh_token.clone()),
        ];
        if let Some(secret) = secret {
            form.push(("client_secret", secret));
        }
        let response = http_client()?
            .post("https://oauth2.googleapis.com/token")
            .form(&form)
            .send()
            .await
            .map_err(|_| "Gagal menyegarkan sesi Google Drive (periksa koneksi internet).".to_owned())?;

        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|_| "Gagal membaca respons penyegaran token Google.".to_owned())?;
        if !status.is_success() {
            let parsed = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
            let err_code = parsed["error"].as_str().unwrap_or("");
            if err_code == "invalid_grant" || err_code == "unauthorized_client" || status == StatusCode::UNAUTHORIZED {
                if let Some(session) = self.drive.lock().await.as_mut() {
                    session.token.clear();
                    session.refresh_token = None;
                    session.expires_at_epoch = 0;
                }
                let profile_snap = self.profile.lock().await.clone();
                let drive_snap = self.drive.lock().await.clone();
                save_persisted_session(app, "drive", profile_snap.as_ref(), drive_snap.as_ref());
                return Err("TOKEN_REVOKED: Izin Google Drive dicabut atau kedaluwarsa permanen. Klik Hubungkan Ulang Google Drive.".into());
            }
            let desc = parsed["error_description"]
                .as_str()
                .unwrap_or("Layanan token Google mengembalikan error sementara.");
            return Err(format!("HTTP {}: {desc}", status.as_u16()));
        }

        let token_val: Value = serde_json::from_slice(&bytes)
            .map_err(|_| "Respons JSON token Google tidak valid.".to_owned())?;
        let access = token_val["access_token"]
            .as_str()
            .ok_or("Google tidak mengembalikan token akses baru.")?
            .to_owned();
        let next_session = DriveSession::from_token(&token_val, &access, Some(refresh_token), shared_access);
        *self.drive.lock().await = Some(next_session.clone());
        let profile_snap = self.profile.lock().await.clone();
        save_persisted_session(app, "drive", profile_snap.as_ref(), Some(&next_session));
        Ok(access)
    }

    pub(crate) async fn account_sub(&self) -> Result<String, String> {
        self.profile
            .lock()
            .await
            .as_ref()
            .map(|p| p.sub.clone())
            .ok_or_else(|| "Silakan masuk ke Flowmingo terlebih dahulu.".to_owned())
    }

    pub(crate) async fn account_email(&self) -> Result<String, String> {
        self.profile
            .lock()
            .await
            .as_ref()
            .map(|p| p.email.clone())
            .ok_or_else(|| "Silakan masuk ke Flowmingo terlebih dahulu.".to_owned())
    }
}

pub(crate) fn drive_file_id(input: &str) -> Result<String, String> {
    let id = input.trim();
    if !(8..=160).contains(&id.len())
        || !id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_".contains(&byte))
    {
        return Err("ID file Google Drive tidak valid.".into());
    }
    Ok(id.to_owned())
}

pub(crate) fn parse_drive_file_link(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if let Ok(url) = Url::parse(trimmed) {
        if url.scheme() != "https" {
            return Err("Gunakan tautan HTTPS Google Drive.".into());
        }
        if url.origin().ascii_serialization() == "https://drive.google.com" {
            let segments = url
                .path_segments()
                .into_iter()
                .flatten()
                .collect::<Vec<_>>();
            let extracted = if segments.len() >= 3 && segments[0] == "file" && segments[1] == "d" {
                segments[2].to_owned()
            } else if url.path() == "/open" {
                url.query_pairs()
                    .find(|(k, _)| k == "id")
                    .map(|(_, v)| v.into_owned())
                    .unwrap_or_default()
            } else {
                String::new()
            };
            return drive_file_id(&extracted);
        }
        return Err("Gunakan tautan file drive.google.com atau ID file Google Drive.".into());
    }
    drive_file_id(trimmed)
}

async fn find_files(http: &Client, token: &str, query: &str) -> Result<Vec<DriveFileRef>, String> {
    let response = http
        .get(FILES)
        .bearer_auth(token)
        .query(&[
            ("q", query),
            ("fields", "files(id)"),
            ("pageSize", "2"),
            ("orderBy", "createdTime"),
        ])
        .send()
        .await
        .map_err(|_| "Tidak dapat terhubung ke Google Drive.".to_owned())?;
    let list: DriveFileList = read_json(response, 32_000).await?;
    Ok(list.files)
}

async fn find_file(http: &Client, token: &str, query: &str) -> Result<Option<DriveFileRef>, String> {
    Ok(find_files(http, token, query).await?.into_iter().next())
}

async fn root_folder(http: &Client, token: &str) -> Result<String, String> {
    let query = "trashed = false and 'root' in parents and 'me' in owners and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='flowmingo' and value='root-v1' }";
    if let Some(folder) = find_file(http, token, query).await? {
        return Ok(folder.id);
    }
    let response = http
        .post(FILES)
        .bearer_auth(token)
        .query(&[("fields", "id")])
        .json(&json!({
            "name": "Flowmingo",
            "mimeType": "application/vnd.google-apps.folder",
            "parents": ["root"],
            "appProperties": { "flowmingo": "root-v1" }
        }))
        .send()
        .await
        .map_err(|_| "Gagal membuat folder My Drive/Flowmingo.".to_owned())?;
    Ok(read_json::<DriveFileRef>(response, 32_000).await?.id)
}

async fn private_folder(http: &Client, token: &str) -> Result<String, String> {
    let folder = drive_file_id(&root_folder(http, token).await?)?;
    let response = http
        .get(format!("{FILES}/{folder}"))
        .bearer_auth(token)
        .query(&[("fields", "ownedByMe,shared")])
        .send()
        .await
        .map_err(|_| "Gagal memverifikasi izin folder Flowmingo di Drive.".to_owned())?;
    let metadata: Value = read_json(response, 32_000).await?;
    if metadata["ownedByMe"] != true || metadata["shared"] != false {
        return Err(
            "Folder Flowmingo di Google Drive harus bersifat privat sebelum menyimpan workspace."
                .into(),
        );
    }
    Ok(folder)
}

async fn private_file(
    http: &Client,
    token: &str,
    tag: &str,
) -> Result<Option<PrivateDriveFile>, String> {
    let folder = private_folder(http, token).await?;
    let query = format!(
        "trashed = false and ('{folder}' in parents or 'root' in parents) and 'me' in owners and appProperties has {{ key='flowmingoPrivate' and value='{tag}' }}"
    );
    let mut files = find_files(http, token, &query).await?.into_iter();
    let Some(file) = files.next() else {
        return Ok(None);
    };
    if files.next().is_some() {
        return Err(
            "Ditemukan lebih dari satu file Flowmingo Workspace.json di Google Drive. Hapus duplikatnya di Drive terlebih dahulu."
                .into(),
        );
    }
    let id = drive_file_id(&file.id)?;
    let metadata = http
        .get(format!("{FILES}/{id}"))
        .bearer_auth(token)
        .query(&[("fields", "ownedByMe,shared,parents")])
        .send()
        .await
        .map_err(|_| "Gagal memeriksa izin file privat di Drive.".to_owned())?;
    let metadata: Value = read_json(metadata, 32_000).await?;
    if metadata["ownedByMe"] != true || metadata["shared"] != false {
        return Err(
            "File workspace Flowmingo di Drive dalam status dibagikan (shared). Matikan akses berbagi di Google Drive untuk melanjutkan."
                .into(),
        );
    }
    if metadata["parents"][0].as_str() != Some(folder.as_str()) {
        if let Some(previous) = metadata["parents"][0].as_str() {
            let response = http
                .patch(format!("{FILES}/{id}"))
                .bearer_auth(token)
                .query(&[
                    ("addParents", folder.as_str()),
                    ("removeParents", previous),
                    ("fields", "id,parents,shared"),
                ])
                .json(&json!({}))
                .send()
                .await
                .map_err(|_| "Gagal memindahkan file ke folder Flowmingo.".to_owned())?;
            let moved: Value = read_json(response, 32_000).await?;
            if moved["id"].as_str() != Some(id.as_str())
                || moved["parents"][0].as_str() != Some(folder.as_str())
                || moved["shared"] != false
            {
                return Err("Gagal memverifikasi perpindahan file ke folder Flowmingo.".into());
            }
        }
    }
    let response = http
        .get(format!("{FILES}/{id}"))
        .bearer_auth(token)
        .query(&[("alt", "media")])
        .send()
        .await
        .map_err(|_| "Gagal membaca workspace dari Google Drive.".to_owned())?;
    let etag = response.headers().get(reqwest::header::ETAG).cloned();
    let bytes = read_body(response, WORKSPACE_LIMIT).await?;
    let digest = format!("{:x}", Sha256::digest(&bytes));
    let data = serde_json::from_slice(&bytes)
        .map_err(|_| "File Flowmingo Workspace.json di Drive bukan JSON yang valid.".to_owned())?;
    Ok(Some(PrivateDriveFile {
        id,
        etag,
        digest,
        data,
    }))
}

async fn upload_json(
    http: &Client,
    token: &str,
    method: Method,
    endpoint: &str,
    metadata: &Value,
    content: &[u8],
    etag: Option<reqwest::header::HeaderValue>,
) -> Result<String, String> {
    let mut entropy = [0u8; 16];
    getrandom::fill(&mut entropy).map_err(|_| "Gagal menyiapkan unggahan Drive.".to_owned())?;
    let boundary = format!("flowmingo_{:x}", u128::from_be_bytes(entropy));
    let mut body = format!(
        "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: application/json\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(content);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let upload = http
        .request(method, endpoint)
        .bearer_auth(token)
        .query(&[("uploadType", "multipart"), ("fields", "id")])
        .header(
            "Content-Type",
            format!("multipart/related; boundary={boundary}"),
        );
    let upload = if let Some(etag) = etag {
        upload.header(reqwest::header::IF_MATCH, etag)
    } else {
        upload
    };
    let response = upload
        .body(body)
        .send()
        .await
        .map_err(|_| "Gagal menyimpan file ke Google Drive.".to_owned())?;
    if response.status() == StatusCode::PRECONDITION_FAILED {
        return Err(
            "File workspace di Google Drive berubah dari perangkat atau jendela lain. Muat ulang sebelum menyimpan."
                .into(),
        );
    }
    drive_file_id(&read_json::<DriveFileRef>(response, 32_000).await?.id)
}

async fn save_private_file(
    http: &Client,
    token: &str,
    tag: &str,
    name: &str,
    file: Option<PrivateDriveFile>,
    data: &Value,
) -> Result<(String, String), String> {
    let content =
        serde_json::to_vec(data).map_err(|_| "Gagal mengenkode JSON workspace.".to_owned())?;
    if content.len() > WORKSPACE_LIMIT {
        return Err("Ukuran workspace melebihi batas 24 MiB Google Drive Flowmingo.".into());
    }
    let digest = format!("{:x}", Sha256::digest(&content));
    let mut metadata = json!({
        "name": name,
        "mimeType": "application/json",
        "appProperties": { "flowmingoPrivate": tag }
    });
    let (method, endpoint, etag) = match file {
        Some(file) => (Method::PATCH, format!("{UPLOAD}/{}", file.id), file.etag),
        None => {
            metadata["parents"] = json!([private_folder(http, token).await?]);
            (Method::POST, UPLOAD.to_owned(), None)
        }
    };
    let id = upload_json(http, token, method, &endpoint, &metadata, &content, etag).await?;
    Ok((id, digest))
}

pub(crate) fn validate_workspace_envelope(data: &Value) -> Result<&Value, String> {
    if data["format"] != WORKSPACE_FORMAT {
        return Err("Format file workspace Flowmingo di Google Drive tidak didukung.".into());
    }
    let workspace = &data["workspace"];
    if !workspace["features"].is_array() || !workspace["wikis"].is_array() {
        return Err("Struktur workspace Flowmingo di Google Drive tidak valid.".into());
    }
    Ok(workspace)
}

#[tauri::command]
pub async fn google_oauth_status(app: AppHandle) -> Result<GoogleOAuthStatus, String> {
    match resolve_oauth_config(&app) {
        Some((id, _, source)) => Ok(GoogleOAuthStatus {
            configured: true,
            source: source.to_owned(),
            client_id_preview: Some(mask_client_id(&id)),
        }),
        None => Ok(GoogleOAuthStatus {
            configured: false,
            source: "none".to_owned(),
            client_id_preview: None,
        }),
    }
}

#[tauri::command]
pub async fn google_save_oauth_config(
    app: AppHandle,
    client_id: String,
    client_secret: Option<String>,
) -> Result<GoogleOAuthStatus, String> {
    let clean_id = client_id.trim().to_owned();
    if clean_id.is_empty() || !clean_id.contains(".apps.googleusercontent.com") {
        return Err(
            "Client ID tidak valid. Gunakan Google Desktop OAuth Client ID berakhiran '.apps.googleusercontent.com'."
                .into(),
        );
    }
    let clean_secret = client_secret
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    let path = oauth_config_path(&app)?;
    let cfg = LocalOAuthConfig {
        client_id: clean_id.clone(),
        client_secret: clean_secret,
    };
    crate::write_json_atomic(&path, &cfg)?;
    google_oauth_status(app).await
}

#[tauri::command]
pub async fn google_login(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    drive: Option<bool>,
    shared_access: Option<bool>,
) -> Result<GoogleProfile, String> {
    let _lock = login
        .signing_in
        .try_lock()
        .map_err(|_| "Proses login Google sedang berjalan.".to_owned())?;
    login.hydrate_from_disk_if_empty(&app).await;
    let needs_drive = drive.unwrap_or(true);
    let wants_shared = shared_access.unwrap_or(false);
    let required_scope = if wants_shared {
        SHARED_DRIVE_SCOPE
    } else {
        DRIVE_SCOPE
    };
    let scope = if needs_drive {
        format!("openid email profile {required_scope}")
    } else {
        "openid email profile".to_owned()
    };
    let prior_refresh = login
        .drive
        .lock()
        .await
        .as_ref()
        .and_then(|s| s.refresh_token.clone());
    let force_consent = wants_shared || prior_refresh.is_none();
    let token = google_authorize(&app, &scope, force_consent).await?;
    let http = http_client()?;
    let access = token["access_token"]
        .as_str()
        .ok_or("Google tidak mengembalikan access token.")?;
    let response = http
        .get("https://openidconnect.googleapis.com/v1/userinfo")
        .bearer_auth(access)
        .send()
        .await
        .map_err(|_| "Gagal mengambil profil akun Google.".to_owned())?;
    let mut profile: GoogleProfile = read_json(response, 32_000).await?;
    profile.email = profile.email.trim().to_lowercase();
    if !profile.email_verified || profile.email.is_empty() || profile.sub.is_empty() {
        return Err("Google tidak mengembalikan akun terverifikasi.".into());
    }
    if needs_drive
        && !token["scope"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .any(|s| s == DRIVE_SCOPE || s == SHARED_DRIVE_SCOPE)
    {
        return Err(
            "Izin Google Drive ditolak. Masuk lagi dan centang izin akses file aplikasi Drive."
                .into(),
        );
    }
    let next_drive = needs_drive.then(|| {
        DriveSession::from_token(&token, access, prior_refresh, wants_shared)
    });
    *login.profile.lock().await = Some(profile.clone());
    *login.drive.lock().await = next_drive.clone();
    save_persisted_session(&app, "drive", Some(&profile), next_drive.as_ref());
    Ok(profile)
}

#[tauri::command]
pub async fn google_restore_session(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
) -> Result<Value, String> {
    let Some(saved) = load_persisted_session(&app) else {
        return Ok(json!({
            "mode": "none",
            "profile": null,
            "hasRefreshToken": false,
            "tokenRevoked": false,
        }));
    };
    if saved.mode != "drive" {
        return Ok(json!({
            "mode": "local",
            "profile": null,
            "hasRefreshToken": false,
            "tokenRevoked": false,
        }));
    }

    login.hydrate_from_disk_if_empty(&app).await;
    let profile = login.profile.lock().await.clone();
    let (has_refresh, needs_refresh, usable) = {
        let guard = login.drive.lock().await;
        match guard.as_ref() {
            Some(s) => (
                s.refresh_token.is_some(),
                !s.is_usable() && s.refresh_token.is_some(),
                s.is_usable(),
            ),
            None => (false, false, false),
        }
    };

    let mut token_revoked = false;
    let mut sync_error: Option<String> = None;
    if needs_refresh {
        if let Err(err) = login.drive_token(&app).await {
            if err.starts_with("TOKEN_REVOKED:") {
                token_revoked = true;
            }
            sync_error = Some(err);
        }
    } else if !usable && !has_refresh {
        token_revoked = true;
    }

    Ok(json!({
        "mode": "drive",
        "profile": profile,
        "hasRefreshToken": has_refresh && !token_revoked,
        "tokenRevoked": token_revoked,
        "error": sync_error,
    }))
}

#[tauri::command]
pub async fn google_set_local_mode(app: AppHandle) -> Result<(), String> {
    save_persisted_session(&app, "local", None, None);
    Ok(())
}

#[tauri::command]
pub async fn google_profile(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
) -> Result<Option<GoogleProfile>, String> {
    login.hydrate_from_disk_if_empty(&app).await;
    Ok(login.profile.lock().await.clone())
}

#[tauri::command]
pub async fn google_drive_connected(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
) -> Result<bool, String> {
    login.hydrate_from_disk_if_empty(&app).await;
    let guard = login.drive.lock().await;
    Ok(guard
        .as_ref()
        .is_some_and(|s| s.is_usable() || s.refresh_token.is_some()))
}

#[tauri::command]
pub async fn google_logout(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    cloud: State<'_, CloudWorkspace>,
) -> Result<(), String> {
    let _lock = login
        .signing_in
        .try_lock()
        .map_err(|_| "Tunggu hingga proses login selesai terlebih dahulu.".to_owned())?;
    *login.drive.lock().await = None;
    *login.profile.lock().await = None;
    *cloud.0.lock().await = None;
    clear_persisted_session(&app);
    Ok(())
}

#[tauri::command]
pub async fn drive_load_workspace(
    app: AppHandle,
    cloud: State<'_, CloudWorkspace>,
    login: State<'_, GoogleLogin>,
) -> Result<Value, String> {
    let mut current = cloud.0.lock().await;
    login.hydrate_from_disk_if_empty(&app).await;
    let account_sub = login.account_sub().await?;
    let mut token = login.drive_token(&app).await?;
    let http = http_client()?;
    let file = match private_file(&http, &token, "workspace-v1").await {
        Ok(f) => f,
        Err(err) if err.contains("HTTP 401:") => {
            token = login.drive_force_refresh_token(&app).await?;
            private_file(&http, &token, "workspace-v1").await?
        }
        Err(err) => return Err(err),
    };
    let nonce = random_token()?;

    let (workspace, baseline) = if let Some(file) = file {
        let valid = validate_workspace_envelope(&file.data)?;
        let normalized = mcp::normalize_workspace_state(valid.clone());
        if let Some(shared) = app.try_state::<Arc<McpSharedState>>() {
            let mut guard = shared.state.lock().unwrap_or_else(|e| e.into_inner());
            *guard = normalized.clone();
            let _ = shared.persist_locked(&guard);
            let _ = app.emit(WORKSPACE_UPDATED_EVENT, normalized.clone());
        }
        (Some(normalized), Some((file.id, file.digest)))
    } else {
        (None, None)
    };

    *current = Some(WorkspaceSession {
        account_sub,
        nonce: nonce.clone(),
        baseline,
    });

    Ok(json!({
        "workspace": workspace,
        "session": nonce,
    }))
}

#[tauri::command]
pub async fn drive_save_workspace(
    app: AppHandle,
    cloud: State<'_, CloudWorkspace>,
    login: State<'_, GoogleLogin>,
    workspace: Value,
    session: String,
    force: Option<bool>,
) -> Result<(), String> {
    let mut current = cloud.0.lock().await;
    login.hydrate_from_disk_if_empty(&app).await;
    let sub = login.account_sub().await?;
    let mut token = login.drive_token(&app).await?;
    let http = http_client()?;
    let file = match private_file(&http, &token, "workspace-v1").await {
        Ok(f) => f,
        Err(err) if err.contains("HTTP 401:") => {
            token = login.drive_force_refresh_token(&app).await?;
            private_file(&http, &token, "workspace-v1").await?
        }
        Err(err) => return Err(err),
    };

    let active_matches = current
        .as_ref()
        .is_some_and(|active| active.account_sub == sub && active.nonce == session);
    if !active_matches {
        if current.is_none() && (force.unwrap_or(false) || file.is_none()) {
            *current = Some(WorkspaceSession {
                account_sub: sub.clone(),
                nonce: session.clone(),
                baseline: file.as_ref().map(|f| (f.id.clone(), f.digest.clone())),
            });
        } else {
            return Err("Jendela ini tidak terhubung dengan sesi workspace Google Drive aktif.".into());
        }
    }
    let active = current
        .as_mut()
        .filter(|active| active.account_sub == sub && active.nonce == session)
        .ok_or("Jendela ini tidak terhubung dengan sesi workspace Google Drive aktif.")?;

    if !force.unwrap_or(false) {
        let unchanged = match (&active.baseline, &file) {
            (None, None) => true,
            (Some((id, digest)), Some(file)) => id == &file.id && digest == &file.digest,
            _ => false,
        };
        if !unchanged {
            return Err(
                "Workspace di Google Drive berubah di jendela atau perangkat lain. Muat ulang sebelum menyimpan."
                    .into(),
            );
        }
    }

    let normalized = mcp::normalize_workspace_state(workspace);
    let data = json!({
        "format": WORKSPACE_FORMAT,
        "workspace": normalized,
    });
    if !file.as_ref().is_some_and(|file| file.data == data) {
        let baseline = save_private_file(
            &http,
            &token,
            "workspace-v1",
            WORKSPACE_FILE_NAME,
            file,
            &data,
        )
        .await?;
        active.baseline = Some(baseline);
    }

    Ok(())
}

fn now_epoch_secs() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("ts-{secs}")
}

pub(crate) fn validate_shared_wiki_snapshot(data: &Value) -> Result<Value, String> {
    if data["format"] != WIKI_SHARE_FORMAT {
        return Err("File Google Drive ini bukan snapshot Wiki Flowmingo yang didukung.".into());
    }
    let wikis = data["wikis"]
        .as_array()
        .ok_or("Snapshot Wiki Flowmingo tidak memiliki daftar halaman wiki.")?;
    let valid_wikis: Vec<Value> = wikis
        .iter()
        .filter_map(|w| {
            let slug = w["slug"].as_str()?.trim();
            let title = w["title"].as_str()?.trim();
            if slug.is_empty() || title.is_empty() {
                return None;
            }
            let content = w["content"].as_str().unwrap_or("").to_owned();
            let tags: Vec<String> = w["tags"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|t| t.as_str().map(|s| s.trim().to_owned()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let updated_at = w["updatedAt"]
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(now_epoch_secs);
            Some(json!({
                "slug": slug,
                "title": title,
                "content": content,
                "tags": tags,
                "source": "user",
                "updatedAt": updated_at,
            }))
        })
        .collect();
    if valid_wikis.is_empty() {
        return Err("Snapshot Wiki Flowmingo kosong atau tidak berisi halaman wiki yang valid.".into());
    }
    Ok(json!({
        "format": WIKI_SHARE_FORMAT,
        "ownerEmail": data["ownerEmail"].as_str().unwrap_or(""),
        "updatedAt": data["updatedAt"].as_str().unwrap_or(""),
        "wikis": valid_wikis,
    }))
}

async fn load_wiki_shares(
    http: &Client,
    token: &str,
) -> Result<(Option<PrivateDriveFile>, Vec<WikiSharePairing>), String> {
    let file = private_file(http, token, WIKI_SHARES_TAG).await?;
    let pairings = if let Some(ref f) = file {
        serde_json::from_value::<Vec<WikiSharePairing>>(f.data["pairings"].clone())
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    Ok((file, pairings))
}

async fn save_wiki_shares(
    http: &Client,
    token: &str,
    file: Option<PrivateDriveFile>,
    pairings: &[WikiSharePairing],
) -> Result<(), String> {
    let data = json!({
        "format": "flowmingo-wiki-shares-v1",
        "pairings": pairings,
    });
    let _ = save_private_file(
        http,
        token,
        WIKI_SHARES_TAG,
        WIKI_SHARES_FILE_NAME,
        file,
        &data,
    )
    .await?;
    Ok(())
}

async fn recipient_permissions(
    http: &Client,
    token: &str,
    id: &str,
    email: &str,
) -> Result<Vec<(String, String)>, String> {
    let mut page = None;
    let mut matches = Vec::new();
    loop {
        let request = http
            .get(format!("{FILES}/{id}/permissions"))
            .bearer_auth(token)
            .query(&[(
                "fields",
                "nextPageToken,permissions(id,type,role,emailAddress)",
            )]);
        let request = match &page {
            Some(page) => request.query(&[("pageToken", page)]),
            None => request,
        };
        let response = request
            .send()
            .await
            .map_err(|_| "Gagal memeriksa izin berbagi Google Drive.".to_owned())?;
        if response.status() == StatusCode::NOT_FOUND {
            return Err("File Wiki bersama tidak ditemukan di Google Drive Anda.".into());
        }
        let data: Value = read_json(response, 100_000).await?;
        for permission in data["permissions"].as_array().into_iter().flatten() {
            if permission["type"] == "user"
                && matches!(permission["role"].as_str(), Some("reader" | "writer"))
                && permission["emailAddress"]
                    .as_str()
                    .is_some_and(|address| address.eq_ignore_ascii_case(email))
            {
                if let Some(pid) = permission["id"].as_str() {
                    matches.push((
                        pid.to_owned(),
                        permission["role"].as_str().unwrap_or_default().to_owned(),
                    ));
                }
            }
        }
        page = data["nextPageToken"].as_str().map(str::to_owned);
        if page.is_none() {
            return Ok(matches);
        }
    }
}

#[tauri::command]
pub async fn drive_list_wiki_shares(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    writes: State<'_, DriveWrites>,
) -> Result<Vec<WikiSharePairing>, String> {
    let _guard = writes.0.lock().await;
    let token = login.drive_token(&app).await?;
    let http = http_client()?;
    let (_, pairings) = load_wiki_shares(&http, &token).await?;
    Ok(pairings)
}

#[tauri::command]
pub async fn drive_share_wikis(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    writes: State<'_, DriveWrites>,
    email: String,
    role: Option<String>,
    wikis: Value,
) -> Result<Value, String> {
    let _guard = writes.0.lock().await;
    login.hydrate_from_disk_if_empty(&app).await;
    let email = email.trim().to_lowercase();
    let sender = login.account_email().await?;
    if email == sender
        || email.len() > 254
        || !email.split_once('@').is_some_and(|(name, domain)| {
            !name.is_empty()
                && domain.contains('.')
                && !domain.contains('@')
                && !email.chars().any(char::is_whitespace)
        })
    {
        return Err("Masukkan alamat email akun Google penerima yang valid (bukan akun Anda sendiri).".into());
    }
    let drive_role = match role.as_deref().unwrap_or("writer") {
        "reader" => "reader",
        _ => "writer",
    };
    let wiki_arr = wikis
        .as_array()
        .filter(|arr| !arr.is_empty())
        .ok_or("Pilih minimal satu halaman Wiki untuk dibagikan.")?;
    let wiki_slugs: Vec<String> = wiki_arr
        .iter()
        .filter_map(|w| w["slug"].as_str().map(str::to_owned))
        .collect();
    if wiki_slugs.is_empty() {
        return Err("Pilih minimal satu halaman Wiki yang valid.".into());
    }

    let token = login.drive_token(&app).await?;
    let http = http_client()?;
    let (shares_file, mut pairings) = load_wiki_shares(&http, &token).await?;
    let previous = pairings.iter().find(|p| p.email == email).cloned();

    let updated_at = now_epoch_secs();
    let snapshot = json!({
        "format": WIKI_SHARE_FORMAT,
        "ownerEmail": sender,
        "updatedAt": updated_at,
        "wikis": wiki_arr,
    });
    let content = serde_json::to_vec(&snapshot)
        .map_err(|_| "Gagal mengenkode snapshot Wiki bersama.".to_owned())?;
    if content.len() > WORKSPACE_LIMIT {
        return Err("Ukuran Wiki bersama melebihi batas 24 MiB.".into());
    }

    let key = format!("{:x}", Sha256::digest(email.as_bytes()));
    let mut metadata = json!({
        "name": SHARED_WIKI_FILE_NAME,
        "mimeType": "application/json",
        "writersCanShare": false,
        "appProperties": { "flowmingoWikiShare": key }
    });
    let (method, endpoint) = match previous.as_ref() {
        Some(prev) => (Method::PATCH, format!("{UPLOAD}/{}", drive_file_id(&prev.file_id)?)),
        None => {
            metadata["parents"] = json!([root_folder(&http, &token).await?]);
            (Method::POST, UPLOAD.to_owned())
        }
    };
    let file_id = upload_json(&http, &token, method, &endpoint, &metadata, &content, None).await?;

    let existing_perms = recipient_permissions(&http, &token, &file_id, &email).await?;
    if existing_perms.is_empty() {
        let resp = http
            .post(format!("{FILES}/{file_id}/permissions"))
            .bearer_auth(&token)
            .query(&[("fields", "id"), ("sendNotificationEmail", "false")])
            .json(&json!({ "type": "user", "role": drive_role, "emailAddress": email }))
            .send()
            .await
            .map_err(|_| "Gagal memberikan akses berbagi Google Drive.".to_owned())?;
        let resp = if resp.status() == StatusCode::BAD_REQUEST {
            http.post(format!("{FILES}/{file_id}/permissions"))
                .bearer_auth(&token)
                .query(&[("fields", "id"), ("sendNotificationEmail", "true")])
                .json(&json!({ "type": "user", "role": drive_role, "emailAddress": email }))
                .send()
                .await
                .map_err(|_| "Gagal memberikan akses berbagi Google Drive.".to_owned())?
        } else {
            resp
        };
        let _: Value = read_json(resp, 32_000).await?;
    } else {
        for (perm_id, cur_role) in existing_perms {
            if cur_role == drive_role {
                continue;
            }
            let mut url = Url::parse(&format!("{FILES}/{file_id}/permissions"))
                .map_err(|e| e.to_string())?;
            url.path_segments_mut()
                .map_err(|_| "URL izin Drive tidak valid.".to_owned())?
                .push(&perm_id);
            let resp = http
                .patch(url)
                .bearer_auth(&token)
                .json(&json!({ "role": drive_role }))
                .send()
                .await
                .map_err(|_| "Gagal memperbarui peran izin berbagi Drive.".to_owned())?;
            let _: Value = read_json(resp, 32_000).await?;
        }
    }

    let pairing = WikiSharePairing {
        email: email.clone(),
        role: drive_role.to_owned(),
        wiki_slugs,
        file_id: file_id.clone(),
        updated_at,
    };
    pairings.retain(|p| p.email != email);
    pairings.push(pairing.clone());
    pairings.sort_by(|a, b| a.email.cmp(&b.email));
    save_wiki_shares(&http, &token, shares_file, &pairings).await?;

    Ok(json!({
        "pairing": pairing,
        "link": format!("https://drive.google.com/file/d/{file_id}/view"),
    }))
}

#[tauri::command]
pub async fn drive_revoke_wiki_share(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    writes: State<'_, DriveWrites>,
    email: String,
) -> Result<(), String> {
    let _guard = writes.0.lock().await;
    let email = email.trim().to_lowercase();
    let token = login.drive_token(&app).await?;
    let http = http_client()?;
    let (shares_file, mut pairings) = load_wiki_shares(&http, &token).await?;
    let pairing = pairings
        .iter()
        .find(|p| p.email == email)
        .ok_or("Akses berbagi Wiki untuk email ini tidak ditemukan.")?;
    let id = drive_file_id(&pairing.file_id)?;

    let check_resp = http
        .get(format!("{FILES}/{id}"))
        .bearer_auth(&token)
        .query(&[("fields", "id")])
        .send()
        .await
        .map_err(|_| "Gagal memeriksa file Wiki bersama.".to_owned())?;
    if check_resp.status() != StatusCode::NOT_FOUND {
        let _: DriveFileRef = read_json(check_resp, 32_000).await?;
        let base_url = Url::parse(&format!("{FILES}/{id}/permissions"))
            .map_err(|e| e.to_string())?;
        for (perm_id, _) in recipient_permissions(&http, &token, &id, &email).await? {
            let mut url = base_url.clone();
            url.path_segments_mut()
                .map_err(|_| "URL izin Drive tidak valid.".to_owned())?
                .push(&perm_id);
            let del = http
                .delete(url)
                .bearer_auth(&token)
                .send()
                .await
                .map_err(|_| "Gagal mencabut izin akses Drive.".to_owned())?;
            if del.status() != StatusCode::NOT_FOUND && !del.status().is_success() {
                return Err(format!(
                    "Gagal mencabut izin akses Drive (HTTP {}).",
                    del.status()
                ));
            }
        }
    }

    pairings.retain(|p| p.email != email);
    save_wiki_shares(&http, &token, shares_file, &pairings).await
}

#[tauri::command]
pub async fn drive_read_shared_wikis(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    link: String,
) -> Result<Value, String> {
    let token = login.drive_token(&app).await?;
    let id = parse_drive_file_link(&link)?;
    let http = http_client()?;
    let resp = http
        .get(format!("{FILES}/{id}"))
        .bearer_auth(&token)
        .query(&[("alt", "media")])
        .send()
        .await
        .map_err(|_| "Gagal membaca file Wiki bersama dari Google Drive.".to_owned())?;
    if resp.status() == StatusCode::FORBIDDEN || resp.status() == StatusCode::NOT_FOUND {
        return Err(
            "DRIVE_FILE_ACCESS: Google Drive belum mengizinkan Flowmingo membaca file bersama ini. Klik 'Izinkan Akses File Drive' lalu coba lagi."
                .into(),
        );
    }
    let bytes = read_body(resp, WORKSPACE_LIMIT).await?;
    let raw: Value = serde_json::from_slice(&bytes)
        .map_err(|_| "File Wiki bersama bukan JSON yang valid.".to_owned())?;
    let mut validated = validate_shared_wiki_snapshot(&raw)?;
    validated["fileId"] = json!(id);
    validated["link"] = json!(format!("https://drive.google.com/file/d/{id}/view"));
    Ok(validated)
}

#[tauri::command]
pub async fn drive_push_shared_wikis(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    link: String,
    wikis: Value,
) -> Result<Value, String> {
    let token = login.drive_token(&app).await?;
    let id = parse_drive_file_link(&link)?;
    let sender = login.account_email().await?;
    let wiki_arr = wikis
        .as_array()
        .filter(|arr| !arr.is_empty())
        .ok_or("Daftar Wiki yang akan dikirim kosong.")?;
    let http = http_client()?;

    let existing_resp = http
        .get(format!("{FILES}/{id}"))
        .bearer_auth(&token)
        .query(&[("alt", "media")])
        .send()
        .await
        .map_err(|_| "Gagal membaca file Wiki bersama sebelum memperbarui.".to_owned())?;
    if existing_resp.status() == StatusCode::FORBIDDEN || existing_resp.status() == StatusCode::NOT_FOUND {
        return Err(
            "DRIVE_FILE_ACCESS: Tidak memiliki izin menulis ke file Wiki bersama ini.".into(),
        );
    }
    let etag = existing_resp.headers().get(reqwest::header::ETAG).cloned();
    let existing_bytes = read_body(existing_resp, WORKSPACE_LIMIT).await?;
    let existing_json: Value = serde_json::from_slice(&existing_bytes)
        .map_err(|_| "File Wiki bersama bukan JSON yang valid.".to_owned())?;
    let owner_email = existing_json["ownerEmail"]
        .as_str()
        .unwrap_or(&sender)
        .to_owned();

    let updated_at = now_epoch_secs();
    let payload = json!({
        "format": WIKI_SHARE_FORMAT,
        "ownerEmail": owner_email,
        "lastEditedBy": sender,
        "updatedAt": updated_at,
        "wikis": wiki_arr,
    });
    let body = serde_json::to_vec(&payload)
        .map_err(|_| "Gagal mengenkode Wiki bersama.".to_owned())?;
    if body.len() > WORKSPACE_LIMIT {
        return Err("Ukuran Wiki bersama melebihi batas 24 MiB.".into());
    }

    let req = http
        .patch(format!("{UPLOAD}/{id}"))
        .bearer_auth(&token)
        .query(&[("uploadType", "media"), ("fields", "id")])
        .header("Content-Type", "application/json");
    let req = if let Some(etag) = etag {
        req.header(reqwest::header::IF_MATCH, etag)
    } else {
        req
    };
    let resp = req
        .body(body)
        .send()
        .await
        .map_err(|_| "Gagal menyimpan pembaruan Wiki bersama ke Drive.".to_owned())?;
    if resp.status() == StatusCode::PRECONDITION_FAILED {
        return Err("File Wiki bersama baru saja diubah orang lain. Muat ulang tautan sebelum mengirim perubahan.".into());
    }
    let _: DriveFileRef = read_json(resp, 32_000).await?;
    Ok(json!({ "fileId": id, "updatedAt": updated_at }))
}

#[tauri::command]
pub async fn drive_upload_comparison_image(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
    writes: State<'_, DriveWrites>,
    file_name: String,
    image_base64: String,
    existing_file_id: Option<String>,
) -> Result<Value, String> {
    let _guard = writes.0.lock().await;
    let clean_name = file_name
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') { c } else { '-' })
        .collect::<String>();
    let safe_name = if clean_name.is_empty() {
        "flowmingo-before-after.png".to_owned()
    } else if clean_name.to_lowercase().ends_with(".png") {
        clean_name
    } else {
        format!("{clean_name}.png")
    };
    let raw_b64 = image_base64
        .trim()
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(image_base64.trim());
    let content = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|_| "Data gambar PNG tidak valid.".to_owned())?;
    if content.is_empty() || content.len() > WORKSPACE_LIMIT {
        return Err("Ukuran gambar perbandingan melebihi batas 24 MiB.".into());
    }

    let mut token = login.drive_token(&app).await?;
    let http = http_client()?;
    let folder_id = match root_folder(&http, &token).await {
        Ok(id) => id,
        Err(err) if err.contains("HTTP 401:") => {
            token = login.drive_force_refresh_token(&app).await?;
            root_folder(&http, &token).await?
        }
        Err(err) => return Err(err),
    };

    let metadata = json!({
        "name": safe_name,
        "mimeType": "image/png",
        "parents": [folder_id],
        "appProperties": { "flowmingo": "comparison-v1" }
    });
    let (method, endpoint) = match existing_file_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|id| drive_file_id(id).ok())
    {
        Some(prev) => (Method::PATCH, format!("{UPLOAD}/{prev}")),
        None => (Method::POST, UPLOAD.to_owned()),
    };

    let mut entropy = [0u8; 16];
    getrandom::fill(&mut entropy).map_err(|_| "Gagal menyiapkan unggahan gambar.".to_owned())?;
    let boundary = format!("flowmingo_img_{:x}", u128::from_be_bytes(entropy));
    let mut body = format!(
        "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: image/png\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(&content);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let response = http
        .request(method, &endpoint)
        .bearer_auth(&token)
        .query(&[("uploadType", "multipart"), ("fields", "id")])
        .header(
            "Content-Type",
            format!("multipart/related; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|_| "Gagal mengunggah gambar perbandingan ke Google Drive.".to_owned())?;
    let file_id = drive_file_id(&read_json::<DriveFileRef>(response, 32_000).await?.id)?;

    // Ensure shareable read link permission (best-effort; owner still gets link if blocked by org policy)
    let _ = http
        .post(format!("{FILES}/{file_id}/permissions"))
        .bearer_auth(&token)
        .query(&[("fields", "id")])
        .json(&json!({ "type": "anyone", "role": "reader" }))
        .send()
        .await;

    Ok(json!({
        "fileId": file_id,
        "link": format!("https://drive.google.com/file/d/{file_id}/view"),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn google_callback_ignores_invalid_state_and_returns_expected_code() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let address = listener.local_addr().unwrap();
        let handle = tokio::spawn(callback(listener, "expected"));

        for (state, status) in [("wrong", "400"), ("expected", "200")] {
            let mut socket = TcpStream::connect(address).await.unwrap();
            socket
                .write_all(
                    format!(
                        "GET /oauth/google?state={state}&code=example-code HTTP/1.1\r\nHost: localhost\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .await
                .unwrap();
            let mut reply = String::new();
            socket.read_to_string(&mut reply).await.unwrap();
            assert!(reply.starts_with(&format!("HTTP/1.1 {status}")));
        }

        let code = handle.await.unwrap().unwrap();
        assert_eq!(code, "example-code");
    }

    #[test]
    fn validate_workspace_envelope_accepts_v1_and_rejects_invalid() {
        let valid = json!({
            "format": "flowmingo-workspace-v1",
            "workspace": {
                "projectName": "Demo",
                "features": [],
                "wikis": []
            }
        });
        assert!(validate_workspace_envelope(&valid).is_ok());

        let bad_format = json!({
            "format": "other-v1",
            "workspace": { "features": [], "wikis": [] }
        });
        assert!(validate_workspace_envelope(&bad_format).is_err());

        let missing_arrays = json!({
            "format": "flowmingo-workspace-v1",
            "workspace": { "projectName": "Demo" }
        });
        assert!(validate_workspace_envelope(&missing_arrays).is_err());
    }

    #[test]
    fn mask_client_id_formats_preview_safely() {
        assert_eq!(
            mask_client_id("1234567890-abcdefg.apps.googleusercontent.com"),
            "12345678...tent.com"
        );
        assert_eq!(mask_client_id("short"), "short");
    }

    #[test]
    fn parse_drive_file_link_extracts_id_from_urls_and_raw_ids() {
        assert_eq!(
            parse_drive_file_link("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing").unwrap(),
            "1AbCdEfGhIjKlMnOpQrStUvWxYz"
        );
        assert_eq!(
            parse_drive_file_link("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz").unwrap(),
            "1AbCdEfGhIjKlMnOpQrStUvWxYz"
        );
        assert_eq!(
            parse_drive_file_link("1AbCdEfGhIjKlMnOpQrStUvWxYz").unwrap(),
            "1AbCdEfGhIjKlMnOpQrStUvWxYz"
        );
        assert!(parse_drive_file_link("http://drive.google.com/file/d/12345678/view").is_err());
        assert!(parse_drive_file_link("https://example.com/file/12345678").is_err());
    }

    #[test]
    fn validate_shared_wiki_snapshot_accepts_v1_and_rejects_invalid() {
        let ok = json!({
            "format": "flowmingo-wiki-share-v1",
            "ownerEmail": "owner@example.com",
            "updatedAt": "ts-100",
            "wikis": [
                { "slug": "welcome", "title": "Welcome", "content": "Halo [[link]]", "tags": ["intro"] }
            ]
        });
        let parsed = validate_shared_wiki_snapshot(&ok).expect("valid snapshot");
        assert_eq!(parsed["wikis"].as_array().unwrap().len(), 1);

        let bad = json!({ "format": "wrong", "wikis": [] });
        assert!(validate_shared_wiki_snapshot(&bad).is_err());
    }

    #[test]
    fn drive_session_preserves_prior_refresh_token_and_checks_margin() {
        let tok = json!({ "access_token": "abc", "expires_in": 3600 });
        let s = DriveSession::from_token(&tok, "abc", Some("ref-123".to_owned()), false);
        assert_eq!(s.refresh_token.as_deref(), Some("ref-123"));
        assert!(s.is_usable());

        let short = json!({ "access_token": "abc", "expires_in": 60 });
        let s_short = DriveSession::from_token(&short, "abc", Some("ref-123".to_owned()), true);
        assert!(!s_short.is_usable());
        assert!(s_short.shared_access);
    }
}

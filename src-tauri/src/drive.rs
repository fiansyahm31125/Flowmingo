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
    time::{Duration, Instant},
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
const WORKSPACE_LIMIT: usize = 24 * 1024 * 1024;
const WORKSPACE_FORMAT: &str = "flowmingo-workspace-v1";
const WORKSPACE_FILE_NAME: &str = "Flowmingo Workspace.json";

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

#[derive(Default)]
pub struct GoogleLogin {
    signing_in: Mutex<()>,
    drive: Mutex<Option<DriveSession>>,
    profile: Mutex<Option<GoogleProfile>>,
}

struct DriveSession {
    token: String,
    refresh_token: Option<String>,
    expires: Instant,
}

impl DriveSession {
    fn from_token(token: &Value, access: &str, prior_refresh: Option<String>) -> Self {
        let refresh_token = token["refresh_token"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .or(prior_refresh);
        Self {
            token: access.to_owned(),
            refresh_token,
            expires: Instant::now()
                + Duration::from_secs(
                    token["expires_in"]
                        .as_u64()
                        .unwrap_or(3600)
                        .clamp(1, 3600)
                        .saturating_sub(15),
                ),
        }
    }
}

#[derive(Default)]
pub struct CloudWorkspace(Mutex<Option<WorkspaceSession>>);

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
                "consent"
            } else {
                "select_account"
            },
        ),
    ]);
    open::that_detached(url.as_str())
        .map_err(|_| "Gagal membuka browser untuk login Google.".to_owned())?;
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
    pub(crate) async fn drive_token(&self, app: &AppHandle) -> Result<String, String> {
        let refresh = {
            let guard = self.drive.lock().await;
            let Some(session) = guard.as_ref() else {
                return Err("Hubungkan akun Google Drive terlebih dahulu.".into());
            };
            if session.expires > Instant::now() {
                return Ok(session.token.clone());
            }
            session.refresh_token.clone()
        };

        let Some(refresh_token) = refresh else {
            return Err("Sesi Google Drive kedaluwarsa. Klik Hubungkan Ulang Google Drive.".into());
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
            .map_err(|_| "Gagal menyegarkan sesi Google Drive.".to_owned())?;
        let token_val: Value = read_json(response, 32_000).await?;
        let access = token_val["access_token"]
            .as_str()
            .ok_or("Google tidak mengembalikan token akses baru.")?
            .to_owned();
        let next_session = DriveSession::from_token(&token_val, &access, Some(refresh_token));
        *self.drive.lock().await = Some(next_session);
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
) -> Result<GoogleProfile, String> {
    let _lock = login
        .signing_in
        .try_lock()
        .map_err(|_| "Proses login Google sedang berjalan.".to_owned())?;
    let needs_drive = drive.unwrap_or(true);
    let scope = if needs_drive {
        format!("openid email profile {DRIVE_SCOPE}")
    } else {
        "openid email profile".to_owned()
    };
    let force_consent = login.profile.lock().await.is_some();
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
            .any(|s| s == DRIVE_SCOPE)
    {
        return Err(
            "Izin Google Drive ditolak. Masuk lagi dan centang izin akses file aplikasi Drive."
                .into(),
        );
    }
    let prior_refresh = login
        .drive
        .lock()
        .await
        .as_ref()
        .and_then(|s| s.refresh_token.clone());
    *login.profile.lock().await = Some(profile.clone());
    *login.drive.lock().await =
        needs_drive.then(|| DriveSession::from_token(&token, access, prior_refresh));
    Ok(profile)
}

#[tauri::command]
pub async fn google_profile(login: State<'_, GoogleLogin>) -> Result<Option<GoogleProfile>, String> {
    Ok(login.profile.lock().await.clone())
}

#[tauri::command]
pub async fn google_drive_connected(
    app: AppHandle,
    login: State<'_, GoogleLogin>,
) -> Result<bool, String> {
    Ok(login.drive_token(&app).await.is_ok())
}

#[tauri::command]
pub async fn google_logout(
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
    Ok(())
}

#[tauri::command]
pub async fn drive_load_workspace(
    app: AppHandle,
    cloud: State<'_, CloudWorkspace>,
    login: State<'_, GoogleLogin>,
) -> Result<Value, String> {
    let mut current = cloud.0.lock().await;
    let account_sub = login.account_sub().await?;
    let token = login.drive_token(&app).await?;
    let http = http_client()?;
    let file = private_file(&http, &token, "workspace-v1").await?;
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
    let sub = login.account_sub().await?;
    let active = current
        .as_mut()
        .filter(|active| active.account_sub == sub && active.nonce == session)
        .ok_or("Jendela ini tidak terhubung dengan sesi workspace Google Drive aktif.")?;
    let token = login.drive_token(&app).await?;
    let http = http_client()?;
    let file = private_file(&http, &token, "workspace-v1").await?;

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
}

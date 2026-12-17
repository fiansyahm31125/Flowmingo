import type {
  FlowmingoWorkspaceState,
  GoogleAccountProfile,
} from '../types/flowmingo';
import { createInitialState } from './flowmingo';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const OAUTH_SCOPES = `${DRIVE_SCOPE} openid email profile`;
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const clientId = import.meta.env.VITE_FLOWMINGO_GOOGLE_WEB_CLIENT_ID?.trim();
const owned = "trashed = false and 'me' in owners";
const MAX_WORKSPACE_BYTES = 24 * 1024 * 1024;
const WORKSPACE_FORMAT = 'flowmingo-workspace-v1';

type TokenResponse = { access_token?: string; scope?: string; error?: string };
type TokenClient = { requestAccessToken(options: { prompt: string }): void };
type OAuth = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback(response: TokenResponse): void;
    error_callback(): void;
  }): TokenClient;
};

interface WebSession {
  token: string;
  id?: string;
  nonce: string;
  baseline: string;
  profile: GoogleAccountProfile | null;
}

let oauth: OAuth | undefined;
let session: WebSession | undefined;

export const webSignInConfigured = Boolean(clientId);

export function isWebDriveConnected(): boolean {
  return Boolean(session?.token);
}

export function getWebProfile(): GoogleAccountProfile | null {
  return session?.profile ?? null;
}

export function prepareWebSignIn(): Promise<void> {
  if (!clientId || oauth) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      oauth = (
        window as Window & { google?: { accounts?: { oauth2?: OAuth } } }
      ).google?.accounts?.oauth2;
      if (oauth) resolve();
      else reject(new Error('Google Sign-In gagal diinisialisasi di browser.'));
    };
    script.onerror = () =>
      reject(new Error('Gagal memuat skrip Google Sign-In.'));
    document.head.append(script);
  });
}

function authorize(prompt = 'select_account'): Promise<string> {
  if (!oauth || !clientId) {
    return Promise.reject(
      new Error(
        'Google Web OAuth belum dikonfigurasi (VITE_FLOWMINGO_GOOGLE_WEB_CLIENT_ID).',
      ),
    );
  }
  const identity = oauth;
  return new Promise((resolve, reject) => {
    identity
      .initTokenClient({
        client_id: clientId,
        scope: OAUTH_SCOPES,
        include_granted_scopes: true,
        callback: (response) => {
          const granted = response.scope?.split(' ') ?? [];
          if (response.access_token && granted.includes(DRIVE_SCOPE)) {
            resolve(response.access_token);
          } else {
            reject(
              new Error(
                response.error ?? 'Izin akses Google Drive tidak diberikan.',
              ),
            );
          }
        },
        error_callback: () =>
          reject(new Error('Jendela login Google ditutup atau diblokir.')),
      })
      .requestAccessToken({ prompt });
  });
}

async function driveFetch(
  token: string,
  url: string,
  options?: RequestInit,
  allowSilentRefresh = true,
): Promise<Response> {
  const headers = new Headers(options?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, {
    ...options,
    headers,
    redirect: 'error',
  });
  if (response.status === 401) {
    if (allowSilentRefresh && session && oauth && clientId) {
      try {
        const freshToken = await authorize('');
        session.token = freshToken;
        return await driveFetch(freshToken, url, options, false);
      } catch {
        // Fall through to normal expiry message
      }
    }
    throw new Error('Sesi Google Drive kedaluwarsa. Silakan masuk ulang.');
  }
  if (response.status === 412) {
    throw new Error(
      'Workspace di Google Drive berubah dari perangkat atau jendela lain. Muat ulang sebelum menyimpan.',
    );
  }
  if (!response.ok) {
    let detail = '';
    try {
      const errJson = (await response.json()) as {
        error?: { message?: string };
      };
      if (errJson?.error?.message) detail = `: ${errJson.error.message}`;
    } catch {
      // ignore body parse failure
    }
    throw new Error(`Google Drive mengembalikan HTTP ${response.status}${detail}`);
  }
  return response;
}

async function fetchUserProfile(
  token: string,
): Promise<GoogleAccountProfile | null> {
  try {
    const response = await fetch(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      sub?: string;
      name?: string;
      email?: string;
      picture?: string;
    };
    if (!data.email) return null;
    return {
      sub: data.sub ?? data.email,
      name: data.name ?? null,
      email: data.email.toLowerCase(),
      picture: data.picture ?? null,
    };
  } catch {
    return null;
  }
}

async function rootFolderId(
  token: string,
  createIfMissing = false,
): Promise<string | null> {
  const folders = new URLSearchParams({
    q: `${owned} and 'root' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='flowmingo' and value='root-v1' }`,
    fields: 'nextPageToken,files(id,shared)',
    pageSize: '2',
  });
  const roots = await (
    await driveFetch(token, `${FILES}?${folders.toString()}`)
  ).json();
  if (roots.nextPageToken || roots.files.length > 1) {
    throw new Error('Ditemukan lebih dari satu folder Flowmingo di Drive.');
  }
  const folder = roots.files[0];
  if (folder) {
    if (folder.shared !== false || !/^[\w-]+$/.test(folder.id)) {
      throw new Error('Folder Flowmingo di Google Drive harus bersifat privat.');
    }
    return folder.id as string;
  }
  if (!createIfMissing) return null;
  const created = await (
    await driveFetch(token, `${FILES}?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Flowmingo',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['root'],
        appProperties: { flowmingo: 'root-v1' },
      }),
    })
  ).json();
  return created.id as string;
}

async function findPrivateFileId(
  token: string,
  tag: string,
): Promise<string | null> {
  const folder = await rootFolderId(token, false);
  const parents = folder
    ? `('${folder}' in parents or 'root' in parents)`
    : "'root' in parents";
  const q = `${owned} and ${parents} and appProperties has { key='flowmingoPrivate' and value='${tag}' }`;
  const query = new URLSearchParams({
    q,
    fields: 'nextPageToken,files(id,shared,ownedByMe)',
    pageSize: '2',
  });
  const data = await (
    await driveFetch(token, `${FILES}?${query.toString()}`)
  ).json();
  if (data.nextPageToken || data.files.length > 1) {
    throw new Error(
      'Ditemukan lebih dari satu file workspace Flowmingo di Google Drive. Hapus duplikatnya terlebih dahulu.',
    );
  }
  const file = data.files[0];
  if (!file) return null;
  if (!file.ownedByMe || file.shared !== false) {
    throw new Error(
      'File workspace Flowmingo di Drive dalam status dibagikan (shared).',
    );
  }
  return file.id as string;
}

async function uploadMultipartJson(
  token: string,
  method: 'POST' | 'PATCH',
  endpoint: string,
  metadata: Record<string, unknown>,
  contentText: string,
  etag?: string | null,
) {
  const boundary = `flowmingo_${crypto.randomUUID().replace(/-/g, '')}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${contentText}\r\n--${boundary}--\r\n`;
  const headers: Record<string, string> = {
    'Content-Type': `multipart/related; boundary=${boundary}`,
  };
  if (etag) headers['If-Match'] = etag;
  const response = await driveFetch(
    token,
    `${endpoint}?uploadType=multipart&fields=id`,
    { method, headers, body },
  );
  const parsed = (await response.json()) as { id: string };
  return parsed.id;
}

export async function connectWebWorkspace(): Promise<{
  workspace: FlowmingoWorkspaceState | null;
  session: string;
  profile: GoogleAccountProfile | null;
}> {
  await prepareWebSignIn();
  const token = await authorize();
  const profile = await fetchUserProfile(token);
  const id = await findPrivateFileId(token, 'workspace-v1');
  const nonce = crypto.randomUUID();
  if (!id) {
    session = { token, nonce, baseline: '', profile };
    return { workspace: null, session: nonce, profile };
  }
  const baseline = await (
    await driveFetch(token, `${FILES}/${encodeURIComponent(id)}?alt=media`)
  ).text();
  const parsed = JSON.parse(baseline) as {
    format?: string;
    workspace?: FlowmingoWorkspaceState;
  };
  if (
    parsed.format !== WORKSPACE_FORMAT ||
    !parsed.workspace ||
    !Array.isArray(parsed.workspace.features) ||
    !Array.isArray(parsed.workspace.wikis)
  ) {
    throw new Error('Format file workspace Flowmingo di Drive tidak didukung.');
  }
  session = { token, id, nonce, baseline, profile };
  return { workspace: parsed.workspace, session: nonce, profile };
}

export async function reconnectWebDrive(): Promise<GoogleAccountProfile | null> {
  await prepareWebSignIn();
  const token = await authorize();
  const profile = await fetchUserProfile(token);
  if (session) {
    session.token = token;
    session.profile = profile;
  } else {
    session = {
      token,
      nonce: crypto.randomUUID(),
      baseline: '',
      profile,
    };
  }
  return profile;
}

export function disconnectWebWorkspace() {
  session = undefined;
}

export async function saveWebWorkspace(
  workspace: FlowmingoWorkspaceState,
  nonce: string | undefined,
  force = false,
): Promise<void> {
  const current = session;
  if (!current || (nonce && current.nonce !== nonce)) {
    throw new Error('Masuk ke Google Drive terlebih dahulu sebelum menyimpan.');
  }
  const { token } = current;
  let id = current.id ?? (await findPrivateFileId(token, 'workspace-v1'));
  const body = JSON.stringify({ format: WORKSPACE_FORMAT, workspace });
  if (new Blob([body]).size > MAX_WORKSPACE_BYTES) {
    throw new Error('Ukuran workspace melebihi batas 24 MiB Google Drive.');
  }
  if (!id) {
    const folder = await rootFolderId(token, true);
    id = await uploadMultipartJson(
      token,
      'POST',
      UPLOAD,
      {
        name: 'Flowmingo Workspace.json',
        mimeType: 'application/json',
        parents: folder ? [folder] : ['root'],
        appProperties: { flowmingoPrivate: 'workspace-v1' },
      },
      body,
    );
    current.id = id;
    current.baseline = body;
    return;
  }
  const file = encodeURIComponent(id);
  const remote = await driveFetch(token, `${FILES}/${file}?alt=media`);
  const remoteText = await remote.text();
  if (!force && current.baseline && remoteText !== current.baseline) {
    throw new Error(
      'Workspace di Google Drive berubah di jendela atau perangkat lain. Muat ulang sebelum menyimpan.',
    );
  }
  if (remoteText === body) {
    current.id = id;
    current.baseline = body;
    return;
  }
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const etag = remote.headers.get('ETag');
  if (!force && etag) headers.set('If-Match', etag);
  await driveFetch(token, `${UPLOAD}/${file}?uploadType=media`, {
    method: 'PATCH',
    headers,
    body,
  });
  current.id = id;
  current.baseline = body;
}

export function createDefaultWebWorkspace(): FlowmingoWorkspaceState {
  return createInitialState();
}

import { invoke } from '@tauri-apps/api/core';
import type {
  FlowmingoWorkspaceState,
  GoogleAccountProfile,
  GoogleOAuthStatus,
  SharedWikiSnapshot,
  WikiPage,
  WikiSharePairing,
} from '../types/flowmingo';
import {
  detectWebMirrorHealth,
  isDesktopRuntime,
  loadPersistedState,
  normalizeLoadedWorkspaceState,
  savePersistedState,
} from './desktop';
import { createInitialState } from './flowmingo';
import {
  connectWebWorkspace,
  disconnectWebWorkspace,
  getWebProfile,
  isWebDriveConnected,
  reconnectWebDrive,
  saveWebWorkspace,
  webSignInConfigured,
} from './webDrive';

export interface DriveSignInResult {
  workspace: FlowmingoWorkspaceState;
  session: string;
  profile: GoogleAccountProfile | null;
}

export interface RestoredAuthSession {
  mode: 'drive' | 'local';
  workspace: FlowmingoWorkspaceState;
  driveSession?: string;
  profile: GoogleAccountProfile | null;
  driveConnected: boolean;
  driveError?: string;
}

interface DesktopRestorePayload {
  mode: 'drive' | 'local' | 'none';
  profile: GoogleAccountProfile | null;
  hasRefreshToken: boolean;
  tokenRevoked: boolean;
  error?: string | null;
}

const AUTH_MODE_STORAGE_KEY = 'flowmingo.auth.mode';

export async function markLocalAuthMode(): Promise<void> {
  if (isDesktopRuntime()) {
    try {
      await invoke<void>('google_set_local_mode');
    } catch {
      // Ignore storage failures in test/mock environments
    }
    return;
  }
  try {
    window.localStorage.setItem(AUTH_MODE_STORAGE_KEY, 'local');
  } catch {
    // Ignore storage quota errors
  }
}

export async function restoreSavedSession(): Promise<RestoredAuthSession | null> {
  if (!isDesktopRuntime()) {
    const isWebMirror = await detectWebMirrorHealth();
    let savedMode: string | null = null;
    try {
      savedMode = window.localStorage.getItem(AUTH_MODE_STORAGE_KEY);
    } catch {
      savedMode = null;
    }
    // Local mode is removed for users; only the Web Mode mirror (which shares the
    // desktop workspace) and dev builds open without Google Drive sign-in.
    if (!isWebMirror && !(import.meta.env.DEV && savedMode === 'local')) {
      return null;
    }
    const loaded = await loadPersistedState();
    return {
      mode: 'local',
      workspace: loaded ?? createInitialState(),
      profile: null,
      driveConnected: false,
    };
  }

  let restored: DesktopRestorePayload;
  try {
    restored = await invoke<DesktopRestorePayload>('google_restore_session');
  } catch {
    return null;
  }
  if (!restored || restored.mode === 'none') {
    return null;
  }

  // Former local-mode users go back to the sign-in screen; their local
  // workspace is migrated to Drive on sign-in (resolveInitialDriveWorkspace).
  if (restored.mode === 'local') {
    return null;
  }
  const local = await loadPersistedState();

  // mode === 'drive'
  if (restored.tokenRevoked) {
    return {
      mode: 'drive',
      workspace: local ?? createInitialState(),
      profile: restored.profile,
      driveConnected: false,
      driveError:
        restored.error ||
        'Sesi Google Drive dicabut atau kedaluwarsa permanen. Klik Hubungkan Ulang Google Drive.',
    };
  }

  try {
    const loaded = await invoke<{
      workspace: FlowmingoWorkspaceState | null;
      session: string;
    }>('drive_load_workspace');
    const resolved = resolveInitialDriveWorkspace(loaded.workspace, local);
    if (resolved.needsInitialUpload) {
      await invoke<void>('drive_save_workspace', {
        workspace: resolved.workspace,
        session: loaded.session,
        force: true,
      });
    }
    await savePersistedState(resolved.workspace);
    return {
      mode: 'drive',
      workspace: resolved.workspace,
      driveSession: loaded.session,
      profile: restored.profile,
      driveConnected: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const revoked = msg.includes('TOKEN_REVOKED:');
    return {
      mode: 'drive',
      workspace: local ?? createInitialState(),
      profile: restored.profile,
      driveConnected: !revoked && restored.hasRefreshToken,
      driveError: msg,
    };
  }
}

export function resolveInitialDriveWorkspace(
  remoteWorkspace: unknown,
  localWorkspace: FlowmingoWorkspaceState | null,
): { workspace: FlowmingoWorkspaceState; needsInitialUpload: boolean } {
  if (
    remoteWorkspace &&
    typeof remoteWorkspace === 'object' &&
    Array.isArray((remoteWorkspace as { features?: unknown }).features)
  ) {
    return {
      workspace: normalizeLoadedWorkspaceState(remoteWorkspace),
      needsInitialUpload: false,
    };
  }

  const migrated = localWorkspace
    ? normalizeLoadedWorkspaceState(localWorkspace)
    : createInitialState();
  return {
    workspace: migrated,
    needsInitialUpload: true,
  };
}

export function isDriveConflictError(err: unknown): boolean {
  const msg = String(err ?? '').toLowerCase();
  return (
    msg.includes('changed in another window') ||
    msg.includes('berubah di jendela') ||
    msg.includes('berubah dari perangkat') ||
    msg.includes('precondition_failed') ||
    msg.includes('412')
  );
}

export async function getGoogleOAuthStatus(): Promise<GoogleOAuthStatus> {
  if (isDesktopRuntime()) {
    try {
      return await invoke<GoogleOAuthStatus>('google_oauth_status');
    } catch {
      return { configured: false, source: 'none', clientIdPreview: null };
    }
  }
  return {
    configured: webSignInConfigured,
    source: webSignInConfigured ? 'env' : 'none',
    clientIdPreview: null,
  };
}

export async function saveGoogleOAuthConfig(
  clientId: string,
  clientSecret?: string,
): Promise<GoogleOAuthStatus> {
  return invoke<GoogleOAuthStatus>('google_save_oauth_config', {
    clientId,
    clientSecret: clientSecret?.trim() || null,
  });
}

export async function getGoogleProfile(): Promise<GoogleAccountProfile | null> {
  if (isDesktopRuntime()) {
    try {
      return await invoke<GoogleAccountProfile | null>('google_profile');
    } catch {
      return null;
    }
  }
  return getWebProfile();
}

export async function isGoogleDriveConnected(): Promise<boolean> {
  if (isDesktopRuntime()) {
    try {
      return await invoke<boolean>('google_drive_connected');
    } catch {
      return false;
    }
  }
  return isWebDriveConnected();
}

export async function signInWithGoogleDrive(): Promise<DriveSignInResult> {
  if (!isDesktopRuntime()) {
    const local = await loadPersistedState();
    const res = await connectWebWorkspace();
    const resolved = resolveInitialDriveWorkspace(res.workspace, local);
    if (resolved.needsInitialUpload) {
      await saveWebWorkspace(resolved.workspace, res.session);
    }
    await savePersistedState(resolved.workspace);
    return {
      workspace: resolved.workspace,
      session: res.session,
      profile: res.profile,
    };
  }

  const profile = await invoke<GoogleAccountProfile>('google_login', {
    drive: true,
  });
  const loaded = await invoke<{
    workspace: FlowmingoWorkspaceState | null;
    session: string;
  }>('drive_load_workspace');
  const local = await loadPersistedState();
  const resolved = resolveInitialDriveWorkspace(loaded.workspace, local);

  if (resolved.needsInitialUpload) {
    await invoke<void>('drive_save_workspace', {
      workspace: resolved.workspace,
      session: loaded.session,
      force: true,
    });
  }
  await savePersistedState(resolved.workspace);

  return {
    workspace: resolved.workspace,
    session: loaded.session,
    profile,
  };
}

export async function reloadFromGoogleDrive(): Promise<{
  workspace: FlowmingoWorkspaceState;
  session: string;
}> {
  if (!isDesktopRuntime()) {
    const res = await connectWebWorkspace();
    const resolved = resolveInitialDriveWorkspace(res.workspace, null);
    await savePersistedState(resolved.workspace);
    return { workspace: resolved.workspace, session: res.session };
  }

  const loaded = await invoke<{
    workspace: FlowmingoWorkspaceState | null;
    session: string;
  }>('drive_load_workspace');
  const resolved = resolveInitialDriveWorkspace(loaded.workspace, null);
  await savePersistedState(resolved.workspace);
  return { workspace: resolved.workspace, session: loaded.session };
}

export async function saveDriveWorkspace(
  workspace: FlowmingoWorkspaceState,
  session: string,
  force = false,
): Promise<void> {
  if (!isDesktopRuntime()) {
    return saveWebWorkspace(workspace, session, force);
  }
  return invoke<void>('drive_save_workspace', {
    workspace,
    session,
    force,
  });
}

export async function reconnectGoogleDrive(): Promise<GoogleAccountProfile | null> {
  if (!isDesktopRuntime()) {
    return reconnectWebDrive();
  }
  return invoke<GoogleAccountProfile>('google_login', { drive: true });
}

export async function signOutGoogleDrive(): Promise<void> {
  if (!isDesktopRuntime()) {
    disconnectWebWorkspace();
    try {
      window.localStorage.removeItem(AUTH_MODE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    return;
  }
  await invoke<void>('google_logout');
}

export function parseDriveLinkId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.origin !== 'https://drive.google.com') {
      return null;
    }
    const segs = url.pathname.split('/').filter(Boolean);
    const id =
      segs.length >= 3 && segs[0] === 'file' && segs[1] === 'd'
        ? segs[2]
        : url.pathname === '/open'
          ? (url.searchParams.get('id') ?? '')
          : '';
    return /^[\w-]{8,160}$/.test(id) ? id : null;
  } catch {
    return /^[\w-]{8,160}$/.test(trimmed) ? trimmed : null;
  }
}

export async function authorizeSharedDriveAccess(): Promise<GoogleAccountProfile | null> {
  if (!isDesktopRuntime()) {
    return reconnectWebDrive();
  }
  return invoke<GoogleAccountProfile>('google_login', {
    drive: true,
    sharedAccess: true,
  });
}

export async function listWikiShares(): Promise<WikiSharePairing[]> {
  if (!isDesktopRuntime()) return [];
  return invoke<WikiSharePairing[]>('drive_list_wiki_shares');
}

export async function shareWikisToDrive(input: {
  email: string;
  role: 'writer' | 'reader';
  wikis: WikiPage[];
}): Promise<{ pairing: WikiSharePairing; link: string }> {
  return invoke<{ pairing: WikiSharePairing; link: string }>(
    'drive_share_wikis',
    input,
  );
}

export async function revokeWikiShare(email: string): Promise<void> {
  await invoke<void>('drive_revoke_wiki_share', { email });
}

export async function readSharedWikisFromDrive(
  link: string,
): Promise<SharedWikiSnapshot> {
  return invoke<SharedWikiSnapshot>('drive_read_shared_wikis', { link });
}

export async function pushSharedWikisToDrive(
  link: string,
  wikis: WikiPage[],
): Promise<{ fileId: string; updatedAt: string }> {
  return invoke<{ fileId: string; updatedAt: string }>(
    'drive_push_shared_wikis',
    { link, wikis },
  );
}

export async function uploadComparisonImageToDrive(input: {
  fileName: string;
  imageBase64: string;
  existingFileId?: string | null;
}): Promise<{ fileId: string; link: string }> {
  return invoke<{ fileId: string; link: string }>(
    'drive_upload_comparison_image',
    {
      fileName: input.fileName,
      imageBase64: input.imageBase64,
      existingFileId: input.existingFileId ?? null,
    },
  );
}

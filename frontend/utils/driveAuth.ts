import { invoke } from '@tauri-apps/api/core';
import type {
  FlowmingoWorkspaceState,
  GoogleAccountProfile,
  GoogleOAuthStatus,
} from '../types/flowmingo';
import {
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
    return;
  }
  await invoke<void>('google_logout');
}

import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { SAMPLE_DEMO_FILE_CONTENTS, SAMPLE_DEMO_PROJECT } from '../data/agents';
import type {
  FlowmingoPersistedState,
  PrivacyMode,
  ProjectScanResult,
} from '../types/flowmingo';

const LOCAL_STORAGE_KEY = 'flowmingo.desktop.state.v1';

export function isDesktopRuntime(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

export async function loadPersistedState(): Promise<FlowmingoPersistedState | null> {
  if (isDesktopRuntime()) {
    try {
      const result = await invoke<FlowmingoPersistedState | null>('load_state');
      if (result) return result;
    } catch {
      // Fall back to localStorage if IPC unavailable
    }
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as FlowmingoPersistedState;
  } catch {
    return null;
  }
}

export async function savePersistedState(state: FlowmingoPersistedState): Promise<void> {
  if (isDesktopRuntime()) {
    try {
      await invoke('save_state', { state });
    } catch {
      // Keep localStorage mirror updated below
    }
  }
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function backupBeforeUpdate(state: FlowmingoPersistedState): Promise<void> {
  if (isDesktopRuntime()) {
    try {
      await invoke('backup_before_update', { state });
    } catch {
      // Best-effort pre-update backup
    }
  }
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function pickProjectFolder(): Promise<string | null> {
  if (!isDesktopRuntime()) {
    return SAMPLE_DEMO_PROJECT.rootPath;
  }
  const picked = await open({
    directory: true,
    multiple: false,
    title: 'Pilih Folder Proyek untuk Disinkronkan ke Flowmingo',
  });
  if (typeof picked === 'string' && picked.trim().length > 0) {
    return picked;
  }
  return null;
}

export async function scanProjectFolder(
  rootPath: string,
  mode: PrivacyMode,
): Promise<ProjectScanResult> {
  if (isDesktopRuntime() && rootPath !== SAMPLE_DEMO_PROJECT.rootPath) {
    return invoke<ProjectScanResult>('scan_project_directory', {
      rootPath,
      mode,
    });
  }

  return {
    ...SAMPLE_DEMO_PROJECT,
    rootPath: rootPath.trim() || SAMPLE_DEMO_PROJECT.rootPath,
    projectName:
      rootPath.trim().split(/[/\\]/).filter(Boolean).pop() ?? SAMPLE_DEMO_PROJECT.projectName,
    mode,
  };
}

export async function readProjectFileSnippet(
  rootPath: string,
  relativePath: string,
): Promise<string> {
  if (isDesktopRuntime() && rootPath !== SAMPLE_DEMO_PROJECT.rootPath) {
    return invoke<string>('read_project_file', {
      rootPath,
      relativePath,
    });
  }
  return (
    SAMPLE_DEMO_FILE_CONTENTS[relativePath] ??
    `// Pratinjau metadata untuk ${relativePath}\n// Pilih folder lokal melalui aplikasi desktop Tauri untuk membaca isi file asli.`
  );
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

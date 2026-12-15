import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { createStarterWorkspaceState } from '../data/starterWorkspace';
import type {
  FlowmingoWorkspaceState,
  McpServerStatus,
  PrivacyMode,
  ProjectScanResult,
  WikiPage,
} from '../types/flowmingo';

const LOCAL_STORAGE_KEY = 'flowmingo.workspace.state.v2';

export function isDesktopRuntime(): boolean {
  try {
    if (isTauri()) return true;
  } catch {
    // Ignore errors from @tauri-apps/api/core check
  }
  try {
    return (
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
    );
  } catch {
    return false;
  }
}

export function normalizeLoadedWorkspaceState(raw: unknown): FlowmingoWorkspaceState {
  const starter = createStarterWorkspaceState();
  if (!raw || typeof raw !== 'object') {
    return starter;
  }
  const obj = raw as Partial<FlowmingoWorkspaceState>;
  const hasFeatures = Array.isArray(obj.features) && obj.features.length > 0;
  const hasWikis = Array.isArray(obj.wikis) && obj.wikis.length > 0;
  const hasSkills = Array.isArray(obj.skills) && obj.skills.length > 0;

  const features = hasFeatures
    ? obj.features!.map((f) => ({
        ...f,
        parentId:
          typeof f.parentId === 'string' && f.parentId.trim()
            ? f.parentId.trim()
            : null,
      }))
    : starter.features;

  return {
    projectName:
      typeof obj.projectName === 'string' && obj.projectName.trim()
        ? obj.projectName
        : starter.projectName,
    rootPath: typeof obj.rootPath === 'string' ? obj.rootPath : '',
    selectedAgent: obj.selectedAgent ?? starter.selectedAgent,
    features,
    wikis: hasWikis ? obj.wikis! : starter.wikis,
    wikiFolders: Array.isArray(obj.wikiFolders)
      ? obj.wikiFolders.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    skills: hasSkills ? obj.skills! : starter.skills,
    mcpLogs: Array.isArray(obj.mcpLogs) ? obj.mcpLogs : starter.mcpLogs,
    savedProjects: Array.isArray(obj.savedProjects) ? obj.savedProjects : [],
    appearance:
      obj.appearance && typeof obj.appearance === 'object'
        ? obj.appearance
        : undefined,
  };
}

export async function loadPersistedState(): Promise<FlowmingoWorkspaceState | null> {
  if (isDesktopRuntime()) {
    try {
      const result = await invoke<unknown>('load_state');
      if (result) return normalizeLoadedWorkspaceState(result);
    } catch {
      // Fall back to localStorage if IPC unavailable
    }
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return normalizeLoadedWorkspaceState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function savePersistedState(state: FlowmingoWorkspaceState): Promise<void> {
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

export async function backupBeforeUpdate(state: FlowmingoWorkspaceState): Promise<void> {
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

export async function getMcpStatus(): Promise<McpServerStatus> {
  if (isDesktopRuntime()) {
    try {
      return await invoke<McpServerStatus>('get_mcp_status');
    } catch {
      // Fall through to default info
    }
  }
  return {
    running: false,
    port: 4319,
    endpoint: 'http://127.0.0.1:4319/mcp',
    dataPath: '',
  };
}

export function subscribeWorkspaceUpdates(
  onUpdate: (next: FlowmingoWorkspaceState) => void,
): () => void {
  if (!isDesktopRuntime()) {
    return () => {};
  }
  let unlistenFn: (() => void) | null = null;
  let disposed = false;

  void listen<unknown>('flowmingo://workspace-updated', (event) => {
    if (disposed) return;
    onUpdate(normalizeLoadedWorkspaceState(event.payload));
  }).then((fn) => {
    if (disposed) {
      fn();
    } else {
      unlistenFn = fn;
    }
  });

  return () => {
    disposed = true;
    unlistenFn?.();
  };
}

export async function pickProjectFolder(): Promise<string | null> {
  if (!isDesktopRuntime()) {
    return null;
  }
  const picked = await open({
    directory: true,
    multiple: false,
    title: 'Pilih Folder Proyek yang Sudah Ada',
  });
  if (typeof picked === 'string' && picked.trim().length > 0) {
    return picked;
  }
  return null;
}

export async function scanProjectFolder(
  rootPath: string,
  mode: PrivacyMode = 'basic',
): Promise<ProjectScanResult> {
  return invoke<ProjectScanResult>('scan_project_directory', {
    rootPath,
    mode,
  });
}

export async function importObsidianVaultFolder(
  folderPath: string,
): Promise<WikiPage[]> {
  return invoke<WikiPage[]>('import_obsidian_vault', { folderPath });
}

export async function exportObsidianVaultFolder(
  folderPath: string,
  wikis: WikiPage[],
): Promise<number> {
  return invoke<number>('export_obsidian_vault', { folderPath, wikis });
}

export async function exportSkillMarkdownToDir(
  targetDir: string,
  skillSlug: string,
  skillMarkdown: string,
): Promise<string> {
  return invoke<string>('export_skill_to_dir', {
    targetDir,
    skillSlug,
    skillMarkdown,
  });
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

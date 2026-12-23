import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { createStarterWorkspaceState } from '../data/starterWorkspace';
import type {
  AttachmentPreviewPayload,
  FlowmingoWorkspaceState,
  McpServerStatus,
  PrivacyMode,
  ProjectItem,
  ProjectScanResult,
  WikiPage,
} from '../types/flowmingo';
import { slugify } from './graph';
import { normalizeMcpSettings } from './mcpPermissions';

const LOCAL_STORAGE_KEY = 'flowmingo.workspace.state.v2';
let webMirrorDetected = false;

export function isWebMirrorRuntime(): boolean {
  return webMirrorDetected;
}

export async function detectWebMirrorHealth(): Promise<boolean> {
  if (isDesktopRuntime()) return false;
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; mode?: string };
    webMirrorDetected = Boolean(data?.ok && data?.mode === 'web');
    return webMirrorDetected;
  } catch {
    return false;
  }
}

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
  // An explicitly empty list is a real user choice (deleted everything / new project);
  // only fall back to starter data when the field is missing or malformed.
  const hasFeatures = Array.isArray(obj.features);
  const hasWikis = Array.isArray(obj.wikis);
  const hasSkills = Array.isArray(obj.skills);

  const features = hasFeatures
    ? obj.features!.map((f) => ({
        ...f,
        parentId:
          typeof f.parentId === 'string' && f.parentId.trim()
            ? f.parentId.trim()
            : null,
      }))
    : starter.features;

  const projectName =
    typeof obj.projectName === 'string' && obj.projectName.trim()
      ? obj.projectName
      : starter.projectName;
  const rootPath = typeof obj.rootPath === 'string' ? obj.rootPath : '';
  const rawProjects = Array.isArray(obj.projects) ? obj.projects : [];
  const projects: ProjectItem[] =
    rawProjects.length > 0
      ? rawProjects
          .filter(
            (p): p is ProjectItem =>
              Boolean(p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim()),
          )
          .map((p) => ({
            id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : slugify(p.name),
            name: p.name.trim(),
            description: typeof p.description === 'string' ? p.description : '',
            color: typeof p.color === 'string' && p.color.trim() ? p.color : '#F97316',
            rootPath: typeof p.rootPath === 'string' ? p.rootPath : '',
            updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
          }))
      : [
          {
            id: slugify(projectName),
            name: projectName,
            description: 'Proyek default workspace',
            color: '#F97316',
            rootPath,
            updatedAt: new Date().toISOString(),
          },
        ];

  return {
    projectName,
    rootPath,
    selectedAgent: obj.selectedAgent ?? starter.selectedAgent,
    projects,
    features,
    screens: Array.isArray(obj.screens) ? obj.screens : [],
    wikis: hasWikis ? obj.wikis! : starter.wikis,
    wikiFolders: Array.isArray(obj.wikiFolders)
      ? obj.wikiFolders.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    skills: hasSkills ? obj.skills! : starter.skills,
    skillCategories: Array.isArray(obj.skillCategories)
      ? obj.skillCategories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    mcpLogs: Array.isArray(obj.mcpLogs) ? obj.mcpLogs : starter.mcpLogs,
    mcpSettings: normalizeMcpSettings(obj.mcpSettings),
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
  } else {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as unknown;
        webMirrorDetected = true;
        return normalizeLoadedWorkspaceState(data);
      }
    } catch {
      // Not served by Flowmingo Web Mode; fall back to localStorage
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
      // The desktop store is authoritative; a duplicate multi-MB copy in localStorage only
      // costs WebView memory and disk writes. Drop any stale mirror from older versions.
      try {
        window.localStorage.removeItem(LOCAL_STORAGE_KEY);
      } catch {
        // ignore
      }
      return;
    } catch {
      // Keep localStorage mirror updated below as a fallback
    }
  } else if (webMirrorDetected) {
    try {
      await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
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
  } else if (webMirrorDetected) {
    try {
      const res = await fetch('/api/mcp-status', { cache: 'no-store' });
      if (res.ok) {
        return (await res.json()) as McpServerStatus;
      }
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
    if (typeof EventSource === 'undefined') {
      return () => {};
    }
    let disposed = false;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const refreshFromServer = () => {
      if (disposed) return;
      void fetch('/api/state', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!disposed && data) {
            onUpdate(normalizeLoadedWorkspaceState(data));
          }
        })
        .catch(() => {});
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshFromServer();
      }
    };

    const onFocus = () => {
      refreshFromServer();
    };

    const connectSse = () => {
      if (disposed || source) return;
      source = new EventSource('/api/events');
      source.addEventListener('workspace', refreshFromServer);
      source.addEventListener('open', refreshFromServer);
      source.addEventListener('error', () => {
        if (disposed || !source) return;
        if (source.readyState === EventSource.CLOSED) {
          source.removeEventListener('workspace', refreshFromServer);
          source.removeEventListener('open', refreshFromServer);
          source.close();
          source = null;
          if (reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connectSse();
            }, 1500);
          }
        }
      });
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    if (webMirrorDetected) {
      connectSse();
    } else {
      void detectWebMirrorHealth().then((ok) => {
        if (!disposed && ok) {
          connectSse();
        }
      });
    }

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (source) {
        source.removeEventListener('workspace', refreshFromServer);
        source.removeEventListener('open', refreshFromServer);
        source.close();
        source = null;
      }
    };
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

export async function pickProjectFiles(): Promise<string[]> {
  if (!isDesktopRuntime()) {
    return [];
  }
  const picked = await open({
    directory: false,
    multiple: true,
    title: 'Pilih Berkas (Gambar, Video, PDF, atau Kode)',
  });
  if (!picked) return [];
  const list: unknown[] = Array.isArray(picked) ? picked : [picked];
  return list.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
}

export async function readAttachmentPreview(
  rootPath: string,
  filePath: string,
): Promise<AttachmentPreviewPayload> {
  return invoke<AttachmentPreviewPayload>('read_project_attachment', {
    rootPath,
    filePath,
  });
}

export async function openAttachmentExternally(
  rootPath: string,
  filePath: string,
): Promise<void> {
  return invoke<void>('open_attachment_externally', {
    rootPath,
    filePath,
  });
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

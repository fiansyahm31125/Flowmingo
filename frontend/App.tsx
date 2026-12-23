import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AlertTriangle, KeyRound, RefreshCw, UploadCloud, X } from 'lucide-react';
import { AppearanceModal } from './components/AppearanceModal';
import { CommandPalette } from './components/CommandPalette';
import { FeaturesView } from './components/FeaturesView';
// Secondary tabs load on demand, keeping startup parse small.
const loadGraph = () => import('./components/GraphView');
const loadWiki = () => import('./components/WikiView');
const loadSkills = () => import('./components/SkillsView');
const loadMcp = () => import('./components/McpConnectView');
const GraphView = lazy(() => loadGraph().then((m) => ({ default: m.GraphView })));
const WikiView = lazy(() => loadWiki().then((m) => ({ default: m.WikiView })));
const SkillsView = lazy(() => loadSkills().then((m) => ({ default: m.SkillsView })));
const McpConnectView = lazy(() => loadMcp().then((m) => ({ default: m.McpConnectView })));
import { FlamingoLogo } from './components/FlamingoLogo';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { TopBar } from './components/TopBar';
import { type AppUpdateState, UpdateDialog, useAppUpdate } from './components/UpdateNotice';
import { WikiShareModal } from './components/WikiShareModal';
import { WindowTitleControls } from './components/WindowTitleControls';
import type {
  ActiveTab,
  AgentId,
  AuthMode,
  DriveSyncState,
  FeatureItem,
  FeaturePriority,
  FeatureStatus,
  FlowmingoWorkspaceState,
  GoogleAccountProfile,
  McpServerStatus,
  ProjectItem,
  SavedProjectSnapshot,
  WikiPage,
} from './types/flowmingo';
import {
  backupBeforeUpdate,
  copyToClipboard,
  exportObsidianVaultFolder,
  getMcpStatus,
  importObsidianVaultFolder,
  isDesktopRuntime,
  loadPersistedState,
  pickProjectFolder,
  savePersistedState,
  subscribeWorkspaceUpdates,
} from './utils/desktop';
import {
  getGoogleProfile,
  isDriveConflictError,
  isGoogleDriveConnected,
  reconnectGoogleDrive,
  reloadFromGoogleDrive,
  saveDriveWorkspace,
  saveGoogleOAuthConfig,
  signInWithGoogleDrive,
  signOutGoogleDrive,
} from './utils/driveAuth';
import { createInitialState, wouldCreateCycle } from './utils/flowmingo';
import { normalizeFolderPath, remapNestedPath } from './utils/folders';
import {
  buildAgentsMdMarkdown,
  buildSprintSummaryMarkdown,
} from './utils/generators';
import { slugify } from './utils/graph';
import { normalizeMcpSettings } from './utils/mcpPermissions';
import {
  type AppearanceSettings,
  applyAppearanceToDocument,
  loadSavedAppearance,
  resolveAppearance,
  saveAppearance,
} from './utils/themes';

interface AppProps {
  initialWorkspace?: FlowmingoWorkspaceState;
  authMode?: AuthMode;
  initialDriveSession?: string;
  initialProfile?: GoogleAccountProfile | null;
  initialDriveConnected?: boolean;
  initialDriveError?: string;
  updater?: AppUpdateState;
  onRegisterBeforeUpdate?: (handler: () => Promise<void>) => void;
  onLogout?: () => void;
}

export default function App({
  initialWorkspace,
  authMode: initialAuthMode = 'local',
  initialDriveSession,
  initialProfile = null,
  initialDriveConnected,
  initialDriveError = '',
  updater: externalUpdater,
  onRegisterBeforeUpdate,
  onLogout,
}: AppProps) {
  const [state, setState] = useState<FlowmingoWorkspaceState>(
    () => initialWorkspace ?? createInitialState(),
  );
  const [hydrated, setHydrated] = useState(Boolean(initialWorkspace));
  // Fetch the tab chunks once startup has settled, so the first switch shows content right away.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const load of [loadGraph, loadWiki, loadSkills, loadMcp]) void load().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);
  const [authMode, setAuthMode] = useState<AuthMode>(initialAuthMode);
  const [driveSession, setDriveSession] = useState<string | undefined>(
    initialDriveSession,
  );
  const [accountProfile, setAccountProfile] =
    useState<GoogleAccountProfile | null>(initialProfile);
  const [driveConnected, setDriveConnected] = useState(
    initialDriveConnected ?? initialAuthMode === 'drive',
  );
  const [driveSyncState, setDriveSyncState] = useState<DriveSyncState>(
    initialDriveError
      ? 'error'
      : initialAuthMode === 'drive'
        ? 'saved'
        : 'idle',
  );
  const [driveError, setDriveError] = useState(initialDriveError);
  const [accountBusy, setAccountBusy] = useState(false);
  const [oauthModalOpen, setOauthModalOpen] = useState(false);
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthFormError, setOauthFormError] = useState('');
  const [oauthSaving, setOauthSaving] = useState(false);
  const [wikiShareOpen, setWikiShareOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [projectManagerOpen, setProjectManagerOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    resolveAppearance(
      (initialWorkspace?.appearance as Partial<AppearanceSettings> | undefined) ??
        loadSavedAppearance(),
    ),
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('features');
  const [selectedWikiSlug, setSelectedWikiSlug] = useState<string | null>(null);
  const [focusedGraphNodeId, setFocusedGraphNodeId] = useState<string | null>(
    null,
  );
  const [mcpStatus, setMcpStatus] = useState<McpServerStatus>({
    running: false,
    port: 4319,
    endpoint: 'http://127.0.0.1:4319/mcp',
    dataPath: '',
  });
  const [announcement, setAnnouncement] = useState('');

  const [featureFocus, setFeatureFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [skillFocus, setSkillFocus] = useState<{ id: string; nonce: number } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const authModeRef = useRef(authMode);
  authModeRef.current = authMode;
  const driveSessionRef = useRef(driveSession);
  driveSessionRef.current = driveSession;
  // Lazy init: JSON.stringify of the whole workspace must not run on every render.
  const lastSavedDigestRef = useRef<string | null>(null);
  if (lastSavedDigestRef.current === null) {
    lastSavedDigestRef.current = initialWorkspace ? JSON.stringify(initialWorkspace) : '';
  }

  useEffect(() => {
    let active = true;
    if (!initialWorkspace) {
      void loadPersistedState().then((loaded) => {
        if (!active) return;
        if (loaded) {
          skipNextLocalSaveRef.current = true;
          setState(loaded);
          lastSavedDigestRef.current = JSON.stringify(loaded);
        }
        setHydrated(true);
      });
    }
    void getMcpStatus().then((status) => {
      if (active) setMcpStatus(status);
    });
    if (initialAuthMode === 'drive') {
      void getGoogleProfile().then((prof) => {
        if (active && prof) setAccountProfile(prof);
      });
      void isGoogleDriveConnected().then((connected) => {
        if (active) setDriveConnected(connected);
      });
    }
    const unsubscribe = subscribeWorkspaceUpdates((next) => {
      skipNextLocalSaveRef.current = true;
      setState(next);
      setAnnouncement('Workspace diperbarui oleh AI melalui MCP');
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [initialWorkspace, initialAuthMode]);

  // Debounced (400ms) with a 1.5s max wait: saving on every keystroke made typing laggy,
  // but a pure trailing debounce left the backend copy stale for a whole typing burst.
  // skipNextLocalSaveRef prevents echoing incoming remote/MCP snapshots back to the backend,
  // which otherwise risks overwriting newer concurrent MCP mutations.
  const skipNextLocalSaveRef = useRef(false);
  const dirtySinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (skipNextLocalSaveRef.current) {
      skipNextLocalSaveRef.current = false;
      dirtySinceRef.current = null;
      return;
    }
    const now = Date.now();
    if (dirtySinceRef.current === null) dirtySinceRef.current = now;
    const waited = now - dirtySinceRef.current;
    const timer = window.setTimeout(
      () => {
        dirtySinceRef.current = null;
        void savePersistedState(state);
      },
      Math.max(0, Math.min(400, 1500 - waited)),
    );
    return () => window.clearTimeout(timer);
  }, [state, hydrated]);

  const performDriveSave = useCallback(
    async (force = false) => {
      if (authModeRef.current !== 'drive' || !driveSessionRef.current) return;
      const snapshot = stateRef.current;
      const serialized = JSON.stringify(snapshot);
      if (!force && serialized === lastSavedDigestRef.current) {
        return;
      }
      setDriveSyncState('saving');
      setDriveError('');
      try {
        await saveDriveWorkspace(snapshot, driveSessionRef.current, force);
        lastSavedDigestRef.current = serialized;
        setDriveConnected(true);
        setDriveSyncState('saved');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('TOKEN_REVOKED:')) {
          setDriveConnected(false);
        }
        setDriveError(msg);
        setDriveSyncState(isDriveConflictError(err) ? 'conflict' : 'error');
      }
    },
    [],
  );

  useEffect(() => {
    if (!hydrated || authMode !== 'drive' || !driveSession) return;
    // performDriveSave skips unchanged snapshots, so no per-keystroke stringify here.
    const timer = window.setTimeout(() => {
      void performDriveSave(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [state, hydrated, authMode, driveSession, performDriveSave]);

  useEffect(() => {
    if (!hydrated) return;
    const onBeforeUnload = () => {
      void savePersistedState(stateRef.current);
      if (authModeRef.current === 'drive' && driveSessionRef.current) {
        void saveDriveWorkspace(
          stateRef.current,
          driveSessionRef.current,
          false,
        ).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hydrated]);

  // Flush pending edits (local + Drive) when the window is closed via the title bar / Alt+F4:
  // beforeunload cannot await Tauri IPC.
  useEffect(() => {
    if (!hydrated || !isDesktopRuntime()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    try {
      void getCurrentWindow()
        .onCloseRequested(async () => {
          try {
            await savePersistedState(stateRef.current);
            await performDriveSave(false);
          } catch {
            // Never block closing the window.
          }
        })
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      // Not running inside Tauri (browser / Web Mode).
    }
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [hydrated, performDriveSave]);

  const handleBeforeUpdateInstall = useCallback(async () => {
    await backupBeforeUpdate(stateRef.current);
    // Make sure the Drive copy has the latest edits before the app restarts.
    await performDriveSave(false).catch(() => {});
  }, [performDriveSave]);

  useEffect(() => {
    onRegisterBeforeUpdate?.(handleBeforeUpdateInstall);
  }, [onRegisterBeforeUpdate, handleBeforeUpdateInstall]);

  const internalUpdater = useAppUpdate(handleBeforeUpdateInstall);
  const updater = externalUpdater ?? internalUpdater;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  const handleReconnectOrUpgradeDrive = async () => {
    setAccountBusy(true);
    setDriveError('');
    try {
      if (authMode === 'local' || !driveSession) {
        const res = await signInWithGoogleDrive();
        setAuthMode('drive');
        setDriveSession(res.session);
        setAccountProfile(res.profile);
        setDriveConnected(true);
        setState(res.workspace);
        lastSavedDigestRef.current = JSON.stringify(res.workspace);
        setDriveSyncState('saved');
        announce('Google Drive terhubung dan workspace disinkronkan');
      } else {
        const prof = await reconnectGoogleDrive();
        if (prof) setAccountProfile(prof);
        setDriveConnected(true);
        await performDriveSave(false);
        announce('Koneksi Google Drive diperbarui');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setDriveError(msg);
      setDriveSyncState('error');
      if (desktop && msg.toLowerCase().includes('oauth')) {
        setOauthFormError('');
        setOauthModalOpen(true);
      }
    } finally {
      setAccountBusy(false);
    }
  };

  const handleSaveOAuthModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setOauthSaving(true);
    setOauthFormError('');
    try {
      await saveGoogleOAuthConfig(oauthClientId, oauthClientSecret);
      setOauthClientSecret('');
      setOauthModalOpen(false);
      setDriveError('');
      setDriveSyncState(authMode === 'drive' ? 'saved' : 'idle');
      announce('Konfigurasi Google OAuth tersimpan');
      await handleReconnectOrUpgradeDrive();
    } catch (err) {
      setOauthFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setOauthSaving(false);
    }
  };

  const handleReloadFromDrive = useCallback(async () => {
    setAccountBusy(true);
    setDriveError('');
    try {
      const res = await reloadFromGoogleDrive();
      setDriveSession(res.session);
      setState(res.workspace);
      lastSavedDigestRef.current = JSON.stringify(res.workspace);
      setDriveConnected(true);
      setDriveSyncState('saved');
      announce('Workspace terbaru dimuat dari Google Drive');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('TOKEN_REVOKED:')) {
        setDriveConnected(false);
      }
      setDriveError(msg);
      setDriveSyncState('error');
      if (isDesktopRuntime() && msg.toLowerCase().includes('oauth')) {
        setOauthFormError('');
        setOauthModalOpen(true);
      }
    } finally {
      setAccountBusy(false);
    }
  }, [announce]);

  useEffect(() => {
    const onOnline = () => {
      if (authModeRef.current !== 'drive') return;
      if (driveSessionRef.current) {
        void performDriveSave(false);
      } else if (JSON.stringify(stateRef.current) === lastSavedDigestRef.current) {
        void handleReloadFromDrive();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [performDriveSave, handleReloadFromDrive]);

  const handleLogoutAction = async () => {
    setAccountBusy(true);
    try {
      await savePersistedState(stateRef.current);
      if (authModeRef.current === 'drive' && driveSessionRef.current) {
        await saveDriveWorkspace(
          stateRef.current,
          driveSessionRef.current,
          false,
        ).catch(() => {});
      }
      await signOutGoogleDrive().catch(() => {});
      onLogout?.();
    } finally {
      setAccountBusy(false);
    }
  };

  const desktop = isDesktopRuntime();
  const doneCount = useMemo(
    () => state.features.filter((f) => f.status === 'selesai').length,
    [state.features],
  );

  const managedProjects = useMemo<ProjectItem[]>(() => {
    if (state.projects && state.projects.length > 0) return state.projects;
    return [
      {
        id: slugify(state.projectName),
        name: state.projectName,
        description: 'Proyek default workspace',
        color: '#F97316',
        rootPath: state.rootPath,
        updatedAt: new Date().toISOString(),
      },
    ];
  }, [state.projects, state.projectName, state.rootPath]);

  const projectFeatureCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of state.features) {
      if (f.projectId) {
        counts[f.projectId] = (counts[f.projectId] ?? 0) + 1;
      }
    }
    return counts;
  }, [state.features]);

  const handleAddManagedProject = (input: {
    name: string;
    description: string;
    color: string;
    rootPath?: string;
  }) => {
    const clean = input.name.trim();
    if (!clean) return;
    const baseId = slugify(clean);
    const now = new Date().toISOString();
    setState((prev) => {
      const current = prev.projects && prev.projects.length > 0 ? prev.projects : managedProjects;
      const id = current.some((p) => p.id === baseId)
        ? `${baseId}-${Date.now().toString(36).slice(-4)}`
        : baseId;
      const item: ProjectItem = {
        id,
        name: clean,
        description: input.description,
        color: input.color || '#F97316',
        rootPath: input.rootPath,
        updatedAt: now,
      };
      return { ...prev, projects: [...current, item] };
    });
    announce(`Proyek "${clean}" ditambahkan`);
  };

  const handleUpdateManagedProject = (updated: ProjectItem) => {
    setState((prev) => {
      const current = prev.projects && prev.projects.length > 0 ? prev.projects : managedProjects;
      return {
        ...prev,
        projects: current.map((p) => (p.id === updated.id ? updated : p)),
      };
    });
    announce(`Proyek "${updated.name}" diperbarui`);
  };

  const handleDeleteManagedProject = (projectId: string) => {
    setState((prev) => {
      const current = prev.projects && prev.projects.length > 0 ? prev.projects : managedProjects;
      if (current.length <= 1) return prev;
      return {
        ...prev,
        projects: current.filter((p) => p.id !== projectId),
        features: prev.features.map((f) =>
          f.projectId === projectId ? { ...f, projectId: null } : f,
        ),
      };
    });
    announce('Proyek dihapus');
  };

  useEffect(() => {
    applyAppearanceToDocument(appearance);
    saveAppearance(appearance);
  }, [appearance]);

  useEffect(() => {
    if (state.appearance) {
      const resolved = resolveAppearance(
        state.appearance as Partial<AppearanceSettings>,
      );
      setAppearance((cur) =>
        cur.mode === resolved.mode && cur.style === resolved.style
          ? cur
          : resolved,
      );
    }
  }, [state.appearance]);

  const handleAppearanceChange = (next: AppearanceSettings) => {
    const resolved = resolveAppearance(next);
    setAppearance(resolved);
    setState((prev) => ({ ...prev, appearance: resolved }));
    announce(`Tampilan diubah ke ${resolved.style} (${resolved.mode})`);
  };

  const handleAddFeature = (input: {
    title: string;
    module: string;
    projectId?: string | null;
    status: FeatureStatus;
    description: string;
    parentId?: string | null;
    dueDate?: string;
    priority?: FeaturePriority;
  }) => {
    const id = slugify(input.title);
    const now = new Date().toISOString();
    setState((prev) => {
      const uniqueId = prev.features.some((f) => f.id === id)
        ? `${id}-${Date.now().toString(36).slice(-4)}`
        : id;
      const validParentId =
        input.parentId && prev.features.some((f) => f.id === input.parentId)
          ? input.parentId
          : null;
      const item: FeatureItem = {
        id: uniqueId,
        title: input.title,
        description: input.description,
        module: input.module,
        projectId: input.projectId ?? null,
        status: input.status,
        parentId: validParentId,
        startDate: now.slice(0, 10),
        dueDate: input.dueDate || undefined,
        priority: input.priority || undefined,
        checklist: [],
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: now,
      };
      return { ...prev, features: [...prev.features, item] };
    });
    announce(`Fitur ${input.title} ditambahkan`);
  };

  const handleUpdateFeature = (updated: FeatureItem) => {
    setState((prev) => {
      const safeParent =
        updated.parentId &&
        prev.features.some((f) => f.id === updated.parentId) &&
        !wouldCreateCycle(updated.id, updated.parentId, prev.features)
          ? updated.parentId
          : null;
      return {
        ...prev,
        features: prev.features.map((f) =>
          f.id === updated.id
            ? {
                ...f,
                ...updated,
                parentId: safeParent,
                updatedAt: new Date().toISOString(),
              }
            : f,
        ),
      };
    });
    announce(`Fitur ${updated.title} diperbarui`);
  };

  const handleUpdateFeatureStatus = (id: string, status: FeatureStatus) => {
    setState((prev) => ({
      ...prev,
      features: prev.features.map((f) =>
        f.id === id ? { ...f, status, updatedAt: new Date().toISOString() } : f,
      ),
    }));
    announce(`Status fitur diubah menjadi ${status}`);
  };

  const handleChangeFeatureParent = (
    id: string,
    nextParentId: string | null,
  ) => {
    setState((prev) => {
      if (wouldCreateCycle(id, nextParentId, prev.features)) {
        return prev;
      }
      const cleanNext =
        nextParentId && prev.features.some((f) => f.id === nextParentId)
          ? nextParentId
          : null;
      return {
        ...prev,
        features: prev.features.map((f) =>
          f.id === id
            ? { ...f, parentId: cleanNext, updatedAt: new Date().toISOString() }
            : f,
        ),
      };
    });
    announce('Induk fitur diperbarui');
  };

  const handleDeleteFeature = (id: string) => {
    setState((prev) => {
      const target = prev.features.find((f) => f.id === id);
      const fallbackParentId = target?.parentId ?? null;
      return {
        ...prev,
        features: prev.features
          .filter((f) => f.id !== id)
          .map((f) =>
            f.parentId === id ? { ...f, parentId: fallbackParentId } : f,
          ),
      };
    });
    announce('Fitur dihapus');
  };

  const uniqueSlug = (base: string, taken: Set<string>): string => {
    if (!taken.has(base)) return base;
    let n = 2;
    while (taken.has(`${base}-${n}`)) n += 1;
    return `${base}-${n}`;
  };

  const handleUpsertWiki = (page: {
    slug?: string;
    title: string;
    content: string;
    folder?: string;
    tags: string[];
  }): string => {
    // No slug = creating a page: never overwrite an existing page that has the same title.
    const slug = page.slug
      ? slugify(page.slug)
      : uniqueSlug(
          slugify(page.title),
          new Set(stateRef.current.wikis.map((w) => w.slug)),
        );
    const now = new Date().toISOString();
    const cleanFolder = page.folder?.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || '';
    setState((prev) => {
      const exists = prev.wikis.some((w) => w.slug === slug);
      const nextPage: WikiPage = {
        slug,
        title: page.title.trim() ? page.title : slug,
        content: page.content,
        folder: cleanFolder || undefined,
        tags: page.tags,
        source: 'user' as const,
        updatedAt: now,
      };
      const existingFolders = prev.wikiFolders ?? [];
      const nextFolders =
        cleanFolder && !existingFolders.includes(cleanFolder)
          ? [...existingFolders, cleanFolder]
          : existingFolders;
      return {
        ...prev,
        wikiFolders: nextFolders,
        wikis: exists
          ? prev.wikis.map((w) => (w.slug === slug ? { ...w, ...nextPage } : w))
          : [nextPage, ...prev.wikis],
      };
    });
    return slug;
  };

  const handleCreateWikiFolder = (folderName: string) => {
    const clean = normalizeFolderPath(folderName);
    if (!clean) return;
    setState((prev) => {
      const current = prev.wikiFolders ?? [];
      if (current.includes(clean)) return prev;
      return { ...prev, wikiFolders: [...current, clean] };
    });
    announce(`Folder "${clean}" dibuat`);
  };

  const handleRenameWikiFolder = (oldName: string, newName: string) => {
    const cleanOld = normalizeFolderPath(oldName);
    const cleanNew = normalizeFolderPath(newName);
    if (!cleanOld || !cleanNew || cleanNew === cleanOld) return;
    const prefix = `${cleanOld}/`;
    setState((prev) => {
      const curFolders = prev.wikiFolders ?? [];
      const hadOld = curFolders.some((f) => f === cleanOld || f.startsWith(prefix));
      const mapped = curFolders.map((f) => remapNestedPath(f, cleanOld, cleanNew));
      const nextFolders = Array.from(new Set(hadOld ? mapped : [...mapped, cleanNew]));
      const nextWikis = prev.wikis.map((w) => {
        const curFolder = normalizeFolderPath(w.folder);
        if (!curFolder) return w;
        if (curFolder === cleanOld || curFolder.startsWith(prefix)) {
          return {
            ...w,
            folder: remapNestedPath(curFolder, cleanOld, cleanNew),
            updatedAt: new Date().toISOString(),
          };
        }
        return w;
      });
      return { ...prev, wikiFolders: nextFolders, wikis: nextWikis };
    });
    announce(`Folder "${cleanOld}" diubah menjadi "${cleanNew}"`);
  };

  const handleDeleteWikiFolder = (folderName: string) => {
    const clean = normalizeFolderPath(folderName);
    if (!clean) return;
    const prefix = `${clean}/`;
    setState((prev) => {
      const nextFolders = (prev.wikiFolders ?? []).filter(
        (f) => f !== clean && !f.startsWith(prefix),
      );
      const nextWikis = prev.wikis.filter((w) => {
        const curFolder = normalizeFolderPath(w.folder);
        return curFolder !== clean && !curFolder.startsWith(prefix);
      });
      return { ...prev, wikiFolders: nextFolders, wikis: nextWikis };
    });
    announce(`Folder "${clean}" beserta catatannya dihapus`);
  };

  const handleMoveWiki = (
    slug: string,
    targetFolder: string,
    targetSlug?: string,
    position: 'before' | 'after' = 'before',
  ) => {
    const cleanFolder = targetFolder
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    setState((prev) => {
      const moving = prev.wikis.find((w) => w.slug === slug);
      if (!moving) return prev;
      const updatedNote: WikiPage = {
        ...moving,
        folder: cleanFolder || undefined,
        updatedAt: new Date().toISOString(),
      };
      const without = prev.wikis.filter((w) => w.slug !== slug);
      let nextWikis: WikiPage[];
      if (targetSlug) {
        const idx = without.findIndex((w) => w.slug === targetSlug);
        if (idx >= 0) {
          const insertAt = position === 'after' ? idx + 1 : idx;
          nextWikis = [
            ...without.slice(0, insertAt),
            updatedNote,
            ...without.slice(insertAt),
          ];
        } else {
          nextWikis = [...without, updatedNote];
        }
      } else {
        nextWikis = [updatedNote, ...without];
      }
      const nextFolders =
        cleanFolder && !(prev.wikiFolders ?? []).includes(cleanFolder)
          ? [...(prev.wikiFolders ?? []), cleanFolder]
          : (prev.wikiFolders ?? []);
      return { ...prev, wikis: nextWikis, wikiFolders: nextFolders };
    });
    announce(
      cleanFolder
        ? `Catatan dipindahkan ke folder /${cleanFolder}`
        : 'Catatan dipindahkan ke Root',
    );
  };

  const handleReorderFolder = (
    sourceFolder: string,
    targetFolder: string | null,
    position: 'before' | 'after' | 'inside',
  ) => {
    const cleanSrc = normalizeFolderPath(sourceFolder);
    if (!cleanSrc) return;
    const leafName = cleanSrc.split('/').pop() || cleanSrc;

    if (targetFolder === null) {
      if (leafName !== cleanSrc) {
        handleRenameWikiFolder(cleanSrc, leafName);
      } else {
        setState((prev) => {
          const list = Array.from(
            new Set([
              ...(prev.wikiFolders ?? []).map((f) => normalizeFolderPath(f)).filter(Boolean),
              ...prev.wikis.map((w) => normalizeFolderPath(w.folder)).filter(Boolean),
            ]),
          );
          const without = list.filter((f) => f !== cleanSrc);
          return { ...prev, wikiFolders: [...without, cleanSrc] };
        });
      }
      return;
    }

    const cleanTarget = normalizeFolderPath(targetFolder);
    if (
      !cleanTarget ||
      cleanSrc === cleanTarget ||
      cleanTarget.startsWith(`${cleanSrc}/`)
    ) {
      return;
    }

    if (position === 'inside') {
      const nextPath = `${cleanTarget}/${leafName}`;
      if (nextPath !== cleanSrc) {
        handleRenameWikiFolder(cleanSrc, nextPath);
      }
      return;
    }

    // Reorder before/after targetFolder (and adopt targetFolder's parent if moved across levels)
    const targetParent = cleanTarget.includes('/')
      ? cleanTarget.slice(0, cleanTarget.lastIndexOf('/'))
      : '';
    const nextPath = targetParent ? `${targetParent}/${leafName}` : leafName;
    const prefix = `${cleanSrc}/`;

    setState((prev) => {
      const list = Array.from(
        new Set([
          ...(prev.wikiFolders ?? []).map((f) => normalizeFolderPath(f)).filter(Boolean),
          ...prev.wikis.map((w) => normalizeFolderPath(w.folder)).filter(Boolean),
        ]),
      );
      const uniqueAll = Array.from(
        new Set(list.map((f) => remapNestedPath(f, cleanSrc, nextPath))),
      );
      const without = uniqueAll.filter((f) => f !== nextPath);
      const idx = without.indexOf(cleanTarget);
      const insertAt =
        idx >= 0 ? (position === 'after' ? idx + 1 : idx) : without.length;
      const nextFolders = [
        ...without.slice(0, insertAt),
        nextPath,
        ...without.slice(insertAt),
      ];
      const nextWikis =
        nextPath === cleanSrc
          ? prev.wikis
          : prev.wikis.map((w) => {
              const curFolder = normalizeFolderPath(w.folder);
              if (curFolder === cleanSrc || curFolder.startsWith(prefix)) {
                return {
                  ...w,
                  folder: remapNestedPath(curFolder, cleanSrc, nextPath),
                  updatedAt: new Date().toISOString(),
                };
              }
              return w;
            });
      return { ...prev, wikiFolders: nextFolders, wikis: nextWikis };
    });
    announce(`Urutan folder "${leafName}" diperbarui`);
  };

  const handleDeleteWiki = (slug: string) => {
    setState((prev) => ({
      ...prev,
      wikis: prev.wikis.filter((w) => w.slug !== slug),
    }));
    if (selectedWikiSlug === slug) {
      setSelectedWikiSlug(null);
    }
    announce('Halaman wiki dihapus');
  };

  const handleUpsertSkill = (input: {
    id?: string;
    name: string;
    category?: string;
    description: string;
    triggers: string[];
    instructions: string;
    tags: string[];
    linkedModules: string[];
  }): string => {
    // No id = creating a skill: never overwrite an existing skill with the same name.
    const id = input.id
      ? slugify(input.id)
      : uniqueSlug(
          slugify(input.name),
          new Set(stateRef.current.skills.map((s) => s.id)),
        );
    const now = new Date().toISOString();
    const cleanCat = normalizeFolderPath(input.category) || undefined;
    setState((prev) => {
      const exists = prev.skills.some((s) => s.id === id);
      const nextSkill = {
        id,
        // Keep what the user typed (incl. a trailing space mid-typing); trim only for the emptiness check.
        name: input.name.trim() ? input.name : id,
        category: cleanCat,
        description: input.description,
        triggers: input.triggers,
        instructions: input.instructions,
        tags: input.tags,
        linkedModules: input.linkedModules,
        source: 'user' as const,
        updatedAt: now,
      };
      const existingCats = prev.skillCategories ?? [];
      const nextCats =
        cleanCat && !existingCats.includes(cleanCat)
          ? [...existingCats, cleanCat]
          : existingCats;
      return {
        ...prev,
        skillCategories: nextCats,
        skills: exists
          ? prev.skills.map((s) => (s.id === id ? { ...s, ...nextSkill } : s))
          : [nextSkill, ...prev.skills],
      };
    });
    return id;
  };

  const handleCreateSkillCategory = (name: string) => {
    const clean = name.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    setState((prev) => {
      const cur = prev.skillCategories ?? [];
      if (cur.includes(clean)) return prev;
      return { ...prev, skillCategories: [...cur, clean] };
    });
    announce(`Folder skill "${clean}" dibuat`);
  };

  const handleRenameSkillCategory = (oldName: string, newName: string) => {
    const cleanOld = oldName.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const cleanNew = newName.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleanOld || !cleanNew || cleanNew === cleanOld) return;
    const prefix = `${cleanOld}/`;
    const mapPath = (p: string) =>
      p === cleanOld
        ? cleanNew
        : p.startsWith(prefix)
          ? `${cleanNew}${p.slice(cleanOld.length)}`
          : p;
    setState((prev) => {
      const curCats = prev.skillCategories ?? [];
      const hadOld = curCats.some((c) => c === cleanOld || c.startsWith(prefix));
      const mapped = curCats.map(mapPath);
      const nextCats = Array.from(new Set(hadOld ? mapped : [...mapped, cleanNew]));
      const nextSkills = prev.skills.map((s) => {
        const curCat = s.category?.trim() || 'Umum';
        if (curCat === cleanOld || curCat.startsWith(prefix)) {
          return {
            ...s,
            category: mapPath(curCat),
            updatedAt: new Date().toISOString(),
          };
        }
        return s;
      });
      return { ...prev, skillCategories: nextCats, skills: nextSkills };
    });
    announce(`Folder skill "${cleanOld}" diubah menjadi "${cleanNew}"`);
  };

  const handleDeleteSkillCategory = (name: string) => {
    const clean = name.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean || clean === 'Umum') return;
    const prefix = `${clean}/`;
    setState((prev) => ({
      ...prev,
      skillCategories: (prev.skillCategories ?? []).filter(
        (c) => c !== clean && !c.startsWith(prefix),
      ),
      skills: prev.skills.map((s) => {
        const curCat = s.category?.trim() || 'Umum';
        return curCat === clean || curCat.startsWith(prefix)
          ? { ...s, category: 'Umum', updatedAt: new Date().toISOString() }
          : s;
      }),
    }));
    announce(`Folder skill "${clean}" dihapus`);
  };

  const handleMoveSkill = (
    skillId: string,
    targetCategory: string,
    targetSkillId?: string,
    position: 'before' | 'after' = 'before',
  ) => {
    const cleanCat =
      targetCategory.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') ||
      'Umum';
    setState((prev) => {
      const moving = prev.skills.find((s) => s.id === skillId);
      if (!moving) return prev;
      const updated = {
        ...moving,
        category: cleanCat,
        updatedAt: new Date().toISOString(),
      };
      const without = prev.skills.filter((s) => s.id !== skillId);
      let nextSkills;
      if (targetSkillId) {
        const idx = without.findIndex((s) => s.id === targetSkillId);
        if (idx >= 0) {
          const insertAt = position === 'after' ? idx + 1 : idx;
          nextSkills = [
            ...without.slice(0, insertAt),
            updated,
            ...without.slice(insertAt),
          ];
        } else {
          nextSkills = [...without, updated];
        }
      } else {
        nextSkills = [updated, ...without];
      }
      const nextCats =
        cleanCat !== 'Umum' && !(prev.skillCategories ?? []).includes(cleanCat)
          ? [...(prev.skillCategories ?? []), cleanCat]
          : (prev.skillCategories ?? []);
      return { ...prev, skills: nextSkills, skillCategories: nextCats };
    });
    announce(`Skill dipindahkan ke folder "${cleanCat}"`);
  };

  const handleReorderSkillCategory = (
    sourceFolder: string,
    targetFolder: string | null,
    position: 'before' | 'after' | 'inside',
  ) => {
    const cleanSrc = sourceFolder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleanSrc || cleanSrc === 'Umum') return;

    const leafName = cleanSrc.split('/').pop() || cleanSrc;

    // Drop to root (top-level)
    if (targetFolder === null) {
      if (leafName !== cleanSrc) {
        handleRenameSkillCategory(cleanSrc, leafName);
        return;
      }
      setState((prev) => {
        const all = Array.from(
          new Set([
            ...(prev.skillCategories ?? []),
            ...prev.skills.map((s) => s.category?.trim()).filter((c): c is string => Boolean(c)),
          ]),
        );
        const without = all.filter((c) => c !== cleanSrc);
        return { ...prev, skillCategories: [...without, cleanSrc] };
      });
      return;
    }

    const cleanTarget = targetFolder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (
      !cleanTarget ||
      cleanSrc === cleanTarget ||
      cleanTarget.startsWith(`${cleanSrc}/`)
    ) {
      return;
    }

    if (position === 'inside') {
      const nextPath = `${cleanTarget}/${leafName}`;
      if (nextPath !== cleanSrc) {
        handleRenameSkillCategory(cleanSrc, nextPath);
      }
      return;
    }

    // Reorder before/after targetFolder (and adopt targetFolder's parent if different)
    const targetParent = cleanTarget.includes('/')
      ? cleanTarget.slice(0, cleanTarget.lastIndexOf('/'))
      : '';
    const nextPath = targetParent ? `${targetParent}/${leafName}` : leafName;
    const prefix = `${cleanSrc}/`;
    const mapPath = (p: string) =>
      p === cleanSrc
        ? nextPath
        : p.startsWith(prefix)
          ? `${nextPath}${p.slice(cleanSrc.length)}`
          : p;

    setState((prev) => {
      const all = Array.from(
        new Set([
          ...(prev.skillCategories ?? []),
          ...prev.skills.map((s) => s.category?.trim()).filter((c): c is string => Boolean(c)),
        ]),
      );
      const renamedAll = all.map(mapPath);
      const uniqueAll = Array.from(new Set(renamedAll));
      const without = uniqueAll.filter((c) => c !== nextPath);
      const idx = without.indexOf(cleanTarget);
      const insertAt =
        idx >= 0 ? (position === 'after' ? idx + 1 : idx) : without.length;
      const nextCats = [
        ...without.slice(0, insertAt),
        nextPath,
        ...without.slice(insertAt),
      ];
      const nextSkills =
        nextPath === cleanSrc
          ? prev.skills
          : prev.skills.map((s) => {
              const curCat = s.category?.trim() || 'Umum';
              if (curCat === cleanSrc || curCat.startsWith(prefix)) {
                return {
                  ...s,
                  category: mapPath(curCat),
                  updatedAt: new Date().toISOString(),
                };
              }
              return s;
            });
      return { ...prev, skillCategories: nextCats, skills: nextSkills };
    });
    announce(`Urutan folder "${leafName}" diperbarui`);
  };

  const handleDeleteSkill = (id: string) => {
    setState((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s.id !== id),
    }));
    announce('Skill dihapus');
  };

  const handleImportSharedWikis = (pages: WikiPage[]) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const bySlug = new Map(prev.wikis.map((w) => [w.slug, w]));
      const folderSet = new Set(prev.wikiFolders ?? []);
      for (const page of pages) {
        const slug = slugify(page.slug || page.title);
        const cleanFolder = page.folder?.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || undefined;
        if (cleanFolder) folderSet.add(cleanFolder);
        bySlug.set(slug, {
          ...page,
          slug,
          folder: cleanFolder,
          updatedAt: page.updatedAt || now,
        });
      }
      return {
        ...prev,
        wikis: [...bySlug.values()],
        wikiFolders: [...folderSet],
      };
    });
    if (pages[0]) {
      setSelectedWikiSlug(slugify(pages[0].slug || pages[0].title));
      setActiveTab('wiki');
    }
    announce(`${pages.length} halaman wiki diimpor`);
  };

  const handleImportObsidianVault = async () => {
    if (!desktop) {
      announce('Impor folder Obsidian Vault tersedia pada aplikasi desktop');
      return;
    }
    try {
      const dir = await pickProjectFolder();
      if (!dir) return;
      const imported = await importObsidianVaultFolder(dir);
      if (imported.length === 0) {
        announce('Tidak ada file .md yang ditemukan di folder tersebut');
        return;
      }
      handleImportSharedWikis(imported);
    } catch (err) {
      announce(`Gagal impor Obsidian Vault: ${String(err)}`);
    }
  };

  const handleExportObsidianVault = async () => {
    if (!desktop) {
      announce('Ekspor folder Obsidian Vault tersedia pada aplikasi desktop');
      return;
    }
    try {
      const dir = await pickProjectFolder();
      if (!dir) return;
      const count = await exportObsidianVaultFolder(dir, state.wikis);
      announce(`${count} halaman Wiki diekspor ke folder Obsidian`);
    } catch (err) {
      announce(`Gagal ekspor Obsidian Vault: ${String(err)}`);
    }
  };

  const handleSwitchProject = (projectId: string) => {
    setState((prev) => {
      const list = prev.savedProjects ?? [];
      const target = list.find((p) => p.id === projectId);
      if (!target) return prev;
      const currentSnapshot: SavedProjectSnapshot = {
        id: slugify(prev.projectName),
        projectName: prev.projectName,
        rootPath: prev.rootPath,
        selectedAgent: prev.selectedAgent,
        features: prev.features,
        wikis: prev.wikis,
        skills: prev.skills,
        wikiFolders: prev.wikiFolders,
        mcpLogs: prev.mcpLogs,
        updatedAt: new Date().toISOString(),
      };
      const others = list.filter(
        (p) => p.id !== projectId && p.id !== currentSnapshot.id,
      );
      return {
        projectName: target.projectName,
        rootPath: target.rootPath,
        selectedAgent: target.selectedAgent,
        features: target.features,
        wikis: target.wikis,
        projects: prev.projects,
        wikiFolders:
          target.wikiFolders ??
          Array.from(
            new Set(
              target.wikis
                .map((w) => w.folder)
                .filter((f): f is string => Boolean(f)),
            ),
          ),
        skills: target.skills,
        mcpLogs: target.mcpLogs,
        savedProjects: [currentSnapshot, ...others],
        appearance: prev.appearance,
        mcpSettings: prev.mcpSettings,
        skillCategories: prev.skillCategories,
      };
    });
    setSelectedWikiSlug(null);
    announce('Berpindah proyek aktif');
  };

  const handleRenameActiveProject = (nextName: string) => {
    const clean = nextName.trim();
    if (!clean) return;
    setState((prev) => ({ ...prev, projectName: clean }));
    announce(`Nama proyek diubah menjadi "${clean}"`);
  };

  const handleDeleteSavedProject = (projectId: string) => {
    setState((prev) => ({
      ...prev,
      savedProjects: (prev.savedProjects ?? []).filter((p) => p.id !== projectId),
    }));
    announce('Proyek tersimpan dihapus');
  };

  const handleCreateProject = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const newId = slugify(clean);
    const cur = stateRef.current;
    if (
      newId === slugify(cur.projectName) ||
      (cur.savedProjects ?? []).some((p) => p.id === newId)
    ) {
      // Same id would silently replace an existing project snapshot.
      announce(`Nama proyek "${clean}" sudah dipakai`);
      return;
    }
    setState((prev) => {
      const currentSnapshot: SavedProjectSnapshot = {
        id: slugify(prev.projectName),
        projectName: prev.projectName,
        rootPath: prev.rootPath,
        selectedAgent: prev.selectedAgent,
        features: prev.features,
        wikis: prev.wikis,
        skills: prev.skills,
        wikiFolders: prev.wikiFolders,
        mcpLogs: prev.mcpLogs,
        updatedAt: new Date().toISOString(),
      };
      const others = (prev.savedProjects ?? []).filter(
        (p) => p.id !== currentSnapshot.id && p.id !== slugify(clean),
      );
      return {
        projectName: clean,
        rootPath: '',
        selectedAgent: prev.selectedAgent,
        features: [],
        wikis: [
          {
            slug: 'welcome',
            title: 'Welcome',
            content: `# ${clean}\n\nCatatan awal untuk proyek *${clean}*. Tulis tautan [[arsitektur]] untuk membuat halaman wiki baru.\n`,
            tags: ['welcome'],
            source: 'user',
            updatedAt: new Date().toISOString(),
          },
        ],
        skills: prev.skills,
        mcpLogs: [],
        projects: prev.projects,
        wikiFolders: [],
        savedProjects: [currentSnapshot, ...others],
        appearance: prev.appearance,
        mcpSettings: prev.mcpSettings,
        skillCategories: prev.skillCategories,
      };
    });
    setSelectedWikiSlug('welcome');
    announce(`Proyek baru "${clean}" dibuat`);
  };

  const handleCopySprintSummary = () => {
    void copyToClipboard(buildSprintSummaryMarkdown(state));
    announce('Ringkasan progres sprint Markdown disalin ke clipboard');
  };

  const handleCopyAgentsMd = () => {
    void copyToClipboard(buildAgentsMdMarkdown(state));
    announce('AGENTS.md proyek disalin ke clipboard');
  };

  const handleOpenWikiForFeature = (feat: FeatureItem) => {
    const targetSlug = feat.wikiSlug || slugify(feat.title);
    const exists = state.wikis.some((w) => w.slug === targetSlug);
    if (!exists) {
      handleUpsertWiki({
        slug: targetSlug,
        title: feat.title,
        content: `# ${feat.title}\n\nModul: **${feat.module}** · Status: **${feat.status}**\n\n${
          feat.description || 'Dokumentasi fitur dan tautan arsitektur.'
        }\n\nTerkait: [[Arsitektur MCP]]\n`,
        tags: [slugify(feat.module)],
      });
      setState((prev) => ({
        ...prev,
        features: prev.features.map((f) =>
          f.id === feat.id ? { ...f, wikiSlug: targetSlug } : f,
        ),
      }));
    }
    setSelectedWikiSlug(targetSlug);
    setActiveTab('wiki');
  };

  const handleSimulateMcpSync = () => {
    const now = new Date().toISOString();
    const id = `mcp-audit-${Date.now().toString(36).slice(-4)}`;
    const wikiSlug = `catatan-${id}`;
    setState((prev) => ({
      ...prev,
      features: [
        {
          id,
          title: 'Pemetaan Endpoint & Handler Otomatis',
          description:
            'Dipetakan otomatis oleh coding agent melalui MCP tool sync_project_structure.',
          module: 'API',
          status: 'proses',
          parentId: prev.features.some((f) => f.id === 'sistem-mcp-hub')
            ? 'sistem-mcp-hub'
            : null,
          files: ['src-tauri/src/mcp.rs'],
          wikiSlug,
          relatedFeatureIds: ['server-mcp-lokal'],
          source: 'mcp',
          updatedAt: now,
        },
        ...prev.features,
      ],
      wikis: [
        {
          slug: wikiSlug,
          title: 'Catatan Endpoint MCP',
          content:
            '# Catatan Endpoint MCP\n\nHalaman ini dibuat otomatis oleh simulasi MCP dan terhubung ke [[Arsitektur MCP]] serta [[Peta Graph Pengetahuan]].',
          tags: ['mcp', 'api'],
          source: 'mcp',
          updatedAt: now,
        },
        ...prev.wikis,
      ],
      mcpLogs: [
        {
          id: `log-${Date.now()}`,
          tool: 'sync_project_structure',
          summary: 'Simulasi MCP: menambah 1 fitur & 1 halaman wiki terhubung',
          timestamp: now,
        },
        ...prev.mcpLogs,
      ].slice(0, 30),
    }));
    announce('Simulasi sinkronisasi MCP berhasil');
  };

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-surface text-on-surface">
      {desktop && (
        <div
          data-tauri-drag-region
          className="h-9 w-full pl-3 bg-surface-container-low border-b border-outline flex items-center justify-between shrink-0 select-none"
        >
          <div
            data-tauri-drag-region
            className="flex items-center gap-2 min-w-0 pointer-events-none"
          >
            <FlamingoLogo className="w-4 h-4 text-primary shrink-0" />
            <span className="font-code text-[11px] text-on-surface-variant truncate">
              Flowmingo · {state.projectName}
            </span>
          </div>
          <div
            data-tauri-drag-region
            onDoubleClick={() => {
              try {
                void getCurrentWindow().toggleMaximize().catch(() => {});
              } catch {
                // Ignore in mocked desktop previews
              }
            }}
            className="flex-1 self-stretch"
          />
          <WindowTitleControls heightClass="h-9" />
        </div>
      )}

      <TopBar
        activeTab={activeTab}
        projectName={state.projectName}
        featureCount={state.features.length}
        doneCount={doneCount}
        mcpStatus={mcpStatus}
        updater={updater}
        authMode={authMode}
        accountProfile={accountProfile}
        driveConnected={driveConnected}
        driveSyncState={driveSyncState}
        accountBusy={accountBusy}
        skillCount={state.skills.length}
        savedProjects={state.savedProjects ?? []}
        onSwitchProject={handleSwitchProject}
        onCreateProject={handleCreateProject}
        onRenameProject={handleRenameActiveProject}
        onDeleteSavedProject={handleDeleteSavedProject}
        onOpenAppearance={() => setAppearanceOpen(true)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onSyncDriveNow={() => {
          if (driveSessionRef.current) {
            void performDriveSave(false);
          } else {
            void handleReloadFromDrive();
          }
        }}
        onReconnectDrive={() => void handleReconnectOrUpgradeDrive()}
        onConfigureOAuth={
          desktop
            ? () => {
                setOauthFormError('');
                setOauthModalOpen(true);
              }
            : undefined
        }
        onLogout={onLogout ? () => void handleLogoutAction() : undefined}
        onSelectTab={setActiveTab}
      />

      {(driveSyncState === 'conflict' || driveSyncState === 'error') &&
        driveError && (
          <div
            role="alert"
            className="w-full shrink-0 border-b border-error/40 bg-error/10 px-gutter-lg py-2"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-body-sm">
              <div className="flex items-center gap-2 text-error min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{driveError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {driveSyncState === 'conflict' ? (
                  <>
                    <button
                      type="button"
                      disabled={accountBusy}
                      onClick={() => void handleReloadFromDrive()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Muat Ulang dari Drive</span>
                    </button>
                    <button
                      type="button"
                      disabled={accountBusy}
                      onClick={() => void performDriveSave(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
                    >
                      <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Timpa ke Drive</span>
                    </button>
                  </>
                ) : (
                  <>
                    {desktop && driveError.toLowerCase().includes('oauth') && (
                      <button
                        type="button"
                        onClick={() => {
                          setOauthFormError('');
                          setOauthModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Atur Google OAuth</span>
                      </button>
                    )}
                    {authMode === 'drive' && (
                      <button
                        type="button"
                        disabled={accountBusy}
                        onClick={() => {
                          if (driveError.includes('TOKEN_REVOKED:') || !driveConnected) {
                            void handleReconnectOrUpgradeDrive();
                          } else if (driveSessionRef.current) {
                            // A transient save error: retry uploading local edits, never discard them.
                            void performDriveSave(false);
                          } else {
                            void handleReloadFromDrive();
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {driveError.includes('TOKEN_REVOKED:') || !driveConnected
                            ? 'Hubungkan Ulang'
                            : 'Sinkron Ulang'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Tutup pesan error"
                      onClick={() => {
                        setDriveError('');
                        setDriveSyncState(authMode === 'drive' ? 'saved' : 'idle');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface font-label text-label-sm cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tutup</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

      <main
        className={`flex-1 min-h-0 px-gutter-md sm:px-gutter-lg py-gutter-sm sm:py-gutter-md flex flex-col ${
          activeTab === 'graph'
            ? 'overflow-hidden'
            : activeTab === 'wiki' || activeTab === 'skills'
              ? 'overflow-y-auto md:overflow-hidden flow-scroll'
              : activeTab === 'features'
                ? 'overflow-y-auto lg:overflow-hidden flow-scroll'
              : 'overflow-y-auto flow-scroll'
        }`}
      >
        {activeTab === 'features' && (
          <FeaturesView
            focusRequest={featureFocus}
            projectName={state.projectName}
            rootPath={state.rootPath}
            projects={managedProjects}
            features={state.features}
            screens={state.screens ?? []}
            wikis={state.wikis}
            skills={state.skills}
            onChangeScreens={(nextScreens) =>
              setState((prev) => ({ ...prev, screens: nextScreens }))
            }
            onConvertScreenToFeature={(featureItem) => {
              setState((prev) => {
                const exists = prev.features.some((f) => f.id === featureItem.id);
                return {
                  ...prev,
                  features: exists
                    ? prev.features.map((f) =>
                        f.id === featureItem.id ? featureItem : f,
                      )
                    : [featureItem, ...prev.features],
                };
              });
              announce(`Feature "${featureItem.title}" disinkronkan dari Planning Mode`);
            }}
            onOpenWikiSlug={(slug) => {
              setSelectedWikiSlug(slug);
              setActiveTab('wiki');
            }}
            onAddFeature={handleAddFeature}
            onUpdateFeature={handleUpdateFeature}
            onUpdateFeatureStatus={handleUpdateFeatureStatus}
            onChangeFeatureParent={handleChangeFeatureParent}
            onDeleteFeature={handleDeleteFeature}
            onOpenWikiForFeature={handleOpenWikiForFeature}
            onViewInGraph={(featureId) => {
              setFocusedGraphNodeId(`feature:${featureId}`);
              setActiveTab('graph');
            }}
            onOpenProjectManager={() => setProjectManagerOpen(true)}
            onCopySprintSummary={handleCopySprintSummary}
          />
        )}

        <Suspense
          fallback={
            <div role="status" aria-label="Memuat tampilan" className="flex-1 flex gap-gutter-md">
              <div className="hidden md:block w-[300px] rounded-lg bg-surface-container border border-outline" />
              <div className="flex-1 rounded-lg bg-surface-container border border-outline" />
            </div>
          }
        >
        {activeTab === 'graph' && (
          <GraphView
            features={state.features}
            wikis={state.wikis}
            skills={state.skills}
            focusedNodeId={focusedGraphNodeId}
            onSelectNodeId={setFocusedGraphNodeId}
            onOpenWikiSlug={(slug) => {
              setSelectedWikiSlug(slug);
              setActiveTab('wiki');
            }}
            onCreateWikiFromLink={(title) => {
              const slug = handleUpsertWiki({
                title,
                content: `# ${title}\n\nCatatan baru dibuat dari tautan \`[[${title}]]\` pada Knowledge Graph.\n`,
                tags: ['baru'],
              });
              setSelectedWikiSlug(slug);
              setActiveTab('wiki');
              announce(`Halaman wiki ${title} dibuat`);
            }}
            onUpdateFeatureStatus={handleUpdateFeatureStatus}
            onOpenFeaturesTab={() => setActiveTab('features')}
          />
        )}

        {activeTab === 'wiki' && (
          <WikiView
            features={state.features}
            wikis={state.wikis}
            wikiFolders={state.wikiFolders ?? []}
            activeSlug={selectedWikiSlug}
            onSelectSlug={setSelectedWikiSlug}
            onUpsertWiki={handleUpsertWiki}
            onDeleteWiki={handleDeleteWiki}
            onCreateFolder={handleCreateWikiFolder}
            onRenameFolder={handleRenameWikiFolder}
            onDeleteFolder={handleDeleteWikiFolder}
            onMoveWiki={handleMoveWiki}
            onReorderFolder={handleReorderFolder}
            onViewInGraph={(slug) => {
              setFocusedGraphNodeId(`wiki:${slug}`);
              setActiveTab('graph');
            }}
            onOpenShareModal={() => setWikiShareOpen(true)}
            onImportObsidianVault={() => void handleImportObsidianVault()}
            onExportObsidianVault={() => void handleExportObsidianVault()}
          />
        )}

        {activeTab === 'skills' && (
          <SkillsView
            focusRequest={skillFocus}
            workspaceState={state}
            skills={state.skills}
            skillCategories={state.skillCategories ?? []}
            onUpsertSkill={handleUpsertSkill}
            onCreateCategory={handleCreateSkillCategory}
            onRenameCategory={handleRenameSkillCategory}
            onDeleteCategory={handleDeleteSkillCategory}
            onMoveSkill={handleMoveSkill}
            onReorderCategory={handleReorderSkillCategory}
            onDeleteSkill={handleDeleteSkill}
            onAnnounce={announce}
          />
        )}

        {activeTab === 'mcp' && (
          <McpConnectView
            selectedAgent={state.selectedAgent}
            projectName={state.projectName}
            rootPath={state.rootPath}
            mcpStatus={mcpStatus}
            mcpLogs={state.mcpLogs}
            mcpSettings={normalizeMcpSettings(state.mcpSettings)}
            onChangeMcpSettings={(next) =>
              setState((prev) => ({ ...prev, mcpSettings: next }))
            }
            onSelectAgent={(agent: AgentId) =>
              setState((prev) => ({ ...prev, selectedAgent: agent }))
            }
            onAttachExistingProject={(name, path) =>
              setState((prev) => ({ ...prev, projectName: name, rootPath: path }))
            }
            onSimulateMcpSync={handleSimulateMcpSync}
            onAnnounce={announce}
          />
        )}
        </Suspense>
      </main>

      {oauthModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inapp-oauth-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-gutter-lg"
        >
          <form
            onSubmit={(e) => void handleSaveOAuthModal(e)}
            className="w-full max-w-md rounded-lg bg-surface-container border border-outline-variant p-gutter-xl shadow-[0_24px_48px_-12px_rgba(0,0,0,0.8)] flex flex-col gap-gutter-md"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2
                  id="inapp-oauth-title"
                  className="font-headline text-headline-md text-on-surface"
                >
                  Atur Google Desktop OAuth
                </h2>
                <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
                  Masukkan Client ID OAuth tipe <strong>Desktop app</strong> dari Google Cloud Console (bisa pakai Client ID yang sama dengan PostDove).
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup dialog OAuth"
                onClick={() => setOauthModalOpen(false)}
                className="p-1 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div>
              <label
                htmlFor="inapp-oauth-client-id"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Google Client ID
              </label>
              <input
                id="inapp-oauth-client-id"
                type="text"
                required
                value={oauthClientId}
                onChange={(e) => setOauthClientId(e.target.value)}
                placeholder="1234567890-xxxx.apps.googleusercontent.com"
                className="w-full rounded bg-surface-container-low border border-outline px-3 py-2 font-code text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <div>
              <label
                htmlFor="inapp-oauth-client-secret"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Client Secret (opsional)
              </label>
              <input
                id="inapp-oauth-client-secret"
                type="password"
                value={oauthClientSecret}
                onChange={(e) => setOauthClientSecret(e.target.value)}
                placeholder="GOCSPX-..."
                className="w-full rounded bg-surface-container-low border border-outline px-3 py-2 font-code text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            {oauthFormError && (
              <p className="rounded px-3 py-2 bg-error/15 text-error border border-error/40 font-body text-body-sm">
                {oauthFormError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOauthModalOpen(false)}
                className="px-3 py-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface font-label text-label-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={oauthSaving || !oauthClientId.trim()}
                className="px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
              >
                {oauthSaving ? 'Menyimpan…' : 'Simpan & Hubungkan Drive'}
              </button>
            </div>
          </form>
        </div>
      )}

      {wikiShareOpen && (
        <WikiShareModal
          wikis={state.wikis}
          activeSlug={selectedWikiSlug}
          driveConnected={driveConnected}
          onConnectDrive={handleReconnectOrUpgradeDrive}
          onImportSharedWikis={handleImportSharedWikis}
          onClose={() => setWikiShareOpen(false)}
          onAnnounce={announce}
        />
      )}

      <ProjectManagerModal
        open={projectManagerOpen}
        projects={managedProjects}
        featureCounts={projectFeatureCounts}
        onCreateProject={handleAddManagedProject}
        onUpdateProject={handleUpdateManagedProject}
        onDeleteProject={handleDeleteManagedProject}
        onClose={() => setProjectManagerOpen(false)}
      />

      <AppearanceModal
        open={appearanceOpen}
        appearance={appearance}
        onChange={handleAppearanceChange}
        onClose={() => setAppearanceOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        features={state.features}
        wikis={state.wikis}
        skills={state.skills}
        onClose={() => setPaletteOpen(false)}
        onSelectFeature={(id) => {
          setFeatureFocus({ id, nonce: Date.now() });
          setActiveTab('features');
        }}
        onSelectWiki={(slug) => {
          setSelectedWikiSlug(slug);
          setActiveTab('wiki');
        }}
        onSelectSkill={(id) => {
          setSkillFocus({ id, nonce: Date.now() });
          setActiveTab('skills');
        }}
        onOpenShareWiki={() => setWikiShareOpen(true)}
        onCopySprintSummary={handleCopySprintSummary}
        onCopyAgentsMd={handleCopyAgentsMd}
      />

      {!externalUpdater && <UpdateDialog updater={updater} />}

      <div aria-live="polite" aria-atomic="true" className="sr-only-live">
        {announcement}
      </div>
    </div>
  );
}

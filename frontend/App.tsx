import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { FeaturesView } from './components/FeaturesView';
import { FlamingoLogo } from './components/FlamingoLogo';
import { GraphView } from './components/GraphView';
import { McpConnectView } from './components/McpConnectView';
import { TopBar } from './components/TopBar';
import { UpdateDialog, useAppUpdate } from './components/UpdateNotice';
import { WikiView } from './components/WikiView';
import { WindowTitleControls } from './components/WindowTitleControls';
import type {
  ActiveTab,
  AgentId,
  FeatureItem,
  FeatureStatus,
  FlowmingoWorkspaceState,
  McpServerStatus,
} from './types/flowmingo';
import {
  backupBeforeUpdate,
  getMcpStatus,
  isDesktopRuntime,
  loadPersistedState,
  savePersistedState,
  subscribeWorkspaceUpdates,
} from './utils/desktop';
import { createInitialState, wouldCreateCycle } from './utils/flowmingo';
import { slugify } from './utils/graph';

export default function App() {
  const [state, setState] = useState<FlowmingoWorkspaceState>(createInitialState);
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('features');
  const [selectedWikiSlug, setSelectedWikiSlug] = useState<string | null>(null);
  const [focusedGraphNodeId, setFocusedGraphNodeId] = useState<string | null>(null);
  const [mcpStatus, setMcpStatus] = useState<McpServerStatus>({
    running: false,
    port: 4319,
    endpoint: 'http://127.0.0.1:4319/mcp',
    dataPath: '',
  });
  const [announcement, setAnnouncement] = useState('');

  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    let active = true;
    void loadPersistedState().then((loaded) => {
      if (!active) return;
      if (loaded) {
        setState(loaded);
      }
      setHydrated(true);
    });
    void getMcpStatus().then((status) => {
      if (active) setMcpStatus(status);
    });
    const unsubscribe = subscribeWorkspaceUpdates((next) => {
      setState(next);
      setAnnouncement('Workspace diperbarui oleh AI melalui MCP');
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void savePersistedState(state);
  }, [state, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const onBeforeUnload = () => {
      void savePersistedState(stateRef.current);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hydrated]);

  const handleBeforeUpdateInstall = useCallback(async () => {
    await backupBeforeUpdate(stateRef.current);
  }, []);

  const updater = useAppUpdate(handleBeforeUpdateInstall);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  const desktop = isDesktopRuntime();
  const doneCount = useMemo(
    () => state.features.filter((f) => f.status === 'selesai').length,
    [state.features],
  );

  const handleAddFeature = (input: {
    title: string;
    module: string;
    status: FeatureStatus;
    description: string;
    parentId?: string | null;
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
        status: input.status,
        parentId: validParentId,
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: now,
      };
      return { ...prev, features: [...prev.features, item] };
    });
    announce(`Fitur ${input.title} ditambahkan`);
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

  const handleChangeFeatureParent = (id: string, nextParentId: string | null) => {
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

  const handleUpsertWiki = (page: {
    slug?: string;
    title: string;
    content: string;
    tags: string[];
  }): string => {
    const slug = page.slug ? slugify(page.slug) : slugify(page.title);
    const now = new Date().toISOString();
    setState((prev) => {
      const exists = prev.wikis.some((w) => w.slug === slug);
      const nextPage = {
        slug,
        title: page.title || slug,
        content: page.content,
        tags: page.tags,
        source: 'user' as const,
        updatedAt: now,
      };
      return {
        ...prev,
        wikis: exists
          ? prev.wikis.map((w) => (w.slug === slug ? { ...w, ...nextPage } : w))
          : [nextPage, ...prev.wikis],
      };
    });
    return slug;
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
          description: 'Dipetakan otomatis oleh coding agent melalui MCP tool sync_project_structure.',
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
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {desktop && (
        <div
          data-tauri-drag-region
          className="h-9 w-full pl-3 bg-[#070C1D] border-b border-outline flex items-center justify-between shrink-0 select-none"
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
        onSelectTab={setActiveTab}
      />

      <main className="flex-1 px-gutter-lg sm:px-gutter-xl py-gutter-lg flex flex-col">
        {activeTab === 'features' && (
          <FeaturesView
            projectName={state.projectName}
            features={state.features}
            onAddFeature={handleAddFeature}
            onUpdateFeatureStatus={handleUpdateFeatureStatus}
            onChangeFeatureParent={handleChangeFeatureParent}
            onDeleteFeature={handleDeleteFeature}
            onOpenWikiForFeature={handleOpenWikiForFeature}
            onViewInGraph={(featureId) => {
              setFocusedGraphNodeId(`feature:${featureId}`);
              setActiveTab('graph');
            }}
          />
        )}

        {activeTab === 'graph' && (
          <GraphView
            features={state.features}
            wikis={state.wikis}
            focusedNodeId={focusedGraphNodeId}
            onSelectNodeId={setFocusedGraphNodeId}
            onOpenWikiSlug={(slug) => {
              setSelectedWikiSlug(slug);
              setActiveTab('wiki');
            }}
            onUpdateFeatureStatus={handleUpdateFeatureStatus}
            onOpenFeaturesTab={() => setActiveTab('features')}
          />
        )}

        {activeTab === 'wiki' && (
          <WikiView
            features={state.features}
            wikis={state.wikis}
            activeSlug={selectedWikiSlug}
            onSelectSlug={setSelectedWikiSlug}
            onUpsertWiki={handleUpsertWiki}
            onDeleteWiki={handleDeleteWiki}
            onViewInGraph={(slug) => {
              setFocusedGraphNodeId(`wiki:${slug}`);
              setActiveTab('graph');
            }}
          />
        )}

        {activeTab === 'mcp' && (
          <McpConnectView
            selectedAgent={state.selectedAgent}
            projectName={state.projectName}
            rootPath={state.rootPath}
            mcpStatus={mcpStatus}
            mcpLogs={state.mcpLogs}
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
      </main>

      <UpdateDialog updater={updater} />

      <div aria-live="polite" aria-atomic="true" className="sr-only-live">
        {announcement}
      </div>
    </div>
  );
}

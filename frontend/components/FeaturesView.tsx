import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Cpu,
  FileCode2,
  FileText,
  Film,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  Music,
  Network,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FeatureItem,
  FeaturePriority,
  FeatureStatus,
  ProjectItem,
  ScreenItem,
  SkillItem,
  WikiPage,
} from '../types/flowmingo';
import { copyToClipboard } from '../utils/desktop';
import {
  type FeatureTreeNode,
  filterFeatureTree,
  flattenFeatureOptions,
  formatShortDateId,
  getFeatureProgress,
  nextFeatureStatus,
} from '../utils/flowmingo';
import { buildFeatureWorkPrompt } from '../utils/generators';
import { FeatureDetailModal } from './FeatureDetailModal';
import { detectFileKind, FilePreviewModal } from './FilePreviewModal';
import { useStableCallback } from './TreeItemRow';

// Planning is a large panel most sessions never open.
const PlanningPanel = lazy(() => import('./PlanningPanel').then((m) => ({ default: m.PlanningPanel })));

interface FeaturesViewProps {
  /** Select a feature from outside (command palette); `nonce` re-triggers the same id. */
  focusRequest?: { id: string; nonce: number } | null;
  projectName: string;
  rootPath?: string;
  projects?: ProjectItem[];
  features: FeatureItem[];
  screens?: ScreenItem[];
  wikis?: WikiPage[];
  skills?: SkillItem[];
  onChangeScreens?: (next: ScreenItem[]) => void;
  onConvertScreenToFeature?: (feature: FeatureItem, screenId: string) => void;
  onOpenWikiSlug?: (slug: string) => void;
  onAddFeature: (input: {
    title: string;
    module: string;
    projectId?: string | null;
    status: FeatureStatus;
    description: string;
    parentId?: string | null;
    dueDate?: string;
    priority?: FeaturePriority;
  }) => void;
  onUpdateFeature?: (updated: FeatureItem) => void;
  onUpdateFeatureStatus: (id: string, status: FeatureStatus) => void;
  onChangeFeatureParent?: (id: string, parentId: string | null) => void;
  onDeleteFeature: (id: string) => void;
  onOpenWikiForFeature: (feature: FeatureItem) => void;
  onViewInGraph: (featureId: string) => void;
  onOpenProjectManager?: () => void;
  onCopySprintSummary?: () => void;
}

const STATUS_ORDER: FeatureStatus[] = ['belum', 'proses', 'selesai'];

const STATUS_META: Record<
  FeatureStatus,
  { label: string; pillClass: string; dotClass: string }
> = {
  belum: {
    label: 'Belum',
    pillClass: 'bg-surface-container-highest text-on-surface-variant',
    dotClass: 'bg-outline-variant',
  },
  proses: {
    label: 'Proses',
    pillClass: 'bg-burnt-orange-tint text-on-primary-container',
    dotClass: 'bg-primary',
  },
  selesai: {
    label: 'Selesai',
    pillClass: 'bg-success-container text-on-success-container',
    dotClass: 'bg-success',
  },
};

interface TreeRow {
  node: FeatureTreeNode;
  hasChildren: boolean;
  collapsed: boolean;
}

function fileIcon(file: string) {
  const kind = detectFileKind(file);
  return kind === 'image'
    ? ImageIcon
    : kind === 'video'
      ? Film
      : kind === 'audio'
        ? Music
        : kind === 'pdf'
          ? FileText
          : FileCode2;
}

function fileLabel(file: string) {
  return file.startsWith('data:')
    ? `Lampiran (${detectFileKind(file)})`
    : file.split(/[/\\]/).pop() || file;
}

/** Memoised so typing in search or quick-add does not re-render every row. */
const FeatureRow = memo(function FeatureRow({
  node,
  hasChildren,
  collapsed,
  isSelected,
  todayIso,
  onSelect,
  onEdit,
  onToggleCollapse,
  onChangeStatus,
}: TreeRow & {
  isSelected: boolean;
  todayIso: string;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  onChangeStatus: (id: string, status: FeatureStatus) => void;
}) {
  const feat = node.feature;
  const meta = STATUS_META[feat.status];
  const doneTasks = feat.checklist?.filter((c) => c.done).length ?? 0;
  const overdue =
    feat.dueDate && feat.status !== 'selesai' && feat.dueDate < todayIso;
  return (
    <li
      onClick={() => onSelect(feat.id)}
      className={`offscreen-skip grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_120px_110px_80px] gap-3 items-center min-h-12 px-4 py-1.5 border-b border-outline/60 cursor-pointer transition-colors duration-state-change ${
        isSelected
          ? 'bg-surface-container-high shadow-[inset_3px_0_0_var(--color-primary)]'
          : 'hover:bg-surface-container'
      } ${!node.matchedDirectly ? 'opacity-70' : ''}`}
    >
      <div
        className="flex items-center gap-2 min-w-0"
        style={{ paddingLeft: `${node.depth * 22}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse(feat.id);
            }}
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? `Buka ${node.children.length} sub-fitur dari ${feat.title}`
                : `Tutup sub-fitur dari ${feat.title}`
            }
            className="inline-flex items-center justify-center w-6 h-6 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest cursor-pointer shrink-0"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span
            aria-hidden="true"
            className={`shrink-0 ${node.depth > 0 ? 'w-6 flex justify-center' : 'w-6'}`}
          >
            {node.depth > 0 && <span className="block w-3 h-px bg-outline-variant" />}
          </span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(feat.id);
          }}
          onDoubleClick={() => onEdit(feat.id)}
          aria-current={isSelected ? 'true' : undefined}
          className={`min-w-0 truncate text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded ${
            node.depth === 0
              ? 'font-title text-title-sm text-on-surface'
              : 'font-body text-body-md text-on-surface/90'
          }`}
        >
          {feat.title}
        </button>
        {feat.source === 'mcp' && (
          <Cpu
            className="w-3.5 h-3.5 text-primary shrink-0"
            aria-label="Diperbarui lewat MCP"
          />
        )}
        {feat.priority === 'tinggi' && (
          <span className="shrink-0 px-1.5 rounded font-code text-[10px] uppercase bg-error/15 text-error">
            tinggi
          </span>
        )}
        {overdue && (
          <span className="shrink-0 px-1.5 rounded font-code text-[10px] bg-error/15 text-error">
            lewat {formatShortDateId(feat.dueDate ?? '')}
          </span>
        )}
        {feat.checklist && feat.checklist.length > 0 && (
          <span className="hidden sm:inline-flex shrink-0 items-center gap-1 font-code text-[11px] text-on-surface-variant">
            <CheckSquare className="w-3 h-3" aria-hidden="true" />
            {doneTasks}/{feat.checklist.length}
          </span>
        )}
      </div>
      <span className="hidden md:block truncate font-body text-body-sm text-on-surface-variant">
        {feat.module}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onChangeStatus(feat.id, nextFeatureStatus(feat.status));
        }}
        title="Klik untuk ubah status (Belum → Proses → Selesai)"
        className={`justify-self-start px-2.5 py-0.5 rounded-full font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${meta.pillClass}`}
      >
        {meta.label}
      </button>
      <span className="hidden md:block font-code text-[12px] text-on-surface-variant tabular-nums">
        {node.subtreeStats.total > 0
          ? `${node.subtreeStats.done}/${node.subtreeStats.total}`
          : ''}
      </span>
    </li>
  );
});

export function FeaturesView({
  focusRequest = null,
  projectName,
  rootPath = '',
  projects = [],
  features,
  screens = [],
  wikis = [],
  skills = [],
  onChangeScreens,
  onConvertScreenToFeature,
  onOpenWikiSlug,
  onAddFeature,
  onUpdateFeature,
  onUpdateFeatureStatus,
  onChangeFeatureParent,
  onDeleteFeature,
  onOpenWikiForFeature,
  onViewInGraph,
  onOpenProjectManager,
  onCopySprintSummary,
}: FeaturesViewProps) {
  const [query, setQuery] = useState('');
  const [featureViewMode, setFeatureViewMode] = useState<'tree' | 'planning'>('tree');
  const [statusFilter, setStatusFilter] = useState<FeatureStatus | 'semua'>('semua');
  const [moduleFilter, setModuleFilter] = useState<string>('semua');
  const [projectFilter, setProjectFilter] = useState<string>('semua');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(focusRequest?.id ?? null);
  useEffect(() => {
    if (focusRequest) setSelectedId(focusRequest.id);
  }, [focusRequest]);
  const [copiedFeatureId, setCopiedFeatureId] = useState<string | null>(null);
  const [editingFeatureId, setEditingFeatureId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [newModule, setNewModule] = useState('Umum');
  const [newProjectId, setNewProjectId] = useState<string>(projects[0]?.id ?? '');
  const [newStatus, setNewStatus] = useState<FeatureStatus>('belum');
  const [newPriority, setNewPriority] = useState<FeaturePriority>('sedang');
  const [newDueDate, setNewDueDate] = useState('');
  const [newParentId, setNewParentId] = useState<string>('');
  const [newDescription, setNewDescription] = useState('');

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const todayIso = new Date().toISOString().slice(0, 10);

  const projectMap = useMemo(() => {
    const map = new Map<string, ProjectItem>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const effectiveNewProjectId =
    newProjectId && projectMap.has(newProjectId)
      ? newProjectId
      : (projects[0]?.id ?? '');

  const editingFeature = editingFeatureId
    ? features.find((f) => f.id === editingFeatureId) ?? null
    : null;

  const modules = useMemo(() => {
    const set = new Set<string>(['semua']);
    for (const f of features) {
      if (f.module.trim()) set.add(f.module.trim());
    }
    return [...set];
  }, [features]);

  const scopedFeatures = useMemo(() => {
    if (projectFilter === 'semua') return features;
    return features.filter((f) => (f.projectId ?? '') === projectFilter);
  }, [features, projectFilter]);

  const progress = useMemo(() => getFeatureProgress(scopedFeatures), [scopedFeatures]);
  const treeNodes = useMemo(
    () => filterFeatureTree(scopedFeatures, query, statusFilter, moduleFilter),
    [scopedFeatures, query, statusFilter, moduleFilter],
  );
  const parentOptions = useMemo(() => flattenFeatureOptions(features), [features]);
  const selectedParentFeature = useMemo(
    () => (newParentId ? features.find((f) => f.id === newParentId) ?? null : null),
    [features, newParentId],
  );
  const rootCount = useMemo(() => features.filter((f) => !f.parentId).length, [features]);

  const collapsibleIds = useMemo(() => {
    const ids: string[] = [];
    function collect(nodes: FeatureTreeNode[]) {
      for (const n of nodes) {
        if (n.children.length > 0) {
          ids.push(n.feature.id);
          collect(n.children);
        }
      }
    }
    collect(treeNodes);
    return ids;
  }, [treeNodes]);

  const rows = useMemo(() => {
    const out: TreeRow[] = [];
    function walk(nodes: FeatureTreeNode[]) {
      for (const node of nodes) {
        const hasChildren = node.children.length > 0;
        const collapsed = Boolean(collapsedIds[node.feature.id]);
        out.push({ node, hasChildren, collapsed });
        if (hasChildren && !collapsed) walk(node.children);
      }
    }
    walk(treeNodes);
    return out;
  }, [treeNodes, collapsedIds]);

  const nodeById = useMemo(() => {
    const map = new Map<string, FeatureTreeNode>();
    function walk(nodes: FeatureTreeNode[]) {
      for (const n of nodes) {
        map.set(n.feature.id, n);
        walk(n.children);
      }
    }
    walk(treeNodes);
    return map;
  }, [treeNodes]);

  const selectedFeature =
    (selectedId ? features.find((f) => f.id === selectedId) : null) ??
    rows[0]?.node.feature ??
    null;
  const selectedNode = selectedFeature ? nodeById.get(selectedFeature.id) ?? null : null;
  const selectedChildren = selectedFeature
    ? features.filter((f) => f.parentId === selectedFeature.id)
    : [];
  const selectedAncestors = useMemo(() => {
    if (!selectedFeature) return [] as FeatureItem[];
    const chain: FeatureItem[] = [];
    const seen = new Set<string>();
    let cur = selectedFeature.parentId
      ? features.find((f) => f.id === selectedFeature.parentId)
      : undefined;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? features.find((f) => f.id === cur?.parentId) : undefined;
    }
    return chain;
  }, [features, selectedFeature]);

  useEffect(() => {
    if (selectedId && !features.some((f) => f.id === selectedId)) {
      setSelectedId(null);
    }
  }, [features, selectedId]);

  function toggleCollapse(id: string) {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const handleRowToggle = useStableCallback(toggleCollapse);
  const handleRowStatus = useStableCallback(onUpdateFeatureStatus);

  const allExpanded = collapsibleIds.every((id) => !collapsedIds[id]);

  function handleToggleAll() {
    if (allExpanded) {
      const next: Record<string, boolean> = {};
      for (const id of collapsibleIds) next[id] = true;
      setCollapsedIds(next);
    } else {
      setCollapsedIds({});
    }
  }

  function focusQuickAdd() {
    titleInputRef.current?.focus();
    titleInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function handleNewRoot() {
    setNewParentId('');
    focusQuickAdd();
  }

  function handleStartSubFeature(parent: FeatureItem) {
    setNewParentId(parent.id);
    if (parent.module.trim()) setNewModule(parent.module.trim());
    if (parent.projectId) setNewProjectId(parent.projectId);
    setCollapsedIds((prev) => {
      const next = { ...prev };
      delete next[parent.id];
      return next;
    });
    focusQuickAdd();
  }

  function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    onAddFeature({
      title: cleanTitle,
      module: newModule.trim() || 'Umum',
      projectId: effectiveNewProjectId || null,
      status: newStatus,
      description: newDescription.trim(),
      parentId: newParentId || null,
      dueDate: newDueDate || undefined,
      priority: newPriority,
    });
    if (newParentId) {
      setCollapsedIds((prev) => {
        const next = { ...prev };
        delete next[newParentId];
        return next;
      });
    }
    setNewTitle('');
    setNewDescription('');
    setNewDueDate('');
    setNewPriority('sedang');
    setNewStatus('belum');
  }

  function handleCopyPrompt(feat: FeatureItem) {
    const prompt = buildFeatureWorkPrompt(feat, features, wikis, skills);
    void copyToClipboard(prompt);
    setCopiedFeatureId(feat.id);
    window.setTimeout(
      () => setCopiedFeatureId((cur) => (cur === feat.id ? null : cur)),
      1800,
    );
  }

  const filterPills: { id: FeatureStatus | 'semua'; label: string; count: number; dot: string }[] = [
    { id: 'semua', label: 'Semua', count: progress.total, dot: 'bg-on-surface' },
    { id: 'selesai', label: 'Selesai', count: progress.done, dot: STATUS_META.selesai.dotClass },
    { id: 'proses', label: 'Proses', count: progress.inProgress, dot: STATUS_META.proses.dotClass },
    { id: 'belum', label: 'Belum', count: progress.todo, dot: STATUS_META.belum.dotClass },
  ];

  const fieldClass =
    'rounded-md bg-surface-container-low border border-outline px-2.5 h-9 font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
  const ghostBtn =
    'inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-md border border-outline-variant bg-surface-container text-on-surface font-label text-label-md hover:border-primary/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

  const viewModeToggle = onChangeScreens ? (
    <div
      role="group"
      aria-label="Mode tampilan tab Fitur"
      className="inline-flex items-center rounded-md bg-surface-container border border-outline h-10 px-1 shrink-0"
    >
      <button
        type="button"
        aria-pressed={featureViewMode === 'tree'}
        onClick={() => setFeatureViewMode('tree')}
        className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded font-label text-label-sm cursor-pointer transition-colors ${
          featureViewMode === 'tree'
            ? 'bg-primary text-on-primary'
            : 'text-on-surface-variant hover:text-on-surface'
        }`}
      >
        <span>Pohon Fitur</span>
        <span className="font-code text-[10px] opacity-80">{features.length}</span>
      </button>
      <button
        type="button"
        aria-pressed={featureViewMode === 'planning'}
        onClick={() => setFeatureViewMode('planning')}
        className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded font-label text-label-sm cursor-pointer transition-colors ${
          featureViewMode === 'planning'
            ? 'bg-primary text-on-primary'
            : 'text-on-surface-variant hover:text-on-surface'
        }`}
      >
        <Layers className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Planning</span>
        <span className="font-code text-[10px] opacity-80">{screens.length}</span>
      </button>
    </div>
  ) : null;

  if (featureViewMode === 'planning' && onChangeScreens) {
    return (
      <div className="w-full flex flex-col gap-gutter-sm h-full min-h-0">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">
              Fitur · Planning Mode
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              {projectName} · {screens.length} screen (page, modal, drawer, komponen)
            </p>
          </div>
          {viewModeToggle}
        </div>
        <div className="flex-1 min-h-0 flex">
          <Suspense fallback={null}>
          <PlanningPanel
            projectName={projectName}
            projects={projects}
            features={features}
            wikis={wikis}
            screens={screens}
            onChangeScreens={onChangeScreens}
            onConvertScreenToFeature={onConvertScreenToFeature}
            onOpenWikiSlug={onOpenWikiSlug}
          />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col lg:flex-row gap-gutter-lg lg:h-full lg:min-h-0">
      {/* ───────── Main column ───────── */}
      <div className="flex-1 min-w-0 flex flex-col gap-gutter-md lg:overflow-y-auto flow-scroll lg:pr-1 pb-gutter-md">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div className="flex-1 min-w-[190px]">
            <h1 className="font-headline text-headline-md text-on-surface">Fitur</h1>
            <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
              {projectName} · {features.length} fitur dalam {rootCount} root
            </p>
          </div>
          {viewModeToggle}
          {onOpenProjectManager && (
            <button
              type="button"
              onClick={onOpenProjectManager}
              title="Kelola proyek"
              aria-label={`Kelola proyek (${projects.length})`}
              className={ghostBtn}
            >
              <FolderKanban className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="hidden xl:inline">Proyek ({projects.length})</span>
            </button>
          )}
          {onCopySprintSummary && (
            <button
              type="button"
              onClick={onCopySprintSummary}
              title="Salin ringkasan progres proyek dalam format Markdown"
              aria-label="Salin rekap Markdown"
              className={ghostBtn}
            >
              <Copy className="w-4 h-4" aria-hidden="true" />
              <span className="hidden xl:inline">Rekap MD</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleNewRoot}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Fitur baru</span>
          </button>
        </div>

        {/* Progress + status filter */}
        <section
          aria-label="Ringkasan fitur proyek"
          className="rounded-lg bg-surface-container border border-outline px-gutter-md py-gutter-sm flex flex-wrap items-center gap-gutter-sm"
        >
          <div className="flex items-baseline gap-2 mr-auto whitespace-nowrap">
            <span className="font-headline text-headline-md text-on-surface tabular-nums">
              {progress.percent}%
            </span>
            <span className="font-body text-body-sm text-on-surface-variant">
              {progress.done} dari {progress.total} fitur selesai
            </span>
          </div>
          <div
            className="order-last basis-full flex h-1.5 rounded-full overflow-hidden gap-0.5 bg-surface-container-low"
            role="img"
            aria-label={`${progress.done} selesai, ${progress.inProgress} proses, ${progress.todo} belum`}
          >
            {progress.done > 0 && <div className="bg-success" style={{ flex: progress.done }} />}
            {progress.inProgress > 0 && (
              <div className="bg-primary" style={{ flex: progress.inProgress }} />
            )}
            {progress.todo > 0 && (
              <div className="bg-outline-variant" style={{ flex: progress.todo }} />
            )}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter status fitur">
            {filterPills.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border font-label text-label-md cursor-pointer transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    active
                      ? 'bg-surface-container-highest border-on-surface-variant text-on-surface'
                      : 'border-outline-variant text-on-surface hover:border-on-surface-variant'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${pill.dot}`} aria-hidden="true" />
                  <span>{pill.label}</span>
                  <span className="text-on-surface-variant tabular-nums">{pill.count}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div className="relative flex-1 min-w-[220px]">
            <label htmlFor="feature-search-input" className="sr-only-live">
              Cari fitur
            </label>
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="feature-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari fitur, modul, atau file…"
              className="w-full h-10 rounded-md bg-surface-container-low border border-outline pl-9 pr-3 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
          {projects.length > 1 && (
            <>
              <label htmlFor="project-filter-select" className="sr-only-live">
                Filter proyek
              </label>
              <select
                id="project-filter-select"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className={`${fieldClass} h-10`}
              >
                <option value="semua">Semua proyek</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <label htmlFor="module-filter-select" className="sr-only-live">
            Filter modul
          </label>
          <select
            id="module-filter-select"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className={`${fieldClass} h-10`}
          >
            {modules.map((m) => (
              <option key={m} value={m}>
                {m === 'semua' ? 'Semua modul' : m}
              </option>
            ))}
          </select>
          {collapsibleIds.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-md border border-outline text-on-surface-variant hover:text-on-surface font-label text-label-md cursor-pointer"
            >
              {allExpanded ? (
                <ChevronsDownUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronsUpDown className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{allExpanded ? 'Lipat semua' : 'Buka semua'}</span>
            </button>
          )}
        </div>

        {/* Tree list */}
        <section
          aria-label="Pohon fitur"
          className="shrink-0 rounded-lg border border-outline bg-surface-container-low overflow-hidden"
        >
          <div className="hidden md:grid grid-cols-[minmax(0,1fr)_120px_110px_80px] gap-3 px-4 py-2.5 border-b border-outline font-label text-[11px] uppercase tracking-wider text-on-surface-variant">
            <span>Nama fitur</span>
            <span>Modul</span>
            <span>Status</span>
            <span>Sub</span>
          </div>

          {rows.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="font-title text-title-sm text-on-surface">
                Belum ada fitur yang cocok dengan filter ini
              </p>
              <p className="font-body text-body-sm text-on-surface-variant mt-1">
                Tambahkan fitur di bawah, atau sinkronkan langsung dari AI via MCP.
              </p>
            </div>
          ) : (
            <ul aria-label="Daftar fitur">
              {rows.map(({ node, hasChildren, collapsed }) => (
                <FeatureRow
                  key={node.feature.id}
                  node={node}
                  hasChildren={hasChildren}
                  collapsed={collapsed}
                  isSelected={selectedFeature?.id === node.feature.id}
                  todayIso={todayIso}
                  onSelect={setSelectedId}
                  onEdit={setEditingFeatureId}
                  onToggleCollapse={handleRowToggle}
                  onChangeStatus={handleRowStatus}
                />
              ))}
            </ul>
          )}

          {/* Quick add */}
          <form
            onSubmit={handleQuickAdd}
            aria-label="Tambah fitur atau sub-fitur baru"
            className="flex flex-col gap-2 px-4 py-2.5 bg-surface-container-low"
          >
            <div className="flex items-center gap-2 min-h-9">
              <Plus className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              {selectedParentFeature && (
                <span className="inline-flex items-center gap-1 shrink-0 max-w-[45%] pl-2 pr-1 py-0.5 rounded-full bg-burnt-orange-tint text-on-primary-container font-label text-label-sm">
                  <span className="truncate">di bawah {selectedParentFeature.title}</span>
                  <button
                    type="button"
                    onClick={() => setNewParentId('')}
                    aria-label="Batalkan induk, buat sebagai fitur root"
                    className="p-0.5 rounded-full hover:bg-on-primary-container/15 cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </span>
              )}
              <label htmlFor="quick-feature-title" className="sr-only-live">
                Nama fitur atau sub-fitur baru
              </label>
              <input
                ref={titleInputRef}
                id="quick-feature-title"
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  selectedParentFeature
                    ? 'Nama sub-fitur, lalu Enter'
                    : 'Ketik nama fitur root, lalu Enter'
                }
                className="flex-1 min-w-0 h-9 bg-transparent font-body text-body-md text-on-surface placeholder:text-on-surface-variant/70 focus-visible:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowAddOptions((v) => !v)}
                aria-expanded={showAddOptions}
                aria-label="Opsi fitur baru"
                title="Opsi: modul, status, prioritas, tenggat"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-md cursor-pointer ${
                  showAddOptions
                    ? 'bg-surface-container-highest text-on-surface'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="submit"
                disabled={!newTitle.trim()}
                className="h-9 px-3 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Tambah
              </button>
            </div>
            {showAddOptions && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <label htmlFor="quick-feature-parent" className="sr-only-live">
                  Induk fitur
                </label>
                <select
                  id="quick-feature-parent"
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className={`${fieldClass} max-w-[220px]`}
                >
                  <option value="">Root (fitur utama)</option>
                  {parentOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {`${'— '.repeat(opt.depth)}${opt.label}`}
                    </option>
                  ))}
                </select>
                {projects.length > 0 && (
                  <>
                    <label htmlFor="quick-feature-project" className="sr-only-live">
                      Proyek
                    </label>
                    <select
                      id="quick-feature-project"
                      value={effectiveNewProjectId}
                      onChange={(e) => setNewProjectId(e.target.value)}
                      className={`${fieldClass} max-w-[170px]`}
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <label htmlFor="quick-feature-module" className="sr-only-live">
                  Modul
                </label>
                <input
                  id="quick-feature-module"
                  type="text"
                  value={newModule}
                  onChange={(e) => setNewModule(e.target.value)}
                  placeholder="Modul"
                  className={`${fieldClass} w-28`}
                />
                <label htmlFor="quick-feature-status" className="sr-only-live">
                  Status awal
                </label>
                <select
                  id="quick-feature-status"
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as FeatureStatus)}
                  className={fieldClass}
                >
                  {STATUS_ORDER.map((st) => (
                    <option key={st} value={st}>
                      {STATUS_META[st].label}
                    </option>
                  ))}
                </select>
                <label htmlFor="quick-feature-priority" className="sr-only-live">
                  Prioritas
                </label>
                <select
                  id="quick-feature-priority"
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as FeaturePriority)}
                  className={fieldClass}
                >
                  <option value="rendah">Prioritas rendah</option>
                  <option value="sedang">Prioritas sedang</option>
                  <option value="tinggi">Prioritas tinggi</option>
                </select>
                <label htmlFor="quick-feature-due" className="sr-only-live">
                  Tenggat
                </label>
                <input
                  id="quick-feature-due"
                  type="date"
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  title="Tenggat (opsional)"
                  className={`${fieldClass} font-code`}
                />
                <label htmlFor="quick-feature-desc" className="sr-only-live">
                  Catatan singkat
                </label>
                <input
                  id="quick-feature-desc"
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Catatan / kriteria selesai (opsional)"
                  className={`${fieldClass} flex-1 min-w-[200px] font-body`}
                />
              </div>
            )}
          </form>
        </section>
      </div>

      {/* ───────── Detail panel ───────── */}
      <aside
        aria-label="Detail fitur"
        className="lg:w-[360px] xl:w-[380px] shrink-0 rounded-lg border border-outline bg-surface-container-low p-gutter-lg flex flex-col gap-gutter-md lg:overflow-y-auto flow-scroll"
      >
        {!selectedFeature ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-10">
            <p className="font-title text-title-sm text-on-surface">Belum ada fitur dipilih</p>
            <p className="font-body text-body-sm text-on-surface-variant">
              Pilih fitur di daftar untuk melihat detail dan aksinya.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <nav aria-label="Induk fitur" className="font-label text-label-sm text-on-surface-variant truncate">
                {selectedAncestors.length === 0 ? (
                  <span>
                    Fitur root
                    {selectedNode && selectedNode.subtreeStats.total > 0
                      ? ` · ${selectedNode.subtreeStats.done}/${selectedNode.subtreeStats.total} sub-fitur selesai`
                      : ''}
                  </span>
                ) : (
                  selectedAncestors.map((a, i) => (
                    <span key={a.id}>
                      {i > 0 && ' › '}
                      <button
                        type="button"
                        onClick={() => setSelectedId(a.id)}
                        className="hover:text-primary cursor-pointer"
                      >
                        {a.title}
                      </button>
                    </span>
                  ))
                )}
              </nav>
              <h2 className="font-headline text-[22px] leading-tight text-on-surface break-words">
                {selectedFeature.title}
              </h2>
            </div>

            <div
              role="group"
              aria-label="Ubah status"
              className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-surface border border-outline"
            >
              {STATUS_ORDER.map((st) => {
                const active = selectedFeature.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateFeatureStatus(selectedFeature.id, st)}
                    className={`h-9 rounded-md font-label text-label-md cursor-pointer transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      active
                        ? STATUS_META[st].pillClass
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {STATUS_META[st].label}
                  </button>
                );
              })}
            </div>

            {selectedFeature.description ? (
              <p className="font-body text-body-md text-on-surface/85 leading-relaxed whitespace-pre-line">
                {selectedFeature.description}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setEditingFeatureId(selectedFeature.id)}
                className="self-start font-body text-body-sm text-on-surface-variant hover:text-primary cursor-pointer"
              >
                + Tambah deskripsi
              </button>
            )}

            <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2.5 font-body text-body-sm">
              <dt className="text-on-surface-variant">Modul</dt>
              <dd className="text-on-surface">{selectedFeature.module || '—'}</dd>
              {selectedFeature.projectId && projectMap.get(selectedFeature.projectId) && (
                <>
                  <dt className="text-on-surface-variant">Proyek</dt>
                  <dd className="flex items-center gap-1.5 text-on-surface">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          projectMap.get(selectedFeature.projectId)?.color || '#F97316',
                      }}
                    />
                    {projectMap.get(selectedFeature.projectId)?.name}
                  </dd>
                </>
              )}
              {selectedFeature.priority && (
                <>
                  <dt className="text-on-surface-variant">Prioritas</dt>
                  <dd className="text-on-surface capitalize">{selectedFeature.priority}</dd>
                </>
              )}
              {(selectedFeature.startDate || selectedFeature.dueDate) && (
                <>
                  <dt className="text-on-surface-variant">Jadwal</dt>
                  <dd
                    className={`font-code text-[12px] ${
                      selectedFeature.dueDate &&
                      selectedFeature.status !== 'selesai' &&
                      selectedFeature.dueDate < todayIso
                        ? 'text-error'
                        : 'text-on-surface'
                    }`}
                  >
                    {selectedFeature.startDate
                      ? formatShortDateId(selectedFeature.startDate)
                      : '…'}{' '}
                    →{' '}
                    {selectedFeature.dueDate ? formatShortDateId(selectedFeature.dueDate) : '…'}
                  </dd>
                </>
              )}
              {selectedFeature.checklist && selectedFeature.checklist.length > 0 && (
                <>
                  <dt className="text-on-surface-variant">Checklist</dt>
                  <dd>
                    <button
                      type="button"
                      onClick={() => setEditingFeatureId(selectedFeature.id)}
                      className="inline-flex items-center gap-1.5 text-on-surface hover:text-primary cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                      {selectedFeature.checklist.filter((c) => c.done).length}/
                      {selectedFeature.checklist.length} tugas
                    </button>
                  </dd>
                </>
              )}
              <dt className="text-on-surface-variant">Sumber</dt>
              <dd className="text-on-surface">
                {selectedFeature.source === 'mcp' ? 'AI via MCP' : 'Manual'}
              </dd>
              {onChangeFeatureParent && (
                <>
                  <dt className="text-on-surface-variant">
                    <label htmlFor="detail-parent-select">Induk</label>
                  </dt>
                  <dd>
                    <select
                      id="detail-parent-select"
                      value={selectedFeature.parentId ?? ''}
                      onChange={(e) =>
                        onChangeFeatureParent(selectedFeature.id, e.target.value || null)
                      }
                      className={`${fieldClass} w-full`}
                    >
                      <option value="">Root</option>
                      {flattenFeatureOptions(features, selectedFeature.id).map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {`${'— '.repeat(opt.depth)}${opt.label}`}
                        </option>
                      ))}
                    </select>
                  </dd>
                </>
              )}
            </dl>

            {selectedFeature.files.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <h3 className="font-label text-label-sm text-on-surface-variant">
                  File ({selectedFeature.files.length})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {selectedFeature.files.slice(0, 10).map((file) => {
                    const FIcon = fileIcon(file);
                    return (
                      <button
                        key={file}
                        type="button"
                        onClick={() => setPreviewFile(file)}
                        title={`Pratinjau ${file}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-container-high border border-outline hover:border-primary font-code text-[11px] text-on-surface cursor-pointer"
                      >
                        <FIcon className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                        <span className="max-w-[180px] truncate">{fileLabel(file)}</span>
                      </button>
                    );
                  })}
                  {selectedFeature.files.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setEditingFeatureId(selectedFeature.id)}
                      className="px-2 py-1 rounded-md border border-outline font-code text-[11px] text-primary cursor-pointer"
                    >
                      +{selectedFeature.files.length - 10}
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedChildren.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <h3 className="font-label text-label-sm text-on-surface-variant">
                  Sub-fitur ({selectedChildren.length})
                </h3>
                <ul className="flex flex-col gap-1">
                  {selectedChildren.map((child) => (
                    <li key={child.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(child.id)}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md bg-surface-container hover:bg-surface-container-high text-left cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${STATUS_META[child.status].dotClass}`}
                        />
                        <span className="flex-1 min-w-0 truncate font-body text-body-sm text-on-surface">
                          {child.title}
                        </span>
                        <span className="font-label text-[11px] text-on-surface-variant">
                          {STATUS_META[child.status].label}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleCopyPrompt(selectedFeature)}
                title="Salin prompt konteks fitur + Wiki + Skill untuk dikerjakan AI"
                className="inline-flex items-center justify-center gap-2 h-11 rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {copiedFeatureId === selectedFeature.id ? (
                  <Check className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {copiedFeatureId === selectedFeature.id ? 'Prompt tersalin' : 'Salin Prompt AI'}
                </span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleStartSubFeature(selectedFeature)}
                  className={ghostBtn}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Sub-fitur</span>
                </button>
                {onUpdateFeature && (
                  <button
                    type="button"
                    onClick={() => setEditingFeatureId(selectedFeature.id)}
                    className={ghostBtn}
                  >
                    <Pencil className="w-4 h-4" aria-hidden="true" />
                    <span>Edit detail</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenWikiForFeature(selectedFeature)}
                  className={ghostBtn}
                >
                  <BookOpen className="w-4 h-4" aria-hidden="true" />
                  <span>{selectedFeature.wikiSlug ? 'Buka Wiki' : 'Buat Wiki'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onViewInGraph(selectedFeature.id)}
                  className={ghostBtn}
                >
                  <Network className="w-4 h-4" aria-hidden="true" />
                  <span>Lihat di Graph</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onDeleteFeature(selectedFeature.id)}
              className="mt-auto self-start inline-flex items-center gap-1.5 h-10 px-1 font-label text-label-md text-error hover:underline cursor-pointer"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Hapus fitur ini</span>
            </button>
          </>
        )}
      </aside>

      {editingFeature && onUpdateFeature && (
        <FeatureDetailModal
          feature={editingFeature}
          allFeatures={features}
          projects={projects}
          rootPath={rootPath}
          onSave={onUpdateFeature}
          onDelete={onDeleteFeature}
          onClose={() => setEditingFeatureId(null)}
        />
      )}

      <FilePreviewModal
        filePath={previewFile}
        rootPath={rootPath}
        onClose={() => setPreviewFile(null)}
      />
    </div>
  );
}

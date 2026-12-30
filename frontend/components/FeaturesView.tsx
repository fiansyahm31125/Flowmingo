import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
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
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Music,
  Network,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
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
  buildFeatureTree,
  type FeatureTreeNode,
  filterFeatureTree,
  flattenFeatureOptions,
  formatShortDateId,
  getFeatureAncestors,
  getFeatureProgress,
  nextFeatureStatus,
} from '../utils/flowmingo';
import { buildFeatureWorkPrompt } from '../utils/generators';
import {
  countScreenAnnotations,
  getAssetImageUrl,
  getPrimaryAsset,
  SCREEN_STATUS_LABELS,
  SCREEN_TYPE_LABELS,
} from '../utils/planning';
import { FeatureDetailModal } from './FeatureDetailModal';
import { detectFileKind, FilePreviewModal } from './FilePreviewModal';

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
  const [statusFilter, setStatusFilter] = useState<FeatureStatus | 'semua'>('semua');
  const [moduleFilter, setModuleFilter] = useState<string>('semua');
  const [projectFilter, setProjectFilter] = useState<string>('semua');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(focusRequest?.id ?? null);
  const [screenFocus, setScreenFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [boardTab, setBoardTab] = useState<'ringkasan' | 'prd' | 'roadmap' | 'task'>('ringkasan');
  const [taskRootFilter, setTaskRootFilter] = useState<string>('semua');
  const [copiedPrd, setCopiedPrd] = useState(false);
  const planningRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!focusRequest) return;
    setSelectedId(focusRequest.id);
    const ancestors = getFeatureAncestors(focusRequest.id, features);
    if (ancestors.length > 0) {
      setCollapsedIds((prev) => {
        const next = { ...prev };
        for (const a of ancestors) delete next[a.id];
        return next;
      });
    }
    // features dibaca pada saat request masuk; sengaja tidak ikut dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // ───────── Papan gabungan Fitur + Planning (Perencanaan → Prototipe → Implementasi) ─────────
  const linkedScreens = selectedFeature
    ? screens.filter((s) => s.featureIds.includes(selectedFeature.id))
    : [];
  const sameModuleScreens =
    selectedFeature && linkedScreens.length === 0
      ? screens.filter(
          (s) => s.module.trim().toLowerCase() === selectedFeature.module.trim().toLowerCase(),
        )
      : [];
  const stageScreens = selectedFeature
    ? linkedScreens.length > 0
      ? linkedScreens
      : sameModuleScreens
    : screens;
  const selectedChecklist = selectedFeature?.checklist ?? [];
  const checklistDone = selectedChecklist.filter((c) => c.done).length;
  const childrenDone = selectedChildren.filter((c) => c.status === 'selesai').length;
  const taskDone = selectedChecklist.length > 0 ? checklistDone : childrenDone;
  const taskTotal = selectedChecklist.length > 0 ? selectedChecklist.length : selectedChildren.length;

  // ───────── Ringkasan / PRD / Task (adaptasi referensi dari data yang sudah ada) ─────────
  const prdRoots = useMemo(() => buildFeatureTree(scopedFeatures), [scopedFeatures]);
  const rootTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of features) {
      const ancestors = getFeatureAncestors(f.id, features);
      map.set(f.id, ancestors[0]?.title ?? f.title);
    }
    return map;
  }, [features]);

  type BoardTask = {
    key: string;
    title: string;
    subtitle: string;
    rootId: string;
    rootTitle: string;
    column: FeatureStatus;
    kind: 'checklist' | 'subfitur';
    featureId: string;
    itemId?: string;
    priority?: FeaturePriority;
    dueDate?: string;
    done?: boolean;
    status?: FeatureStatus;
  };

  const allTasks = useMemo<BoardTask[]>(() => {
    const needle = query.trim().toLowerCase();
    const out: BoardTask[] = [];
    for (const f of scopedFeatures) {
      const rootTitle = rootTitleById.get(f.id) ?? f.title;
      const rootId = getFeatureAncestors(f.id, features)[0]?.id ?? f.id;
      if (taskRootFilter !== 'semua' && rootId !== taskRootFilter) continue;
      for (const item of f.checklist ?? []) {
        const column: FeatureStatus = item.done
          ? 'selesai'
          : f.status === 'proses'
            ? 'proses'
            : 'belum';
        out.push({
          key: `chk:${f.id}:${item.id}`,
          title: item.text,
          subtitle: f.title,
          rootId,
          rootTitle,
          column,
          kind: 'checklist',
          featureId: f.id,
          itemId: item.id,
          priority: f.priority,
          dueDate: item.dueDate,
          done: item.done,
        });
      }
      if (f.parentId) {
        out.push({
          key: `sub:${f.id}`,
          title: f.title,
          subtitle: rootTitle,
          rootId,
          rootTitle,
          column: f.status,
          kind: 'subfitur',
          featureId: f.id,
          priority: f.priority,
          dueDate: f.dueDate,
          status: f.status,
        });
      }
    }
    if (!needle) return out;
    return out.filter(
      (t) =>
        t.title.toLowerCase().includes(needle) || t.subtitle.toLowerCase().includes(needle),
    );
  }, [scopedFeatures, features, query, taskRootFilter, rootTitleById]);

  const taskCounts = useMemo(
    () => ({
      belum: allTasks.filter((t) => t.column === 'belum').length,
      proses: allTasks.filter((t) => t.column === 'proses').length,
      selesai: allTasks.filter((t) => t.column === 'selesai').length,
    }),
    [allTasks],
  );
  const subFeatureCount = scopedFeatures.filter((f) => Boolean(f.parentId)).length;
  const latestFeatureDate = features.reduce<string | null>((acc, f) => {
    const d = typeof f.updatedAt === 'string' ? f.updatedAt.slice(0, 10) : '';
    return d && (!acc || d > acc) ? d : acc;
  }, null);
  const topModules = useMemo(() => [...new Set(scopedFeatures.map((f) => f.module.trim()).filter(Boolean))].slice(0, 4), [scopedFeatures]);
  const prdLinkedDocs = useMemo(() => {
    const seen = new Set<string>();
    const docs: { slug: string; title: string; feature: FeatureItem }[] = [];
    for (const f of scopedFeatures) {
      if (!f.wikiSlug || seen.has(f.wikiSlug)) continue;
      const wiki = wikis.find((w) => w.slug === f.wikiSlug);
      if (!wiki) continue;
      seen.add(f.wikiSlug);
      docs.push({ slug: f.wikiSlug, title: wiki.title, feature: f });
    }
    return docs;
  }, [scopedFeatures, wikis]);

  function handleToggleTaskChecklist(featureId: string, itemId: string) {
    const feat = features.find((f) => f.id === featureId);
    if (!feat || !onUpdateFeature || !feat.checklist) return;
    onUpdateFeature({
      ...feat,
      checklist: feat.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)),
    });
  }

  function priorityBars(priority?: FeaturePriority) {
    const active = priority === 'tinggi' ? 3 : priority === 'rendah' ? 1 : 2;
    return (
      <span className="inline-flex items-end gap-[2px]" aria-hidden="true" title={`Prioritas ${priority ?? 'sedang'}`}>
        {[5, 8, 11].map((h, i) => (
          <span
            key={h}
            style={{ height: `${h}px` }}
            className={`w-[3px] rounded-sm ${i < active ? 'bg-primary' : 'bg-outline-variant'}`}
          />
        ))}
      </span>
    );
  }

  function buildPrdMarkdown(): string {
    const lines: string[] = [
      `# PRD — Project Requirements Document`,
      ``,
      `## 1. Overview`,
      ``,
      `${projectName} terdiri dari ${prdRoots.length} fitur utama dan ${subFeatureCount} sub-fitur, ${screens.length} screen prototipe, dan ${allTasks.length} task (${taskCounts.selesai} selesai).`,
      ``,
    ];
    for (const root of prdRoots) {
      if (root.feature.description.trim()) {
        lines.push(`- **${root.feature.title}** — ${root.feature.description.trim()}`);
      }
    }
    lines.push(``, `## 2. Requirements / Fitur`, ``);
    const walk = (nodes: FeatureTreeNode[]) => {
      for (const n of nodes) {
        lines.push(
          `${'  '.repeat(n.depth)}- [${n.feature.status === 'selesai' ? 'x' : ' '}] ${n.feature.title} (${n.feature.module || 'Umum'} — ${STATUS_META[n.feature.status].label})`,
        );
        walk(n.children);
      }
    };
    walk(prdRoots);
    lines.push(``, `## 3. Prototipe & Screen`, ``);
    if (screens.length === 0) {
      lines.push(`Belum ada screen prototipe.`);
    } else {
      for (const s of screens) {
        lines.push(
          `- ${SCREEN_TYPE_LABELS[s.type]} **${s.title}** — ${s.route || s.triggerLabel || s.module} (${SCREEN_STATUS_LABELS[s.status]})`,
        );
      }
    }
    lines.push(``, `## 4. Task & Checklist`, ``);
    const withChecklist = scopedFeatures.filter((f) => (f.checklist ?? []).length > 0);
    if (withChecklist.length === 0) {
      lines.push(`Belum ada checklist task. Sub-fitur tercatat sebagai task di tab Task.`);
    } else {
      for (const f of withChecklist) {
        lines.push(`### ${f.title}`, ``);
        for (const item of f.checklist ?? []) {
          lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
        }
        lines.push(``);
      }
    }
    if (prdLinkedDocs.length > 0) {
      lines.push(`## 5. Dokumen Terkait`, ``);
      for (const d of prdLinkedDocs) lines.push(`- [[${d.slug}]] — ${d.title}`);
      lines.push(``);
    }
    return lines.join('\n');
  }

  function handleCopyPrd() {
    void copyToClipboard(buildPrdMarkdown());
    setCopiedPrd(true);
    window.setTimeout(() => setCopiedPrd(false), 1800);
  }

  function scrollToPlanning() {
    planningRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleFocusScreen(screenId: string) {
    setScreenFocus({ id: screenId, nonce: Date.now() });
    scrollToPlanning();
  }

  function handleToggleChecklistItem(itemId: string) {
    if (!selectedFeature || !onUpdateFeature || !selectedFeature.checklist) return;
    onUpdateFeature({
      ...selectedFeature,
      checklist: selectedFeature.checklist.map((c) =>
        c.id === itemId ? { ...c, done: !c.done } : c,
      ),
    });
  }

  function stageHeader(num: number, title: string, started: boolean) {
    return (
      <div className="flex items-center gap-2 px-1">
        <span
          aria-hidden="true"
          className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-code text-[11px] font-bold shrink-0 ${
            started ? 'bg-primary text-on-primary' : 'bg-surface-container-highest text-on-surface-variant'
          }`}
        >
          {num}
        </span>
        <span className="font-title text-title-sm text-on-surface">{title}</span>
        <span
          className={`ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-label text-[10px] shrink-0 ${
            started
              ? 'bg-burnt-orange-tint text-on-primary-container border-primary/50'
              : 'bg-surface-container-low text-on-surface-variant border-outline'
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full ${started ? 'bg-primary' : 'bg-outline-variant'}`}
          />
          {started ? 'Siap dimulai' : 'Belum mulai'}
        </span>
      </div>
    );
  }

  function renderSubNode(node: FeatureTreeNode) {
    const feat = node.feature;
    const hasChildren = node.children.length > 0;
    const collapsed = Boolean(collapsedIds[feat.id]);
    const isSelected = selectedFeature?.id === feat.id;
    const overdue = feat.dueDate && feat.status !== 'selesai' && feat.dueDate < todayIso;
    return (
      <div key={feat.id}>
        <div
          onClick={() => setSelectedId(feat.id)}
          onDoubleClick={() => setEditingFeatureId(feat.id)}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
            isSelected
              ? 'bg-surface-container-high shadow-[inset_3px_0_0_var(--color-primary)]'
              : 'hover:bg-surface-container'
          } ${!node.matchedDirectly ? 'opacity-70' : ''}`}
          style={{ marginLeft: `${node.depth * 14}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleCollapse(feat.id);
              }}
              aria-expanded={!collapsed}
              aria-label={collapsed ? `Buka sub-fitur dari ${feat.title}` : `Tutup sub-fitur dari ${feat.title}`}
              className="inline-flex items-center justify-center w-5 h-5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
            >
              {collapsed ? (
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span aria-hidden="true" className="w-5 flex justify-center shrink-0">
              <span className="block w-2.5 h-px bg-outline-variant" />
            </span>
          )}
          <span className="flex-1 min-w-0 truncate font-body text-body-sm text-on-surface">
            {feat.title}
          </span>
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
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUpdateFeatureStatus(feat.id, nextFeatureStatus(feat.status));
            }}
            title="Klik untuk ubah status (Belum → Proses → Selesai)"
            className={`shrink-0 px-2 py-0.5 rounded-full font-label text-[10px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${STATUS_META[feat.status].pillClass}`}
          >
            {STATUS_META[feat.status].label}
          </button>
        </div>
        {hasChildren && !collapsed && node.children.map((child) => renderSubNode(child))}
      </div>
    );
  }

  function renderFeatureCard(node: FeatureTreeNode) {
    const feat = node.feature;
    const meta = STATUS_META[feat.status];
    const doneTasks = feat.checklist?.filter((c) => c.done).length ?? 0;
    const overdue = feat.dueDate && feat.status !== 'selesai' && feat.dueDate < todayIso;
    const hasChildren = node.children.length > 0;
    const expanded = !collapsedIds[feat.id];
    const isSelected = selectedFeature?.id === feat.id;
    return (
      <article
        key={feat.id}
        onClick={() => setSelectedId(feat.id)}
        onDoubleClick={() => setEditingFeatureId(feat.id)}
        className={`rounded-xl border bg-surface-container p-3.5 cursor-pointer transition-colors duration-state-change shadow-md ${
          isSelected
            ? 'border-primary ring-1 ring-primary/60 shadow-[0_0_18px_-6px_rgba(249,115,22,0.65)]'
            : 'border-outline hover:border-outline-variant'
        } ${!node.matchedDirectly ? 'opacity-70' : ''}`}
      >
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUpdateFeatureStatus(feat.id, nextFeatureStatus(feat.status));
            }}
            title="Klik untuk ubah status (Belum → Proses → Selesai)"
            className={`px-2.5 py-0.5 rounded-full font-label text-[11px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${meta.pillClass}`}
          >
            {meta.label}
          </button>
          {feat.source === 'mcp' && (
            <Cpu className="w-3.5 h-3.5 text-primary shrink-0" aria-label="Diperbarui lewat MCP" />
          )}
          {feat.priority === 'tinggi' && (
            <span className="px-1.5 rounded font-code text-[10px] uppercase bg-error/15 text-error">
              tinggi
            </span>
          )}
          {overdue && (
            <span className="px-1.5 rounded font-code text-[10px] bg-error/15 text-error">
              lewat {formatShortDateId(feat.dueDate ?? '')}
            </span>
          )}
          {feat.checklist && feat.checklist.length > 0 && (
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-code text-[11px] text-on-surface-variant">
              <CheckSquare className="w-3 h-3" aria-hidden="true" />
              {doneTasks}/{feat.checklist.length} task
            </span>
          )}
        </div>
        <h3 className="font-title text-title-sm text-on-surface leading-snug line-clamp-2">
          {feat.title}
        </h3>
        {feat.description ? (
          <p className="mt-1 font-body text-body-sm text-on-surface-variant leading-relaxed line-clamp-3">
            {feat.description}
          </p>
        ) : null}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {feat.module && (
            <span className="px-2 py-0.5 rounded-full bg-surface-container-high border border-outline font-label text-[10px] text-on-surface-variant">
              {feat.module}
            </span>
          )}
          {feat.dueDate && (
            <span
              className={`font-code text-[11px] ${overdue ? 'text-error' : 'text-on-surface-variant'}`}
            >
              {formatShortDateId(feat.dueDate)}
            </span>
          )}
          {node.subtreeStats.total > 0 && (
            <span className="ml-auto font-code text-[11px] text-on-surface-variant tabular-nums">
              {node.subtreeStats.done}/{node.subtreeStats.total} sub-fitur
            </span>
          )}
        </div>
        {node.subtreeStats.total > 0 && (
          <div
            className="mt-2 h-1.5 rounded-full overflow-hidden bg-surface-container-low flex"
            role="img"
            aria-label={`${node.subtreeStats.done} selesai, ${node.subtreeStats.inProgress} proses, ${node.subtreeStats.todo} belum dari ${node.subtreeStats.total} sub-fitur`}
          >
            {node.subtreeStats.done > 0 && (
              <div className="bg-success" style={{ width: `${(node.subtreeStats.done / node.subtreeStats.total) * 100}%` }} />
            )}
            {node.subtreeStats.inProgress > 0 && (
              <div className="bg-primary" style={{ width: `${(node.subtreeStats.inProgress / node.subtreeStats.total) * 100}%` }} />
            )}
            {node.subtreeStats.todo > 0 && (
              <div className="bg-outline-variant" style={{ width: `${(node.subtreeStats.todo / node.subtreeStats.total) * 100}%` }} />
            )}
          </div>
        )}
        {hasChildren && (
          <>
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(feat.id);
                }}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-highest border border-outline-variant font-label text-[11px] text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <span>{expanded ? 'Sub-fitur' : `${node.subtreeStats.total} sub-fitur`}</span>
                {expanded ? (
                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            </div>
            {expanded && (
              <div className="mt-2 pt-2 border-t border-outline/70 flex flex-col gap-0.5">
                {node.children.map((child) => renderSubNode(child))}
              </div>
            )}
          </>
        )}
      </article>
    );
  }

  return (
    <div className="w-full flex flex-col lg:flex-row gap-gutter-lg lg:h-full lg:min-h-0">
      {/* ───────── Main column ───────── */}
      <div className="flex-1 min-w-0 flex flex-col gap-gutter-md lg:overflow-y-auto flow-scroll lg:pr-1 pb-gutter-md">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div className="flex-1 min-w-[190px]">
            <h1 className="font-headline text-headline-md text-on-surface">Fitur &amp; Planning</h1>
            <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
              {projectName} · {features.length} fitur dalam {rootCount} root · {screens.length}{' '}
              screen prototipe
            </p>
          </div>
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

        {/* Papan gabungan: Perencanaan (kartu fitur) → Prototipe (kartu screen) → Implementasi (task) */}
        <section
          aria-label="Papan fitur dan planning"
          className="shrink-0 rounded-lg border border-outline bg-surface-container-low overflow-hidden"
        >
          {/* Tab ala referensi: Ringkasan | PRD | Roadmap | Task */}
          <div className="flex justify-center px-3 pt-3 pb-1">
            <div
              role="group"
              aria-label="Tampilan papan fitur"
              className="inline-flex flex-wrap justify-center items-center rounded-full bg-surface-container border border-outline p-1 gap-1"
            >
              {(
                [
                  ['ringkasan', 'Ringkasan', LayoutGrid],
                  ['prd', 'PRD', FileText],
                  ['roadmap', 'Roadmap', MapIcon],
                  ['task', 'Task', CheckSquare],
                ] as const
              ).map(([id, label, Icon]) => {
                const active = boardTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBoardTab(id)}
                    className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full font-label text-label-md cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      active
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{label}</span>
                    {id === 'task' && allTasks.length > 0 && (
                      <span className="font-code text-[10px] opacity-80">{allTasks.length}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {boardTab === 'roadmap' && (
          <div
            className="flow-scroll overflow-x-auto"
            style={{
              backgroundImage:
                'radial-gradient(circle, var(--color-outline-variant) 1px, transparent 1px)',
              backgroundSize: '22px 22px',
            }}
          >
            <div className="flex items-start gap-2 p-4 min-w-[980px]">
              {/* ── 1 · Perencanaan: kartu fitur root (sub-fitur di dalam kartu) ── */}
              <div className="w-[300px] shrink-0 flex flex-col gap-3">
                {stageHeader(1, 'Perencanaan', treeNodes.length > 0)}
                {treeNodes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-outline bg-surface-container/60 px-4 py-8 text-center">
                    <p className="font-title text-title-sm text-on-surface">
                      Belum ada fitur yang cocok dengan filter ini
                    </p>
                    <p className="font-body text-body-sm text-on-surface-variant mt-1">
                      Tambahkan fitur di bawah, atau sinkronkan langsung dari AI via MCP.
                    </p>
                  </div>
                ) : (
                  treeNodes.map((node) => renderFeatureCard(node))
                )}
                <button
                  type="button"
                  onClick={handleNewRoot}
                  className="rounded-xl border border-dashed border-outline-variant bg-surface-container/40 px-4 py-3 inline-flex items-center justify-center gap-1.5 font-label text-label-md text-on-surface-variant hover:text-primary hover:border-primary cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Fitur baru</span>
                </button>
              </div>

              <div aria-hidden="true" className="self-center shrink-0 w-9 flex justify-center text-on-surface-variant">
                <ArrowRight className="w-5 h-5" />
              </div>

              {/* ── 2 · Prototipe: kartu screen planning milik fitur terpilih ── */}
              <div className="w-[272px] shrink-0 flex flex-col gap-3">
                {stageHeader(2, 'Prototipe', stageScreens.length > 0)}
                <p className="px-1 -mt-1 font-body text-body-sm text-on-surface-variant truncate">
                  {!selectedFeature
                    ? 'Semua screen planning'
                    : linkedScreens.length > 0
                      ? `Terhubung ke “${selectedFeature.title}”`
                      : sameModuleScreens.length > 0
                        ? `Belum terhubung · modul sama: ${selectedFeature.module}`
                        : selectedFeature.title}
                </p>
                {stageScreens.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-outline bg-surface-container/60 px-4 py-8 text-center">
                    <ImageIcon className="w-6 h-6 mx-auto text-on-surface-variant/60" aria-hidden="true" />
                    <p className="font-title text-title-sm text-on-surface mt-2">
                      Belum ada prototipe
                    </p>
                    <p className="font-body text-body-sm text-on-surface-variant mt-1">
                      {selectedFeature
                        ? `Buat screen untuk “${selectedFeature.title}” di panel Planning bawah.`
                        : 'Buat screen pertama di panel Planning bawah.'}
                    </p>
                  </div>
                ) : (
                  stageScreens.map((s) => {
                    const primary = getPrimaryAsset(s);
                    const thumb = primary ? getAssetImageUrl(primary, 'before') : null;
                    const pinCount = countScreenAnnotations(s);
                    const isLinked = selectedFeature
                      ? s.featureIds.includes(selectedFeature.id)
                      : false;
                    const isFocused = screenFocus?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleFocusScreen(s.id)}
                        aria-pressed={isFocused}
                        className={`w-full text-left rounded-xl border bg-surface-container p-3 cursor-pointer shadow-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                          isFocused
                            ? 'border-primary ring-1 ring-primary/60'
                            : 'border-outline hover:border-outline-variant'
                        }`}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={s.title}
                            loading="lazy"
                            className="w-full h-28 object-cover rounded-lg bg-surface-container-low border border-outline mb-2.5 pointer-events-none"
                          />
                        ) : (
                          <div className="w-full h-24 rounded-lg bg-surface-container-low border border-dashed border-outline flex flex-col items-center justify-center gap-1 mb-2.5">
                            <ImageIcon className="w-5 h-5 text-on-surface-variant/50" aria-hidden="true" />
                            <span className="font-body text-body-sm text-on-surface-variant/70">
                              Belum ada mockup
                            </span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                          <span className="px-1.5 py-0.5 rounded border border-primary/40 bg-primary/15 font-code text-[9px] text-primary">
                            {SCREEN_TYPE_LABELS[s.type]}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full border border-outline-variant bg-surface-container-highest font-label text-[9px] text-on-surface-variant">
                            {SCREEN_STATUS_LABELS[s.status]}
                          </span>
                          {selectedFeature && !isLinked && (
                            <span className="px-1.5 py-0.5 rounded-full border border-outline font-label text-[9px] text-on-surface-variant">
                              modul sama
                            </span>
                          )}
                          {pinCount > 0 && (
                            <span className="ml-auto inline-flex items-center gap-0.5 font-code text-[10px] text-primary">
                              <MapPin className="w-3 h-3" aria-hidden="true" />
                              {pinCount}
                            </span>
                          )}
                        </div>
                        <p className="font-title text-title-sm text-on-surface truncate">{s.title}</p>
                        <p className="font-code text-[11px] text-on-surface-variant truncate mt-0.5">
                          {s.route || s.triggerLabel || s.module}
                        </p>
                      </button>
                    );
                  })
                )}
                {onChangeScreens && (
                  <button
                    type="button"
                    onClick={scrollToPlanning}
                    className="rounded-xl border border-dashed border-outline-variant bg-surface-container/40 px-4 py-3 inline-flex items-center justify-center gap-1.5 font-label text-label-md text-on-surface-variant hover:text-primary hover:border-primary cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Screen baru di Planning</span>
                  </button>
                )}
              </div>

              <div aria-hidden="true" className="self-center shrink-0 w-9 flex justify-center text-on-surface-variant">
                <ArrowRight className="w-5 h-5" />
              </div>

              {/* ── 3 · Implementasi: task milik fitur terpilih ── */}
              <div className="w-[272px] shrink-0 flex flex-col gap-3">
                {stageHeader(
                  3,
                  'Implementasi',
                  taskDone > 0 || selectedFeature?.status === 'proses',
                )}
                <article className="rounded-xl border border-outline bg-surface-container p-3.5 shadow-md">
                  <div className="flex justify-center mb-2.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-highest border border-outline-variant font-code text-[12px] text-on-surface">
                      <CheckSquare className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                      {taskDone}/{taskTotal} task
                    </span>
                  </div>
                  {!selectedFeature ? (
                    <p className="font-body text-body-sm text-on-surface-variant text-center py-4">
                      Pilih kartu fitur di Perencanaan untuk melihat task-nya.
                    </p>
                  ) : (
                    <>
                      <p className="font-body text-body-sm text-on-surface-variant text-center truncate mb-2">
                        {selectedFeature.title}
                      </p>
                      {selectedChecklist.length > 0 ? (
                        <ul className="flex flex-col gap-1">
                          {selectedChecklist.map((item) => (
                            <li key={item.id}>
                              <button
                                type="button"
                                disabled={!onUpdateFeature}
                                onClick={() => handleToggleChecklistItem(item.id)}
                                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-surface-container-high text-left cursor-pointer disabled:cursor-default"
                              >
                                {item.done ? (
                                  <CheckSquare className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                                ) : (
                                  <Square className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                                )}
                                <span
                                  className={`flex-1 min-w-0 truncate font-body text-body-sm ${
                                    item.done
                                      ? 'line-through text-on-surface-variant/70'
                                      : 'text-on-surface'
                                  }`}
                                >
                                  {item.text}
                                </span>
                                {item.dueDate && (
                                  <span className="font-code text-[10px] text-on-surface-variant shrink-0">
                                    {formatShortDateId(item.dueDate)}
                                  </span>
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : selectedChildren.length > 0 ? (
                        <ul className="flex flex-col gap-1">
                          {selectedChildren.map((child) => (
                            <li key={child.id}>
                              <button
                                type="button"
                                onClick={() => setSelectedId(child.id)}
                                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-surface-container-high text-left cursor-pointer"
                              >
                                <span
                                  aria-hidden="true"
                                  className={`w-2 h-2 rounded-full shrink-0 ${STATUS_META[child.status].dotClass}`}
                                />
                                <span className="flex-1 min-w-0 truncate font-body text-body-sm text-on-surface">
                                  {child.title}
                                </span>
                                <span className="font-label text-[10px] text-on-surface-variant shrink-0">
                                  {STATUS_META[child.status].label}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="font-body text-body-sm text-on-surface-variant text-center py-4">
                          Belum ada task. Tambahkan checklist lewat Edit detail.
                        </p>
                      )}
                      {onUpdateFeature && (
                        <button
                          type="button"
                          onClick={() => setEditingFeatureId(selectedFeature.id)}
                          className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-md border border-outline-variant bg-surface-container text-on-surface-variant hover:text-primary hover:border-primary font-label text-label-md cursor-pointer"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>Task lewat Edit detail</span>
                        </button>
                      )}
                    </>
                  )}
                </article>
              </div>
            </div>
          </div>
          )}

          {/* ── Ringkasan: peta mini + kartu PRD / Roadmap / Task ── */}
          {boardTab === 'ringkasan' && (
            <div className="p-4 flex flex-col gap-3">
              <p className="font-body text-body-md text-on-surface/90 max-w-2xl">
                <Sparkles className="inline w-4 h-4 text-primary mr-1 -mt-0.5" aria-hidden="true" />
                Selesai! Sudah disusun{' '}
                <strong className="text-on-surface">{prdRoots.length} fitur</strong>,{' '}
                <strong className="text-on-surface">{subFeatureCount} sub-fitur</strong>, dan{' '}
                <strong className="text-on-surface">{allTasks.length} task</strong> dari data
                proyek kamu. Klik kartu mana pun di peta buat lihat detail atau langsung lanjut ke
                tab terkait.
              </p>
              <div className="grid lg:grid-cols-2 gap-3 items-stretch">
                {/* Peta mini */}
                <button
                  type="button"
                  onClick={() => setBoardTab('roadmap')}
                  className="text-left rounded-xl border border-outline bg-surface-container-low p-4 cursor-pointer hover:border-primary/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <h3 className="font-headline text-headline-md text-on-surface">{projectName}</h3>
                  <div
                    className="mt-3 rounded-lg border border-outline p-3 flex flex-col gap-3 bg-surface-container-low"
                    style={{
                      backgroundImage:
                        'radial-gradient(circle, var(--color-outline-variant) 1px, transparent 1px)',
                      backgroundSize: '18px 18px',
                    }}
                  >
                    <div className="flex items-stretch gap-2">
                      <div className="flex-1 min-w-0 rounded-lg border border-outline bg-surface-container p-2.5">
                        <div className="flex items-center gap-1.5 mb-2">
                          <span className="font-code text-[10px] font-bold text-primary">1</span>
                          <span className="font-title text-[11px] text-on-surface">Perencanaan</span>
                          <span
                            className={`ml-auto px-1.5 py-0.5 rounded-full font-label text-[9px] ${
                              progress.total > 0 && progress.done === progress.total
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-burnt-orange-tint text-on-primary-container'
                            }`}
                          >
                            {progress.total > 0 && progress.done === progress.total
                              ? '✓ Selesai'
                              : scopedFeatures.length > 0
                                ? 'Aktif'
                                : 'Belum'}
                          </span>
                        </div>
                        {prdRoots[0] ? (
                          <div className="rounded-md bg-surface-container-high/70 border border-outline p-2">
                            <p className="font-title text-[11px] text-on-surface truncate">
                              {prdRoots[0].feature.title}
                            </p>
                            <p className="font-body text-[10px] text-on-surface-variant line-clamp-2 mt-0.5">
                              {prdRoots[0].feature.description || prdRoots[0].feature.module}
                            </p>
                          </div>
                        ) : (
                          <p className="font-body text-[11px] text-on-surface-variant">Belum ada fitur</p>
                        )}
                      </div>
                      <div aria-hidden="true" className="self-center text-on-surface-variant shrink-0">
                        <ArrowRight className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0 rounded-lg border border-outline bg-surface-container p-2.5">
                        <div className="flex items-center gap-1.5 mb-2">
                          <span className="font-code text-[10px] font-bold text-on-surface-variant">2</span>
                          <span className="font-title text-[11px] text-on-surface">Prototipe</span>
                          <span className="ml-auto px-1.5 py-0.5 rounded-full bg-surface-container-highest text-on-surface-variant font-label text-[9px]">
                            {screens.length > 0 ? 'Aktif' : 'Opsional'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
                          <div className="h-8 rounded bg-surface-container-high/80 border border-outline" />
                          <div className="h-8 rounded bg-surface-container-high/50 border border-outline" />
                          <div className="h-8 rounded bg-surface-container-high/80 border border-outline" />
                          <div className="h-5 rounded bg-surface-container-high/50 border border-outline col-span-2" />
                          <div className="h-5 rounded bg-surface-container-high/80 border border-outline" />
                        </div>
                        <p className="font-code text-[10px] text-on-surface-variant mt-1.5">
                          {screens.length} screen
                        </p>
                      </div>
                    </div>
                    <div className="w-[68%] rounded-lg border-2 border-primary bg-surface-container p-2.5 shadow-[0_0_16px_-6px_rgba(249,115,22,0.7)]">
                      <div className="flex items-center gap-1.5 mb-2">
                        <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-primary text-on-primary font-code text-[9px] font-bold">
                          3
                        </span>
                        <span className="font-title text-[11px] text-on-surface">Implementasi</span>
                        <span className="ml-auto px-1.5 py-0.5 rounded-full bg-burnt-orange-tint text-on-primary-container font-label text-[9px]">
                          {allTasks.length > 0 ? 'Aktif' : 'Belum'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {topModules.length > 0 ? (
                          topModules.map((m) => (
                            <span
                              key={m}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-container-high border border-outline font-code text-[10px] text-on-surface-variant"
                            >
                              <Cpu className="w-3 h-3 text-primary" aria-hidden="true" />
                              {m}
                            </span>
                          ))
                        ) : (
                          <span className="font-body text-[11px] text-on-surface-variant">
                            Belum ada modul
                          </span>
                        )}
                      </div>
                      <div className="flex justify-center mt-2.5">
                        <span className="px-2 py-0.5 rounded-full bg-surface-container-highest border border-outline-variant font-code text-[10px] text-on-surface">
                          {taskCounts.selesai}/{allTasks.length} task
                        </span>
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 font-body text-body-sm text-on-surface-variant">
                    {prdRoots.length} fitur · {subFeatureCount} sub-fitur · {screens.length} screen
                    prototipe — buka tab Roadmap untuk papan penuhnya.
                  </p>
                </button>

                <div className="flex flex-col gap-3 min-w-0">
                  {/* Kartu PRD */}
                  <button
                    type="button"
                    onClick={() => setBoardTab('prd')}
                    className="text-left rounded-xl border border-outline bg-surface-container-low p-4 cursor-pointer hover:border-primary/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
                      <span className="font-title text-title-sm text-on-surface">PRD</span>
                      <span className="ml-auto px-2 py-0.5 rounded-full bg-surface-container-high border border-outline font-code text-[10px] text-on-surface-variant">
                        {latestFeatureDate
                          ? `Diperbarui ${formatShortDateId(latestFeatureDate)}`
                          : 'Draf'}
                      </span>
                    </div>
                    <p className="mt-2.5 font-headline text-[16px] text-on-surface">
                      PRD — {projectName}
                    </p>
                    <p className="mt-1 font-body text-body-sm text-on-surface-variant line-clamp-2">
                      {prdRoots[0]?.feature.description ||
                        `${projectName} terdiri dari ${prdRoots.length} fitur utama dan ${subFeatureCount} sub-fitur.`}
                    </p>
                    <p className="mt-2.5 font-body text-body-sm text-on-surface-variant">
                      {4 + (prdLinkedDocs.length > 0 ? 1 : 0)} bagian · Overview, Fitur, Prototipe,
                      Task{prdLinkedDocs.length > 0 ? ', Dokumen' : ''} — klik untuk baca PRD.
                    </p>
                  </button>

                  <div className="grid sm:grid-cols-2 gap-3 flex-1">
                    {/* Kartu Roadmap */}
                    <button
                      type="button"
                      onClick={() => setBoardTab('roadmap')}
                      className="text-left rounded-xl border border-outline bg-surface-container-low p-4 cursor-pointer hover:border-primary/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-center gap-2">
                        <MapIcon className="w-4 h-4 text-primary" aria-hidden="true" />
                        <span className="font-title text-title-sm text-on-surface">Roadmap</span>
                      </div>
                      {prdRoots.length === 0 ? (
                        <p className="mt-2 font-body text-body-sm text-on-surface-variant">
                          Belum ada fitur.
                        </p>
                      ) : (
                        <ul className="mt-2 flex flex-col gap-1">
                          {prdRoots.slice(0, 4).map((r) => (
                            <li
                              key={r.feature.id}
                              className="flex items-center gap-2 font-body text-body-sm text-on-surface truncate"
                            >
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_META[r.feature.status].dotClass}`}
                              />
                              <span className="truncate">{r.feature.title}</span>
                            </li>
                          ))}
                          {prdRoots.length > 4 && (
                            <li className="font-body text-body-sm text-on-surface-variant">
                              +{prdRoots.length - 4} fitur lainnya
                            </li>
                          )}
                        </ul>
                      )}
                      <p className="mt-2.5 font-body text-body-sm text-on-surface-variant">
                        {prdRoots.length} fitur · {subFeatureCount} sub-fitur
                      </p>
                    </button>

                    {/* Kartu Task */}
                    <button
                      type="button"
                      onClick={() => setBoardTab('task')}
                      className="text-left rounded-xl border border-outline bg-surface-container-low p-4 cursor-pointer hover:border-primary/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 text-primary" aria-hidden="true" />
                        <span className="font-title text-title-sm text-on-surface">Task</span>
                        <span className="ml-auto font-code text-[11px] text-on-surface-variant">
                          {taskCounts.selesai}/{allTasks.length} selesai
                        </span>
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2">
                        {(
                          [
                            ['belum', 'Belum mulai', taskCounts.belum],
                            ['proses', 'Dikerjakan', taskCounts.proses],
                            ['selesai', 'Selesai', taskCounts.selesai],
                          ] as const
                        ).map(([col, label, count]) => (
                          <div key={col} className="min-w-0">
                            <p className="font-label text-[10px] text-on-surface-variant truncate">
                              {label} <span className="text-on-surface">{count}</span>
                            </p>
                            <div className="mt-1.5 rounded-md border border-dashed border-outline bg-surface-container/50 px-2 py-2 min-h-[52px]">
                              <p className="font-body text-[11px] text-on-surface-variant line-clamp-2">
                                {allTasks.find((t) => t.column === col)?.title ?? 'Kosong'}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2.5 font-body text-body-sm text-on-surface-variant">
                        {allTasks.length} task · {taskCounts.selesai} selesai — klik untuk kanban
                        Task.
                      </p>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── PRD: dokumen terbaca dari fitur, screen, checklist & wiki terhubung ── */}
          {boardTab === 'prd' && (
            <div className="p-4 sm:p-6">
              <article className="mx-auto max-w-3xl flex flex-col gap-8">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-surface-container-high border border-outline font-label text-[11px] text-on-surface-variant">
                    {latestFeatureDate
                      ? `Diperbarui ${formatShortDateId(latestFeatureDate)}`
                      : 'Draf — belum ada fitur'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyPrd}
                    className="ml-auto inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {copiedPrd ? (
                      <Check className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{copiedPrd ? 'PRD tersalin' : 'Salin PRD MD'}</span>
                  </button>
                </div>

                <div>
                  <h2 className="font-headline text-headline-lg text-on-surface">
                    PRD — Project Requirements Document
                  </h2>
                  <p className="mt-1 font-title text-title-md text-on-surface-variant">
                    {projectName}
                  </p>
                </div>

                <section aria-label="Overview PRD" className="flex flex-col gap-3">
                  <h3 className="font-headline text-headline-md text-on-surface">1. Overview</h3>
                  <p className="font-body text-body-md text-on-surface/85 leading-relaxed">
                    {projectName} terdiri dari {prdRoots.length} fitur utama dan{' '}
                    {subFeatureCount} sub-fitur, {screens.length} screen prototipe, dan{' '}
                    {allTasks.length} task ({taskCounts.selesai} selesai). Dokumen ini disusun
                    otomatis dari pohon fitur, planning screen, checklist, dan wiki yang sudah
                    ada di proyek — ubah datanya di tab Fitur, PRD ini ikut berubah.
                  </p>
                  {prdRoots.map((r) =>
                    r.feature.description.trim() ? (
                      <p
                        key={r.feature.id}
                        className="font-body text-body-md text-on-surface/85 leading-relaxed"
                      >
                        <strong className="text-on-surface">{r.feature.title}.</strong>{' '}
                        {r.feature.description.trim()}
                      </p>
                    ) : null,
                  )}
                </section>

                <section aria-label="Requirements fitur" className="flex flex-col gap-2">
                  <h3 className="font-headline text-headline-md text-on-surface">
                    2. Requirements / Fitur
                  </h3>
                  {flattenFeatureOptions(scopedFeatures).length === 0 ? (
                    <p className="font-body text-body-md text-on-surface-variant">
                      Belum ada fitur yang cocok dengan filter. Tambahkan fitur lewat quick-add
                      di bawah papan.
                    </p>
                  ) : (
                    <ul className="flex flex-col">
                      {flattenFeatureOptions(scopedFeatures).map((opt) => {
                        const feat = features.find((f) => f.id === opt.id);
                        if (!feat) return null;
                        return (
                          <li key={opt.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedId(feat.id)}
                              className="w-full flex items-center gap-2 px-2 py-2 rounded-md hover:bg-surface-container text-left cursor-pointer"
                              style={{ paddingLeft: `${8 + opt.depth * 20}px` }}
                            >
                              <span className="flex-1 min-w-0">
                                <span className="block truncate font-title text-title-sm text-on-surface">
                                  {feat.title}
                                </span>
                                {feat.description && (
                                  <span className="block truncate font-body text-body-sm text-on-surface-variant">
                                    {feat.description}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 font-code text-[11px] text-on-surface-variant hidden sm:block">
                                {feat.module}
                              </span>
                              <span
                                className={`shrink-0 px-2 py-0.5 rounded-full font-label text-[10px] ${STATUS_META[feat.status].pillClass}`}
                              >
                                {STATUS_META[feat.status].label}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section aria-label="Prototipe dan screen" className="flex flex-col gap-2">
                  <h3 className="font-headline text-headline-md text-on-surface">
                    3. Prototipe &amp; Screen
                  </h3>
                  {screens.length === 0 ? (
                    <p className="font-body text-body-md text-on-surface-variant">
                      Belum ada screen prototipe. Buat page/modal/drawer di panel Planning bawah
                      papan.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {screens.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => handleFocusScreen(s.id)}
                            className="w-full flex flex-wrap items-center gap-2 px-3 py-2 rounded-md border border-outline bg-surface-container-low hover:border-primary/60 text-left cursor-pointer"
                          >
                            <span className="px-1.5 py-0.5 rounded border border-primary/40 bg-primary/15 font-code text-[9px] text-primary">
                              {SCREEN_TYPE_LABELS[s.type]}
                            </span>
                            <span className="flex-1 min-w-0 truncate font-title text-title-sm text-on-surface">
                              {s.title}
                            </span>
                            <span className="font-code text-[11px] text-on-surface-variant truncate">
                              {s.route || s.triggerLabel || s.module}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full bg-surface-container-highest font-label text-[10px] text-on-surface-variant">
                              {SCREEN_STATUS_LABELS[s.status]}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section aria-label="Task dan checklist" className="flex flex-col gap-3">
                  <h3 className="font-headline text-headline-md text-on-surface">
                    4. Task &amp; Checklist
                  </h3>
                  {scopedFeatures.filter((f) => (f.checklist ?? []).length > 0).length === 0 ? (
                    <p className="font-body text-body-md text-on-surface-variant">
                      Belum ada checklist task — {subFeatureCount} sub-fitur tercatat sebagai task
                      di tab Task. Tambahkan checklist lewat Edit detail pada fitur.
                    </p>
                  ) : (
                    scopedFeatures
                      .filter((f) => (f.checklist ?? []).length > 0)
                      .map((f) => (
                        <div key={f.id}>
                          <h4 className="font-title text-title-sm text-on-surface mb-1.5">
                            {f.title}
                          </h4>
                          <ul className="flex flex-col gap-1">
                            {(f.checklist ?? []).map((item) => (
                              <li
                                key={item.id}
                                className="flex items-center gap-2 font-body text-body-md text-on-surface/85"
                              >
                                {item.done ? (
                                  <CheckSquare
                                    className="w-4 h-4 text-success shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Square
                                    className="w-4 h-4 text-on-surface-variant shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className={item.done ? 'line-through text-on-surface-variant/70' : ''}>
                                  {item.text}
                                </span>
                                {item.dueDate && (
                                  <span className="ml-auto font-code text-[11px] text-on-surface-variant shrink-0">
                                    {formatShortDateId(item.dueDate)}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))
                  )}
                </section>

                {prdLinkedDocs.length > 0 && (
                  <section aria-label="Dokumen terkait" className="flex flex-col gap-2">
                    <h3 className="font-headline text-headline-md text-on-surface">
                      5. Dokumen Terkait
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {prdLinkedDocs.map((d) => (
                        <button
                          key={d.slug}
                          type="button"
                          onClick={() =>
                            onOpenWikiSlug ? onOpenWikiSlug(d.slug) : onOpenWikiForFeature(d.feature)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container border border-outline hover:border-primary font-body text-body-sm text-on-surface cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                          <span className="truncate max-w-[260px]">{d.title}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </article>
            </div>
          )}

          {/* ── Task: kanban checklist + sub-fitur per status ── */}
          {boardTab === 'task' && (
            <div className="p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="task-root-filter" className="sr-only-live">
                  Filter task per fitur utama
                </label>
                <select
                  id="task-root-filter"
                  value={taskRootFilter}
                  onChange={(e) => setTaskRootFilter(e.target.value)}
                  className={`${fieldClass} h-10`}
                >
                  <option value="semua">Semua fitur</option>
                  {prdRoots.map((r) => (
                    <option key={r.feature.id} value={r.feature.id}>
                      {r.feature.title}
                    </option>
                  ))}
                </select>
                <span className="ml-auto font-code text-[12px] text-on-surface-variant tabular-nums">
                  {taskCounts.selesai}/{allTasks.length} selesai
                </span>
              </div>
              <div
                className="flex h-1.5 rounded-full overflow-hidden gap-0.5 bg-surface-container"
                role="img"
                aria-label={`${taskCounts.selesai} selesai dari ${allTasks.length} task`}
              >
                {taskCounts.selesai > 0 && (
                  <div className="bg-success" style={{ flex: taskCounts.selesai }} />
                )}
                {taskCounts.proses > 0 && (
                  <div className="bg-primary" style={{ flex: taskCounts.proses }} />
                )}
                {taskCounts.belum > 0 && (
                  <div className="bg-outline-variant" style={{ flex: taskCounts.belum }} />
                )}
              </div>

              <div className="grid md:grid-cols-3 gap-3 items-start">
                {(
                  [
                    ['belum', 'Belum mulai', 'bg-outline-variant'],
                    ['proses', 'Dikerjakan', 'bg-primary'],
                    ['selesai', 'Selesai', 'bg-success'],
                  ] as const
                ).map(([col, label, dot]) => {
                  const cards = allTasks.filter((t) => t.column === col);
                  return (
                    <div
                      key={col}
                      className="rounded-xl border border-outline bg-surface-container/60 p-3 flex flex-col gap-2 min-h-[180px]"
                    >
                      <div className="flex items-center gap-2 px-1">
                        <span aria-hidden="true" className={`w-2 h-2 rounded-full ${dot}`} />
                        <span className="font-title text-title-sm text-on-surface">{label}</span>
                        <span className="ml-auto font-code text-[11px] text-on-surface-variant tabular-nums">
                          {cards.length}
                        </span>
                      </div>
                      {cards.length === 0 ? (
                        <p className="font-body text-body-sm text-on-surface-variant/70 text-center py-8">
                          Kosong
                        </p>
                      ) : (
                        cards.map((t) => (
                          <article
                            key={t.key}
                            onClick={() => setSelectedId(t.featureId)}
                            className="rounded-lg border border-outline bg-surface-container p-3 cursor-pointer hover:border-outline-variant transition-colors"
                          >
                            <p
                              className={`font-title text-title-sm text-on-surface leading-snug line-clamp-2 ${
                                t.done ? 'line-through text-on-surface-variant/70' : ''
                              }`}
                            >
                              {t.title}
                            </p>
                            <p className="mt-0.5 font-body text-body-sm text-on-surface-variant truncate">
                              {t.subtitle}
                            </p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded-full font-label text-[10px] ${STATUS_META[t.column].pillClass}`}
                              >
                                {label}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-surface-container-high border border-outline font-code text-[9px] text-on-surface-variant">
                                {t.kind === 'checklist' ? 'checklist' : 'sub-fitur'}
                              </span>
                              {priorityBars(t.priority)}
                              {t.dueDate && (
                                <span
                                  className={`font-code text-[10px] ${
                                    t.dueDate < todayIso && t.column !== 'selesai'
                                      ? 'text-error'
                                      : 'text-on-surface-variant'
                                  }`}
                                >
                                  {formatShortDateId(t.dueDate)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (t.kind === 'checklist' && t.itemId) {
                                    handleToggleTaskChecklist(t.featureId, t.itemId);
                                  } else {
                                    onUpdateFeatureStatus(
                                      t.featureId,
                                      nextFeatureStatus(t.status ?? 'belum'),
                                    );
                                  }
                                }}
                                title={
                                  t.kind === 'checklist'
                                    ? t.done
                                      ? 'Tandai belum selesai'
                                      : 'Tandai selesai'
                                    : 'Klik untuk ubah status (Belum → Proses → Selesai)'
                                }
                                aria-label={`Ubah task ${t.title}`}
                                className="ml-auto inline-flex items-center justify-center w-7 h-7 rounded-md hover:bg-surface-container-high cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
                              >
                                {t.column === 'selesai' ? (
                                  <CheckSquare className="w-4 h-4 text-success" aria-hidden="true" />
                                ) : (
                                  <Square className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </article>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                Task = checklist semua fitur + sub-fitur. Kolom Dikerjakan berisi task terbuka
                dari fitur berstatus Proses; centang kartu untuk menyelesaikan.
              </p>
            </div>
          )}

          {/* Quick add */}
          <form
            onSubmit={handleQuickAdd}
            aria-label="Tambah fitur atau sub-fitur baru"
            className="flex flex-col gap-2 px-4 py-2.5 bg-surface-container-low border-t border-outline"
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

        {/* Planning (prototipe/screen) — satu halaman dengan pohon fitur, bukan tab terpisah */}
        {onChangeScreens && (
          <div ref={planningRef} className="shrink-0 flex flex-col gap-2 scroll-mt-4">
            <div>
              <h2 className="font-headline text-headline-md text-on-surface">
                Planning — Prototipe &amp; Screen
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
                {screens.length} screen (page, modal, drawer, komponen) · klik kartu di tahap
                Prototipe untuk fokus ke screen-nya di sini.
              </p>
            </div>
            <div className="h-[680px] shrink-0 flex">
              <Suspense
                fallback={
                  <div
                    role="status"
                    className="flex-1 rounded-lg border border-outline bg-surface-container flex items-center justify-center font-body text-body-sm text-on-surface-variant"
                  >
                    Memuat panel planning…
                  </div>
                }
              >
                <PlanningPanel
                  projectName={projectName}
                  projects={projects}
                  features={features}
                  wikis={wikis}
                  screens={screens}
                  onChangeScreens={onChangeScreens}
                  onConvertScreenToFeature={onConvertScreenToFeature}
                  onOpenWikiSlug={onOpenWikiSlug}
                  focusedScreen={screenFocus}
                />
              </Suspense>
            </div>
          </div>
        )}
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
              Pilih kartu fitur di papan Perencanaan untuk melihat detail dan aksinya.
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

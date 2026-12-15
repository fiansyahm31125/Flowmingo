import { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CalendarRange,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  Clock3,
  Copy,
  CornerDownRight,
  Cpu,
  FileCode2,
  FileText,
  Film,
  FolderKanban,
  FolderTree,
  Image as ImageIcon,
  Music,
  Network,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  FeatureItem,
  FeaturePriority,
  FeatureStatus,
  ProjectItem,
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

interface FeaturesViewProps {
  projectName: string;
  rootPath?: string;
  projects?: ProjectItem[];
  features: FeatureItem[];
  wikis?: WikiPage[];
  skills?: SkillItem[];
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

const STATUS_META: Record<
  FeatureStatus,
  { label: string; badgeClass: string; icon: typeof Circle }
> = {
  belum: {
    label: 'Belum',
    badgeClass: 'bg-surface-container-high text-on-surface-variant border-outline-variant',
    icon: Circle,
  },
  proses: {
    label: 'Proses',
    badgeClass: 'bg-burnt-orange-tint/60 text-primary border-primary/50',
    icon: Clock3,
  },
  selesai: {
    label: 'Selesai',
    badgeClass: 'bg-success-container text-on-success-container border-success/40',
    icon: CheckCircle2,
  },
};

export function FeaturesView({
  projectName,
  rootPath = '',
  projects = [],
  features,
  wikis = [],
  skills = [],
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
  const [copiedFeatureId, setCopiedFeatureId] = useState<string | null>(null);
  const [editingFeatureId, setEditingFeatureId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newModule, setNewModule] = useState('Umum');
  const [newProjectId, setNewProjectId] = useState<string>(projects[0]?.id ?? '');
  const [newStatus, setNewStatus] = useState<FeatureStatus>('belum');
  const [newPriority, setNewPriority] = useState<FeaturePriority>('sedang');
  const [newDueDate, setNewDueDate] = useState('');
  const [newParentId, setNewParentId] = useState<string>('');
  const [newDescription, setNewDescription] = useState('');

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
  const todayIso = new Date().toISOString().slice(0, 10);

  const titleInputRef = useRef<HTMLInputElement | null>(null);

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

  function toggleCollapse(id: string) {
    setCollapsedIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }

  function handleExpandAll() {
    setCollapsedIds({});
  }

  function handleCollapseAll() {
    const next: Record<string, boolean> = {};
    for (const id of collapsibleIds) {
      next[id] = true;
    }
    setCollapsedIds(next);
  }

  function handleStartSubFeature(parent: FeatureItem) {
    setNewParentId(parent.id);
    if (parent.module.trim()) {
      setNewModule(parent.module.trim());
    }
    if (parent.projectId) {
      setNewProjectId(parent.projectId);
    }
    setCollapsedIds((prev) => {
      const next = { ...prev };
      delete next[parent.id];
      return next;
    });
    titleInputRef.current?.focus();
    titleInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

  function renderTreeNode(node: FeatureTreeNode) {
    const feat = node.feature;
    const isRoot = node.depth === 0;
    const hasChildren = node.children.length > 0;
    const isCollapsed = Boolean(collapsedIds[feat.id]);
    const meta = STATUS_META[feat.status];
    const StatusIcon = meta.icon;

    return (
      <li key={feat.id} className="list-none">
        <article
          className={`rounded-lg border p-gutter-md sm:p-gutter-lg flex flex-col gap-gutter-sm transition-colors duration-state-change ${
            isRoot
              ? 'bg-surface-container border-outline hover:border-outline-variant'
              : 'bg-surface-container-low/95 border-outline/90 hover:border-primary/40'
          } ${!node.matchedDirectly ? 'opacity-80' : ''}`}
        >
          {/* Top row: Tree toggle / Lineage + Status + Badges */}
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleCollapse(feat.id)}
                  aria-expanded={!isCollapsed}
                  aria-label={
                    isCollapsed
                      ? `Buka ${node.children.length} sub-fitur dari ${feat.title}`
                      : `Tutup sub-fitur dari ${feat.title}`
                  }
                  className="inline-flex items-center justify-center w-6 h-6 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface hover:border-primary/60 cursor-pointer shrink-0"
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              ) : isRoot ? (
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-6 h-6 rounded bg-surface-container-high/60 border border-outline/60 text-primary shrink-0"
                >
                  <FolderTree className="w-3.5 h-3.5" />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-5 h-5 text-primary shrink-0"
                >
                  <CornerDownRight className="w-3.5 h-3.5" />
                </span>
              )}

              <button
                type="button"
                onClick={() =>
                  onUpdateFeatureStatus(feat.id, nextFeatureStatus(feat.status))
                }
                title="Klik untuk ubah status (Belum -> Proses -> Selesai)"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-label text-label-sm shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${meta.badgeClass}`}
              >
                <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{meta.label}</span>
              </button>

              {isRoot ? (
                <span className="px-2 py-0.5 rounded bg-primary/15 border border-primary/40 font-code text-[10px] uppercase tracking-wider text-primary">
                  ROOT
                </span>
              ) : (
                <span
                  title={`Bagian dari: ${node.ancestorTitles.join(' > ')}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant/70 font-label text-[11px] text-on-surface-variant max-w-xs truncate"
                >
                  <span>Bagian dari:</span>
                  <strong className="text-on-surface font-semibold truncate">
                    {node.ancestorTitles.join(' › ')}
                  </strong>
                </span>
              )}

              {node.subtreeStats.total > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-surface-container-high border border-outline font-code text-[11px] text-on-surface-variant tabular-nums">
                  {node.subtreeStats.done}/{node.subtreeStats.total} sub-fitur selesai
                </span>
              )}

              {!node.matchedDirectly && (
                <span className="px-2 py-0.5 rounded bg-surface-container-high border border-outline font-code text-[10px] text-on-surface-variant">
                  Induk konteks
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {feat.projectId && projectMap.get(feat.projectId) && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-container-high border border-outline font-label text-label-sm text-on-surface">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        projectMap.get(feat.projectId)?.color || '#F97316',
                    }}
                  />
                  <span>{projectMap.get(feat.projectId)?.name}</span>
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-surface-container-high border border-outline font-label text-label-sm text-on-surface-variant">
                {feat.module}
              </span>
              <span
                title={
                  feat.source === 'mcp'
                    ? 'Ditambahkan/diperbarui oleh AI via MCP'
                    : 'Ditambahkan manual oleh user'
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline font-code text-[11px] text-on-surface-variant"
              >
                {feat.source === 'mcp' ? (
                  <Cpu className="w-3 h-3 text-primary" aria-hidden="true" />
                ) : (
                  <User className="w-3 h-3 text-on-surface-variant" aria-hidden="true" />
                )}
                <span>{feat.source === 'mcp' ? 'MCP' : 'Manual'}</span>
              </span>
            </div>
          </div>

          {/* Feature Title, Description, Trello Dates/Checklist & Files */}
          <div className={isRoot ? 'pl-8' : 'pl-7'}>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingFeatureId(feat.id)}
                className={`text-left font-title ${
                  isRoot ? 'text-title-md' : 'text-title-sm'
                } text-on-surface hover:text-primary transition-colors cursor-pointer`}
              >
                {feat.title}
              </button>
              {feat.priority && (
                <span
                  className={`px-1.5 py-0.5 rounded font-code text-[10px] uppercase border ${
                    feat.priority === 'tinggi'
                      ? 'bg-error/15 text-error border-error/40'
                      : feat.priority === 'rendah'
                        ? 'bg-surface-container-high text-on-surface-variant border-outline'
                        : 'bg-burnt-orange-tint/40 text-primary border-primary/40'
                  }`}
                >
                  {feat.priority}
                </span>
              )}
            </div>
            {feat.description && (
              <p className="font-body text-body-sm text-on-surface-variant mt-1">
                {feat.description}
              </p>
            )}

            {(feat.startDate ||
              feat.dueDate ||
              (feat.checklist && feat.checklist.length > 0) ||
              node.timeline.earliestDate) && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {node.timeline.earliestDate && node.timeline.latestDate && (
                  <span
                    title={
                      node.timeline.fromSubtasks
                        ? `Timeline gabungan dari sub-task & sub-fitur: ${node.timeline.earliestDate} s/d ${node.timeline.latestDate}`
                        : `Rentang tanggal fitur: ${node.timeline.earliestDate} s/d ${node.timeline.latestDate}`
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-code text-[11px] ${
                      node.timeline.fromSubtasks
                        ? 'bg-primary/15 text-primary border-primary/45 font-medium'
                        : 'bg-surface-container-low text-on-surface-variant border-outline'
                    }`}
                  >
                    <CalendarRange className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {node.timeline.fromSubtasks ? 'Timeline Subtask: ' : 'Timeline: '}
                      {formatShortDateId(node.timeline.earliestDate)} →{' '}
                      {formatShortDateId(node.timeline.latestDate)}
                      {node.timeline.durationDays !== null
                        ? ` (${node.timeline.durationDays}h)`
                        : ''}
                    </span>
                  </span>
                )}
                {feat.startDate && !node.timeline.fromSubtasks && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline font-code text-[11px] text-on-surface-variant">
                    <Calendar className="w-3 h-3" aria-hidden="true" />
                    <span>Mulai: {feat.startDate}</span>
                  </span>
                )}
                {feat.dueDate && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-code text-[11px] ${
                      feat.status === 'selesai'
                        ? 'bg-success-container/70 text-on-success-container border-success/40'
                        : feat.dueDate < todayIso
                          ? 'bg-error/15 text-error border-error/40'
                          : feat.dueDate === todayIso
                            ? 'bg-burnt-orange-tint/60 text-primary border-primary/50'
                            : 'bg-surface-container-low text-on-surface-variant border-outline'
                    }`}
                  >
                    <Calendar className="w-3 h-3" aria-hidden="true" />
                    <span>Tenggat: {feat.dueDate}</span>
                  </span>
                )}
                {feat.checklist && feat.checklist.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setEditingFeatureId(feat.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline hover:border-primary/60 font-code text-[11px] text-on-surface-variant cursor-pointer"
                  >
                    <CheckSquare className="w-3 h-3 text-success" aria-hidden="true" />
                    <span>
                      {feat.checklist.filter((c) => c.done).length}/
                      {feat.checklist.length} tugas
                    </span>
                  </button>
                )}
              </div>
            )}

            {feat.files.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {feat.files.slice(0, 6).map((file) => {
                  const kind = detectFileKind(file);
                  const FIcon =
                    kind === 'image'
                      ? ImageIcon
                      : kind === 'video'
                        ? Film
                        : kind === 'audio'
                          ? Music
                          : kind === 'pdf'
                            ? FileText
                            : FileCode2;
                  const shortName = file.startsWith('data:')
                    ? `Lampiran (${kind})`
                    : file.split(/[/\\]/).pop() || file;
                  return (
                    <button
                      key={file}
                      type="button"
                      onClick={() => setPreviewFile(file)}
                      title={`Klik untuk pratinjau ${file}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline hover:border-primary hover:text-primary font-code text-[11px] text-on-surface-variant transition-colors cursor-pointer"
                    >
                      <FIcon className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                      <span className="max-w-[200px] truncate">{shortName}</span>
                    </button>
                  );
                })}
                {feat.files.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setEditingFeatureId(feat.id)}
                    className="px-2 py-0.5 rounded bg-surface-container-high border border-outline font-code text-[11px] text-primary hover:border-primary cursor-pointer"
                  >
                    +{feat.files.length - 6} berkas
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-outline/60">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStartSubFeature(feat)}
                title={`Tambah sub-fitur di bawah ${feat.title}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-burnt-orange-tint/40 border border-primary/50 text-primary hover:bg-burnt-orange-tint/70 font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sub-fitur</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const prompt = buildFeatureWorkPrompt(
                    feat,
                    features,
                    wikis,
                    skills,
                  );
                  void copyToClipboard(prompt);
                  setCopiedFeatureId(feat.id);
                  window.setTimeout(
                    () =>
                      setCopiedFeatureId((cur) => (cur === feat.id ? null : cur)),
                    1800,
                  );
                }}
                title="Salin prompt konteks fitur + Wiki + Skill untuk dikerjakan oleh AI"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-primary/40 text-on-surface hover:text-primary hover:border-primary font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {copiedFeatureId === feat.id ? (
                  <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                )}
                <span>
                  {copiedFeatureId === feat.id ? 'Prompt Tersalin!' : 'Prompt AI'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setEditingFeatureId(feat.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface hover:border-primary/60 font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenWikiForFeature(feat)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface hover:border-primary/60 font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{feat.wikiSlug ? 'Buka Wiki' : 'Buat Wiki'}</span>
              </button>
              <button
                type="button"
                onClick={() => onViewInGraph(feat.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-primary hover:border-primary/60 font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Network className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Graph</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {onChangeFeatureParent && (
                <label className="inline-flex items-center gap-1">
                  <span className="sr-only-live">Ubah induk fitur {feat.title}</span>
                  <select
                    aria-label={`Induk untuk ${feat.title}`}
                    value={feat.parentId ?? ''}
                    onChange={(e) =>
                      onChangeFeatureParent(feat.id, e.target.value || null)
                    }
                    className="max-w-[170px] rounded bg-surface-container-low border border-outline px-2 py-1 font-label text-[11px] text-on-surface-variant hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="">Induk: Root</option>
                    {flattenFeatureOptions(features, feat.id).map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {`${'— '.repeat(opt.depth)}${opt.label}`}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                type="button"
                aria-label={`Hapus fitur ${feat.title}`}
                title="Hapus fitur"
                onClick={() => onDeleteFeature(feat.id)}
                className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </article>

        {hasChildren && !isCollapsed && (
          <ul
            aria-label={`Sub-fitur dari ${feat.title}`}
            className="ml-4 sm:ml-7 pl-4 border-l-2 border-outline-variant/75 flex flex-col gap-2.5 mt-2.5"
          >
            {node.children.map((child) => renderTreeNode(child))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-gutter-lg">
      {/* Header & Progress Bar */}
      <section
        aria-label="Ringkasan fitur proyek"
        className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">
              Pohon Fitur (Root &amp; Sub-fitur) — {projectName}
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
              Setiap sub-fitur berada di bawah fitur root-nya agar alur dan bagian fiturnya selalu jelas, baik diisi manual maupun lewat MCP.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm shrink-0">
            <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container border border-success/30 font-label text-label-sm">
              {progress.done} Selesai
            </span>
            <span className="px-3 py-1 rounded-full bg-burnt-orange-tint/60 text-primary border border-primary/40 font-label text-label-sm">
              {progress.inProgress} Proses
            </span>
            <span className="px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant border border-outline-variant font-label text-label-sm">
              {progress.todo} Belum
            </span>
            {onOpenProjectManager && (
              <button
                type="button"
                onClick={onOpenProjectManager}
                title="Kelola daftar proyek (Tambah, Edit, Hapus)"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-high border border-primary/50 text-primary font-label text-label-sm hover:bg-burnt-orange-tint/40 cursor-pointer"
              >
                <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kelola Proyek ({projects.length})</span>
              </button>
            )}
            {onCopySprintSummary && (
              <button
                type="button"
                onClick={onCopySprintSummary}
                title="Salin ringkasan progres proyek dalam format Markdown"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary hover:text-primary cursor-pointer"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>Rekap MD</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-gutter-md">
          <div className="flex-1 h-2.5 rounded-full bg-surface-container-low border border-outline overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-primary to-success transition-all duration-surface-enter"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <span className="font-code text-label-md text-on-surface tabular-nums shrink-0">
            {progress.done}/{progress.total} ({progress.percent}%)
          </span>
        </div>
      </section>

      {/* Quick Add Root / Sub-feature Form */}
      <form
        onSubmit={handleQuickAdd}
        aria-label="Tambah fitur atau sub-fitur baru"
        className="rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-sm"
      >
        {selectedParentFeature && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded bg-burnt-orange-tint/40 border border-primary/50">
            <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-primary">
              <CornerDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Menambah sub-fitur di bawah: <strong>{selectedParentFeature.title}</strong>
              </span>
            </span>
            <button
              type="button"
              onClick={() => setNewParentId('')}
              aria-label="Batalkan pilihan induk, buat sebagai fitur root"
              className="inline-flex items-center gap-1 text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Root</span>
            </button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-gutter-sm">
          <div className="flex-1 min-w-0">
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
                  ? `Tambah sub-fitur untuk "${selectedParentFeature.title}"...`
                  : 'Tambah fitur root atau pilih induk di kanan...'
              }
              className="w-full rounded-md bg-surface-container-low border border-outline px-gutter-md py-gutter-sm font-body text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm shrink-0">
            {projects.length > 0 && (
              <>
                <label htmlFor="quick-feature-project" className="sr-only-live">
                  Pilih proyek
                </label>
                <select
                  id="quick-feature-project"
                  value={effectiveNewProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  title="Pilih Proyek untuk fitur ini"
                  className="max-w-[160px] rounded-md bg-surface-container-low border border-outline px-2.5 py-gutter-sm font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </>
            )}

            <label htmlFor="quick-feature-parent" className="sr-only-live">
              Induk / Root fitur
            </label>
            <select
              id="quick-feature-parent"
              value={newParentId}
              onChange={(e) => setNewParentId(e.target.value)}
              className="max-w-[220px] rounded-md bg-surface-container-low border border-outline px-3 py-gutter-sm font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">Root (Fitur Utama)</option>
              {parentOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {`${'— '.repeat(opt.depth)}${opt.label}`}
                </option>
              ))}
            </select>

            <label htmlFor="quick-feature-module" className="sr-only-live">
              Nama modul
            </label>
            <input
              id="quick-feature-module"
              type="text"
              value={newModule}
              onChange={(e) => setNewModule(e.target.value)}
              placeholder="Modul"
              className="w-24 rounded-md bg-surface-container-low border border-outline px-3 py-gutter-sm font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />

            <label htmlFor="quick-feature-status" className="sr-only-live">
              Status awal fitur
            </label>
            <select
              id="quick-feature-status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as FeatureStatus)}
              className="rounded-md bg-surface-container-low border border-outline px-3 py-gutter-sm font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="belum">Belum</option>
              <option value="proses">Proses</option>
              <option value="selesai">Selesai</option>
            </select>

            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{selectedParentFeature ? 'Tambah Sub-fitur' : 'Tambah Fitur'}</span>
            </button>
          </div>
        </div>

        {newTitle.trim().length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-gutter-sm">
            <div className="sm:col-span-7">
              <label htmlFor="quick-feature-desc" className="sr-only-live">
                Catatan singkat fitur (opsional)
              </label>
              <input
                id="quick-feature-desc"
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Catatan singkat / kriteria selesai (opsional)..."
                className="w-full rounded-md bg-surface-container-low border border-outline px-gutter-md py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="quick-feature-due" className="sr-only-live">
                Tenggat waktu (opsional)
              </label>
              <input
                id="quick-feature-due"
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                title="Tenggat waktu fitur (opsional)"
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-code text-body-sm text-on-surface"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="quick-feature-priority" className="sr-only-live">
                Prioritas
              </label>
              <select
                id="quick-feature-priority"
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as FeaturePriority)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
              >
                <option value="rendah">Rendah</option>
                <option value="sedang">Sedang</option>
                <option value="tinggi">Tinggi</option>
              </select>
            </div>
          </div>
        )}
      </form>

      {/* Filter, Expand/Collapse & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status fitur">
          {(['semua', 'belum', 'proses', 'selesai'] as const).map((st) => {
            const active = statusFilter === st;
            const label =
              st === 'semua'
                ? 'Semua'
                : st === 'belum'
                  ? 'Belum'
                  : st === 'proses'
                    ? 'Proses'
                    : 'Selesai';
            return (
              <button
                key={st}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-full border font-label text-label-sm transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  active
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container border-outline text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            );
          })}

          {projects.length > 0 && (
            <>
              <label htmlFor="project-filter-select" className="sr-only-live">
                Filter proyek
              </label>
              <select
                id="project-filter-select"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="ml-1 rounded-full bg-surface-container border border-outline px-3 py-1.5 font-label text-label-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="semua">Semua Proyek</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    Proyek: {p.name}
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
            className="ml-1 rounded-full bg-surface-container border border-outline px-3 py-1.5 font-label text-label-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {modules.map((m) => (
              <option key={m} value={m}>
                {m === 'semua' ? 'Semua Modul' : `Modul: ${m}`}
              </option>
            ))}
          </select>

          {collapsibleIds.length > 0 && (
            <div className="flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={handleExpandAll}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-container border border-outline font-label text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Buka Semua</span>
              </button>
              <button
                type="button"
                onClick={handleCollapseAll}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-container border border-outline font-label text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <ChevronsDownUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tutup Semua</span>
              </button>
            </div>
          )}
        </div>

        <div className="relative w-full sm:w-64">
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
            placeholder="Cari fitur, root, atau file..."
            className="w-full rounded-md bg-surface-container border border-outline pl-9 pr-3 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>
      </div>

      {/* Hierarchical Root -> Sub-feature Tree */}
      {treeNodes.length === 0 ? (
        <div className="rounded-lg bg-surface-container border border-dashed border-outline-variant p-gutter-xl text-center">
          <p className="font-title text-title-sm text-on-surface">
            Belum ada fitur yang cocok dengan filter ini
          </p>
          <p className="font-body text-body-sm text-on-surface-variant mt-1">
            Tambahkan fitur root atau sub-fitur lewat form di atas, atau sinkronkan langsung dari AI via MCP.
          </p>
        </div>
      ) : (
        <ul aria-label="Pohon fitur root" className="flex flex-col gap-gutter-md">
          {treeNodes.map((rootNode) => renderTreeNode(rootNode))}
        </ul>
      )}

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

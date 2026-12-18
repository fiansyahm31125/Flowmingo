import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  Cpu,
  FileText,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  GripVertical,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Sparkles,
  MoreHorizontal,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { FlowmingoWorkspaceState, SkillItem } from '../types/flowmingo';
import {
  copyToClipboard,
  exportSkillMarkdownToDir,
  isDesktopRuntime,
  pickProjectFolder,
} from '../utils/desktop';
import { buildAgentsMdMarkdown, formatSkillMd } from '../utils/generators';
import {
  buildFolderTree,
  collectOrderedFolderPaths,
  type FolderTreeNode,
  listAncestorPaths,
  loadCollapsedFolders,
  normalizeFolderPath,
  remapCollapsedFolders,
  removeCollapsedFolders,
  saveCollapsedFolders,
  SKILL_COLLAPSED_STORAGE_KEY,
} from '../utils/folders';
import { slugify } from '../utils/graph';
import {
  SKILL_SIDEBAR_HEIGHT_KEY,
  SKILL_SIDEBAR_WIDTH_KEY,
  SplitHandle,
  usePersistedSplitSizes,
} from './SplitHandle';

const DEFAULT_SKILL_GROUPS = ['UI', 'Develop', 'Testing', 'Docs', 'DevOps'];
/** Internal value for skills without a folder; shown at the tree root. */
const NO_FOLDER = 'Umum';
const groupLabel = (grp: string) => (grp === NO_FOLDER ? 'Tanpa folder' : grp);

interface SkillsViewProps {
  workspaceState: FlowmingoWorkspaceState;
  skills: SkillItem[];
  skillCategories?: string[];
  onUpsertSkill: (skill: {
    id?: string;
    name: string;
    category?: string;
    description: string;
    triggers: string[];
    instructions: string;
    tags: string[];
    linkedModules: string[];
  }) => string;
  onCreateCategory?: (name: string) => void;
  onRenameCategory?: (oldName: string, newName: string) => void;
  onDeleteCategory?: (name: string) => void;
  onMoveSkill?: (
    skillId: string,
    targetCategory: string,
    targetSkillId?: string,
    position?: 'before' | 'after',
  ) => void;
  onReorderCategory?: (
    sourceFolder: string,
    targetFolder: string | null,
    position: 'before' | 'after' | 'inside',
  ) => void;
  onDeleteSkill: (id: string) => void;
  onAnnounce: (msg: string) => void;
}

export function SkillsView({
  workspaceState,
  skills,
  skillCategories = [],
  onUpsertSkill,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
  onMoveSkill,
  onReorderCategory,
  onDeleteSkill,
  onAnnounce,
}: SkillsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    skills[0]?.id ?? null,
  );
  const [search, setSearch] = useState('');
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>('semua');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() =>
    loadCollapsedFolders(SKILL_COLLAPSED_STORAGE_KEY),
  );
  useEffect(() => {
    saveCollapsedFolders(SKILL_COLLAPSED_STORAGE_KEY, collapsedGroups);
  }, [collapsedGroups]);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Develop');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupParent, setNewGroupParent] = useState<string>('');
  const [newGroupName, setNewGroupName] = useState('');
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameGroupDraft, setRenameGroupDraft] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [showRawPreview, setShowRawPreview] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const split = usePersistedSplitSizes({
    widthKey: SKILL_SIDEBAR_WIDTH_KEY,
    heightKey: SKILL_SIDEBAR_HEIGHT_KEY,
    defaultWidth: 300,
    defaultHeight: 260,
  });

  type SkillDragItem =
    | { kind: 'skill'; id: string; label: string }
    | { kind: 'folder'; folder: string; label: string };
  type SkillDropTarget =
    | { kind: 'root' }
    | { kind: 'folder'; folder: string; position: 'before' | 'after' | 'inside' }
    | { kind: 'skill'; id: string; folder: string; position: 'before' | 'after' };

  const [draggingItem, setDraggingItem] = useState<SkillDragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<SkillDropTarget | null>(null);
  const treeRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const gestureRef = useRef<{
    item: SkillDragItem;
    pointer: number;
    x: number;
    y: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    width: number;
    active: boolean;
    frame: number;
  } | null>(null);

  const allGroups = useMemo(
    () =>
      collectOrderedFolderPaths(
        [...skillCategories, ...DEFAULT_SKILL_GROUPS],
        skills.map((s) => normalizeFolderPath(s.category) || 'Umum'),
      ),
    [skillCategories, skills],
  );
  const groupOptions = useMemo(
    () => [NO_FOLDER, ...allGroups.filter((g) => g !== NO_FOLDER)],
    [allGroups],
  );

  function expandCategoryAncestors(category?: string | null) {
    const clean = normalizeFolderPath(category);
    if (!clean) return;
    setCollapsedGroups((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const anc of listAncestorPaths(clean)) {
        if (next[anc]) {
          delete next[anc];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }

  function targetAt(x: number, y: number, item: SkillDragItem): SkillDropTarget | null {
    const hit = document.elementFromPoint(x, y);
    if (!hit || !treeRef.current?.contains(hit)) return null;
    if (hit.closest('[data-skill-root-drop]')) return { kind: 'root' };

    const skillRow = hit.closest<HTMLElement>('[data-skill-item-drop]');
    if (skillRow && item.kind === 'skill') {
      const id = skillRow.dataset.skillItemDrop;
      const folder = skillRow.dataset.skillItemFolder ?? 'Umum';
      if (id && id !== item.id) {
        const bounds = skillRow.getBoundingClientRect();
        const offset = (y - bounds.top) / Math.max(1, bounds.height);
        return {
          kind: 'skill',
          id,
          folder,
          position: offset < 0.5 ? 'before' : 'after',
        };
      }
    }

    const folderRow = hit.closest<HTMLElement>('[data-skill-folder-drop]');
    const folder = folderRow?.dataset.skillFolderDrop;
    if (folderRow && folder) {
      if (
        item.kind === 'folder' &&
        (item.folder === folder || folder.startsWith(`${item.folder}/`))
      ) {
        return null;
      }
      if (item.kind === 'skill') {
        return { kind: 'folder', folder, position: 'inside' };
      }
      const bounds = folderRow.getBoundingClientRect();
      const offset = (y - bounds.top) / Math.max(1, bounds.height);
      if (folder === 'Umum') {
        return { kind: 'folder', folder, position: offset < 0.5 ? 'before' : 'after' };
      }
      return {
        kind: 'folder',
        folder,
        position: offset < 0.28 ? 'before' : offset > 0.72 ? 'after' : 'inside',
      };
    }
    return null;
  }

  function sameTarget(a: SkillDropTarget | null, b: SkillDropTarget | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'root') return true;
    if (a.kind === 'folder' && b.kind === 'folder') {
      return a.folder === b.folder && a.position === b.position;
    }
    if (a.kind === 'skill' && b.kind === 'skill') {
      return a.id === b.id && a.position === b.position && a.folder === b.folder;
    }
    return false;
  }

  function drawDrag() {
    const drag = gestureRef.current;
    const list = treeRef.current;
    if (!drag?.active || !list) return;
    const bounds = list.getBoundingClientRect();
    if (
      drag.x >= bounds.left &&
      drag.x <= bounds.right &&
      drag.y >= bounds.top &&
      drag.y <= bounds.bottom
    ) {
      const zone = Math.min(42, bounds.height / 3);
      const edge =
        Math.max(0, zone - (bounds.bottom - drag.y)) -
        Math.max(0, zone - (drag.y - bounds.top));
      if (edge) list.scrollTop += edge / 4;
    }
    if (previewRef.current) {
      previewRef.current.style.transform = `translate3d(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px, 0)`;
      previewRef.current.style.visibility = 'visible';
    }
    const target = targetAt(drag.x, drag.y, drag.item);
    setDropTarget((cur) => (sameTarget(cur, target) ? cur : target));
    drag.frame = requestAnimationFrame(drawDrag);
  }

  function cancelDrag() {
    if (gestureRef.current) cancelAnimationFrame(gestureRef.current.frame);
    gestureRef.current = null;
    setDraggingItem(null);
    setDropTarget(null);
  }

  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gestureRef.current?.active) {
        e.preventDefault();
        cancelDrag();
      }
    };
    window.addEventListener('keydown', onEscape, true);
    window.addEventListener('blur', cancelDrag);
    return () => {
      window.removeEventListener('keydown', onEscape, true);
      window.removeEventListener('blur', cancelDrag);
      if (gestureRef.current) cancelAnimationFrame(gestureRef.current.frame);
    };
  }, []);

  function handleTreePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = gestureRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.active || Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 5) {
      return;
    }
    drag.active = true;
    suppressClickRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic event errors
    }
    setDraggingItem(drag.item);
    drag.frame = requestAnimationFrame(drawDrag);
  }

  function handleTreePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = gestureRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const target = drag.active ? targetAt(event.clientX, event.clientY, drag.item) : null;
    const item = drag.item;
    cancelDrag();
    if (!target) return;

    if (item.kind === 'skill') {
      if (target.kind === 'root') {
        onMoveSkill?.(item.id, 'Umum');
      } else if (target.kind === 'folder') {
        onMoveSkill?.(item.id, target.folder);
        expandCategoryAncestors(target.folder);
      } else if (target.kind === 'skill') {
        onMoveSkill?.(item.id, target.folder, target.id, target.position);
        expandCategoryAncestors(target.folder);
      }
    } else if (item.kind === 'folder') {
      const leafName = item.folder.split('/').pop() || item.folder;
      if (target.kind === 'root') {
        onReorderCategory?.(item.folder, null, 'after');
        if (leafName !== item.folder) {
          setCollapsedGroups((prev) =>
            remapCollapsedFolders(prev, item.folder, leafName),
          );
        }
      } else if (target.kind === 'folder') {
        onReorderCategory?.(item.folder, target.folder, target.position);
        const nextPath =
          target.position === 'inside'
            ? `${target.folder}/${leafName}`
            : (() => {
                const parent = target.folder.includes('/')
                  ? target.folder.slice(0, target.folder.lastIndexOf('/'))
                  : '';
                return parent ? `${parent}/${leafName}` : leafName;
              })();
        if (nextPath !== item.folder) {
          setCollapsedGroups((prev) =>
            remapCollapsedFolders(prev, item.folder, nextPath),
          );
        }
        if (target.position === 'inside') {
          expandCategoryAncestors(target.folder);
        }
      }
    }
  }

  const currentId =
    selectedId && skills.some((s) => s.id === selectedId)
      ? selectedId
      : (skills[0]?.id ?? null);
  const currentSkill = skills.find((s) => s.id === currentId) ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skills.filter((s) => {
      const cat = normalizeFolderPath(s.category) || 'Umum';
      if (
        activeGroupFilter !== 'semua' &&
        cat !== activeGroupFilter &&
        !cat.startsWith(`${activeGroupFilter}/`)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.triggers.some((t) => t.toLowerCase().includes(q)) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [skills, search, activeGroupFilter]);

  const folderTree = useMemo(() => {
    const skillsByPath = new Map<string, SkillItem[]>();
    for (const sk of filtered) {
      const cleanCat = normalizeFolderPath(sk.category) || 'Umum';
      const list = skillsByPath.get(cleanCat) ?? [];
      list.push(sk);
      skillsByPath.set(cleanCat, list);
    }
    const hasSearch = search.trim().length > 0;
    const orderedPaths = hasSearch
      ? [...skillsByPath.keys()]
      : allGroups.filter(
          (grp) =>
            (activeGroupFilter === 'semua' ||
              grp === activeGroupFilter ||
              grp.startsWith(`${activeGroupFilter}/`)) &&
            ((skillsByPath.get(grp)?.length ?? 0) > 0 ||
              skillCategories.some((c) => c === grp || c.startsWith(`${grp}/`)) ||
              activeGroupFilter === grp),
        );
    return buildFolderTree(orderedPaths, skillsByPath, 'Umum');
  }, [filtered, allGroups, skillCategories, activeGroupFilter, search]);

  const rawSkillMd = useMemo(
    () => (currentSkill ? formatSkillMd(currentSkill) : ''),
    [currentSkill],
  );

  function handleCreateSkill(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const targetCat = normalizeFolderPath(newCategory) || 'Umum';
    const id = onUpsertSkill({
      name: clean,
      category: targetCat,
      description: `Panduan skill ${clean} untuk coding agent.`,
      triggers: [clean.toLowerCase()],
      instructions: `## Langkah Kerja\n1. Pahami konteks proyek lewat MCP Flowmingo.\n2. Terapkan standar ${clean}.\n3. Verifikasi hasil dengan test & build.`,
      tags: ['custom'],
      linkedModules: ['Core'],
    });
    expandCategoryAncestors(targetCat);
    if (
      activeGroupFilter !== 'semua' &&
      targetCat !== activeGroupFilter &&
      !targetCat.startsWith(`${activeGroupFilter}/`)
    ) {
      setActiveGroupFilter('semua');
    }
    setNewName('');
    setSelectedId(id);
  }

  async function handleCopy(key: string, text: string, label: string) {
    await copyToClipboard(text);
    setCopiedKey(key);
    onAnnounce(label);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  }

  async function handleExportToAgentDir() {
    if (!currentSkill) return;
    setExportNote('');
    if (!isDesktopRuntime()) {
      await handleCopy('skill-md', rawSkillMd, 'SKILL.md disalin ke clipboard');
      setExportNote('Mode Web: isi SKILL.md disalin ke clipboard.');
      return;
    }
    try {
      const folder = await pickProjectFolder();
      if (!folder) return;
      const savedPath = await exportSkillMarkdownToDir(
        folder,
        currentSkill.name,
        rawSkillMd,
      );
      setExportNote(`Tersimpan ke ${savedPath}`);
      onAnnounce(`Skill ${currentSkill.name} diekspor`);
    } catch (err) {
      setExportNote(`Gagal ekspor: ${String(err)}`);
    }
  }

  function updateField(patch: Partial<SkillItem>) {
    if (!currentSkill) return;
    onUpsertSkill({
      id: currentSkill.id,
      name: patch.name ?? currentSkill.name,
      category: patch.category ?? currentSkill.category ?? 'Umum',
      description: patch.description ?? currentSkill.description,
      triggers: patch.triggers ?? currentSkill.triggers,
      instructions: patch.instructions ?? currentSkill.instructions,
      tags: patch.tags ?? currentSkill.tags,
      linkedModules: patch.linkedModules ?? currentSkill.linkedModules,
    });
  }

  return (
    <div
      ref={splitContainerRef}
      className="w-full max-w-7xl mx-auto flex flex-col md:flex-row flex-1 min-h-0 h-full"
    >
      {/* Left Sidebar: Skill Catalog */}
      {sidebarOpen && (
      <>
      <aside
        aria-label="Katalog Skill AI"
        style={{
          ['--pane-w' as string]: `${split.width}px`,
          ['--pane-h' as string]: `${split.height}px`,
        }}
        className="w-full md:w-[var(--pane-w)] md:max-w-[calc(100%-260px)] shrink-0 rounded-lg bg-surface-container border border-outline p-3 flex flex-col gap-2.5 h-[var(--pane-h)] max-h-[60vh] md:h-full md:min-h-0 md:max-h-none overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-headline text-title-md text-on-surface flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Skill Hub ({skills.length})</span>
          </h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setNewGroupParent('');
                setShowNewGroup((v) => !v);
              }}
              title="Buat kelompok/folder skill baru (bisa bertingkat, mis. UI/Design)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline text-[11px] font-label text-on-surface-variant hover:text-primary hover:border-primary/60 cursor-pointer"
            >
              <FolderPlus className="w-3 h-3" aria-hidden="true" />
              <span>Grup</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'agents-md',
                  buildAgentsMdMarkdown(workspaceState),
                  'AGENTS.md proyek disalin ke clipboard',
                )
              }
              title="Salin generator AGENTS.md proyek"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline text-[11px] font-code text-on-surface-variant hover:text-primary hover:border-primary/60 cursor-pointer"
            >
              {copiedKey === 'agents-md' ? (
                <Check className="w-3 h-3 text-success" aria-hidden="true" />
              ) : (
                <FileText className="w-3 h-3" aria-hidden="true" />
              )}
              <span>AGENTS.md</span>
            </button>
          </div>
        </div>

        {showNewGroup && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanLeaf = newGroupName.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
              if (!cleanLeaf) return;
              const fullPath = newGroupParent ? `${newGroupParent}/${cleanLeaf}` : cleanLeaf;
              onCreateCategory?.(fullPath);
              setNewCategory(fullPath);
              expandCategoryAncestors(fullPath);
              setNewGroupName('');
              setNewGroupParent('');
              setShowNewGroup(false);
            }}
            className="flex flex-col gap-1"
          >
            {newGroupParent && (
              <div className="flex items-center justify-between text-[11px] text-primary px-1">
                <span className="truncate">Subfolder di: /{newGroupParent}</span>
                <button
                  type="button"
                  onClick={() => setNewGroupParent('')}
                  className="text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
                >
                  Root
                </button>
              </div>
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder={
                  newGroupParent
                    ? `Nama subfolder di /${newGroupParent}...`
                    : 'Nama folder (mis. UI atau UI/Design)...'
                }
                autoFocus
                className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-primary/50 px-2.5 py-1 font-body text-body-sm text-on-surface"
              />
              <button
                type="submit"
                disabled={!newGroupName.trim()}
                className="px-2.5 py-1 rounded bg-primary text-on-primary font-label text-label-sm cursor-pointer disabled:opacity-50"
              >
                Buat
              </button>
            </div>
          </form>
        )}

        {/* Compact Group Filter Dropdown (scales cleanly to 200+ skills & many groups) */}
        <div className="flex items-center gap-1.5">
          <label htmlFor="skill-group-filter" className="sr-only-live">
            Filter kelompok skill
          </label>
          <select
            id="skill-group-filter"
            value={activeGroupFilter}
            onChange={(e) => setActiveGroupFilter(e.target.value)}
            className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
          >
            <option value="semua">Semua Grup ({skills.length})</option>
            {groupOptions.map((grp) => {
              const count = skills.filter((s) => {
                const cat = normalizeFolderPath(s.category) || 'Umum';
                return cat === grp || cat.startsWith(`${grp}/`);
              }).length;
              return (
                <option key={grp} value={grp}>
                  {groupLabel(grp)} ({count})
                </option>
              );
            })}
          </select>
        </div>

        <form onSubmit={handleCreateSkill} className="flex flex-col gap-1.5">
          <div className="flex gap-1.5">
            <label htmlFor="new-skill-name" className="sr-only-live">
              Nama skill baru
            </label>
            <input
              id="new-skill-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="+ Skill baru (mis. ui-polish)..."
              className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              aria-label="Buat skill baru"
              className="px-2.5 py-1.5 rounded bg-primary text-on-primary hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <select
            aria-label="Pilih kelompok untuk skill baru"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="w-full rounded-md bg-surface-container-low border border-outline px-2 py-1 font-label text-[11px] text-on-surface-variant"
          >
            {groupOptions.map((grp) => (
              <option key={grp} value={grp}>
                Grup: {groupLabel(grp)}
              </option>
            ))}
          </select>
        </form>

        <div className="relative">
          <label htmlFor="skill-search" className="sr-only-live">
            Cari skill
          </label>
          <Search
            className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="skill-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari skill atau trigger..."
            className="w-full rounded-md bg-surface-container-low border border-outline pl-8 pr-2.5 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>

        {/* Nested Skill Folder Tree with PostDove-grade Pointer Drag & Drop */}
        <div
          ref={treeRef}
          onPointerDownCapture={() => {
            suppressClickRef.current = false;
          }}
          onPointerMove={handleTreePointerMove}
          onPointerUp={handleTreePointerUp}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={(e) => {
            if (e.target === e.currentTarget) cancelDrag();
          }}
          onClickCapture={(e) => {
            if (!suppressClickRef.current || e.detail === 0) return;
            suppressClickRef.current = false;
            e.preventDefault();
            e.stopPropagation();
          }}
          className="flow-scroll flex-1 overflow-y-auto flex flex-col gap-1 pr-1 select-none"
        >
          {(() => {
            const renderSkillItem = (sk: SkillItem, folderName: string) => {
                            const active = sk.id === currentId;
                            const skillPos =
                              dropTarget?.kind === 'skill' && dropTarget.id === sk.id
                                ? dropTarget.position
                                : undefined;
                            const isDraggingSkill =
                              draggingItem?.kind === 'skill' && draggingItem.id === sk.id;
                            return (
                              <div
                                key={sk.id}
                                data-skill-item-drop={sk.id}
                                data-skill-item-folder={folderName}
                                onPointerDown={(e) => {
                                  if (!onMoveSkill || !e.isPrimary || e.button !== 0) return;
                                  const bounds = e.currentTarget.getBoundingClientRect();
                                  gestureRef.current = {
                                    item: { kind: 'skill', id: sk.id, label: sk.name },
                                    pointer: e.pointerId,
                                    x: e.clientX,
                                    y: e.clientY,
                                    startX: e.clientX,
                                    startY: e.clientY,
                                    offsetX: e.clientX - bounds.left,
                                    offsetY: e.clientY - bounds.top,
                                    width: bounds.width,
                                    active: false,
                                    frame: 0,
                                  };
                                }}
                                className={`relative ${isDraggingSkill ? 'opacity-40' : ''}`}
                              >
                                {(skillPos === 'before' || skillPos === 'after') && (
                                  <span
                                    aria-hidden="true"
                                    className={`pointer-events-none absolute left-1 right-1 h-0.5 bg-primary rounded-full z-10 ${
                                      skillPos === 'before' ? 'top-0' : 'bottom-0'
                                    }`}
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedId(sk.id);
                                    setExportNote('');
                                  }}
                                  className={`w-full text-left rounded-md px-2 py-1.5 border transition-colors cursor-grab active:cursor-grabbing touch-none group ${
                                    active
                                      ? 'bg-surface-container-high border-primary/70 text-on-surface'
                                      : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="flex items-center gap-1 min-w-0">
                                      <GripVertical
                                        className="w-3 h-3 text-on-surface-variant/40 group-hover:text-on-surface-variant shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span className="font-code text-label-sm truncate">
                                        {sk.name}
                                      </span>
                                    </span>
                                    {sk.source === 'mcp' ? (
                                      <Cpu className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                                    ) : (
                                      <User className="w-3 h-3 text-on-surface-variant shrink-0" aria-hidden="true" />
                                    )}
                                  </div>
                                  {sk.linkedModules.length > 0 && (
                                    <p className="font-body text-[11px] text-on-surface-variant truncate mt-0.5 pl-4">
                                      Modul: {sk.linkedModules.join(', ')}
                                    </p>
                                  )}
                                </button>
                              </div>
                            );
            };

            const renderFolderNode = (node: FolderTreeNode<SkillItem>) => {
              const groupName = node.path;
              const isSearching = search.trim().length > 0;
              const isCollapsed = isSearching ? false : Boolean(collapsedGroups[groupName]);
              const isRenaming = renamingGroup === groupName;
              const canEditGroup = groupName !== 'Umum';
              const canDeleteGroup = Boolean(onDeleteCategory && groupName !== 'Umum');
              const folderPos =
                dropTarget?.kind === 'folder' && dropTarget.folder === groupName
                  ? dropTarget.position
                  : undefined;
              const isDraggingFolder =
                draggingItem?.kind === 'folder' && draggingItem.folder === groupName;

              return (
                <div
                  key={groupName}
                  className={`flex flex-col gap-0.5 ${isDraggingFolder ? 'opacity-40' : ''}`}
                >
                  <div
                    data-skill-folder-drop={groupName}
                    onPointerDown={(e) => {
                      if (
                        isRenaming ||
                        !canEditGroup ||
                        !onReorderCategory ||
                        !e.isPrimary ||
                        e.button !== 0
                      ) {
                        return;
                      }
                      if ((e.target as Element).closest('button:not([data-folder-grip])')) {
                        return;
                      }
                      const bounds = e.currentTarget.getBoundingClientRect();
                      gestureRef.current = {
                        item: { kind: 'folder', folder: groupName, label: node.name },
                        pointer: e.pointerId,
                        x: e.clientX,
                        y: e.clientY,
                        startX: e.clientX,
                        startY: e.clientY,
                        offsetX: e.clientX - bounds.left,
                        offsetY: e.clientY - bounds.top,
                        width: bounds.width,
                        active: false,
                        frame: 0,
                      };
                    }}
                    style={{ paddingLeft: 4 + Math.min(node.depth, 5) * 12 }}
                    className={`relative flex items-center gap-1 pr-1.5 py-1 rounded group transition-colors ${
                      folderPos === 'inside'
                        ? 'bg-primary/15 outline outline-1 -outline-offset-1 outline-primary'
                        : 'hover:bg-surface-container-low'
                    }`}
                  >
                    {(folderPos === 'before' || folderPos === 'after') && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute left-1.5 right-1.5 h-0.5 bg-primary rounded-full z-10 ${
                          folderPos === 'before' ? 'top-0' : 'bottom-0'
                        }`}
                      />
                    )}
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const next = renameGroupDraft.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
                          if (next && next !== groupName) {
                            onRenameCategory?.(groupName, next);
                            setCollapsedGroups((prev) =>
                              remapCollapsedFolders(prev, groupName, next),
                            );
                            if (activeGroupFilter === groupName) setActiveGroupFilter(next);
                            if (newCategory === groupName) setNewCategory(next);
                          }
                          setRenamingGroup(null);
                        }}
                        className="flex-1 flex items-center gap-1 min-w-0"
                      >
                        <Folder className="w-3.5 h-3.5 text-primary shrink-0" />
                        <input
                          type="text"
                          value={renameGroupDraft}
                          onChange={(e) => setRenameGroupDraft(e.target.value)}
                          aria-label={`Ubah nama grup ${groupName}`}
                          autoFocus
                          className="flex-1 min-w-0 rounded bg-surface-container-low border border-primary px-1.5 py-0.5 text-[12px] text-on-surface"
                        />
                        <button
                          type="submit"
                          aria-label="Simpan nama grup"
                          className="p-0.5 text-success cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingGroup(null)}
                          aria-label="Batal ubah nama grup"
                          className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        {canEditGroup && (
                          <GripVertical
                            className="w-3 h-3 text-on-surface-variant/40 group-hover:text-on-surface-variant shrink-0 cursor-grab active:cursor-grabbing"
                            aria-hidden="true"
                          />
                        )}
                        <button
                          type="button"
                          data-folder-grip={canEditGroup || undefined}
                          onClick={() =>
                            setCollapsedGroups((p) => {
                              const next = { ...p };
                              if (next[groupName]) {
                                delete next[groupName];
                              } else {
                                next[groupName] = true;
                              }
                              return next;
                            })
                          }
                          title={
                            canEditGroup
                              ? `${groupName} (${node.totalCount} skill) — seret untuk mengurutkan atau memindahkan ke folder lain`
                              : `${groupName} (${node.totalCount} skill)`
                          }
                          className={`flex flex-1 items-center gap-1.5 text-left min-w-0 touch-none ${
                            canEditGroup ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                          }`}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
                          )}
                          {isCollapsed ? (
                            <Folder className="w-3.5 h-3.5 text-primary shrink-0" />
                          ) : (
                            <FolderOpen className="w-3.5 h-3.5 text-primary shrink-0" />
                          )}
                          <span className="font-title text-[12px] text-on-surface truncate">
                            {node.name}
                          </span>
                          <span className="font-code text-[10px] text-on-surface-variant">
                            ({node.totalCount})
                          </span>
                        </button>
                        <button
                          type="button"
                          title={`Tambah skill di ${groupName}`}
                          aria-label={`Tambah skill di grup ${groupName}`}
                          onClick={() => {
                            setNewCategory(groupName);
                            expandCategoryAncestors(groupName);
                            document.getElementById('new-skill-name')?.focus();
                          }}
                          className="p-0.5 text-on-surface-variant hover:text-primary cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        {onCreateCategory && canEditGroup && (
                          <button
                            type="button"
                            title={`Buat subfolder di dalam ${groupName}`}
                            aria-label={`Buat subfolder di dalam ${groupName}`}
                            onClick={() => {
                              setNewGroupParent(groupName);
                              setShowNewGroup(true);
                            }}
                            className="p-0.5 text-on-surface-variant hover:text-primary cursor-pointer"
                          >
                            <FolderPlus className="w-3 h-3" />
                          </button>
                        )}
                        {onRenameCategory && canEditGroup && (
                          <button
                            type="button"
                            title={`Ubah nama folder ${groupName}`}
                            aria-label={`Ubah nama grup ${groupName}`}
                            onClick={() => {
                              setRenamingGroup(groupName);
                              setRenameGroupDraft(groupName);
                            }}
                            className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        {canDeleteGroup && (
                          <button
                            type="button"
                            title={`Hapus folder ${groupName} (skill dipindah ke Umum)`}
                            onClick={() => {
                              setCollapsedGroups((prev) =>
                                removeCollapsedFolders(prev, groupName),
                              );
                              onDeleteCategory?.(groupName);
                              if (activeGroupFilter === groupName) {
                                setActiveGroupFilter('semua');
                              }
                            }}
                            aria-label={`Hapus grup ${groupName}`}
                            className="p-0.5 text-on-surface-variant hover:text-error cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {!isCollapsed && (
                    <div className="flex flex-col gap-0.5">
                      {node.children.map((child) => renderFolderNode(child))}
                      {node.directItems.length > 0 && (
                        <div
                          style={{ marginLeft: 12 + Math.min(node.depth, 5) * 12 }}
                          className="pl-2 border-l border-outline flex flex-col gap-0.5"
                        >
                          {node.directItems.map((sk) => renderSkillItem(sk, groupName))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            };

            const noFolderNode = folderTree.find((n) => n.path === NO_FOLDER);
            return (
              <>
                {folderTree
                  .filter((n) => n.path !== NO_FOLDER)
                  .map((rootNode) => renderFolderNode(rootNode))}
                {noFolderNode?.children.map((child) => renderFolderNode(child))}
                {noFolderNode && noFolderNode.directItems.length > 0 && (
                  <div className="flex flex-col gap-0.5 mt-0.5">
                    {noFolderNode.directItems.map((sk) => renderSkillItem(sk, NO_FOLDER))}
                  </div>
                )}
              </>
            );
          })()}

          {/* Sticky Root Dropzone & Portal Floating Ghost (PostDove-style) */}
          {draggingItem && (
            <>
              <div
                data-skill-root-drop="true"
                className={`sticky bottom-0 mt-1 rounded-md border border-dashed bg-surface-container px-3 py-2 text-center font-label text-[11px] transition-colors ${
                  dropTarget?.kind === 'root'
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-outline-variant text-on-surface-variant'
                }`}
              >
                {draggingItem.kind === 'folder'
                  ? 'Lepas di sini untuk memindahkan folder ke level atas (Root)'
                  : 'Lepas di sini untuk mengeluarkan skill dari folder'}
              </div>
              {createPortal(
                <div
                  ref={previewRef}
                  aria-hidden="true"
                  style={{
                    width: Math.max(150, gestureRef.current?.width ?? 220),
                    visibility: 'hidden',
                  }}
                  className="pointer-events-none fixed left-0 top-0 z-[100] flex h-8 items-center gap-2 rounded-md border border-primary bg-surface-container-high px-2.5 text-[12px] font-medium text-on-surface shadow-[0_14px_32px_-6px_rgba(0,0,0,0.65)] will-change-transform"
                >
                  {draggingItem.kind === 'folder' ? (
                    <Folder className="w-3.5 h-3.5 shrink-0 text-primary" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0 text-primary" />
                  )}
                  <span className="truncate">{draggingItem.label}</span>
                </div>,
                document.body,
              )}
            </>
          )}
        </div>
      </aside>
      <SplitHandle
        containerRef={splitContainerRef}
        width={split.width}
        height={split.height}
        minWidth={split.minWidth}
        maxWidth={split.maxWidth}
        minHeight={split.minHeight}
        maxHeight={split.maxHeight}
        onChangeWidth={split.setWidth}
        onChangeHeight={split.setHeight}
        onReset={split.reset}
        label="Ubah ukuran panel katalog dan editor skill"
      />
      </>
      )}

      {/* Main Skill Editor & SKILL.md Exporter */}
      <section
        aria-label="Editor SKILL.md"
        className="flex-1 min-w-0 rounded-lg bg-surface-container border border-outline p-gutter-md sm:p-gutter-lg flex flex-col gap-gutter-sm md:h-full md:min-h-0 overflow-hidden"
      >
        {!currentSkill ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
            <Sparkles className="w-7 h-7 text-primary" aria-hidden="true" />
            <p className="font-title text-title-md text-on-surface">
              Belum Ada Skill
            </p>
            <p className="font-body text-body-sm text-on-surface-variant">
              Tambahkan skill baru di panel kiri agar AI agent (Antigravity, Claude Code, Cursor, Codex) bisa membacanya via MCP <code>list_skills</code> &amp; <code>get_skill</code>.
            </p>
          </div>
        ) : (
          <>
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pb-gutter-sm border-b border-outline">
              <div className="flex items-center gap-1.5 flex-1 min-w-[min(100%,380px)]">
                <button
                  type="button"
                  aria-label={sidebarOpen ? 'Sembunyikan katalog skill' : 'Tampilkan katalog skill'}
                  title={sidebarOpen ? 'Sembunyikan daftar skill' : 'Tampilkan daftar skill'}
                  onClick={() => setSidebarOpen((v) => !v)}
                  className={`p-1.5 rounded border cursor-pointer shrink-0 ${
                    sidebarOpen
                      ? 'bg-surface-container-low border-outline text-on-surface-variant hover:text-on-surface'
                      : 'bg-primary/15 border-primary/50 text-primary'
                  }`}
                >
                  <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <label htmlFor="skill-name-input" className="sr-only-live">
                  Nama skill
                </label>
                <div className="flex-1 min-w-0">
                  <input
                    id="skill-name-input"
                    type="text"
                    value={currentSkill.name}
                    onChange={(e) => updateField({ name: e.target.value })}
                    className="w-full bg-transparent font-code text-headline-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
                  />
                  <p className="px-1 font-body text-body-sm text-on-surface-variant truncate">
                    {groupLabel(normalizeFolderPath(currentSkill.category) || NO_FOLDER)}
                    {currentSkill.linkedModules.length > 0
                      ? ` · modul ${currentSkill.linkedModules.join(', ')}`
                      : ''}
                    {' · disimpan otomatis'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRawPreview((v) => !v)}
                  className={`h-10 px-3 rounded-md border font-label text-label-md cursor-pointer ${
                    showRawPreview
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-high border-outline text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {showRawPreview ? 'Mode Editor' : 'Lihat SKILL.md'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'skill-md',
                      rawSkillMd,
                      `SKILL.md "${currentSkill.name}" disalin`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-md bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary cursor-pointer"
                >
                  {copiedKey === 'skill-md' ? (
                    <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedKey === 'skill-md' ? 'Tersalin!' : 'Salin SKILL.md'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportToAgentDir()}
                  title="Simpan sebagai <skill>/SKILL.md ke folder .agents/skills, .claude/skills, atau folder pilihan Anda"
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer"
                >
                  <FolderOutput className="w-4 h-4" aria-hidden="true" />
                  <span>Ekspor ke Agent</span>
                </button>
                <div className="relative">
                  <button
                    type="button"
                    aria-label="Opsi lain: duplikat atau hapus skill"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((o) => !o)}
                    className="inline-flex items-center justify-center w-10 h-10 rounded-md border border-outline-variant text-on-surface hover:border-primary/60 cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {moreOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
                      <div
                        role="menu"
                        className="absolute right-0 mt-1.5 w-48 z-50 rounded-md bg-surface-container border border-outline-variant p-1.5 shadow-[0_18px_40px_-8px_rgba(0,0,0,0.75)] text-body-sm"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreOpen(false);
                    let copyName = `${currentSkill.name}-copy`;
                    let n = 2;
                    while (skills.some((s) => s.id === slugify(copyName))) {
                      copyName = `${currentSkill.name}-copy-${n}`;
                      n += 1;
                    }
                    const newId = onUpsertSkill({
                      name: copyName,
                      category: currentSkill.category ?? 'Umum',
                      description: currentSkill.description,
                      triggers: [...currentSkill.triggers],
                      instructions: currentSkill.instructions,
                      tags: [...currentSkill.tags],
                      linkedModules: [...currentSkill.linkedModules],
                    });
                    setSelectedId(newId);
                    onAnnounce(`Skill "${currentSkill.name}" diduplikasi`);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded text-left text-on-surface hover:bg-surface-container-high cursor-pointer"
                        >
                          <CopyPlus className="w-4 h-4 text-primary" aria-hidden="true" />
                          <span>Duplikat</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreOpen(false);
                            onDeleteSkill(currentSkill.id);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded text-left text-error hover:bg-error/10 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                          <span>Hapus skill</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {exportNote && (
              <p
                role="status"
                className="px-3 py-1.5 rounded bg-success-container text-on-success-container border border-success/40 font-code text-body-sm truncate"
              >
                {exportNote}
              </p>
            )}

            {showRawPreview ? (
              <pre className="flow-scroll flex-1 min-h-[320px] overflow-auto rounded-md bg-surface-container-low border border-outline p-gutter-md font-code text-code-md text-on-surface whitespace-pre-wrap">
                {rawSkillMd}
              </pre>
            ) : (
              <div className="flow-scroll flex-1 min-h-0 overflow-y-auto flex flex-col gap-gutter-sm pr-1">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="skill-desc-input"
                      className="block font-label text-label-sm text-on-surface-variant mb-1"
                    >
                      Deskripsi &amp; Kapan AI Harus Menggunakan Skill Ini
                    </label>
                    <input
                      id="skill-desc-input"
                      type="text"
                      value={currentSkill.description}
                      onChange={(e) =>
                        updateField({ description: e.target.value })
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-body text-body-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="skill-category-select"
                      className="block font-label text-label-sm text-on-surface-variant mb-1"
                    >
                      Kelompok / Grup
                    </label>
                    <select
                      id="skill-category-select"
                      value={normalizeFolderPath(currentSkill.category) || NO_FOLDER}
                      onChange={(e) =>
                        updateField({ category: e.target.value })
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-body-sm text-on-surface"
                    >
                      {groupOptions.map((grp) => (
                        <option key={grp} value={grp}>
                          {groupLabel(grp)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
                  <div>
                    <label
                      htmlFor="skill-triggers-input"
                      className="block font-label text-label-sm text-on-surface-variant mb-1"
                    >
                      Trigger (pisahkan koma)
                    </label>
                    <input
                      id="skill-triggers-input"
                      type="text"
                      value={currentSkill.triggers.join(', ')}
                      onChange={(e) =>
                        updateField({
                          triggers: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="skill-modules-input"
                      className="block font-label text-label-sm text-on-surface-variant mb-1"
                    >
                      Modul Terkait (otomatis masuk Prompt AI)
                    </label>
                    <input
                      id="skill-modules-input"
                      type="text"
                      value={currentSkill.linkedModules.join(', ')}
                      onChange={(e) =>
                        updateField({
                          linkedModules: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="skill-tags-input"
                      className="block font-label text-label-sm text-on-surface-variant mb-1"
                    >
                      Tags
                    </label>
                    <input
                      id="skill-tags-input"
                      type="text"
                      value={currentSkill.tags.join(', ')}
                      onChange={(e) =>
                        updateField({
                          tags: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                </div>

                <div className="flex-1 flex flex-col gap-1 min-h-[300px]">
                  <label
                    htmlFor="skill-instructions-input"
                    className="font-label text-label-sm text-on-surface-variant"
                  >
                    Instruksi SOP &amp; Guardrails (`SKILL.md` Body — otomatis dibaca AI via MCP `get_skill`)
                  </label>
                  <textarea
                    id="skill-instructions-input"
                    value={currentSkill.instructions}
                    onChange={(e) =>
                      updateField({ instructions: e.target.value })
                    }
                    className="flow-scroll flex-1 min-h-[280px] w-full rounded-md bg-surface-container-low border border-outline p-gutter-md font-code text-code-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-y"
                  />
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

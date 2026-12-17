import { useMemo, useState } from 'react';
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

const DEFAULT_SKILL_GROUPS = ['UI', 'Develop', 'Testing', 'Docs', 'DevOps', 'Umum'];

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
  onDeleteSkill,
  onAnnounce,
}: SkillsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    skills[0]?.id ?? null,
  );
  const [search, setSearch] = useState('');
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>('semua');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Develop');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameGroupDraft, setRenameGroupDraft] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [showRawPreview, setShowRawPreview] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const allGroups = useMemo(() => {
    const set = new Set<string>([...DEFAULT_SKILL_GROUPS, ...skillCategories]);
    for (const s of skills) {
      const cat = s.category?.trim();
      if (cat) set.add(cat);
    }
    return [...set];
  }, [skillCategories, skills]);

  const currentId =
    selectedId && skills.some((s) => s.id === selectedId)
      ? selectedId
      : (skills[0]?.id ?? null);
  const currentSkill = skills.find((s) => s.id === currentId) ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skills.filter((s) => {
      const cat = s.category?.trim() || 'Umum';
      if (activeGroupFilter !== 'semua' && cat !== activeGroupFilter) {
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

  const groupedSkills = useMemo(() => {
    const map = new Map<string, SkillItem[]>();
    const hasSearch = search.trim().length > 0;
    if (!hasSearch) {
      const visibleGroups =
        activeGroupFilter === 'semua'
          ? allGroups
          : allGroups.filter((g) => g === activeGroupFilter);
      for (const grp of visibleGroups) {
        map.set(grp, []);
      }
    }
    for (const sk of filtered) {
      const cat = sk.category?.trim() || 'Umum';
      const list = map.get(cat) ?? [];
      list.push(sk);
      map.set(cat, list);
    }
    return [...map.entries()].filter(
      ([grp, items]) =>
        items.length > 0 ||
        skillCategories.includes(grp) ||
        activeGroupFilter === grp,
    );
  }, [filtered, allGroups, skillCategories, activeGroupFilter, search]);

  const rawSkillMd = useMemo(
    () => (currentSkill ? formatSkillMd(currentSkill) : ''),
    [currentSkill],
  );

  function handleCreateSkill(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const id = onUpsertSkill({
      name: clean,
      category: newCategory || 'Umum',
      description: `Panduan skill ${clean} untuk coding agent.`,
      triggers: [clean.toLowerCase()],
      instructions: `## Langkah Kerja\n1. Pahami konteks proyek lewat MCP Flowmingo.\n2. Terapkan standar ${clean}.\n3. Verifikasi hasil dengan test & build.`,
      tags: ['custom'],
      linkedModules: ['Core'],
    });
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
    <div className="w-full max-w-7xl mx-auto flex flex-col md:flex-row gap-gutter-md flex-1 min-h-0 h-full">
      {/* Left Sidebar: Skill Catalog */}
      {sidebarOpen && (
      <aside
        aria-label="Katalog Skill AI"
        className="w-full md:w-72 lg:w-80 shrink-0 rounded-lg bg-surface-container border border-outline p-3 flex flex-col gap-2.5 md:h-full md:min-h-0 max-h-[45vh] md:max-h-none overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-headline text-title-md text-on-surface flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Skill Hub ({skills.length})</span>
          </h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowNewGroup((v) => !v)}
              title="Buat kelompok/folder skill baru (seperti bookmark browser)"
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
              const clean = newGroupName.trim();
              if (!clean) return;
              onCreateCategory?.(clean);
              setNewCategory(clean);
              setActiveGroupFilter(clean);
              setNewGroupName('');
              setShowNewGroup(false);
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Nama grup (mis. UI, Backend, AI)..."
              className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-primary/50 px-2.5 py-1 font-body text-body-sm text-on-surface"
            />
            <button
              type="submit"
              disabled={!newGroupName.trim()}
              className="px-2.5 py-1 rounded bg-primary text-on-primary font-label text-label-sm cursor-pointer disabled:opacity-50"
            >
              Buat
            </button>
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
            {allGroups.map((grp) => {
              const count = skills.filter(
                (s) => (s.category?.trim() || 'Umum') === grp,
              ).length;
              return (
                <option key={grp} value={grp}>
                  {grp} ({count})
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
            {allGroups.map((grp) => (
              <option key={grp} value={grp}>
                Grup: {grp}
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

        <ul className="flow-scroll flex-1 overflow-y-auto flex flex-col gap-1.5 pr-1">
          {groupedSkills.map(([groupName, groupItems]) => {
            const isCollapsed = Boolean(collapsedGroups[groupName]);
            const isRenaming = renamingGroup === groupName;
            const canEditGroup = groupName !== 'Umum';
            const canDeleteGroup = Boolean(onDeleteCategory && groupName !== 'Umum');
            return (
              <li key={groupName} className="flex flex-col gap-0.5">
                <div className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-surface-container-low group">
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const next = renameGroupDraft.trim();
                        if (next && next !== groupName) {
                          onRenameCategory?.(groupName, next);
                          if (activeGroupFilter === groupName) {
                            setActiveGroupFilter(next);
                          }
                          if (newCategory === groupName) {
                            setNewCategory(next);
                          }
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
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedGroups((p) => ({
                            ...p,
                            [groupName]: !p[groupName],
                          }))
                        }
                        className="flex flex-1 items-center gap-1.5 text-left cursor-pointer min-w-0"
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
                          {groupName}
                        </span>
                        <span className="font-code text-[10px] text-on-surface-variant">
                          ({groupItems.length})
                        </span>
                      </button>
                      <button
                        type="button"
                        title={`Tambah skill di grup ${groupName}`}
                        aria-label={`Tambah skill di grup ${groupName}`}
                        onClick={() => {
                          setNewCategory(groupName);
                          setCollapsedGroups((p) => ({ ...p, [groupName]: false }));
                          document.getElementById('new-skill-name')?.focus();
                        }}
                        className="p-0.5 text-on-surface-variant hover:text-primary cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      {onRenameCategory && canEditGroup && (
                        <button
                          type="button"
                          title={`Ubah nama grup ${groupName}`}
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
                          title={`Hapus grup ${groupName} (skill dipindah ke Umum)`}
                          onClick={() => {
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
                  <ul className="ml-3 pl-2 border-l border-outline flex flex-col gap-0.5">
                    {groupItems.map((sk) => {
                      const active = sk.id === currentId;
                      return (
                        <li key={sk.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(sk.id);
                              setExportNote('');
                            }}
                            className={`w-full text-left rounded-md px-2.5 py-1.5 border transition-colors cursor-pointer ${
                              active
                                ? 'bg-surface-container-high border-primary/70 text-on-surface'
                                : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-code text-label-sm truncate">
                                {sk.name}
                              </span>
                              {sk.source === 'mcp' ? (
                                <Cpu className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                              ) : (
                                <User className="w-3 h-3 text-on-surface-variant shrink-0" aria-hidden="true" />
                              )}
                            </div>
                            {sk.linkedModules.length > 0 && (
                              <p className="font-body text-[11px] text-on-surface-variant truncate mt-0.5">
                                Modul: {sk.linkedModules.join(', ')}
                              </p>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </aside>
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
              <div className="flex items-center gap-1.5 flex-1 min-w-[240px]">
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
                    {currentSkill.category ?? 'Umum'}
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
                    const copyName = `${currentSkill.name}-copy`;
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
                      value={currentSkill.category || 'Umum'}
                      onChange={(e) =>
                        updateField({ category: e.target.value })
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-body-sm text-on-surface"
                    >
                      {allGroups.map((grp) => (
                        <option key={grp} value={grp}>
                          {grp}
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

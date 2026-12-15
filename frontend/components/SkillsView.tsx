import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  CopyPlus,
  Cpu,
  FileText,
  FolderOutput,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type { FlowmingoWorkspaceState, SkillItem } from '../types/flowmingo';
import {
  copyToClipboard,
  exportSkillMarkdownToDir,
  isDesktopRuntime,
  pickProjectFolder,
} from '../utils/desktop';
import { buildAgentsMdMarkdown, formatSkillMd } from '../utils/generators';

interface SkillsViewProps {
  workspaceState: FlowmingoWorkspaceState;
  skills: SkillItem[];
  onUpsertSkill: (skill: {
    id?: string;
    name: string;
    description: string;
    triggers: string[];
    instructions: string;
    tags: string[];
    linkedModules: string[];
  }) => string;
  onDeleteSkill: (id: string) => void;
  onAnnounce: (msg: string) => void;
}

export function SkillsView({
  workspaceState,
  skills,
  onUpsertSkill,
  onDeleteSkill,
  onAnnounce,
}: SkillsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    skills[0]?.id ?? null,
  );
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState('');
  const [showRawPreview, setShowRawPreview] = useState(false);

  const currentId =
    selectedId && skills.some((s) => s.id === selectedId)
      ? selectedId
      : (skills[0]?.id ?? null);
  const currentSkill = skills.find((s) => s.id === currentId) ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.triggers.some((t) => t.toLowerCase().includes(q)) ||
        s.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [skills, search]);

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
      description: patch.description ?? currentSkill.description,
      triggers: patch.triggers ?? currentSkill.triggers,
      instructions: patch.instructions ?? currentSkill.instructions,
      tags: patch.tags ?? currentSkill.tags,
      linkedModules: patch.linkedModules ?? currentSkill.linkedModules,
    });
  }

  return (
    <div className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-gutter-md flex-1 min-h-[560px]">
      {/* Left Sidebar: Skill Catalog */}
      <aside
        aria-label="Katalog Skill AI"
        className="lg:col-span-3 rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-md max-h-[680px]"
      >
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-headline text-title-md text-on-surface flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Skill Hub ({skills.length})</span>
          </h1>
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

        <form onSubmit={handleCreateSkill} className="flex gap-1.5">
          <label htmlFor="new-skill-name" className="sr-only-live">
            Nama skill baru
          </label>
          <input
            id="new-skill-name"
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="+ Skill baru (mis. api-review)..."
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

        <ul className="flow-scroll flex-1 overflow-y-auto flex flex-col gap-1 pr-1">
          {filtered.map((sk) => {
            const active = sk.id === currentId;
            return (
              <li key={sk.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(sk.id);
                    setExportNote('');
                  }}
                  className={`w-full text-left rounded-md px-3 py-2 border transition-colors cursor-pointer ${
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
      </aside>

      {/* Main Skill Editor & SKILL.md Exporter */}
      <section
        aria-label="Editor SKILL.md"
        className="lg:col-span-9 rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md max-h-[680px]"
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
            <div className="flex flex-wrap items-center justify-between gap-2 pb-gutter-sm border-b border-outline">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="skill-name-input" className="sr-only-live">
                  Nama skill
                </label>
                <input
                  id="skill-name-input"
                  type="text"
                  value={currentSkill.name}
                  onChange={(e) => updateField({ name: e.target.value })}
                  className="w-full bg-transparent font-code text-headline-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRawPreview((v) => !v)}
                  className={`px-2.5 py-1.5 rounded border font-label text-label-sm cursor-pointer ${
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary hover:text-primary cursor-pointer"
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
                  onClick={() => {
                    const copyName = `${currentSkill.name}-copy`;
                    const newId = onUpsertSkill({
                      name: copyName,
                      description: currentSkill.description,
                      triggers: [...currentSkill.triggers],
                      instructions: currentSkill.instructions,
                      tags: [...currentSkill.tags],
                      linkedModules: [...currentSkill.linkedModules],
                    });
                    setSelectedId(newId);
                    onAnnounce(`Skill "${currentSkill.name}" diduplikasi`);
                  }}
                  title="Duplikasi skill ini"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant font-label text-label-sm hover:border-primary hover:text-primary cursor-pointer"
                >
                  <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Duplikat</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportToAgentDir()}
                  title="Simpan sebagai <skill>/SKILL.md ke folder .agents/skills, .claude/skills, atau folder pilihan Anda"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
                >
                  <FolderOutput className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ekspor ke Agent</span>
                </button>
                <button
                  type="button"
                  aria-label={`Hapus skill ${currentSkill.name}`}
                  onClick={() => onDeleteSkill(currentSkill.id)}
                  className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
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
              <pre className="flow-scroll flex-1 overflow-auto rounded-md bg-surface-container-low border border-outline p-gutter-md font-code text-code-md text-on-surface whitespace-pre-wrap">
                {rawSkillMd}
              </pre>
            ) : (
              <div className="flex-1 flex flex-col gap-gutter-sm min-h-0 overflow-y-auto flow-scroll pr-1">
                <div>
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

                <div className="flex-1 flex flex-col gap-1 min-h-[220px]">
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
                    className="flow-scroll flex-1 w-full rounded-md bg-surface-container-low border border-outline p-gutter-md font-code text-code-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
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

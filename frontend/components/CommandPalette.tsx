import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  Layers,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  FeatureItem,
  SkillItem,
  WikiPage,
} from '../types/flowmingo';

interface CommandPaletteProps {
  open: boolean;
  features: FeatureItem[];
  wikis: WikiPage[];
  skills: SkillItem[];
  onClose: () => void;
  onSelectFeature: (id: string) => void;
  onSelectWiki: (slug: string) => void;
  onSelectSkill: (id: string) => void;
  onOpenShareWiki: () => void;
  onCopySprintSummary: () => void;
  onCopyAgentsMd: () => void;
}

interface PaletteItem {
  id: string;
  kind: 'action' | 'feature' | 'wiki' | 'skill';
  title: string;
  subtitle: string;
  run: () => void;
}

export function CommandPalette({
  open,
  features,
  wikis,
  skills,
  onClose,
  onSelectFeature,
  onSelectWiki,
  onSelectSkill,
  onOpenShareWiki,
  onCopySprintSummary,
  onCopyAgentsMd,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'act-share-wiki',
        kind: 'action',
        title: 'Bagikan Wiki via Google Drive',
        subtitle: 'Kirim atau buka Wiki bersama seperti PostDove',
        run: onOpenShareWiki,
      },
      {
        id: 'act-sprint-md',
        kind: 'action',
        title: 'Salin Rekap Progres Sprint (Markdown)',
        subtitle: 'Ekspor status Root → Sub-fitur ke clipboard',
        run: onCopySprintSummary,
      },
      {
        id: 'act-agents-md',
        kind: 'action',
        title: 'Salin AGENTS.md Proyek',
        subtitle: 'Generate instruksi repo dari Fitur + Skills + Wiki',
        run: onCopyAgentsMd,
      },
    ];

    const featItems: PaletteItem[] = features.map((f) => ({
      id: `feat-${f.id}`,
      kind: 'feature',
      title: f.title,
      subtitle: `Fitur · ${f.module} · ${f.status}`,
      run: () => onSelectFeature(f.id),
    }));

    const wikiItems: PaletteItem[] = wikis.map((w) => ({
      id: `wiki-${w.slug}`,
      kind: 'wiki',
      title: w.title,
      subtitle: `Wiki · ${w.tags.map((t) => `#${t}`).join(' ') || w.slug}`,
      run: () => onSelectWiki(w.slug),
    }));

    const skillItems: PaletteItem[] = skills.map((s) => ({
      id: `skill-${s.id}`,
      kind: 'skill',
      title: s.name,
      subtitle: `Skill · ${s.description.slice(0, 70)}`,
      run: () => onSelectSkill(s.id),
    }));

    const all = [...actions, ...featItems, ...wikiItems, ...skillItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    return all
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q),
      )
      .slice(0, 14);
  }, [
    features,
    wikis,
    skills,
    query,
    onSelectFeature,
    onSelectWiki,
    onSelectSkill,
    onOpenShareWiki,
    onCopySprintSummary,
    onCopyAgentsMd,
  ]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette Flowmingo"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-20 px-gutter-lg"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-lg bg-surface-container border border-outline-variant shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-gutter-md py-2.5 border-b border-outline">
          <Search className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            id="command-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && items[0]) {
                e.preventDefault();
                items[0].run();
                onClose();
              }
            }}
            placeholder="Cari fitur, wiki, skill, atau aksi cepat... (Enter untuk pilih)"
            className="flex-1 bg-transparent font-body text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Tutup command palette"
            onClick={onClose}
            className="p-1 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="flow-scroll max-h-80 overflow-y-auto p-1.5 flex flex-col gap-0.5">
          {items.length === 0 ? (
            <li className="px-3 py-4 text-center font-body text-body-sm text-on-surface-variant">
              Tidak ada hasil yang cocok.
            </li>
          ) : (
            items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className="w-full text-left px-3 py-2 rounded hover:bg-surface-container-high flex items-center gap-2.5 cursor-pointer"
                >
                  {item.kind === 'feature' ? (
                    <Layers className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                  ) : item.kind === 'wiki' ? (
                    <BookOpen className="w-4 h-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
                  ) : item.kind === 'skill' ? (
                    <Sparkles className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  ) : item.id === 'act-share-wiki' ? (
                    <Share2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  ) : (
                    <FileText className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-title text-title-sm text-on-surface truncate">
                      {item.title}
                    </div>
                    <div className="font-body text-[11px] text-on-surface-variant truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}

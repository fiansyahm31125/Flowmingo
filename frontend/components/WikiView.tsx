import { Fragment, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  Cpu,
  Network,
  Plus,
  Search,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import type { FeatureItem, WikiPage } from '../types/flowmingo';
import { getBacklinks, slugify } from '../utils/graph';
import { parseInlineTokens, parseMarkdownBlocks } from '../utils/markdown';

interface WikiViewProps {
  features: FeatureItem[];
  wikis: WikiPage[];
  activeSlug: string | null;
  onSelectSlug: (slug: string) => void;
  onUpsertWiki: (page: { slug?: string; title: string; content: string; tags: string[] }) => string;
  onDeleteWiki: (slug: string) => void;
  onViewInGraph: (slug: string) => void;
}

type EditorMode = 'split' | 'edit' | 'preview';

export function WikiView({
  features,
  wikis,
  activeSlug,
  onSelectSlug,
  onUpsertWiki,
  onDeleteWiki,
  onViewInGraph,
}: WikiViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [editorMode, setEditorMode] = useState<EditorMode>('split');

  const currentSlug = activeSlug && wikis.some((w) => w.slug === activeSlug)
    ? activeSlug
    : (wikis[0]?.slug ?? null);
  const currentPage = wikis.find((w) => w.slug === currentSlug) ?? null;

  const filteredPages = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return wikis;
    return wikis.filter(
      (w) =>
        w.title.toLowerCase().includes(needle) ||
        w.tags.some((t) => t.toLowerCase().includes(needle)) ||
        w.content.toLowerCase().includes(needle),
    );
  }, [wikis, searchQuery]);

  const backlinks = useMemo(
    () => (currentPage ? getBacklinks(currentPage.slug, features, wikis) : []),
    [currentPage, features, wikis],
  );

  const blocks = useMemo(
    () => (currentPage ? parseMarkdownBlocks(currentPage.content) : []),
    [currentPage],
  );

  function handleCreatePage(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const slug = onUpsertWiki({
      title,
      content: `# ${title}\n\nTulis catatan arsitektur atau tautkan halaman lain menggunakan [[Nama Halaman]].\n`,
      tags: ['catatan'],
    });
    setNewTitle('');
    onSelectSlug(slug);
  }

  function handleNavigateWikiLink(targetTitle: string) {
    const targetSlug = slugify(targetTitle);
    const existing = wikis.find((w) => w.slug === targetSlug);
    if (existing) {
      onSelectSlug(existing.slug);
      return;
    }
    const createdSlug = onUpsertWiki({
      slug: targetSlug,
      title: targetTitle,
      content: `# ${targetTitle}\n\nHalaman baru dibuat dari tautan \`[[${targetTitle}]]\`.\n`,
      tags: ['draft'],
    });
    onSelectSlug(createdSlug);
  }

  function renderInline(text: string) {
    const tokens = parseInlineTokens(text);
    return tokens.map((tok, idx) => {
      if (tok.type === 'bold') {
        return <strong key={idx} className="font-semibold text-on-surface">{tok.value}</strong>;
      }
      if (tok.type === 'code') {
        return (
          <code
            key={idx}
            className="px-1.5 py-0.5 rounded bg-surface-container-high border border-outline font-code text-[12px] text-on-primary-container"
          >
            {tok.value}
          </code>
        );
      }
      if (tok.type === 'wikilink') {
        const exists = wikis.some((w) => w.slug === slugify(tok.target));
        return (
          <button
            key={idx}
            type="button"
            onClick={() => handleNavigateWikiLink(tok.target)}
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 mx-0.5 rounded font-label text-label-sm border cursor-pointer transition-colors ${
              exists
                ? 'bg-[#0C4A6E]/70 text-[#7DD3FC] border-[#38BDF8]/40 hover:border-[#38BDF8]'
                : 'bg-burnt-orange-tint/40 text-primary border-primary/40 border-dashed hover:bg-burnt-orange-tint'
            }`}
          >
            <span>[[{tok.label}]]</span>
            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
          </button>
        );
      }
      return <Fragment key={idx}>{tok.value}</Fragment>;
    });
  }

  return (
    <div className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-gutter-md flex-1 min-h-[560px]">
      {/* Left Sidebar: Wiki Pages */}
      <aside
        aria-label="Daftar halaman wiki"
        className="lg:col-span-3 rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-md max-h-[680px]"
      >
        <div className="flex items-center justify-between">
          <h1 className="font-headline text-title-md text-on-surface flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Wiki Obsidian ({wikis.length})</span>
          </h1>
        </div>

        <form onSubmit={handleCreatePage} className="flex gap-1.5">
          <label htmlFor="new-wiki-title" className="sr-only-live">
            Judul halaman wiki baru
          </label>
          <input
            id="new-wiki-title"
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="+ Halaman baru..."
            className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <button
            type="submit"
            disabled={!newTitle.trim()}
            aria-label="Buat halaman wiki baru"
            className="px-2.5 py-1.5 rounded bg-primary text-on-primary hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>

        <div className="relative">
          <label htmlFor="wiki-search" className="sr-only-live">
            Cari halaman wiki
          </label>
          <Search
            className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="wiki-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari catatan atau tag..."
            className="w-full rounded-md bg-surface-container-low border border-outline pl-8 pr-2.5 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>

        <ul className="flow-scroll flex-1 overflow-y-auto flex flex-col gap-1 pr-1">
          {filteredPages.map((page) => {
            const isSelected = page.slug === currentSlug;
            return (
              <li key={page.slug}>
                <button
                  type="button"
                  onClick={() => onSelectSlug(page.slug)}
                  className={`w-full text-left rounded-md px-3 py-2 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSelected
                      ? 'bg-surface-container-high border-primary/70 text-on-surface'
                      : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-title text-title-sm truncate">{page.title}</span>
                    {page.source === 'mcp' ? (
                      <Cpu className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                    ) : (
                      <User className="w-3 h-3 text-on-surface-variant shrink-0" aria-hidden="true" />
                    )}
                  </div>
                  {page.tags.length > 0 && (
                    <p className="font-code text-[11px] text-on-surface-variant truncate mt-0.5">
                      {page.tags.map((t) => `#${t}`).join(' ')}
                    </p>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Main Editor & Preview */}
      <section
        aria-label="Editor dan pratinjau wiki"
        className="lg:col-span-9 rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md max-h-[680px]"
      >
        {!currentPage ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
            <BookOpen className="w-7 h-7 text-primary" aria-hidden="true" />
            <p className="font-title text-title-md text-on-surface">
              Belum Ada Halaman Wiki
            </p>
            <p className="font-body text-body-sm text-on-surface-variant">
              Buat halaman pertama di panel kiri atau minta AI menulis dokumentasi via MCP `upsert_wiki`.
            </p>
          </div>
        ) : (
          <>
            {/* Wiki Page Header */}
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-outline">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="wiki-title-input" className="sr-only-live">
                  Judul halaman wiki
                </label>
                <input
                  id="wiki-title-input"
                  type="text"
                  value={currentPage.title}
                  onChange={(e) =>
                    onUpsertWiki({
                      slug: currentPage.slug,
                      title: e.target.value,
                      content: currentPage.content,
                      tags: currentPage.tags,
                    })
                  }
                  className="w-full bg-transparent font-headline text-headline-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center rounded bg-surface-container-low border border-outline p-0.5">
                  {(['split', 'edit', 'preview'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={editorMode === m}
                      onClick={() => setEditorMode(m)}
                      className={`px-2.5 py-1 rounded font-label text-label-sm capitalize cursor-pointer ${
                        editorMode === m
                          ? 'bg-primary text-on-primary'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {m === 'split' ? 'Split' : m === 'edit' ? 'Edit' : 'Preview'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onViewInGraph(currentPage.slug)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary hover:text-primary cursor-pointer"
                >
                  <Network className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Lihat di Graph</span>
                </button>

                <button
                  type="button"
                  aria-label={`Hapus halaman ${currentPage.title}`}
                  onClick={() => onDeleteWiki(currentPage.slug)}
                  className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Split / Edit / Preview Area */}
            <div
              className={`grid gap-gutter-md flex-1 min-h-0 ${
                editorMode === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {(editorMode === 'split' || editorMode === 'edit') && (
                <div className="flex flex-col gap-1 min-h-[260px]">
                  <label htmlFor="wiki-markdown-editor" className="font-label text-label-sm text-on-surface-variant">
                    Markdown (gunakan [[Nama Halaman]] untuk tautan ala Obsidian)
                  </label>
                  <textarea
                    id="wiki-markdown-editor"
                    value={currentPage.content}
                    onChange={(e) =>
                      onUpsertWiki({
                        slug: currentPage.slug,
                        title: currentPage.title,
                        content: e.target.value,
                        tags: currentPage.tags,
                      })
                    }
                    className="flow-scroll flex-1 w-full rounded-md bg-surface-container-low border border-outline p-gutter-md font-code text-code-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                  />
                </div>
              )}

              {(editorMode === 'split' || editorMode === 'preview') && (
                <div className="flow-scroll flex-1 overflow-y-auto rounded-md bg-surface-container-low border border-outline p-gutter-lg flex flex-col gap-3 min-h-[260px]">
                  {blocks.map((block, idx) => {
                    if (block.type === 'heading') {
                      const cls =
                        block.level === 1
                          ? 'font-headline text-headline-md text-on-surface'
                          : block.level === 2
                            ? 'font-title text-title-md text-on-surface pt-1'
                            : 'font-title text-title-sm text-primary';
                      return (
                        <h3 key={idx} className={cls}>
                          {renderInline(block.text)}
                        </h3>
                      );
                    }
                    if (block.type === 'codeblock') {
                      return (
                        <pre
                          key={idx}
                          className="rounded bg-surface border border-outline p-gutter-sm font-code text-body-sm text-on-surface-variant overflow-x-auto"
                        >
                          <code>{block.code}</code>
                        </pre>
                      );
                    }
                    if (block.type === 'blockquote') {
                      return (
                        <blockquote
                          key={idx}
                          className="border-l-2 border-primary pl-3 font-body text-body-md text-on-surface-variant italic"
                        >
                          {renderInline(block.text)}
                        </blockquote>
                      );
                    }
                    if (block.type === 'list') {
                      const ListTag = block.ordered ? 'ol' : 'ul';
                      return (
                        <ListTag
                          key={idx}
                          className={`space-y-1.5 font-body text-body-md text-on-surface-variant ${
                            block.ordered ? 'list-decimal pl-5' : 'pl-1'
                          }`}
                        >
                          {block.items.map((item, itemIdx) => (
                            <li key={itemIdx} className="flex items-start gap-2">
                              {item.checked !== undefined ? (
                                item.checked ? (
                                  <CheckSquare className="w-4 h-4 text-success shrink-0 mt-1" aria-hidden="true" />
                                ) : (
                                  <Square className="w-4 h-4 text-on-surface-variant shrink-0 mt-1" aria-hidden="true" />
                                )
                              ) : !block.ordered ? (
                                <span className="text-primary mt-0.5" aria-hidden="true">•</span>
                              ) : null}
                              <span className="min-w-0">{renderInline(item.text)}</span>
                            </li>
                          ))}
                        </ListTag>
                      );
                    }
                    return (
                      <p key={idx} className="font-body text-body-md text-on-surface-variant leading-relaxed">
                        {renderInline(block.text)}
                      </p>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Obsidian Backlinks Footer */}
            <div className="pt-gutter-sm border-t border-outline flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-on-surface-variant">
                Tautan Balik / Backlinks ({backlinks.length})
              </span>
              {backlinks.length === 0 ? (
                <p className="font-body text-body-sm text-on-surface-variant/80">
                  Belum ada halaman atau fitur lain yang menautkan `[[{currentPage.title}]]`.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {backlinks.map((bl) => (
                    <button
                      key={`${bl.kind}-${bl.id}`}
                      type="button"
                      onClick={() => {
                        if (bl.kind === 'wiki') onSelectSlug(bl.id);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-container-low border border-outline hover:border-primary/60 font-label text-label-sm text-on-surface cursor-pointer"
                    >
                      <span className="text-primary uppercase text-[10px]">
                        {bl.kind === 'wiki' ? 'Wiki' : 'Fitur'}
                      </span>
                      <span>{bl.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

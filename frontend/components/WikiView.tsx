import { Fragment, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  Cpu,
  ExternalLink,
  FolderInput,
  FolderOutput,
  Link2,
  Network,
  Plus,
  Search,
  Share2,
  Sparkles,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import type { FeatureItem, WikiPage } from '../types/flowmingo';
import {
  getBacklinks,
  getOutgoingWikiLinks,
  slugify,
} from '../utils/graph';
import {
  isSafeExternalUrl,
  parseInlineTokens,
  parseMarkdownBlocks,
  toggleMarkdownCheckboxLine,
} from '../utils/markdown';

interface WikiViewProps {
  features: FeatureItem[];
  wikis: WikiPage[];
  activeSlug: string | null;
  onSelectSlug: (slug: string) => void;
  onUpsertWiki: (page: {
    slug?: string;
    title: string;
    content: string;
    tags: string[];
  }) => string;
  onDeleteWiki: (slug: string) => void;
  onViewInGraph: (slug: string) => void;
  onOpenShareModal?: () => void;
  onImportObsidianVault?: () => void;
  onExportObsidianVault?: () => void;
}

type EditorMode = 'split' | 'edit' | 'preview';

interface WikiSuggestState {
  start: number;
  end: number;
  query: string;
}

function detectWikiLinkTrigger(
  text: string,
  cursorPos: number,
): WikiSuggestState | null {
  const before = text.slice(0, cursorPos);
  const openIdx = before.lastIndexOf('[[');
  if (openIdx === -1) return null;
  const between = before.slice(openIdx + 2);
  if (between.includes(']]') || between.includes('\n')) return null;
  return {
    start: openIdx,
    end: cursorPos,
    query: between,
  };
}

export function WikiView({
  features,
  wikis,
  activeSlug,
  onSelectSlug,
  onUpsertWiki,
  onDeleteWiki,
  onViewInGraph,
  onOpenShareModal,
  onImportObsidianVault,
  onExportObsidianVault,
}: WikiViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [editorMode, setEditorMode] = useState<EditorMode>('split');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [suggest, setSuggest] = useState<WikiSuggestState | null>(null);
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);

  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const currentSlug =
    activeSlug && wikis.some((w) => w.slug === activeSlug)
      ? activeSlug
      : (wikis[0]?.slug ?? null);
  const currentPage = wikis.find((w) => w.slug === currentSlug) ?? null;

  function navigateToSlug(nextSlug: string, recordHistory = true) {
    if (recordHistory && currentSlug && currentSlug !== nextSlug) {
      setHistory((prev) => {
        const base =
          historyIndex >= 0 ? prev.slice(0, historyIndex + 1) : [...prev];
        if (base[base.length - 1] !== currentSlug) {
          base.push(currentSlug);
        }
        base.push(nextSlug);
        setHistoryIndex(base.length - 1);
        return base.slice(-25);
      });
    }
    setSuggest(null);
    onSelectSlug(nextSlug);
  }

  function handleBack() {
    if (historyIndex <= 0) return;
    const prevIdx = historyIndex - 1;
    const target = history[prevIdx];
    if (target && wikis.some((w) => w.slug === target)) {
      setHistoryIndex(prevIdx);
      onSelectSlug(target);
    }
  }

  function handleForward() {
    if (historyIndex < 0 || historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const target = history[nextIdx];
    if (target && wikis.some((w) => w.slug === target)) {
      setHistoryIndex(nextIdx);
      onSelectSlug(target);
    }
  }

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

  const outgoingLinks = useMemo(
    () => (currentPage ? getOutgoingWikiLinks(currentPage.content, wikis) : []),
    [currentPage, wikis],
  );

  const blocks = useMemo(
    () => (currentPage ? parseMarkdownBlocks(currentPage.content) : []),
    [currentPage],
  );

  const suggestMatches = useMemo(() => {
    if (!suggest) return [];
    const q = suggest.query.trim().toLowerCase();
    return wikis
      .filter(
        (w) =>
          !q ||
          w.title.toLowerCase().includes(q) ||
          w.slug.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [suggest, wikis]);

  function handleCreatePage(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const slug = onUpsertWiki({
      title,
      content: `# ${title}\n\nTulis catatan di sini, atau buat catatan baru langsung dari tautan [[tautan baru]].\n`,
      tags: ['catatan'],
    });
    setNewTitle('');
    setCreatedBanner(null);
    navigateToSlug(slug);
  }

  function handleNavigateWikiLink(targetTitle: string) {
    const cleanTitle = targetTitle.trim();
    if (!cleanTitle) return;
    const targetSlug = slugify(cleanTitle);
    const existing = wikis.find((w) => w.slug === targetSlug);
    if (existing) {
      setCreatedBanner(null);
      navigateToSlug(existing.slug);
      return;
    }
    const createdSlug = onUpsertWiki({
      slug: targetSlug,
      title: cleanTitle,
      content: `# ${cleanTitle}\n\nCatatan baru dibuat dari tautan \`[[${cleanTitle}]]\`${
        currentPage ? ` di [[${currentPage.title}]]` : ''
      }.\n`,
      tags: ['baru'],
    });
    setCreatedBanner(`Halaman wiki baru "${cleanTitle}" otomatis dibuat dari tautan [[${cleanTitle}]].`);
    navigateToSlug(createdSlug);
  }

  function applyWikiSuggestion(title: string, createImmediately = false) {
    if (!currentPage || !suggest) return;
    const clean = title.trim();
    if (!clean) return;
    const before = currentPage.content.slice(0, suggest.start);
    const after = currentPage.content.slice(suggest.end);
    const alreadyClosed = after.startsWith(']]');
    const insertion = `[[${clean}]]`;
    const nextContent = `${before}${insertion}${alreadyClosed ? after.slice(2) : after}`;

    onUpsertWiki({
      slug: currentPage.slug,
      title: currentPage.title,
      content: nextContent,
      tags: currentPage.tags,
    });
    setSuggest(null);

    if (createImmediately) {
      handleNavigateWikiLink(clean);
      return;
    }

    requestAnimationFrame(() => {
      const el = editorRef.current;
      if (el) {
        const pos = before.length + insertion.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  function insertWikiLinkTemplate() {
    if (!currentPage) return;
    const el = editorRef.current;
    const start = el?.selectionStart ?? currentPage.content.length;
    const end = el?.selectionEnd ?? currentPage.content.length;
    const selected = currentPage.content.slice(start, end).trim();
    const snippet = selected ? `[[${selected}]]` : '[[';
    const nextContent =
      currentPage.content.slice(0, start) +
      snippet +
      currentPage.content.slice(end);
    onUpsertWiki({
      slug: currentPage.slug,
      title: currentPage.title,
      content: nextContent,
      tags: currentPage.tags,
    });
    requestAnimationFrame(() => {
      if (el) {
        const nextPos = start + snippet.length;
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
        if (!selected) {
          setSuggest({ start, end: nextPos, query: '' });
        }
      }
    });
  }

  function renderInline(text: string) {
    const tokens = parseInlineTokens(text);
    return tokens.map((tok, idx) => {
      if (tok.type === 'bold') {
        return (
          <strong key={idx} className="font-semibold text-on-surface">
            {tok.value}
          </strong>
        );
      }
      if (tok.type === 'italic') {
        return (
          <em key={idx} className="italic text-on-surface/95">
            {tok.value}
          </em>
        );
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
      if (tok.type === 'tag') {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => setSearchQuery(tok.tag)}
            title={`Filter wiki dengan tag #${tok.tag}`}
            className="inline-flex items-center px-1.5 py-0.2 mx-0.5 rounded-full bg-surface-container-high border border-outline-variant font-code text-[11px] text-primary hover:border-primary cursor-pointer"
          >
            #{tok.tag}
          </button>
        );
      }
      if (tok.type === 'link') {
        if (isSafeExternalUrl(tok.url)) {
          return (
            <a
              key={idx}
              href={tok.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-[#7DD3FC] underline decoration-[#38BDF8]/50 hover:decoration-[#38BDF8] mx-0.5"
            >
              <span>{tok.label}</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          );
        }
        return (
          <span key={idx} className="text-on-surface underline">
            {tok.label}
          </span>
        );
      }
      if (tok.type === 'wikilink') {
        const exists = wikis.some((w) => w.slug === slugify(tok.target));
        return (
          <button
            key={idx}
            type="button"
            onClick={() => handleNavigateWikiLink(tok.target)}
            title={
              exists
                ? `Buka halaman wiki "${tok.target}"`
                : `Halaman "${tok.target}" belum ada — klik untuk langsung membuat wiki baru`
            }
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded font-label text-label-sm border cursor-pointer transition-colors ${
              exists
                ? 'bg-[#0C4A6E]/60 text-[#7DD3FC] border-[#38BDF8]/40 hover:border-[#38BDF8]'
                : 'bg-burnt-orange-tint/40 text-primary border-primary/50 border-dashed hover:bg-burnt-orange-tint/80'
            }`}
          >
            <span>{tok.label}</span>
            {exists ? (
              <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : (
              <Plus className="w-3 h-3 shrink-0" aria-hidden="true" />
            )}
          </button>
        );
      }
      return <Fragment key={idx}>{tok.value}</Fragment>;
    });
  }

  return (
    <div className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-gutter-md flex-1 min-h-[560px]">
      {/* Left Sidebar: Wiki Vault Explorer */}
      <aside
        aria-label="Daftar halaman wiki"
        className="lg:col-span-3 rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-md max-h-[680px]"
      >
        <div className="flex items-center justify-between gap-1">
          <h1 className="font-headline text-title-md text-on-surface flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Vault Wiki ({wikis.length})</span>
          </h1>
          <div className="flex items-center gap-1">
            {onImportObsidianVault && (
              <button
                type="button"
                title="Impor folder Obsidian Vault (.md)"
                aria-label="Impor folder Obsidian Vault"
                onClick={onImportObsidianVault}
                className="p-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-primary hover:border-primary/60 cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {onExportObsidianVault && (
              <button
                type="button"
                title="Ekspor semua Wiki ke folder Obsidian (.md)"
                aria-label="Ekspor ke folder Obsidian"
                onClick={onExportObsidianVault}
                className="p-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-primary hover:border-primary/60 cursor-pointer"
              >
                <FolderOutput className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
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
            placeholder="+ Catatan baru..."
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
            placeholder="Cari catatan atau #tag..."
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
                  onClick={() => {
                    setCreatedBanner(null);
                    navigateToSlug(page.slug);
                  }}
                  className={`w-full text-left rounded-md px-3 py-2 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSelected
                      ? 'bg-surface-container-high border-primary/70 text-on-surface'
                      : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-title text-title-sm truncate">
                      {page.title}
                    </span>
                    {page.source === 'mcp' ? (
                      <Cpu
                        className="w-3 h-3 text-primary shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <User
                        className="w-3 h-3 text-on-surface-variant shrink-0"
                        aria-hidden="true"
                      />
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
              Buat halaman pertama di panel kiri atau tulis tautan{' '}
              <code>[[create a link]]</code> untuk membuat catatan otomatis ala Obsidian.
            </p>
          </div>
        ) : (
          <>
            {/* Wiki Page Header with Obsidian Back/Forward History */}
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-outline">
              <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    aria-label="Halaman sebelumnya"
                    title="Kembali"
                    disabled={historyIndex <= 0}
                    onClick={handleBack}
                    className="p-1.5 rounded bg-surface-container-low border border-outline text-on-surface-variant hover:text-on-surface disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Halaman berikutnya"
                    title="Maju"
                    disabled={
                      historyIndex < 0 || historyIndex >= history.length - 1
                    }
                    onClick={handleForward}
                    className="p-1.5 rounded bg-surface-container-low border border-outline text-on-surface-variant hover:text-on-surface disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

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
                      {m === 'split'
                        ? 'Split'
                        : m === 'edit'
                          ? 'Edit'
                          : 'Preview'}
                    </button>
                  ))}
                </div>

                {onOpenShareModal && (
                  <button
                    id="wiki-share-btn"
                    type="button"
                    onClick={onOpenShareModal}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Bagikan</span>
                  </button>
                )}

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
                  onClick={() => {
                    setCreatedBanner(null);
                    onDeleteWiki(currentPage.slug);
                  }}
                  className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {createdBanner && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-burnt-orange-tint/40 border border-primary/50 text-body-sm text-on-surface"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                  <span>{createdBanner}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCreatedBanner(null)}
                  className="font-label text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* Split / Edit / Preview Area */}
            <div
              className={`grid gap-gutter-md flex-1 min-h-0 ${
                editorMode === 'split'
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1'
              }`}
            >
              {(editorMode === 'split' || editorMode === 'edit') && (
                <div className="relative flex flex-col gap-1.5 min-h-[260px]">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="wiki-markdown-editor"
                      className="font-label text-label-sm text-on-surface-variant"
                    >
                      Markdown (ketik <code>[[</code> untuk tautan/wiki baru)
                    </label>
                    <button
                      type="button"
                      onClick={insertWikiLinkTemplate}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-high border border-outline text-label-sm text-primary hover:border-primary/60 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" aria-hidden="true" />
                      <span>[[Link]]</span>
                    </button>
                  </div>

                  {/* Obsidian [[ Wikilink Autocomplete Popover */}
                  {suggest && (
                    <div
                      role="listbox"
                      aria-label="Saran tautan wiki"
                      className="rounded-md bg-surface-container-high border border-primary/60 p-1.5 flex flex-col gap-1 shadow-lg"
                    >
                      <div className="px-2 py-0.5 font-code text-[10px] uppercase tracking-wider text-on-surface-variant">
                        Pilih Wiki atau buat tautan baru
                      </div>
                      {suggestMatches.map((page) => (
                        <button
                          key={page.slug}
                          type="button"
                          role="option"
                          aria-selected={false}
                          onClick={() => applyWikiSuggestion(page.title, false)}
                          className="w-full text-left px-2.5 py-1.5 rounded hover:bg-surface-container text-body-sm text-on-surface flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate">{page.title}</span>
                          <span className="font-code text-[10px] text-[#7DD3FC]">
                            Sudah ada
                          </span>
                        </button>
                      ))}
                      {suggest.query.trim() &&
                        !wikis.some(
                          (w) => w.slug === slugify(suggest.query.trim()),
                        ) && (
                          <div className="flex flex-wrap gap-1 pt-1 border-t border-outline">
                            <button
                              type="button"
                              onClick={() =>
                                applyWikiSuggestion(suggest.query.trim(), false)
                              }
                              className="flex-1 text-left px-2.5 py-1.5 rounded bg-burnt-orange-tint/40 hover:bg-burnt-orange-tint/70 text-body-sm text-primary font-label cursor-pointer"
                            >
                              + Sisipkan [[{suggest.query.trim()}]]
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyWikiSuggestion(suggest.query.trim(), true)
                              }
                              className="px-2.5 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
                            >
                              Buat &amp; Buka Wiki
                            </button>
                          </div>
                        )}
                    </div>
                  )}

                  <textarea
                    ref={editorRef}
                    id="wiki-markdown-editor"
                    value={currentPage.content}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpsertWiki({
                        slug: currentPage.slug,
                        title: currentPage.title,
                        content: val,
                        tags: currentPage.tags,
                      });
                      setSuggest(
                        detectWikiLinkTrigger(val, e.target.selectionStart),
                      );
                    }}
                    onKeyUp={(e) => {
                      const target = e.currentTarget;
                      setSuggest(
                        detectWikiLinkTrigger(
                          target.value,
                          target.selectionStart,
                        ),
                      );
                    }}
                    onKeyDown={(e) => {
                      if (suggest && e.key === 'Escape') {
                        setSuggest(null);
                      } else if (
                        suggest &&
                        e.key === 'Tab' &&
                        suggestMatches.length > 0
                      ) {
                        e.preventDefault();
                        applyWikiSuggestion(suggestMatches[0].title, false);
                      }
                    }}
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
                            <li
                              key={itemIdx}
                              className="flex items-start gap-2"
                            >
                              {item.checked !== undefined ? (
                                <button
                                  type="button"
                                  aria-label={
                                    item.checked
                                      ? 'Tandai tugas belum selesai'
                                      : 'Tandai tugas selesai'
                                  }
                                  onClick={() => {
                                    if (item.lineIndex === undefined) return;
                                    onUpsertWiki({
                                      slug: currentPage.slug,
                                      title: currentPage.title,
                                      content: toggleMarkdownCheckboxLine(
                                        currentPage.content,
                                        item.lineIndex,
                                      ),
                                      tags: currentPage.tags,
                                    });
                                  }}
                                  className="shrink-0 mt-1 cursor-pointer"
                                >
                                  {item.checked ? (
                                    <CheckSquare
                                      className="w-4 h-4 text-success"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Square
                                      className="w-4 h-4 text-on-surface-variant hover:text-primary"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              ) : !block.ordered ? (
                                <span
                                  className="text-primary mt-0.5"
                                  aria-hidden="true"
                                >
                                  •
                                </span>
                              ) : null}
                              <span
                                className={`min-w-0 ${
                                  item.checked
                                    ? 'line-through text-on-surface-variant/70'
                                    : ''
                                }`}
                              >
                                {renderInline(item.text)}
                              </span>
                            </li>
                          ))}
                        </ListTag>
                      );
                    }
                    return (
                      <p
                        key={idx}
                        className="font-body text-body-md text-on-surface-variant leading-relaxed"
                      >
                        {renderInline(block.text)}
                      </p>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Obsidian Outgoing Links & Backlinks Footer */}
            <div className="pt-gutter-sm border-t border-outline grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Tautan Keluar / Outgoing Links ({outgoingLinks.length})
                </span>
                {outgoingLinks.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant/80">
                    Tulis <code>[[create a link]]</code> di editor untuk membuat tautan ke wiki baru.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {outgoingLinks.map((link) => (
                      <button
                        key={link.slug}
                        type="button"
                        onClick={() => handleNavigateWikiLink(link.target)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-label text-label-sm cursor-pointer ${
                          link.exists
                            ? 'bg-surface-container-low border-outline hover:border-[#38BDF8] text-on-surface'
                            : 'bg-burnt-orange-tint/40 border-primary/50 border-dashed hover:bg-burnt-orange-tint/70 text-primary'
                        }`}
                      >
                        <span>{link.title}</span>
                        {!link.exists && (
                          <span className="text-[10px] uppercase">
                            + Buat Wiki
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Tautan Balik / Backlinks ({backlinks.length})
                </span>
                {backlinks.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant/80">
                    Belum ada halaman atau fitur lain yang menautkan{' '}
                    <code>[[{currentPage.title}]]</code>.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {backlinks.map((bl) => (
                      <button
                        key={`${bl.kind}-${bl.id}`}
                        type="button"
                        onClick={() => {
                          if (bl.kind === 'wiki') navigateToSlug(bl.id);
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
            </div>
          </>
        )}
      </section>
    </div>
  );
}

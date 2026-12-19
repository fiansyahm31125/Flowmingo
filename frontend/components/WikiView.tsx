import { Fragment, type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CsvInput } from './CsvInput';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Cpu,
  ExternalLink,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  GripVertical,
  Link2,
  Network,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Share2,
  Sparkles,
  Square,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { FeatureItem, WikiPage } from '../types/flowmingo';
import {
  getBacklinks,
  getOutgoingWikiLinks,
  slugify,
} from '../utils/graph';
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
  WIKI_COLLAPSED_STORAGE_KEY,
} from '../utils/folders';
import {
  isSafeExternalUrl,
  parseInlineTokens,
  parseMarkdownBlocks,
  toggleMarkdownCheckboxLine,
} from '../utils/markdown';
import {
  SplitHandle,
  usePersistedSplitSizes,
  WIKI_SIDEBAR_HEIGHT_KEY,
  WIKI_SIDEBAR_WIDTH_KEY,
} from './SplitHandle';

interface WikiViewProps {
  features: FeatureItem[];
  wikis: WikiPage[];
  wikiFolders?: string[];
  activeSlug: string | null;
  onSelectSlug: (slug: string) => void;
  onUpsertWiki: (page: {
    slug?: string;
    title: string;
    content: string;
    folder?: string;
    tags: string[];
  }) => string;
  onDeleteWiki: (slug: string) => void;
  onCreateFolder?: (folderName: string) => void;
  onRenameFolder?: (oldName: string, newName: string) => void;
  onDeleteFolder?: (folderName: string) => void;
  onMoveWiki?: (
    slug: string,
    targetFolder: string,
    targetSlug?: string,
    position?: 'before' | 'after',
  ) => void;
  onReorderFolder?: (
    sourceFolder: string,
    targetFolder: string | null,
    position: 'before' | 'after' | 'inside',
  ) => void;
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
  wikiFolders = [],
  activeSlug,
  onSelectSlug,
  onUpsertWiki,
  onDeleteWiki,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveWiki,
  onReorderFolder,
  onViewInGraph,
  onOpenShareModal,
  onImportObsidianVault,
  onExportObsidianVault,
}: WikiViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderParent, setNewFolderParent] = useState('');
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [targetFolder, setTargetFolder] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>(() =>
    loadCollapsedFolders(WIKI_COLLAPSED_STORAGE_KEY),
  );
  useEffect(() => {
    saveCollapsedFolders(WIKI_COLLAPSED_STORAGE_KEY, collapsedFolders);
  }, [collapsedFolders]);
  type DragItem =
    | { kind: 'wiki'; slug: string; label: string }
    | { kind: 'folder'; folder: string; label: string };
  type DropTarget =
    | { kind: 'root' }
    | { kind: 'folder'; folder: string; position: 'before' | 'after' | 'inside' }
    | { kind: 'wiki'; slug: string; folder: string; position: 'before' | 'after' };

  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [draggingItem, setDraggingItem] = useState<DragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const treeRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const gestureRef = useRef<{
    item: DragItem;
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
  const [editorMode, setEditorMode] = useState<EditorMode>('preview');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const split = usePersistedSplitSizes({
    widthKey: WIKI_SIDEBAR_WIDTH_KEY,
    heightKey: WIKI_SIDEBAR_HEIGHT_KEY,
    defaultWidth: 280,
    defaultHeight: 260,
  });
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

  function expandFolderAncestors(folder?: string | null) {
    const clean = normalizeFolderPath(folder);
    if (!clean) return;
    setCollapsedFolders((prev) => {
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
    const targetPage = wikis.find((w) => w.slug === nextSlug);
    if (targetPage?.folder) {
      expandFolderAncestors(targetPage.folder);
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

  function targetAt(x: number, y: number, item: DragItem): DropTarget | null {
    const hit = document.elementFromPoint(x, y);
    if (!hit || !treeRef.current?.contains(hit)) return null;
    if (hit.closest('[data-wiki-root-drop]')) return { kind: 'root' };

    const noteRow = hit.closest<HTMLElement>('[data-wiki-note-drop]');
    if (noteRow && item.kind === 'wiki') {
      const slug = noteRow.dataset.wikiNoteDrop;
      const folder = noteRow.dataset.wikiNoteFolder ?? '';
      if (slug && slug !== item.slug) {
        const bounds = noteRow.getBoundingClientRect();
        const offset = (y - bounds.top) / Math.max(1, bounds.height);
        return {
          kind: 'wiki',
          slug,
          folder,
          position: offset < 0.5 ? 'before' : 'after',
        };
      }
    }

    const folderRow = hit.closest<HTMLElement>('[data-wiki-folder-drop]');
    const folder = folderRow?.dataset.wikiFolderDrop;
    if (folderRow && folder) {
      if (
        item.kind === 'folder' &&
        (item.folder === folder || folder.startsWith(`${item.folder}/`))
      ) {
        return null;
      }
      if (item.kind === 'wiki') {
        return { kind: 'folder', folder, position: 'inside' };
      }
      const bounds = folderRow.getBoundingClientRect();
      const offset = (y - bounds.top) / Math.max(1, bounds.height);
      return {
        kind: 'folder',
        folder,
        position: offset < 0.28 ? 'before' : offset > 0.72 ? 'after' : 'inside',
      };
    }

    return null;
  }

  function isSameTarget(a: DropTarget | null, b: DropTarget | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'root') return true;
    if (a.kind === 'folder' && b.kind === 'folder') {
      return a.folder === b.folder && a.position === b.position;
    }
    if (a.kind === 'wiki' && b.kind === 'wiki') {
      return a.slug === b.slug && a.position === b.position && a.folder === b.folder;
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
    setDropTarget((cur) => (isSameTarget(cur, target) ? cur : target));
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
      // Ignore pointer capture errors on synthetic events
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

    if (item.kind === 'wiki') {
      if (target.kind === 'root') {
        onMoveWiki?.(item.slug, '');
      } else if (target.kind === 'folder') {
        onMoveWiki?.(item.slug, target.folder);
        expandFolderAncestors(target.folder);
      } else if (target.kind === 'wiki') {
        onMoveWiki?.(item.slug, target.folder, target.slug, target.position);
        expandFolderAncestors(target.folder);
      }
    } else if (item.kind === 'folder') {
      const leafName = item.folder.split('/').pop() || item.folder;
      if (target.kind === 'root') {
        onReorderFolder?.(item.folder, null, 'after');
        if (leafName !== item.folder) {
          setCollapsedFolders((prev) =>
            remapCollapsedFolders(prev, item.folder, leafName),
          );
        }
      } else if (target.kind === 'folder') {
        onReorderFolder?.(item.folder, target.folder, target.position);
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
          setCollapsedFolders((prev) =>
            remapCollapsedFolders(prev, item.folder, nextPath),
          );
        }
        if (target.position === 'inside') {
          expandFolderAncestors(target.folder);
        }
      }
    }
  }

  const allFolders = useMemo(
    () =>
      collectOrderedFolderPaths(
        wikiFolders,
        wikis.map((w) => w.folder),
      ),
    [wikiFolders, wikis],
  );

  const filteredPages = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return wikis;
    return wikis.filter(
      (w) =>
        w.title.toLowerCase().includes(needle) ||
        (w.folder ?? '').toLowerCase().includes(needle) ||
        w.tags.some((t) => t.toLowerCase().includes(needle)) ||
        w.content.toLowerCase().includes(needle),
    );
  }, [wikis, searchQuery]);

  const rootPages = useMemo(
    () => filteredPages.filter((w) => !normalizeFolderPath(w.folder)),
    [filteredPages],
  );

  const folderTree = useMemo(() => {
    const itemsByPath = new Map<string, WikiPage[]>();
    for (const w of filteredPages) {
      const f = normalizeFolderPath(w.folder);
      if (f) {
        const list = itemsByPath.get(f) ?? [];
        list.push(w);
        itemsByPath.set(f, list);
      }
    }
    const needle = searchQuery.trim().toLowerCase();
    const orderedPaths = needle
      ? allFolders.filter(
          (f) => itemsByPath.has(f) || f.toLowerCase().includes(needle),
        )
      : allFolders;
    return buildFolderTree(orderedPaths, itemsByPath);
  }, [allFolders, filteredPages, searchQuery]);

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
    const cleanTarget = normalizeFolderPath(targetFolder);
    const slug = onUpsertWiki({
      title,
      content: `# ${title}\n\nTulis catatan di sini, atau buat catatan baru langsung dari tautan [[create a link]].\n`,
      folder: cleanTarget || undefined,
      tags: ['catatan'],
    });
    if (cleanTarget) expandFolderAncestors(cleanTarget);
    setNewTitle('');
    setCreatedBanner(null);
    navigateToSlug(slug);
  }

  function handleCreateFolderSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanLeaf = normalizeFolderPath(newFolderName);
    if (!cleanLeaf) return;
    const fullPath = newFolderParent ? `${newFolderParent}/${cleanLeaf}` : cleanLeaf;
    onCreateFolder?.(fullPath);
    expandFolderAncestors(fullPath);
    setTargetFolder(fullPath);
    setNewFolderName('');
    setNewFolderParent('');
    setShowNewFolder(false);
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
      folder: currentPage.folder,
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
      folder: currentPage.folder,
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
    <div
      ref={splitContainerRef}
      className="w-full max-w-7xl mx-auto flex flex-col md:flex-row flex-1 min-h-0 h-full"
    >
      {/* Left Sidebar: Wiki Vault Explorer */}
      {sidebarOpen && (
      <>
      <aside
        aria-label="Daftar halaman wiki"
        style={{
          ['--pane-w' as string]: `${split.width}px`,
          ['--pane-h' as string]: `${split.height}px`,
        }}
        className="w-full md:w-[var(--pane-w)] md:max-w-[calc(100%-260px)] shrink-0 rounded-lg bg-surface-container border border-outline p-3 flex flex-col gap-2.5 h-[var(--pane-h)] max-h-[60vh] md:h-full md:min-h-0 md:max-h-none overflow-hidden"
      >
        <div className="flex items-center justify-between gap-1">
          <h1 className="font-headline text-title-md text-on-surface flex items-center gap-1.5 min-w-0 whitespace-nowrap">
            <BookOpen className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span className="truncate">Vault Wiki</span>
            <span className="shrink-0 rounded-full bg-surface-container-high px-1.5 py-px font-code text-[11px] text-on-surface-variant">
              {wikis.length}
            </span>
          </h1>
          <div className="flex items-center gap-1">
            {onCreateFolder && (
              <button
                type="button"
                title="Buat folder baru di Vault Wiki (bisa bertingkat, mis. Docs/API)"
                aria-label="Buat folder baru"
                onClick={() => {
                  setNewFolderParent('');
                  setShowNewFolder((v) => !v);
                }}
                className="p-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-primary hover:border-primary/60 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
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

        {showNewFolder && (
          <form onSubmit={handleCreateFolderSubmit} className="flex flex-col gap-1">
            {newFolderParent && (
              <div className="flex items-center justify-between text-[11px] text-primary px-1">
                <span className="truncate">Subfolder di: /{newFolderParent}</span>
                <button
                  type="button"
                  onClick={() => setNewFolderParent('')}
                  className="text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
                >
                  Root
                </button>
              </div>
            )}
            <div className="flex gap-1.5">
              <label htmlFor="new-wiki-folder" className="sr-only-live">
                Nama folder wiki baru
              </label>
              <input
                id="new-wiki-folder"
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={
                  newFolderParent
                    ? `Nama subfolder di /${newFolderParent}...`
                    : 'Nama folder (mis. Docs atau Docs/API)...'
                }
                autoFocus
                className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-primary/50 px-2.5 py-1 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60"
              />
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="px-2 py-1 rounded bg-primary text-on-primary font-label text-label-sm cursor-pointer disabled:opacity-50"
              >
                Buat
              </button>
            </div>
          </form>
        )}

        <form onSubmit={handleCreatePage} className="flex flex-col gap-1">
          <div className="flex gap-1.5">
            <label htmlFor="new-wiki-title" className="sr-only-live">
              Judul halaman wiki baru
            </label>
            <input
              id="new-wiki-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={
                targetFolder
                  ? `+ Catatan di /${targetFolder}...`
                  : '+ Catatan baru...'
              }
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
          </div>
          {targetFolder && (
            <div className="flex items-center justify-between text-[11px] text-primary px-1">
              <span>Folder aktif: /{targetFolder}</span>
              <button
                type="button"
                onClick={() => setTargetFolder('')}
                className="text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                Reset Root
              </button>
            </div>
          )}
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
          {/* Nested Obsidian Folder Tree with PostDove-grade Pointer Drag & Drop */}
          {(() => {
            const renderNoteRow = (page: WikiPage, folderPath: string, rootStyle: boolean) => {
              const isSelected = page.slug === currentSlug;
              const notePos =
                dropTarget?.kind === 'wiki' && dropTarget.slug === page.slug
                  ? dropTarget.position
                  : undefined;
              const isDraggingNote =
                draggingItem?.kind === 'wiki' && draggingItem.slug === page.slug;
              return (
                <div
                  key={page.slug}
                  data-wiki-note-drop={page.slug}
                  data-wiki-note-folder={folderPath}
                  onPointerDown={(e) => {
                    if (!onMoveWiki || !e.isPrimary || e.button !== 0) return;
                    const bounds = e.currentTarget.getBoundingClientRect();
                    gestureRef.current = {
                      item: { kind: 'wiki', slug: page.slug, label: page.title },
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
                  className={`relative ${isDraggingNote ? 'opacity-40' : ''}`}
                >
                  {(notePos === 'before' || notePos === 'after') && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-1 right-1 h-0.5 bg-primary rounded-full z-10 ${
                        notePos === 'before' ? 'top-0' : 'bottom-0'
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCreatedBanner(null);
                      navigateToSlug(page.slug);
                    }}
                    className={`w-full text-left rounded-md ${
                      rootStyle ? 'px-2.5 py-2' : 'px-2 py-1.5'
                    } border transition-colors cursor-grab active:cursor-grabbing touch-none group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isSelected
                        ? 'bg-surface-container-high border-primary/70 text-on-surface'
                        : rootStyle
                          ? 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
                          : 'bg-surface-container-low/40 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1 min-w-0">
                        <GripVertical
                          className="w-3 h-3 text-on-surface-variant/40 group-hover:text-on-surface-variant shrink-0"
                          aria-hidden="true"
                        />
                        <span
                          className={`font-title truncate ${
                            rootStyle ? 'text-title-sm' : 'text-[12.5px]'
                          }`}
                        >
                          {page.title}
                        </span>
                      </span>
                      {page.source === 'mcp' ? (
                        <Cpu className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                      ) : (
                        <User className="w-3 h-3 text-on-surface-variant shrink-0" aria-hidden="true" />
                      )}
                    </div>
                    {rootStyle && page.tags.length > 0 && (
                      <p className="font-code text-[11px] text-on-surface-variant truncate mt-0.5 pl-4">
                        {page.tags.map((t) => `#${t}`).join(' ')}
                      </p>
                    )}
                  </button>
                </div>
              );
            };

            const renderFolderNode = (node: FolderTreeNode<WikiPage>) => {
              const folder = node.path;
              const isSearching = searchQuery.trim().length > 0;
              const isCollapsed = isSearching ? false : Boolean(collapsedFolders[folder]);
              const isRenaming = renamingFolder === folder;
              const folderPosition =
                dropTarget?.kind === 'folder' && dropTarget.folder === folder
                  ? dropTarget.position
                  : undefined;
              const isDraggingThisFolder =
                draggingItem?.kind === 'folder' && draggingItem.folder === folder;
              return (
                <div
                  key={`folder:${folder}`}
                  className={`flex flex-col gap-0.5 ${isDraggingThisFolder ? 'opacity-40' : ''}`}
                >
                  <div
                    data-wiki-folder-drop={folder}
                    onPointerDown={(e) => {
                      if (isRenaming || !onReorderFolder || !e.isPrimary || e.button !== 0) return;
                      if ((e.target as Element).closest('button:not([data-folder-grip])')) return;
                      const bounds = e.currentTarget.getBoundingClientRect();
                      gestureRef.current = {
                        item: { kind: 'folder', folder, label: node.name },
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
                    className={`relative flex items-center gap-1 rounded-md pr-1.5 py-1 group transition-colors ${
                      folderPosition === 'inside'
                        ? 'bg-primary/15 outline outline-1 -outline-offset-1 outline-primary'
                        : 'hover:bg-surface-container-low'
                    }`}
                  >
                    {(folderPosition === 'before' || folderPosition === 'after') && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute left-1.5 right-1.5 h-0.5 bg-primary rounded-full z-10 ${
                          folderPosition === 'before' ? 'top-0' : 'bottom-0'
                        }`}
                      />
                    )}
                    <GripVertical
                      className="w-3 h-3 text-on-surface-variant/45 group-hover:text-on-surface-variant shrink-0 cursor-grab active:cursor-grabbing"
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedFolders((prev) => {
                          const next = { ...prev };
                          if (next[folder]) {
                            delete next[folder];
                          } else {
                            next[folder] = true;
                          }
                          return next;
                        })
                      }
                      className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                      aria-label={isCollapsed ? `Buka folder ${folder}` : `Tutup folder ${folder}`}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {isCollapsed ? (
                      <Folder className="w-3.5 h-3.5 text-primary shrink-0" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-primary shrink-0" />
                    )}
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const next = normalizeFolderPath(renameDraft);
                          if (next && next !== folder) {
                            onRenameFolder?.(folder, next);
                            setCollapsedFolders((prev) =>
                              remapCollapsedFolders(prev, folder, next),
                            );
                            if (targetFolder === folder) setTargetFolder(next);
                          }
                          setRenamingFolder(null);
                        }}
                        className="flex-1 flex items-center gap-1 min-w-0"
                      >
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className="flex-1 min-w-0 rounded bg-surface-container-low border border-primary px-1.5 py-0.5 text-[12px] text-on-surface"
                          autoFocus
                        />
                        <button type="submit" className="text-success cursor-pointer" aria-label="Simpan nama folder">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setRenamingFolder(null)} className="text-on-surface-variant cursor-pointer" aria-label="Batal">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          data-folder-grip="true"
                          onClick={() => setTargetFolder(folder)}
                          className="flex-1 text-left font-title text-[12.5px] text-on-surface truncate cursor-grab active:cursor-grabbing touch-none"
                          title={`Folder ${folder} (${node.totalCount} catatan) — seret untuk mengurutkan atau memindahkan ke folder lain`}
                        >
                          {node.name}
                        </button>
                        <span className="font-code text-[10px] text-on-surface-variant">
                          {node.totalCount}
                        </span>
                        <button
                          type="button"
                          title={`Tambah catatan di ${folder}`}
                          onClick={() => {
                            setTargetFolder(folder);
                            expandFolderAncestors(folder);
                            document.getElementById('new-wiki-title')?.focus();
                          }}
                          className="p-0.5 text-on-surface-variant hover:text-primary cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        {onCreateFolder && (
                          <button
                            type="button"
                            title={`Buat subfolder di dalam ${folder}`}
                            aria-label={`Buat subfolder di dalam ${folder}`}
                            onClick={() => {
                              setNewFolderParent(folder);
                              setShowNewFolder(true);
                            }}
                            className="p-0.5 text-on-surface-variant hover:text-primary cursor-pointer"
                          >
                            <FolderPlus className="w-3 h-3" />
                          </button>
                        )}
                        {onRenameFolder && (
                          <button
                            type="button"
                            title={`Ubah nama folder ${folder}`}
                            onClick={() => {
                              setRenamingFolder(folder);
                              setRenameDraft(folder);
                            }}
                            className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        {onDeleteFolder && (
                          <button
                            type="button"
                            title={`Hapus folder ${folder} beserta catatannya`}
                            aria-label={`Hapus folder ${folder} beserta catatannya`}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  `Hapus folder "${folder}" beserta semua catatan di dalamnya? Tindakan ini tidak bisa dibatalkan.`,
                                )
                              ) {
                                return;
                              }
                              if (targetFolder === folder || targetFolder.startsWith(`${folder}/`)) {
                                setTargetFolder('');
                              }
                              setCollapsedFolders((prev) =>
                                removeCollapsedFolders(prev, folder),
                              );
                              onDeleteFolder(folder);
                            }}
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
                          {node.directItems.map((page) => renderNoteRow(page, folder, false))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            };

            return (
              <>
                {folderTree.map((rootNode) => renderFolderNode(rootNode))}
                {rootPages.map((page) => renderNoteRow(page, '', true))}
              </>
            );
          })()}

          {/* Sticky Root Dropzone & Portal Floating Ghost (PostDove-style) */}
          {draggingItem && (
            <>
              <div
                data-wiki-root-drop="true"
                className={`sticky bottom-0 mt-1 rounded-md border border-dashed bg-surface-container px-3 py-2 text-center font-label text-[11px] transition-colors ${
                  dropTarget?.kind === 'root'
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-outline-variant text-on-surface-variant'
                }`}
              >
                {draggingItem.kind === 'folder'
                  ? 'Lepas di sini untuk memindahkan folder ke level atas (Root)'
                  : 'Lepas di sini untuk memindahkan ke Root (Tanpa Folder)'}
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
                    <FileText className="w-3.5 h-3.5 shrink-0 text-primary" />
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
        label="Ubah ukuran panel sidebar dan editor wiki"
      />
      </>
      )}

      {/* Main Editor & Preview */}
      <section
        aria-label="Editor dan pratinjau wiki"
        className="flex-1 min-w-0 rounded-lg bg-surface-container border border-outline p-gutter-md sm:p-gutter-lg flex flex-col gap-gutter-sm md:h-full md:min-h-0 overflow-hidden"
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
            {/* Wiki Page Header with Sidebar Toggle & Obsidian Back/Forward History */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-outline">
              <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    aria-label={sidebarOpen ? 'Sembunyikan sidebar wiki' : 'Tampilkan sidebar wiki'}
                    title={sidebarOpen ? 'Sembunyikan daftar catatan' : 'Tampilkan daftar catatan'}
                    onClick={() => setSidebarOpen((v) => !v)}
                    className={`p-1.5 rounded border cursor-pointer ${
                      sidebarOpen
                        ? 'bg-surface-container-low border-outline text-on-surface-variant hover:text-on-surface'
                        : 'bg-primary/15 border-primary/50 text-primary'
                    }`}
                  >
                    <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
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
                      folder: currentPage.folder,
                      tags: currentPage.tags,
                    })
                  }
                  className="w-full bg-transparent font-headline text-headline-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center rounded bg-surface-container-low border border-outline p-0.5">
                  {(['preview', 'edit', 'split'] as const).map((m) => (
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
                          : 'Baca'}
                    </button>
                  ))}
                </div>

                {onOpenShareModal && (
                  <button
                    id="wiki-share-btn"
                    type="button"
                    onClick={onOpenShareModal}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline text-on-surface font-label text-label-sm hover:border-primary/60 hover:text-primary cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Bagikan</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    let copyTitle = `${currentPage.title} (Salinan)`;
                    let n = 2;
                    while (wikis.some((w) => w.slug === slugify(copyTitle))) {
                      copyTitle = `${currentPage.title} (Salinan ${n})`;
                      n += 1;
                    }
                    const newSlug = onUpsertWiki({
                      title: copyTitle,
                      content: currentPage.content,
                      folder: currentPage.folder,
                      tags: [...currentPage.tags],
                    });
                    navigateToSlug(newSlug);
                    setCreatedBanner(`Salinan "${copyTitle}" berhasil dibuat.`);
                  }}
                  title="Duplikasi halaman wiki ini"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant font-label text-label-sm hover:border-primary hover:text-primary cursor-pointer"
                >
                  <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Duplikat</span>
                </button>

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

            {/* Wiki Page Folder & Tags Bar (Full Note CRUD) */}
            <div className="shrink-0 flex flex-wrap items-center gap-2 text-body-sm">
              <label className="inline-flex items-center gap-1.5 text-on-surface-variant">
                <Folder className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span className="sr-only-live">Folder catatan</span>
                <select
                  aria-label="Folder halaman wiki"
                  value={currentPage.folder ?? ''}
                  onChange={(e) =>
                    onUpsertWiki({
                      slug: currentPage.slug,
                      title: currentPage.title,
                      content: currentPage.content,
                      folder: e.target.value || undefined,
                      tags: currentPage.tags,
                    })
                  }
                  className="rounded bg-surface-container-low border border-outline px-2 py-1 font-code text-[11px] text-on-surface"
                >
                  <option value="">Folder: Root</option>
                  {allFolders.map((f) => (
                    <option key={f} value={f}>
                      /{f}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex-1 min-w-[180px] inline-flex items-center gap-1.5">
                <span className="font-label text-[11px] text-on-surface-variant shrink-0">
                  Tags:
                </span>
                <CsvInput
                  key={currentPage.slug}
                  ariaLabel="Tags halaman wiki"
                  values={currentPage.tags}
                  mapItem={(t) => t.replace(/^#/, '')}
                  onCommit={(tags) =>
                    onUpsertWiki({
                      slug: currentPage.slug,
                      title: currentPage.title,
                      content: currentPage.content,
                      folder: currentPage.folder,
                      tags,
                    })
                  }
                  placeholder="obsidian, arsitektur, ide..."
                  className="flex-1 rounded bg-surface-container-low border border-outline px-2 py-1 font-code text-[11px] text-on-surface"
                />
              </label>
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

            {/* Scrollable Editor, Preview & Links Body (block flow — impossible to overlap) */}
            <div className="flow-scroll flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
            <div className="flex flex-col xl:flex-row gap-gutter-md xl:gap-gutter-lg">
            {/* Split / Edit / Preview Area */}
            <div
              className={`flex-1 min-w-0 grid gap-gutter-md content-start ${
                editorMode === 'split'
                  ? 'grid-cols-1 xl:grid-cols-2'
                  : 'grid-cols-1'
              }`}
            >
              {(editorMode === 'split' || editorMode === 'edit') && (
                <div className="relative flex flex-col gap-1.5">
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
                        folder: currentPage.folder,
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
                    className="flow-scroll h-[320px] xl:h-[400px] w-full rounded-md bg-surface-container-low border border-outline p-gutter-md font-code text-code-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-y"
                  />
                </div>
              )}

              {(editorMode === 'split' || editorMode === 'preview') && (
                <div
                  className={`flex flex-col gap-3 min-h-[220px] ${
                    editorMode === 'preview'
                      ? 'max-w-3xl px-1 sm:px-gutter-sm py-gutter-sm font-body text-[15px] leading-relaxed'
                      : 'rounded-md bg-surface-container-low border border-outline p-gutter-lg'
                  }`}
                >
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
                                      folder: currentPage.folder,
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

            {/* Obsidian Outgoing Links & Backlinks rail */}
            <aside
              aria-label="Tautan halaman"
              className="pt-gutter-sm border-t border-outline grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 content-start gap-gutter-md xl:w-72 xl:shrink-0 xl:pt-0 xl:border-t-0 xl:border-l xl:pl-gutter-lg"
            >
              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Tautan keluar · {outgoingLinks.length}
                </span>
                {outgoingLinks.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant/80">
                    Tulis <code>[[create a link]]</code> di editor untuk membuat tautan ke wiki baru.
                  </p>
                ) : (
                  <div className="flex flex-wrap xl:flex-col gap-1.5">
                    {outgoingLinks.map((link) => (
                      <button
                        key={link.slug}
                        type="button"
                        onClick={() => handleNavigateWikiLink(link.target)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 xl:py-2 rounded-md border font-label text-label-sm text-left cursor-pointer ${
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
                  Backlink · {backlinks.length}
                </span>
                {backlinks.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant/80">
                    Belum ada halaman atau fitur lain yang menautkan{' '}
                    <code>[[{currentPage.title}]]</code>.
                  </p>
                ) : (
                  <div className="flex flex-wrap xl:flex-col gap-1.5">
                    {backlinks.map((bl) => (
                      <button
                        key={`${bl.kind}-${bl.id}`}
                        type="button"
                        onClick={() => {
                          if (bl.kind === 'wiki') navigateToSlug(bl.id);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 xl:py-2 rounded-md bg-surface-container-low border border-outline hover:border-primary/60 font-label text-label-sm text-on-surface text-left cursor-pointer"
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
            </aside>
            </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

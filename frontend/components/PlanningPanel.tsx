import {
  type ClipboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  ListTree,
  MapPin,
  Maximize2,
  Minus,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  FeatureItem,
  FeaturePriority,
  ProjectItem,
  ScreenAnnotation,
  ScreenAnnotationElementType,
  ScreenAsset,
  ScreenAssetState,
  ScreenItem,
  ScreenStatus,
  ScreenType,
  ScreenViewport,
  WikiPage,
} from '../types/flowmingo';
import { copyToClipboard } from '../utils/desktop';
import {
  buildFolderTree,
  collectOrderedFolderPaths,
  type FolderTreeNode,
  loadCollapsedFolders,
  normalizeFolderPath,
  remapCollapsedFolders,
  saveCollapsedFolders,
} from '../utils/folders';
import { slugify } from '../utils/graph';
import {
  autoLayoutFlowBoard,
  buildFeatureFromScreen,
  buildScreenTree,
  clampPercent,
  compressImageFileToDataUrl,
  countScreenAnnotations,
  createAnnotationId,
  createAssetId,
  createFlowLinkId,
  createScreenId,
  formatPlanningSpecMarkdown,
  getAssetImageUrl,
  getPlanningEdges,
  getPrimaryAsset,
  getSimilarityMeta,
  isSafeAssetUrl,
  moveFolderWithDisconnect,
  moveScreenWithDisconnect,
  parseFigmaFrameUrl,
  PLANNING_COLLAPSED_STORAGE_KEY,
  removeScreenCascade,
  renamePlanningFolder,
  renumberAnnotations,
  SCREEN_STATUS_LABELS,
  SCREEN_STATUSES,
  SCREEN_TYPE_LABELS,
  SCREEN_TYPES,
  type ScreenTreeNode,
} from '../utils/planning';
import { BeforeAfterComparisonModal } from './BeforeAfterComparisonModal';
import {
  PrototypePlayerModal,
  type PrototypeSourceMode,
} from './PrototypePlayerModal';
import { SplitHandle, usePersistedSplitSizes } from './SplitHandle';

const PLANNING_SIDEBAR_WIDTH_KEY = 'flowmingo.planning.sidebarWidth.v1';
const PLANNING_SIDEBAR_HEIGHT_KEY = 'flowmingo.planning.sidebarHeight.v1';
const PLANNING_FOLDERS_STORAGE_KEY = 'flowmingo.planning.extraFolders.v1';

const ASSET_STATES: ScreenAssetState[] = [
  'default',
  'loading',
  'empty',
  'error',
  'success',
  'custom',
];

const VIEWPORTS: ScreenViewport[] = ['desktop', 'tablet', 'mobile'];

const ELEMENT_TYPES: ScreenAnnotationElementType[] = [
  'button',
  'input',
  'table',
  'text',
  'badge',
  'nav',
  'media',
  'other',
];

const STATUS_BADGE: Record<ScreenStatus, string> = {
  draft: 'bg-surface-container-highest text-on-surface-variant border-outline-variant',
  review: 'bg-burnt-orange-tint/60 text-on-primary-container border-primary/40',
  approved: 'bg-[#0C4A6E]/60 text-[#7DD3FC] border-[#38BDF8]/40',
  implemented: 'bg-success-container text-on-success-container border-success/40',
};

const TYPE_BADGE: Record<ScreenType, string> = {
  page: 'bg-primary/15 text-primary border-primary/40',
  modal: 'bg-surface-container-highest text-on-surface border-outline-variant',
  drawer: 'bg-surface-container-highest text-on-surface border-outline-variant',
  tab: 'bg-surface-container-low text-on-surface-variant border-outline',
  component: 'bg-surface-container-low text-[#7DD3FC] border-[#38BDF8]/30',
};

interface PlanningPanelProps {
  projectName: string;
  projects: ProjectItem[];
  features: FeatureItem[];
  wikis: WikiPage[];
  screens: ScreenItem[];
  onChangeScreens: (next: ScreenItem[]) => void;
  onConvertScreenToFeature?: (feature: FeatureItem, screenId: string) => void;
  onOpenWikiSlug?: (slug: string) => void;
  /** External focus request (kartu Prototipe di papan Fitur); `nonce` re-triggers the same id. */
  focusedScreen?: { id: string; nonce: number } | null;
}

export function PlanningPanel({
  projectName,
  projects,
  features,
  wikis,
  screens,
  onChangeScreens,
  onConvertScreenToFeature,
  onOpenWikiSlug,
  focusedScreen = null,
}: PlanningPanelProps) {
  const [subView, setSubView] = useState<'tree' | 'board'>('tree');
  const [selectedId, setSelectedId] = useState<string | null>(
    screens[0]?.id ?? null,
  );
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [pinMode, setPinMode] = useState(false);
  const lastFocusNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusedScreen || lastFocusNonceRef.current === focusedScreen.nonce) return;
    lastFocusNonceRef.current = focusedScreen.nonce;
    if (!screens.some((s) => s.id === focusedScreen.id)) return;
    setSelectedId(focusedScreen.id);
    setActiveAssetId(null);
    setSelectedPinId(null);
  }, [focusedScreen, screens]);

  const [query, setQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('semua');
  const [typeFilter, setTypeFilter] = useState<ScreenType | 'semua'>('semua');
  const [statusFilter, setStatusFilter] = useState<ScreenStatus | 'semua'>(
    'semua',
  );
  const [collapsedModules, setCollapsedModules] = useState<
    Record<string, boolean>
  >(() => loadCollapsedFolders(PLANNING_COLLAPSED_STORAGE_KEY));
  const [extraFolders, setExtraFolders] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(PLANNING_FOLDERS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [dragItem, setDragItem] = useState<
    { kind: 'screen'; id: string } | { kind: 'folder'; path: string } | null
  >(null);
  const [dropTarget, setDropTarget] = useState<
    { kind: 'folder' | 'screen' | 'root'; id: string } | null
  >(null);
  const [moveNotice, setMoveNotice] = useState('');

  useEffect(() => {
    saveCollapsedFolders(PLANNING_COLLAPSED_STORAGE_KEY, collapsedModules);
  }, [collapsedModules]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PLANNING_FOLDERS_STORAGE_KEY,
        JSON.stringify(extraFolders),
      );
    } catch {
      // ignore storage errors
    }
  }, [extraFolders]);

  function showMoveNotice(msg: string) {
    setMoveNotice(msg);
    window.setTimeout(() => setMoveNotice(''), 3200);
  }

  // Quick create form
  const [showAddForm, setShowAddForm] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftType, setDraftType] = useState<ScreenType>('page');
  const [draftModule, setDraftModule] = useState('Utama');
  const [draftParentId, setDraftParentId] = useState('');
  const [draftRouteOrTrigger, setDraftRouteOrTrigger] = useState('');

  // Asset add & Before/After comparison state (PostDove TestRail-style)
  const [showAssetUrlForm, setShowAssetUrlForm] = useState<'before' | 'after' | null>(null);
  const [compareMode, setCompareMode] = useState<'split' | 'slider' | 'before' | 'after'>('split');
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [prototypeSourceMode, setPrototypeSourceMode] =
    useState<PrototypeSourceMode>('figma');
  const [prototypeOpen, setPrototypeOpen] = useState(false);
  const [sliderPercent, setSliderPercent] = useState(50);
  const [activePasteSlot, setActivePasteSlot] = useState<'before' | 'after'>('before');
  const [assetUrlDraft, setAssetUrlDraft] = useState('');
  const [assetLabelDraft, setAssetLabelDraft] = useState('');
  const [assetStateDraft, setAssetStateDraft] =
    useState<ScreenAssetState>('default');
  const [assetViewportDraft, setAssetViewportDraft] =
    useState<ScreenViewport>('desktop');
  const [assetError, setAssetError] = useState('');

  // Acceptance criteria input
  const [newAcText, setNewAcText] = useState('');
  const [copiedSpec, setCopiedSpec] = useState(false);
  const [convertFeedback, setConvertFeedback] = useState('');

  // Flow board card drag, wire connector, zoom & selected edge
  const [boardZoom, setBoardZoom] = useState(1);
  const [dragCard, setDragCard] = useState<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [wireDrag, setWireDrag] = useState<{
    sourceId: string;
    pointerId: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [hoverTargetId, setHoverTargetId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<{
    sourceId: string;
    linkId: string;
  } | null>(null);
  const boardCanvasRef = useRef<HTMLDivElement | null>(null);

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const afterFileInputRef = useRef<HTMLInputElement | null>(null);
  const split = usePersistedSplitSizes({
    widthKey: PLANNING_SIDEBAR_WIDTH_KEY,
    heightKey: PLANNING_SIDEBAR_HEIGHT_KEY,
    defaultWidth: 320,
    defaultHeight: 260,
    minWidth: 240,
    maxWidth: 640,
  });

  const modules = useMemo(() => {
    const set = new Set<string>(['semua']);
    for (const s of screens) {
      if (s.module.trim()) set.add(s.module.trim());
    }
    return [...set];
  }, [screens]);

  const filteredScreens = useMemo(() => {
    const q = query.trim().toLowerCase();
    return screens.filter((s) => {
      if (moduleFilter !== 'semua' && s.module !== moduleFilter) return false;
      if (typeFilter !== 'semua' && s.type !== typeFilter) return false;
      if (statusFilter !== 'semua' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.module.toLowerCase().includes(q) ||
        (s.route ?? '').toLowerCase().includes(q) ||
        (s.triggerLabel ?? '').toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [screens, query, moduleFilter, typeFilter, statusFilter]);

  const nestedFolderTree = useMemo(() => {
    const byMod = new Map<string, ScreenItem[]>();
    for (const s of filteredScreens) {
      const mod = normalizeFolderPath(s.module) || 'Umum';
      const list = byMod.get(mod) ?? [];
      list.push(s);
      byMod.set(mod, list);
    }
    const orderedPaths = collectOrderedFolderPaths(
      query.trim() ? [] : extraFolders,
      filteredScreens.map((s) => normalizeFolderPath(s.module) || 'Umum'),
    );
    return buildFolderTree<ScreenItem>(orderedPaths, byMod);
  }, [filteredScreens, extraFolders, query]);

  const currentScreen = useMemo(
    () =>
      (selectedId ? screens.find((s) => s.id === selectedId) : null) ??
      filteredScreens[0] ??
      screens[0] ??
      null,
    [selectedId, screens, filteredScreens],
  );

  const currentAsset = useMemo(() => {
    if (!currentScreen || currentScreen.assets.length === 0) return null;
    return (
      (activeAssetId
        ? currentScreen.assets.find((a) => a.id === activeAssetId)
        : null) ?? getPrimaryAsset(currentScreen)
    );
  }, [currentScreen, activeAssetId]);

  const currentPin = useMemo(
    () =>
      currentAsset && selectedPinId
        ? currentAsset.annotations.find((p) => p.id === selectedPinId) ?? null
        : null,
    [currentAsset, selectedPinId],
  );

  const boardEdges = useMemo(
    () => getPlanningEdges(filteredScreens),
    [filteredScreens],
  );

  function updateScreen(id: string, patch: Partial<ScreenItem>) {
    const now = new Date().toISOString();
    onChangeScreens(
      screens.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: now } : s)),
    );
  }

  function updateAsset(
    screenId: string,
    assetId: string,
    updater: (asset: ScreenAsset) => ScreenAsset,
  ) {
    const screen = screens.find((s) => s.id === screenId);
    if (!screen) return;
    updateScreen(screenId, {
      assets: screen.assets.map((a) => (a.id === assetId ? updater(a) : a)),
    });
  }

  function handleCreateScreen(e: React.FormEvent) {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title) return;
    const now = new Date().toISOString();
    const id = createScreenId();
    const nextPos = {
      x: 40 + (screens.length % 4) * 240,
      y: 40 + Math.floor(screens.length / 4) * 180,
    };
    const item: ScreenItem = {
      id,
      projectId: projects[0]?.id ?? null,
      module: draftModule.trim() || 'Utama',
      type: draftType,
      title,
      slug: slugify(title),
      parentScreenId: draftParentId || null,
      route: draftType === 'page' ? draftRouteOrTrigger.trim() || null : null,
      triggerLabel:
        draftType !== 'page' ? draftRouteOrTrigger.trim() || null : null,
      summary: '',
      status: 'draft',
      priority: 'sedang',
      tags: [],
      featureIds: [],
      wikiSlug: null,
      figmaFrameUrl: null,
      figmaNodeId: null,
      figmaFrameSize: null,
      fidelityGoal: '1:1',
      dataContract: '',
      acceptanceCriteria: [],
      assets: [],
      position: nextPos,
      createdAt: now,
      updatedAt: now,
    };
    onChangeScreens([item, ...screens]);
    setSelectedId(id);
    setActiveAssetId(null);
    setSelectedPinId(null);
    setDraftTitle('');
    setDraftRouteOrTrigger('');
    setDraftParentId('');
    setShowAddForm(false);
  }

  function handleDeleteScreen(id: string) {
    const next = removeScreenCascade(screens, id);
    onChangeScreens(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
      setActiveAssetId(null);
      setSelectedPinId(null);
    }
  }

  function appendAsset(
    screen: ScreenItem,
    assetInput: Omit<ScreenAsset, 'id' | 'screenId' | 'order' | 'annotations'>,
  ) {
    const assetId = createAssetId();
    const nextOrder = screen.assets.length + 1;
    const shouldPrimary = screen.assets.length === 0 || assetInput.isPrimary;
    const newAsset: ScreenAsset = {
      ...assetInput,
      id: assetId,
      screenId: screen.id,
      isPrimary: shouldPrimary,
      order: nextOrder,
      annotations: [],
    };
    const nextAssets = shouldPrimary
      ? [...screen.assets.map((a) => ({ ...a, isPrimary: false })), newAsset]
      : [...screen.assets, newAsset];
    updateScreen(screen.id, { assets: nextAssets });
    setActiveAssetId(assetId);
    setSelectedPinId(null);
    setAssetError('');
  }

  function applyImageToSlot(
    screen: ScreenItem,
    slot: 'before' | 'after',
    payload: {
      sourceType: 'upload' | 'paste' | 'url' | 'figma';
      dataUrl: string | null;
      externalUrl: string | null;
      label: string;
    },
  ) {
    if (slot === 'after' && currentAsset) {
      updateAsset(screen.id, currentAsset.id, (a) => ({
        ...a,
        afterSourceType: payload.sourceType === 'figma' ? 'url' : payload.sourceType,
        afterDataUrl: payload.dataUrl,
        afterExternalUrl: payload.externalUrl,
        afterLabel: payload.label,
        similarityScore: null,
        similarityUpdatedAt: null,
        driveCompareUrl: null,
      }));
      setAssetError('');
      return;
    }
    if (slot === 'before' && currentAsset && !showAssetUrlForm) {
      // Allow replacing empty before slot cleanly when uploading directly
      const hasBefore = Boolean(currentAsset.dataUrl || currentAsset.externalUrl);
      if (!hasBefore) {
        updateAsset(screen.id, currentAsset.id, (a) => ({
          ...a,
          sourceType: payload.sourceType,
          dataUrl: payload.dataUrl,
          externalUrl: payload.externalUrl,
          label: payload.label || a.label,
          similarityScore: null,
          similarityUpdatedAt: null,
          driveCompareUrl: null,
        }));
        setAssetError('');
        return;
      }
    }
    appendAsset(screen, {
      label: payload.label,
      state: assetStateDraft,
      viewport: assetViewportDraft,
      sourceType: slot === 'before' ? payload.sourceType : 'upload',
      dataUrl: slot === 'before' ? payload.dataUrl : null,
      externalUrl: slot === 'before' ? payload.externalUrl : null,
      afterSourceType: slot === 'after' ? (payload.sourceType === 'figma' ? 'url' : payload.sourceType) : null,
      afterDataUrl: slot === 'after' ? payload.dataUrl : null,
      afterExternalUrl: slot === 'after' ? payload.externalUrl : null,
      afterLabel: slot === 'after' ? payload.label : null,
      isPrimary: screen.assets.length === 0,
    });
  }

  async function handleFileSelect(files: FileList | null, slot: 'before' | 'after' = 'before') {
    if (!currentScreen || !files || files.length === 0) return;
    const file = files[0];
    if (!file.type.startsWith('image/')) {
      setAssetError('Pilih file gambar (.png, .jpg, .webp).');
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      if (file.type === 'image/svg+xml') {
        setAssetError('Demi keamanan, unggah raster (.png/.jpg/.webp) atau gunakan URL eksternal https://.');
        return;
      }
      applyImageToSlot(currentScreen, slot, {
        label:
          assetLabelDraft.trim() ||
          file.name.replace(/\.[^.]+$/, '') ||
          (slot === 'after' ? 'Hasil Kodingan' : 'Desain Figma'),
        sourceType: 'upload',
        dataUrl,
        externalUrl: null,
      });
      setAssetLabelDraft('');
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePaste(e: ClipboardEvent<HTMLDivElement>) {
    if (!currentScreen) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (!file) continue;
        e.preventDefault();
        try {
          const dataUrl = await compressImageFileToDataUrl(file);
          applyImageToSlot(currentScreen, activePasteSlot, {
            label:
              assetLabelDraft.trim() ||
              (activePasteSlot === 'after'
                ? `After (${assetStateDraft})`
                : `Figma ${assetStateDraft} (${assetViewportDraft})`),
            sourceType: 'paste',
            dataUrl,
            externalUrl: null,
          });
          setAssetLabelDraft('');
        } catch (err) {
          setAssetError(err instanceof Error ? err.message : String(err));
        }
        return;
      }
    }
  }

  function handleAddAssetUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!currentScreen || !showAssetUrlForm) return;
    const cleanUrl = assetUrlDraft.trim();
    if (!isSafeAssetUrl(cleanUrl)) {
      setAssetError('Masukkan URL gambar https:// yang valid.');
      return;
    }
    const isFigma = cleanUrl.includes('figma.com');
    applyImageToSlot(currentScreen, showAssetUrlForm, {
      label:
        assetLabelDraft.trim() ||
        (showAssetUrlForm === 'after'
          ? 'Hasil Kodingan'
          : isFigma
            ? `Figma (${assetViewportDraft})`
            : `${assetStateDraft} (${assetViewportDraft})`),
      sourceType: showAssetUrlForm === 'before' && isFigma ? 'figma' : 'url',
      dataUrl: null,
      externalUrl: cleanUrl,
    });
    setAssetUrlDraft('');
    setAssetLabelDraft('');
    setShowAssetUrlForm(null);
  }

  function handleImageClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!pinMode || !currentScreen || !currentAsset) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = clampPercent(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100);
    const y = clampPercent(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100);
    const nextNum = currentAsset.annotations.length + 1;
    const pin: ScreenAnnotation = {
      id: createAnnotationId(),
      assetId: currentAsset.id,
      number: nextNum,
      x,
      y,
      label: `Elemen #${nextNum}`,
      elementType: 'button',
      behavior: '',
      validation: null,
      apiRef: null,
      targetScreenId: null,
    };
    updateAsset(currentScreen.id, currentAsset.id, (a) => ({
      ...a,
      annotations: [...a.annotations, pin],
    }));
    setSelectedPinId(pin.id);
  }

  function updatePin(patch: Partial<ScreenAnnotation>) {
    if (!currentScreen || !currentAsset || !currentPin) return;
    updateAsset(currentScreen.id, currentAsset.id, (a) => ({
      ...a,
      annotations: a.annotations.map((p) =>
        p.id === currentPin.id ? { ...p, ...patch } : p,
      ),
    }));
  }

  function deletePin(pinId: string) {
    if (!currentScreen || !currentAsset) return;
    updateAsset(currentScreen.id, currentAsset.id, (a) => ({
      ...a,
      annotations: renumberAnnotations(
        a.annotations.filter((p) => p.id !== pinId),
      ),
    }));
    if (selectedPinId === pinId) setSelectedPinId(null);
  }

  function handleCopySpec() {
    if (!currentScreen) return;
    const md = formatPlanningSpecMarkdown(currentScreen, screens, features);
    void copyToClipboard(md);
    setCopiedSpec(true);
    window.setTimeout(() => setCopiedSpec(false), 1800);
  }

  function handleConvertToFeature() {
    if (!currentScreen || !onConvertScreenToFeature) return;
    const existing =
      features.find((f) => currentScreen.featureIds.includes(f.id)) ?? null;
    const built = buildFeatureFromScreen(currentScreen, existing);
    onConvertScreenToFeature(built, currentScreen.id);
    if (!currentScreen.featureIds.includes(built.id)) {
      updateScreen(currentScreen.id, {
        featureIds: [...currentScreen.featureIds, built.id],
      });
    }
    setConvertFeedback(
      existing
        ? `Feature "${built.title}" diperbarui.`
        : `Feature "${built.title}" dibuat.`,
    );
    window.setTimeout(() => setConvertFeedback(''), 2500);
  }

  function handleCreateFolder(parentPath?: string) {
    const raw = window.prompt(
      parentPath
        ? `Nama subfolder di dalam "${parentPath}":`
        : 'Nama folder modul baru (gunakan "/" untuk nested):',
      '',
    );
    const clean = normalizeFolderPath(raw);
    if (!clean) return;
    const full = parentPath ? `${normalizeFolderPath(parentPath)}/${clean}` : clean;
    setExtraFolders((prev) => (prev.includes(full) ? prev : [...prev, full]));
    setDraftModule(full);
    if (parentPath) {
      setCollapsedModules((prev) => {
        const next = { ...prev };
        delete next[normalizeFolderPath(parentPath)];
        return next;
      });
    }
  }

  function handleRenameFolder(oldPath: string) {
    const parts = oldPath.split('/');
    const currentName = parts[parts.length - 1] || oldPath;
    const raw = window.prompt(`Ubah nama folder "${oldPath}":`, currentName);
    const cleanLeaf = normalizeFolderPath(raw);
    if (!cleanLeaf || cleanLeaf === currentName) return;
    const nextPath =
      parts.length > 1
        ? `${parts.slice(0, -1).join('/')}/${cleanLeaf}`
        : cleanLeaf;
    onChangeScreens(renamePlanningFolder(screens, oldPath, nextPath));
    setExtraFolders((prev) =>
      prev.map((f) =>
        f === oldPath || f.startsWith(`${oldPath}/`)
          ? `${nextPath}${f.slice(oldPath.length)}`
          : f,
      ),
    );
    setCollapsedModules((prev) => remapCollapsedFolders(prev, oldPath, nextPath));
  }

  function handleDropOnFolder(targetPath: string) {
    if (!dragItem) return;
    const cleanTarget = normalizeFolderPath(targetPath) || 'Umum';
    if (dragItem.kind === 'screen') {
      const res = moveScreenWithDisconnect(screens, dragItem.id, cleanTarget);
      onChangeScreens(res.screens);
      if (res.disconnectedCount > 0) {
        showMoveNotice(
          `Dipindah ke "${cleanTarget}" · ${res.disconnectedCount} koneksi prototype diputus`,
        );
      } else {
        showMoveNotice(`Dipindah ke "${cleanTarget}"`);
      }
    } else if (dragItem.kind === 'folder') {
      const res = moveFolderWithDisconnect(screens, dragItem.path, cleanTarget);
      if (res.newPath !== dragItem.path) {
        onChangeScreens(res.screens);
        setExtraFolders((prev) =>
          prev.map((f) =>
            f === dragItem.path || f.startsWith(`${dragItem.path}/`)
              ? `${res.newPath}${f.slice(dragItem.path.length)}`
              : f,
          ),
        );
        setCollapsedModules((prev) =>
          remapCollapsedFolders(prev, dragItem.path, res.newPath),
        );
        showMoveNotice(
          res.disconnectedCount > 0
            ? `Folder dipindah ke "${res.newPath}" · ${res.disconnectedCount} koneksi prototype diputus`
            : `Folder dipindah ke "${res.newPath}"`,
        );
      }
    }
    setDragItem(null);
    setDropTarget(null);
  }

  function handleDropOnScreen(targetScreen: ScreenItem) {
    if (!dragItem || dragItem.kind !== 'screen') return;
    if (dragItem.id === targetScreen.id) return;
    const targetMod = normalizeFolderPath(targetScreen.module) || 'Umum';
    const res = moveScreenWithDisconnect(
      screens,
      dragItem.id,
      targetMod,
      targetScreen.id,
    );
    onChangeScreens(res.screens);
    showMoveNotice(
      res.disconnectedCount > 0
        ? `Dijadikan sub-screen "${targetScreen.title}" · ${res.disconnectedCount} koneksi prototype diputus`
        : `Dijadikan sub-screen "${targetScreen.title}"`,
    );
    setDragItem(null);
    setDropTarget(null);
  }

  function renderTreeNode(node: ScreenTreeNode, baseIndent = 8) {
    const s = node.screen;
    const active = currentScreen?.id === s.id;
    const pinCount = countScreenAnnotations(s);
    const isDropHere =
      dropTarget?.kind === 'screen' &&
      dropTarget.id === s.id &&
      dragItem?.kind === 'screen' &&
      dragItem.id !== s.id;
    return (
      <div key={s.id} className="flex flex-col gap-0.5">
        <button
          type="button"
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', `screen:${s.id}`);
            setDragItem({ kind: 'screen', id: s.id });
          }}
          onDragEnd={() => {
            setDragItem(null);
            setDropTarget(null);
          }}
          onDragOver={(e) => {
            if (!dragItem || dragItem.kind !== 'screen' || dragItem.id === s.id) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            setDropTarget({ kind: 'screen', id: s.id });
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleDropOnScreen(s);
          }}
          onClick={() => {
            setSelectedId(s.id);
            setActiveAssetId(null);
            setSelectedPinId(null);
          }}
          style={{ paddingLeft: baseIndent + Math.min(node.depth, 4) * 14 }}
          className={`w-full text-left pr-2 py-1.5 rounded-md border flex items-center gap-1.5 transition-colors cursor-pointer ${
            isDropHere
              ? 'bg-[#38BDF8]/15 border-[#38BDF8] text-on-surface'
              : active
                ? 'bg-surface-container-high border-primary/70 text-on-surface'
                : 'bg-surface-container-low/40 border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface'
          }`}
        >
          <span
            className={`px-1 py-0.5 rounded border font-code text-[9px] shrink-0 ${TYPE_BADGE[s.type]}`}
          >
            {SCREEN_TYPE_LABELS[s.type]}
          </span>
          <span className="flex-1 min-w-0 truncate font-title text-[12px]">
            {s.title}
          </span>
          {pinCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-code text-[10px] text-primary shrink-0">
              <MapPin className="w-2.5 h-2.5" aria-hidden="true" />
              {pinCount}
            </span>
          )}
        </button>
        {node.children.map((child) => renderTreeNode(child, baseIndent))}
      </div>
    );
  }

  function renderFolderNode(node: FolderTreeNode<ScreenItem>) {
    const isCollapsed = query.trim()
      ? false
      : Boolean(collapsedModules[node.path]);
    const isDropHere =
      dropTarget?.kind === 'folder' &&
      dropTarget.id === node.path &&
      !(
        dragItem?.kind === 'folder' &&
        (dragItem.path === node.path || node.path.startsWith(`${dragItem.path}/`))
      );
    const roots = buildScreenTree(node.directItems);
    const indent = node.depth * 14;
    return (
      <div key={node.path} className="flex flex-col gap-0.5">
        <div
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', `folder:${node.path}`);
            setDragItem({ kind: 'folder', path: node.path });
          }}
          onDragEnd={() => {
            setDragItem(null);
            setDropTarget(null);
          }}
          onDragOver={(e) => {
            if (!dragItem) return;
            if (
              dragItem.kind === 'folder' &&
              (dragItem.path === node.path ||
                node.path.startsWith(`${dragItem.path}/`))
            ) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            setDropTarget({ kind: 'folder', id: node.path });
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleDropOnFolder(node.path);
          }}
          style={{ paddingLeft: 4 + indent }}
          className={`group flex items-center gap-1 pr-1 py-1 rounded border transition-colors ${
            isDropHere
              ? 'bg-primary/15 border-primary'
              : 'border-transparent hover:bg-surface-container-low'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              setCollapsedModules((prev) => {
                const next = { ...prev };
                if (next[node.path]) delete next[node.path];
                else next[node.path] = true;
                return next;
              })
            }
            className="flex items-center gap-1 flex-1 min-w-0 text-left cursor-pointer"
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
            )}
            <Folder className="w-3.5 h-3.5 text-primary/80 shrink-0" aria-hidden="true" />
            <span className="font-label text-[11px] text-on-surface tracking-wide truncate flex-1">
              {node.name}
            </span>
          </button>
          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              title="Tambah subfolder"
              onClick={(e) => {
                e.stopPropagation();
                handleCreateFolder(node.path);
              }}
              className="p-0.5 rounded text-on-surface-variant hover:text-primary cursor-pointer"
            >
              <FolderPlus className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="Ubah nama folder"
              onClick={(e) => {
                e.stopPropagation();
                handleRenameFolder(node.path);
              }}
              className="p-0.5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              <Pencil className="w-2.5 h-2.5" aria-hidden="true" />
            </button>
          </div>
          <span className="font-code text-[10px] text-on-surface-variant shrink-0 pl-0.5">
            {node.totalCount}
          </span>
        </div>
        {!isCollapsed && (
          <div className="flex flex-col gap-0.5">
            {node.children.map((child) => renderFolderNode(child))}
            {roots.map((n) => renderTreeNode(n, 16 + indent))}
          </div>
        )}
      </div>
    );
  }

  // Flow Board dimensions & helpers
  const boardBounds = useMemo(() => {
    let maxX = 0;
    let maxY = 0;
    for (const s of filteredScreens) {
      if (s.position.x > maxX) maxX = s.position.x;
      if (s.position.y > maxY) maxY = s.position.y;
    }
    return {
      width: Math.max(960, maxX + 300),
      height: Math.max(600, maxY + 220),
    };
  }, [filteredScreens]);

  const activeFlowLink = useMemo(() => {
    if (!selectedEdge) return null;
    const src = screens.find((s) => s.id === selectedEdge.sourceId);
    const link = src?.flowLinks?.find((l) => l.id === selectedEdge.linkId);
    if (!src || !link) return null;
    const tgt = screens.find((s) => s.id === link.targetScreenId) ?? null;
    return { src, link, tgt };
  }, [selectedEdge, screens]);

  function addFlowLink(sourceId: string, targetId: string) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const src = screens.find((s) => s.id === sourceId);
    if (!src) return;
    const existing = src.flowLinks ?? [];
    if (existing.some((l) => l.targetScreenId === targetId)) return;
    const nextLink = { id: createFlowLinkId(), targetScreenId: targetId, label: '' };
    updateScreen(sourceId, { flowLinks: [...existing, nextLink] });
    setSelectedEdge({ sourceId, linkId: nextLink.id });
  }

  function updateFlowLinkLabel(sourceId: string, linkId: string, label: string) {
    const src = screens.find((s) => s.id === sourceId);
    if (!src) return;
    updateScreen(sourceId, {
      flowLinks: (src.flowLinks ?? []).map((l) =>
        l.id === linkId ? { ...l, label } : l,
      ),
    });
  }

  function removeFlowLink(sourceId: string, linkId: string) {
    const src = screens.find((s) => s.id === sourceId);
    if (!src) return;
    updateScreen(sourceId, {
      flowLinks: (src.flowLinks ?? []).filter((l) => l.id !== linkId),
    });
    if (selectedEdge?.sourceId === sourceId && selectedEdge.linkId === linkId) {
      setSelectedEdge(null);
    }
  }

  function clientToBoardCoords(clientX: number, clientY: number) {
    const rect = boardCanvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left) / boardZoom,
      y: (clientY - rect.top) / boardZoom,
    };
  }

  // Flow Board drag & wire handlers
  function onBoardPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (wireDrag && wireDrag.pointerId === e.pointerId) {
      const pt = clientToBoardCoords(e.clientX, e.clientY);
      setWireDrag((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const cardEl = el?.closest('[data-board-screen-id]') as HTMLElement | null;
      const tid = cardEl?.getAttribute('data-board-screen-id') ?? null;
      setHoverTargetId(tid && tid !== wireDrag.sourceId ? tid : null);
      return;
    }
    if (!dragCard || dragCard.pointerId !== e.pointerId) return;
    const dx = (e.clientX - dragCard.startX) / boardZoom;
    const dy = (e.clientY - dragCard.startY) / boardZoom;
    const nextX = Math.max(12, Math.round(dragCard.origX + dx));
    const nextY = Math.max(12, Math.round(dragCard.origY + dy));
    onChangeScreens(
      screens.map((s) =>
        s.id === dragCard.id ? { ...s, position: { x: nextX, y: nextY } } : s,
      ),
    );
  }

  function onBoardPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (wireDrag && wireDrag.pointerId === e.pointerId) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const cardEl = el?.closest('[data-board-screen-id]') as HTMLElement | null;
      const tid = cardEl?.getAttribute('data-board-screen-id') ?? null;
      if (tid && tid !== wireDrag.sourceId) {
        addFlowLink(wireDrag.sourceId, tid);
      }
      setWireDrag(null);
      setHoverTargetId(null);
      return;
    }
    if (!dragCard || dragCard.pointerId !== e.pointerId) return;
    setDragCard(null);
  }

  const assetImageSrc = getAssetImageUrl(currentAsset, 'before');
  const afterImageSrc = getAssetImageUrl(currentAsset, 'after');

  return (
    <div
      ref={splitContainerRef}
      onPaste={(e) => void handlePaste(e)}
      className="w-full flex flex-col md:flex-row flex-1 min-h-0 h-full"
    >
      {/* Left: Tree View / Flow Board */}
      <div
        style={{
          ['--pane-w' as string]: `${split.width}px`,
          ['--pane-h' as string]: `${split.height}px`,
        }}
        className={`shrink-0 rounded-lg bg-surface-container border border-outline p-3 flex flex-col gap-2.5 overflow-hidden ${
          subView === 'board'
            ? 'w-full md:w-[58%] h-[360px] md:h-full'
            : 'w-full md:w-[var(--pane-w)] md:max-w-[calc(100%-320px)] h-[var(--pane-h)] md:h-full'
        }`}
      >
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center rounded bg-surface-container-low border border-outline p-0.5">
            <button
              type="button"
              onClick={() => setSubView('tree')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-label cursor-pointer ${
                subView === 'tree'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tree</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('board')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-label cursor-pointer ${
                subView === 'board'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Flow Board</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-[11px] hover:bg-burnt-orange-glow cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Screen baru</span>
          </button>
        </div>

        {/* Create Screen form */}
        {showAddForm && (
          <form
            onSubmit={handleCreateScreen}
            className="shrink-0 rounded-md bg-surface-container-low border border-primary/40 p-2.5 flex flex-col gap-2"
          >
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Nama page / modal (mis. Daftar User)..."
              autoFocus
              className="w-full rounded bg-surface-container border border-outline px-2.5 py-1.5 text-body-sm text-on-surface"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label="Tipe screen"
                value={draftType}
                onChange={(e) => setDraftType(e.target.value as ScreenType)}
                className="rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
              >
                {SCREEN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {SCREEN_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={draftModule}
                onChange={(e) => setDraftModule(e.target.value)}
                placeholder="Modul (mis. Auth)"
                className="rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label="Screen induk"
                value={draftParentId}
                onChange={(e) => setDraftParentId(e.target.value)}
                className="rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
              >
                <option value="">Induk: Root</option>
                {screens.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={draftRouteOrTrigger}
                onChange={(e) => setDraftRouteOrTrigger(e.target.value)}
                placeholder={
                  draftType === 'page' ? 'Route (/users)' : 'Trigger (+ Tambah)'
                }
                className="rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
              />
            </div>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-2.5 py-1 rounded border border-outline text-[11px] text-on-surface-variant cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!draftTitle.trim()}
                className="px-2.5 py-1 rounded bg-primary text-on-primary text-[11px] font-label cursor-pointer disabled:opacity-50"
              >
                Simpan
              </button>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="shrink-0 flex flex-col gap-1.5">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari screen, route, modul..."
              className="w-full rounded bg-surface-container-low border border-outline pl-8 pr-2.5 py-1.5 text-body-sm text-on-surface"
            />
          </div>
          <div className="grid grid-cols-3 gap-1">
            <select
              aria-label="Filter modul planning"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="rounded bg-surface-container-low border border-outline px-1.5 py-1 text-[10.5px] text-on-surface"
            >
              {modules.map((m) => (
                <option key={m} value={m}>
                  {m === 'semua' ? 'Modul: All' : m}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter tipe planning"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as ScreenType | 'semua')
              }
              className="rounded bg-surface-container-low border border-outline px-1.5 py-1 text-[10.5px] text-on-surface"
            >
              <option value="semua">Tipe: All</option>
              {SCREEN_TYPES.map((t) => (
                <option key={t} value={t}>
                  {SCREEN_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter status planning"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ScreenStatus | 'semua')
              }
              className="rounded bg-surface-container-low border border-outline px-1.5 py-1 text-[10.5px] text-on-surface"
            >
              <option value="semua">Status: All</option>
              {SCREEN_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {SCREEN_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sub-view body */}
        {subView === 'tree' ? (
          <div className="flex flex-col flex-1 min-h-0 gap-1.5">
            <div className="shrink-0 flex items-center justify-between gap-1.5 text-[10.5px] text-on-surface-variant">
              <span className="truncate">Seret folder/screen untuk nested</span>
              <button
                type="button"
                onClick={() => handleCreateFolder()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-container-low border border-outline hover:border-primary hover:text-primary cursor-pointer shrink-0"
              >
                <FolderPlus className="w-3 h-3" aria-hidden="true" />
                <span>Folder</span>
              </button>
            </div>
            {moveNotice && (
              <div
                role="status"
                className="shrink-0 px-2 py-1 rounded bg-burnt-orange-tint/60 border border-primary/50 text-[10.5px] text-on-primary-container"
              >
                {moveNotice}
              </div>
            )}
            {dragItem && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTarget({ kind: 'root', id: 'root' });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragItem.kind === 'screen') {
                    const res = moveScreenWithDisconnect(screens, dragItem.id, 'Umum', null);
                    onChangeScreens(res.screens);
                    showMoveNotice(
                      res.disconnectedCount > 0
                        ? `Dilepas ke Root (Umum) · ${res.disconnectedCount} koneksi prototype diputus`
                        : 'Dilepas ke Root (Umum)',
                    );
                  } else {
                    const res = moveFolderWithDisconnect(screens, dragItem.path, '');
                    if (res.newPath !== dragItem.path) {
                      onChangeScreens(res.screens);
                      setExtraFolders((prev) =>
                        prev.map((f) =>
                          f === dragItem.path || f.startsWith(`${dragItem.path}/`)
                            ? `${res.newPath}${f.slice(dragItem.path.length)}`
                            : f,
                        ),
                      );
                      setCollapsedModules((prev) =>
                        remapCollapsedFolders(prev, dragItem.path, res.newPath),
                      );
                      showMoveNotice(
                        res.disconnectedCount > 0
                          ? `Folder dilepas ke Root · ${res.disconnectedCount} koneksi prototype diputus`
                          : 'Folder dilepas ke Root',
                      );
                    }
                  }
                  setDragItem(null);
                  setDropTarget(null);
                }}
                className={`shrink-0 px-2 py-1.5 rounded border border-dashed text-center text-[10.5px] transition-colors ${
                  dropTarget?.kind === 'root'
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-outline-variant text-on-surface-variant'
                }`}
              >
                Lepas di sini untuk pindah ke Root (memutus koneksi luar folder)
              </div>
            )}
            <div className="flow-scroll flex-1 min-h-0 overflow-y-auto flex flex-col gap-1 pr-1">
              {nestedFolderTree.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 p-4">
                  <Layers className="w-6 h-6 text-primary" aria-hidden="true" />
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Belum ada perencanaan screen untuk {projectName}. Klik{' '}
                    <strong>Screen baru</strong> untuk mulai merancang page atau
                    modal.
                  </p>
                </div>
              ) : (
                nestedFolderTree.map((node) => renderFolderNode(node))
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col flex-1 min-h-0 gap-1.5">
            {/* Flow Board toolbar */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-surface-container-low border border-outline text-[10.5px] text-on-surface-variant">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <div className="inline-flex items-center rounded bg-surface-container border border-outline p-0.5">
                  <button
                    type="button"
                    onClick={() => setPrototypeSourceMode('figma')}
                    className={`px-2 py-0.5 rounded text-[10px] font-label cursor-pointer transition-colors ${
                      prototypeSourceMode === 'figma'
                        ? 'bg-[#38BDF8] text-slate-950'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Prototype Figma
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrototypeSourceMode('implementation')}
                    className={`px-2 py-0.5 rounded text-[10px] font-label cursor-pointer transition-colors ${
                      prototypeSourceMode === 'implementation'
                        ? 'bg-success text-slate-950'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Prototype Implementasi
                  </button>
                </div>
                <button
                  type="button"
                  disabled={filteredScreens.length === 0}
                  onClick={() => setPrototypeOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-[10.5px] hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-45"
                >
                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Play</span>
                </button>
                <button
                  type="button"
                  disabled={screens.length === 0}
                  title="Susun otomatis posisi kartu Flow Board per modul"
                  onClick={() => {
                    onChangeScreens(autoLayoutFlowBoard(screens));
                    showMoveNotice('Posisi kartu Flow Board dirapikan otomatis per modul');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container border border-outline text-on-surface-variant hover:text-on-surface hover:border-primary text-[10.5px] font-label cursor-pointer disabled:opacity-45"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Rapikan</span>
                </button>
                <span className="font-code text-on-surface">
                  {boardEdges.length} koneksi
                </span>
              </div>
              <div className="inline-flex items-center rounded bg-surface-container border border-outline">
                <button
                  type="button"
                  title="Perkecil Flow Board"
                  onClick={() =>
                    setBoardZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))
                  }
                  className="p-1 hover:text-on-surface cursor-pointer"
                >
                  <Minus className="w-3 h-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="Reset zoom 100%"
                  onClick={() => setBoardZoom(1)}
                  className="px-1.5 font-code text-[10px] text-on-surface cursor-pointer"
                >
                  {Math.round(boardZoom * 100)}%
                </button>
                <button
                  type="button"
                  title="Perbesar Flow Board"
                  onClick={() =>
                    setBoardZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))
                  }
                  className="p-1 hover:text-on-surface cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              onPointerMove={onBoardPointerMove}
              onPointerUp={onBoardPointerUp}
              onPointerCancel={() => {
                setDragCard(null);
                setWireDrag(null);
                setHoverTargetId(null);
              }}
              onClick={(e) => {
                if (e.target === e.currentTarget || e.target === boardCanvasRef.current) {
                  setSelectedEdge(null);
                }
              }}
              className="flow-scroll relative flex-1 min-h-0 overflow-auto rounded-md bg-surface-container-low border border-outline"
            >
              <div
                style={{
                  width: Math.round(boardBounds.width * boardZoom),
                  height: Math.round(boardBounds.height * boardZoom),
                }}
                className="relative"
              >
                <div
                  ref={boardCanvasRef}
                  style={{
                    width: boardBounds.width,
                    height: boardBounds.height,
                    transform: `scale(${boardZoom})`,
                    transformOrigin: '0 0',
                  }}
                  className="relative"
                >
                  {/* SVG Edges */}
                  <svg
                    width={boardBounds.width}
                    height={boardBounds.height}
                    aria-label="Koneksi alur Flow Board"
                    className="pointer-events-none absolute inset-0"
                  >
                    <defs>
                      <marker
                        id="plan-arrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,0 L8,4 L0,8 Z" fill="#F97316" />
                      </marker>
                      <marker
                        id="plan-arrow-flow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,0 L8,4 L0,8 Z" fill="#38BDF8" />
                      </marker>
                      <marker
                        id="plan-arrow-parent"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,0 L8,4 L0,8 Z" fill="#64748B" />
                      </marker>
                    </defs>
                    {boardEdges.map((edge) => {
                      const src = filteredScreens.find((s) => s.id === edge.source);
                      const tgt = filteredScreens.find((s) => s.id === edge.target);
                      if (!src || !tgt) return null;
                      const x1 = src.position.x + 190;
                      const y1 = src.position.y + 62;
                      const x2 = tgt.position.x;
                      const y2 = tgt.position.y + 62;
                      const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
                      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                      const isFlow = edge.kind === 'flow';
                      const isSelected =
                        isFlow &&
                        selectedEdge?.sourceId === edge.source &&
                        selectedEdge.linkId === edge.linkId;
                      const stroke =
                        edge.kind === 'flow'
                          ? isSelected
                            ? '#7DD3FC'
                            : '#38BDF8'
                          : edge.kind === 'action'
                            ? '#F97316'
                            : '#64748B';
                      const marker =
                        edge.kind === 'flow'
                          ? 'url(#plan-arrow-flow)'
                          : edge.kind === 'action'
                            ? 'url(#plan-arrow)'
                            : 'url(#plan-arrow-parent)';
                      const midX = (x1 + x2) / 2;
                      const midY = (y1 + y2) / 2;
                      return (
                        <g key={edge.id}>
                          {isFlow && edge.linkId && (
                            <path
                              d={d}
                              fill="none"
                              stroke="transparent"
                              strokeWidth={14}
                              className="pointer-events-auto cursor-pointer"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setSelectedEdge({
                                  sourceId: edge.source,
                                  linkId: edge.linkId!,
                                });
                              }}
                            />
                          )}
                          <path
                            d={d}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={isSelected ? 3 : edge.kind === 'parent' ? 1.5 : 2}
                            strokeDasharray={edge.kind === 'parent' ? '4 4' : undefined}
                            markerEnd={marker}
                          />
                          {edge.label && (
                            <g
                              transform={`translate(${midX}, ${midY})`}
                              className={isFlow ? 'pointer-events-auto cursor-pointer' : undefined}
                              onClick={
                                isFlow && edge.linkId
                                  ? (ev) => {
                                      ev.stopPropagation();
                                      setSelectedEdge({
                                        sourceId: edge.source,
                                        linkId: edge.linkId!,
                                      });
                                    }
                                  : undefined
                              }
                            >
                              <rect
                                x={-Math.max(24, edge.label.length * 3.5 + 8)}
                                y={-9}
                                width={Math.max(48, edge.label.length * 7 + 16)}
                                height={18}
                                rx={9}
                                fill="#0f172a"
                                stroke={stroke}
                                strokeWidth={1}
                              />
                              <text
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill="#e2e8f0"
                                fontSize={9.5}
                                fontFamily="ui-sans-serif, system-ui, sans-serif"
                              >
                                {edge.label.length > 22
                                  ? `${edge.label.slice(0, 21)}…`
                                  : edge.label}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}

                    {/* Live wire preview when dragging connector */}
                    {wireDrag && (() => {
                      const src = filteredScreens.find((s) => s.id === wireDrag.sourceId);
                      if (!src) return null;
                      const x1 = src.position.x + 190;
                      const y1 = src.position.y + 62;
                      const x2 = wireDrag.curX;
                      const y2 = wireDrag.curY;
                      const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
                      return (
                        <path
                          d={`M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`}
                          fill="none"
                          stroke="#38BDF8"
                          strokeWidth={2.5}
                          strokeDasharray="6 4"
                          markerEnd="url(#plan-arrow-flow)"
                        />
                      );
                    })()}
                  </svg>

                  {filteredScreens.map((s) => {
                    const primary = getPrimaryAsset(s);
                    const thumb = primary
                      ? getAssetImageUrl(
                          primary,
                          prototypeSourceMode === 'figma' ? 'before' : 'after',
                        )
                      : null;
                    const active = currentScreen?.id === s.id;
                    const isDropTarget = hoverTargetId === s.id;
                    const pinCount = countScreenAnnotations(s);
                    return (
                      <div
                        key={s.id}
                        data-board-screen-id={s.id}
                        style={{ left: s.position.x, top: s.position.y, width: 190 }}
                        onPointerDown={(e) => {
                          if (!e.isPrimary || e.button !== 0) return;
                          const target = e.target as HTMLElement;
                          if (target.closest('[data-connector-handle], [data-card-action]')) {
                            return;
                          }
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setSelectedId(s.id);
                          setActiveAssetId(null);
                          setSelectedPinId(null);
                          setSelectedEdge(null);
                          setDragCard({
                            id: s.id,
                            pointerId: e.pointerId,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: s.position.x,
                            origY: s.position.y,
                          });
                        }}
                        className={`group absolute rounded-lg border bg-surface-container p-2 cursor-grab active:cursor-grabbing select-none shadow-md transition-colors ${
                          isDropTarget
                            ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/50 shadow-[0_0_20px_-4px_rgba(56,189,248,0.6)]'
                            : active
                              ? 'border-primary shadow-[0_0_16px_-4px_rgba(249,115,22,0.5)]'
                              : 'border-outline hover:border-outline-variant'
                        }`}
                      >
                        {/* Left target port (visible while wiring) */}
                        {wireDrag && wireDrag.sourceId !== s.id && (
                          <span
                            aria-hidden="true"
                            className={`absolute -left-2 top-[56px] w-3.5 h-3.5 rounded-full border-2 border-surface-container transition-transform ${
                              isDropTarget ? 'bg-[#38BDF8] scale-125' : 'bg-[#38BDF8]/60'
                            }`}
                          />
                        )}

                        {/* Right connector handle (Figma Prototype style) */}
                        <button
                          type="button"
                          data-connector-handle="true"
                          title="Tarik untuk menyambungkan ke screen lain"
                          aria-label={`Sambungkan ${s.title} ke screen lain`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (!e.isPrimary || e.button !== 0) return;
                            const pt = clientToBoardCoords(e.clientX, e.clientY);
                            setWireDrag({
                              sourceId: s.id,
                              pointerId: e.pointerId,
                              curX: pt.x,
                              curY: pt.y,
                            });
                          }}
                          className="absolute -right-2.5 top-[55px] w-4 h-4 rounded-full bg-[#38BDF8] border-2 border-surface-container text-slate-950 flex items-center justify-center shadow hover:scale-125 transition-transform cursor-crosshair z-10"
                        >
                          <Plus className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />
                        </button>

                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span
                            className={`px-1 py-0.5 rounded border font-code text-[9px] ${TYPE_BADGE[s.type]}`}
                          >
                            {SCREEN_TYPE_LABELS[s.type]}
                          </span>
                          <div className="flex items-center gap-1">
                            {s.figmaFrameUrl && (
                              <a
                                data-card-action="true"
                                href={s.figmaFrameUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={
                                  s.figmaNodeId
                                    ? `Buka di Figma (${s.figmaNodeId})`
                                    : 'Buka di Figma'
                                }
                                onClick={(ev) => ev.stopPropagation()}
                                className="inline-flex items-center justify-center w-4 h-4 rounded bg-surface-container-highest border border-outline-variant text-[#7DD3FC] hover:border-[#38BDF8]"
                              >
                                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                              </a>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded-full border font-label text-[9px] ${STATUS_BADGE[s.status]}`}
                            >
                              {SCREEN_STATUS_LABELS[s.status]}
                            </span>
                          </div>
                        </div>
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={s.title}
                            loading="lazy"
                            className="w-full h-20 object-cover rounded bg-surface-container-low border border-outline mb-1.5 pointer-events-none"
                          />
                        ) : (
                          <div className="w-full h-16 rounded bg-surface-container-low border border-dashed border-outline flex items-center justify-center mb-1.5">
                            <ImageIcon className="w-4 h-4 text-on-surface-variant/50" />
                          </div>
                        )}
                        <p className="font-title text-[12px] text-on-surface truncate">
                          {s.title}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-on-surface-variant mt-0.5 gap-1">
                          <span className="font-code truncate">
                            {s.figmaNodeId || s.route || s.triggerLabel || s.module}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {typeof primary?.similarityScore === 'number' && (
                              <span
                                title={`Tingkat kemiripan Figma vs Implementasi: ${primary.similarityScore.toFixed(1)}%`}
                                className={`px-1 rounded font-code text-[9px] font-semibold ${getSimilarityMeta(primary.similarityScore).textClass}`}
                              >
                                {Math.round(primary.similarityScore)}%
                              </span>
                            )}
                            <span className="inline-flex items-center gap-0.5 text-primary">
                              <MapPin className="w-2.5 h-2.5" />
                              {pinCount}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected flow edge editor bar */}
            {activeFlowLink && (
              <div className="shrink-0 flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-md bg-surface-container-high border border-[#38BDF8]/50 text-[11px]">
                <span className="font-label text-[#7DD3FC] shrink-0">
                  {activeFlowLink.src.title} → {activeFlowLink.tgt?.title ?? 'Screen'}
                </span>
                <input
                  type="text"
                  value={activeFlowLink.link.label ?? ''}
                  onChange={(e) =>
                    updateFlowLinkLabel(
                      activeFlowLink.src.id,
                      activeFlowLink.link.id,
                      e.target.value,
                    )
                  }
                  placeholder="Label aksi (mis. Klik Lanjut)..."
                  className="flex-1 min-w-[140px] rounded bg-surface-container border border-outline px-2 py-0.5 text-[11px] text-on-surface"
                />
                <button
                  type="button"
                  onClick={() =>
                    removeFlowLink(activeFlowLink.src.id, activeFlowLink.link.id)
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-error/20 border border-error/40 text-error hover:bg-error/30 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  <span>Hapus</span>
                </button>
                <button
                  type="button"
                  aria-label="Tutup editor koneksi"
                  onClick={() => setSelectedEdge(null)}
                  className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {subView === 'tree' && (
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
          label="Ubah ukuran panel planning dan detail screen"
        />
      )}

      {/* Right: Screen Detail, Mockup & Pin Annotations */}
      <section
        aria-label="Detail perencanaan screen"
        className={`flex-1 min-w-0 rounded-lg bg-surface-container border border-outline p-3 sm:p-4 flex flex-col gap-3 overflow-hidden ${
          subView === 'board' ? 'md:ml-3' : ''
        }`}
      >
        {!currentScreen ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
            <Sparkles className="w-7 h-7 text-primary" aria-hidden="true" />
            <p className="font-title text-title-md text-on-surface">
              Planning Mode — Per Page &amp; Modal
            </p>
            <p className="font-body text-body-sm text-on-surface-variant max-w-md">
              Rancang tampilan per halaman, modal, drawer, dan state lengkap
              dengan screenshot/mockup, pin anotasi bernomor, kontrak API, dan
              acceptance criteria langsung di dalam tab Fitur.
            </p>
          </div>
        ) : (
          <div className="flow-scroll flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-1">
            {/* Header & actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-outline">
              <div className="flex-1 min-w-[200px]">
                <input
                  type="text"
                  aria-label="Judul screen"
                  value={currentScreen.title}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, {
                      title: e.target.value,
                      slug: slugify(e.target.value),
                    })
                  }
                  className="w-full bg-transparent font-headline text-headline-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
                />
                <div className="flex flex-wrap items-center gap-1.5 mt-1 px-1">
                  <select
                    aria-label="Tipe screen aktif"
                    value={currentScreen.type}
                    onChange={(e) =>
                      updateScreen(currentScreen.id, {
                        type: e.target.value as ScreenType,
                      })
                    }
                    className={`rounded border px-1.5 py-0.5 font-code text-[10px] ${TYPE_BADGE[currentScreen.type]}`}
                  >
                    {SCREEN_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {SCREEN_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Status screen aktif"
                    value={currentScreen.status}
                    onChange={(e) =>
                      updateScreen(currentScreen.id, {
                        status: e.target.value as ScreenStatus,
                      })
                    }
                    className={`rounded-full border px-2 py-0.5 font-label text-[10px] ${STATUS_BADGE[currentScreen.status]}`}
                  >
                    {SCREEN_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {SCREEN_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Prioritas screen aktif"
                    value={currentScreen.priority}
                    onChange={(e) =>
                      updateScreen(currentScreen.id, {
                        priority: e.target.value as FeaturePriority,
                      })
                    }
                    className="rounded border border-outline bg-surface-container-low px-1.5 py-0.5 font-label text-[10px] text-on-surface-variant"
                  >
                    <option value="rendah">Prioritas: Rendah</option>
                    <option value="sedang">Prioritas: Sedang</option>
                    <option value="tinggi">Prioritas: Tinggi</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopySpec}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-[11px] hover:border-primary cursor-pointer"
                >
                  {copiedSpec ? (
                    <Check className="w-3.5 h-3.5 text-success" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedSpec ? 'Tersalin!' : 'Salin Spec MD'}</span>
                </button>
                {onConvertScreenToFeature && (
                  <button
                    type="button"
                    onClick={handleConvertToFeature}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary font-label text-[11px] hover:bg-burnt-orange-glow cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {currentScreen.featureIds.length > 0
                        ? 'Update Feature'
                        : 'Jadikan Feature'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Hapus screen ${currentScreen.title}`}
                  onClick={() => handleDeleteScreen(currentScreen.id)}
                  className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {convertFeedback && (
              <p
                role="status"
                className="px-3 py-1.5 rounded bg-success-container text-on-success-container border border-success/40 text-body-sm"
              >
                {convertFeedback}
              </p>
            )}

            {/* Metadata row */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-on-surface-variant">
                Modul
                <input
                  type="text"
                  value={currentScreen.module}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, { module: e.target.value })
                  }
                  className="rounded bg-surface-container-low border border-outline px-2 py-1 text-body-sm text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-on-surface-variant">
                Induk (Parent)
                <select
                  value={currentScreen.parentScreenId ?? ''}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, {
                      parentScreenId: e.target.value || null,
                    })
                  }
                  className="rounded bg-surface-container-low border border-outline px-2 py-1 text-body-sm text-on-surface"
                >
                  <option value="">Root (Tidak ada)</option>
                  {screens
                    .filter((s) => s.id !== currentScreen.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({SCREEN_TYPE_LABELS[s.type]})
                      </option>
                    ))}
                </select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-on-surface-variant">
                {currentScreen.type === 'page' ? 'Route' : 'Trigger Action'}
                <input
                  type="text"
                  value={
                    currentScreen.type === 'page'
                      ? currentScreen.route ?? ''
                      : currentScreen.triggerLabel ?? ''
                  }
                  onChange={(e) =>
                    updateScreen(
                      currentScreen.id,
                      currentScreen.type === 'page'
                        ? { route: e.target.value }
                        : { triggerLabel: e.target.value },
                    )
                  }
                  placeholder={
                    currentScreen.type === 'page' ? '/users' : 'Klik + Tambah'
                  }
                  className="rounded bg-surface-container-low border border-outline px-2 py-1 font-code text-body-sm text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-on-surface-variant">
                Wiki Terkait
                <div className="flex gap-1">
                  <select
                    value={currentScreen.wikiSlug ?? ''}
                    onChange={(e) =>
                      updateScreen(currentScreen.id, {
                        wikiSlug: e.target.value || null,
                      })
                    }
                    className="flex-1 min-w-0 rounded bg-surface-container-low border border-outline px-2 py-1 text-body-sm text-on-surface"
                  >
                    <option value="">—</option>
                    {wikis.map((w) => (
                      <option key={w.slug} value={w.slug}>
                        {w.title}
                      </option>
                    ))}
                  </select>
                  {currentScreen.wikiSlug && onOpenWikiSlug && (
                    <button
                      type="button"
                      title="Buka halaman wiki"
                      onClick={() => onOpenWikiSlug(currentScreen.wikiSlug!)}
                      className="px-2 rounded border border-outline text-primary hover:border-primary cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </label>
            </div>

            {/* Figma 1:1 Frame Target */}
            <div className="rounded-lg bg-surface-container-low border border-outline p-2.5 flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-label text-[11px] text-on-surface">
                  <span>Figma Frame Target</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full font-code text-[9.5px] border ${
                      currentScreen.fidelityGoal === 'reference'
                        ? 'bg-surface-container-high border-outline text-on-surface-variant'
                        : 'bg-primary/15 border-primary/40 text-primary'
                    }`}
                  >
                    {currentScreen.fidelityGoal === 'reference' ? 'Referensi' : '1:1 Goal'}
                  </span>
                </span>
                <select
                  aria-label="Target fidelity implementasi"
                  value={currentScreen.fidelityGoal ?? '1:1'}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, {
                      fidelityGoal: e.target.value as '1:1' | 'reference',
                    })
                  }
                  className="rounded bg-surface-container border border-outline px-1.5 py-0.5 text-[10.5px] text-on-surface"
                >
                  <option value="1:1">Target: 1:1 Pixel-Accurate</option>
                  <option value="reference">Target: Referensi Visual</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                <div className="sm:col-span-7 flex gap-1">
                  <input
                    type="url"
                    aria-label="URL Figma Frame"
                    value={currentScreen.figmaFrameUrl ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const parsed = parseFigmaFrameUrl(val);
                      updateScreen(currentScreen.id, {
                        figmaFrameUrl: val || null,
                        figmaNodeId: parsed?.nodeId ?? currentScreen.figmaNodeId ?? null,
                      });
                    }}
                    placeholder="https://www.figma.com/design/...?node-id=12-34"
                    className="flex-1 min-w-0 rounded bg-surface-container border border-outline px-2 py-1 font-code text-[11px] text-on-surface"
                  />
                  {currentScreen.figmaFrameUrl && isSafeAssetUrl(currentScreen.figmaFrameUrl) && (
                    <a
                      href={currentScreen.figmaFrameUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Buka frame di Figma"
                      className="px-2 rounded border border-outline text-primary hover:border-primary inline-flex items-center justify-center shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
                <input
                  type="text"
                  aria-label="Figma Node ID"
                  value={currentScreen.figmaNodeId ?? ''}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, {
                      figmaNodeId: e.target.value || null,
                    })
                  }
                  placeholder="node-id (12:34)"
                  className="sm:col-span-3 rounded bg-surface-container border border-outline px-2 py-1 font-code text-[11px] text-on-surface"
                />
                <input
                  type="text"
                  aria-label="Ukuran frame Figma"
                  value={currentScreen.figmaFrameSize ?? ''}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, {
                      figmaFrameSize: e.target.value || null,
                    })
                  }
                  placeholder="1440x900"
                  className="sm:col-span-2 rounded bg-surface-container border border-outline px-2 py-1 font-code text-[11px] text-on-surface"
                />
              </div>
            </div>

            {/* Mockup Assets Toolbar */}
            <div className="rounded-lg bg-surface-container-low border border-outline p-2.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-label text-[11px] text-on-surface">
                    Mockup &amp; State ({currentScreen.assets.length})
                  </span>
                  <select
                    aria-label="State mockup baru"
                    value={assetStateDraft}
                    onChange={(e) =>
                      setAssetStateDraft(e.target.value as ScreenAssetState)
                    }
                    className="rounded bg-surface-container border border-outline px-1.5 py-0.5 text-[10.5px] text-on-surface"
                  >
                    {ASSET_STATES.map((st) => (
                      <option key={st} value={st}>
                        state: {st}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Viewport mockup baru"
                    value={assetViewportDraft}
                    onChange={(e) =>
                      setAssetViewportDraft(e.target.value as ScreenViewport)
                    }
                    className="rounded bg-surface-container border border-outline px-1.5 py-0.5 text-[10.5px] text-on-surface"
                  >
                    {VIEWPORTS.map((vp) => (
                      <option key={vp} value={vp}>
                        {vp}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleFileSelect(e.target.files, 'before');
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={afterFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleFileSelect(e.target.files, 'after');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setActivePasteSlot('before');
                      fileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline text-[11px] text-on-surface hover:border-primary cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-primary" />
                    <span>+ Before (Figma)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePasteSlot('after');
                      afterFileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline text-[11px] text-on-surface hover:border-success cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-success" />
                    <span>+ After (Hasil)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setShowAssetUrlForm((v) => (v === 'before' ? null : 'before'))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline text-[11px] text-on-surface hover:border-primary cursor-pointer"
                  >
                    <Link2 className="w-3 h-3 text-primary" />
                    <span>URL</span>
                  </button>
                  <span
                    title={`Ctrl+V menempel gambar ke slot ${activePasteSlot === 'after' ? 'After (Hasil Kodingan)' : 'Before (Figma)'}`}
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-outline text-[10px] text-on-surface-variant"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    Ctrl+V → {activePasteSlot === 'after' ? 'After' : 'Before'}
                  </span>
                </div>
              </div>

              {showAssetUrlForm && (
                <form
                  onSubmit={handleAddAssetUrl}
                  className="flex flex-wrap gap-1.5"
                >
                  <select
                    aria-label="Slot gambar URL"
                    value={showAssetUrlForm}
                    onChange={(e) =>
                      setShowAssetUrlForm(e.target.value as 'before' | 'after')
                    }
                    className="rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
                  >
                    <option value="before">Before (Figma)</option>
                    <option value="after">After (Hasil)</option>
                  </select>
                  <input
                    type="text"
                    value={assetLabelDraft}
                    onChange={(e) => setAssetLabelDraft(e.target.value)}
                    placeholder="Label (opsional)"
                    className="w-32 rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
                  />
                  <input
                    type="url"
                    value={assetUrlDraft}
                    onChange={(e) => setAssetUrlDraft(e.target.value)}
                    placeholder="https://... (gambar atau link Figma)"
                    required
                    className="flex-1 min-w-[180px] rounded bg-surface-container border border-outline px-2 py-1 text-[11px] text-on-surface"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded bg-primary text-on-primary text-[11px] font-label cursor-pointer"
                  >
                    Tambah
                  </button>
                </form>
              )}

              {assetError && (
                <p className="text-[11px] text-error">{assetError}</p>
              )}

              {/* Asset switcher tabs */}
              {currentScreen.assets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentScreen.assets.map((asset) => {
                    const active = currentAsset?.id === asset.id;
                    return (
                      <div
                        key={asset.id}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                          active
                            ? 'bg-primary/15 border-primary text-primary'
                            : 'bg-surface-container border-outline text-on-surface-variant'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAssetId(asset.id);
                            setSelectedPinId(null);
                          }}
                          className="cursor-pointer truncate max-w-[160px]"
                        >
                          {asset.label} · {asset.state}
                        </button>
                        <button
                          type="button"
                          title="Jadikan thumbnail utama"
                          onClick={() =>
                            updateScreen(currentScreen.id, {
                              assets: currentScreen.assets.map((a) => ({
                                ...a,
                                isPrimary: a.id === asset.id,
                              })),
                            })
                          }
                          className={`cursor-pointer ${
                            asset.isPrimary
                              ? 'text-primary'
                              : 'text-on-surface-variant/50 hover:text-primary'
                          }`}
                        >
                          <Star className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Hapus mockup"
                          onClick={() => {
                            const nextAssets = currentScreen.assets.filter(
                              (a) => a.id !== asset.id,
                            );
                            if (
                              nextAssets.length > 0 &&
                              !nextAssets.some((a) => a.isPrimary)
                            ) {
                              nextAssets[0] = {
                                ...nextAssets[0],
                                isPrimary: true,
                              };
                            }
                            updateScreen(currentScreen.id, {
                              assets: nextAssets,
                            });
                            if (activeAssetId === asset.id) {
                              setActiveAssetId(null);
                              setSelectedPinId(null);
                            }
                          }}
                          className="text-on-surface-variant/50 hover:text-error cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                  <div className="flex-1" />
                  <button
                    type="button"
                    aria-pressed={pinMode}
                    onClick={() => setPinMode((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-label cursor-pointer ${
                      pinMode
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface-container border-outline text-on-surface-variant hover:text-primary'
                    }`}
                  >
                    <MapPin className="w-3 h-3" />
                    <span>{pinMode ? 'Mode Pin Aktif' : 'Tambah Pin'}</span>
                  </button>
                </div>
              )}

              {/* PostDove TestRail-style Before (Figma) / After (Hasil Kodingan) Comparison */}
              {currentAsset && (
                <div className="flex flex-col gap-2">
                  {/* View mode switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="group"
                      aria-label="Mode perbandingan Before dan After"
                      className="inline-flex items-center rounded bg-surface-container border border-outline p-0.5"
                    >
                      {([
                        ['split', 'Before / After'],
                        ['slider', 'Slider'],
                        ['before', 'Figma'],
                        ['after', 'Hasil'],
                      ] as const).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={compareMode === mode}
                          onClick={() => setCompareMode(mode)}
                          className={`px-2 py-0.5 rounded font-label text-[10.5px] cursor-pointer ${
                            compareMode === mode
                              ? 'bg-primary text-on-primary'
                              : 'text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {assetImageSrc && afterImageSrc && (
                      <div className="flex items-center gap-1.5">
                        {typeof currentAsset.similarityScore === 'number' && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container border border-outline font-code text-[10px] font-semibold ${
                              getSimilarityMeta(currentAsset.similarityScore).textClass
                            }`}
                          >
                            Kemiripan {currentAsset.similarityScore.toFixed(1)}%
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setCompareModalOpen(true)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/50 font-label text-[10px] hover:bg-primary/25 cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" aria-hidden="true" />
                          <span>Bandingkan 1:1</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {compareMode === 'slider' && assetImageSrc && afterImageSrc ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="relative rounded-md overflow-hidden border border-outline bg-surface select-none">
                        <img
                          src={assetImageSrc}
                          alt={`Before (Figma): ${currentAsset.label}`}
                          className="w-full max-h-[420px] object-contain block mx-auto"
                        />
                        <div
                          className="absolute inset-0 overflow-hidden pointer-events-none"
                          style={{ clipPath: `inset(0 0 0 ${sliderPercent}%)` }}
                        >
                          <img
                            src={afterImageSrc}
                            alt={`After (Hasil Kodingan): ${currentAsset.label}`}
                            className="w-full h-full object-contain block mx-auto"
                          />
                        </div>
                        <div
                          aria-hidden="true"
                          style={{ left: `${sliderPercent}%` }}
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-primary shadow-[0_0_8px_rgba(249,115,22,0.85)]"
                        />
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-surface/85 border border-primary/60 font-code text-[9.5px] text-primary">
                          BEFORE · Figma
                        </span>
                        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-surface/85 border border-success/60 font-code text-[9.5px] text-on-success-container">
                          AFTER · Hasil
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Geser pembanding Before dan After"
                        min={0}
                        max={100}
                        value={sliderPercent}
                        onChange={(e) => setSliderPercent(Number(e.target.value))}
                        className="w-full accent-primary cursor-pointer"
                      />
                    </div>
                  ) : (
                    <div
                      className={`relative grid gap-2 ${
                        compareMode === 'split'
                          ? 'grid-cols-1 lg:grid-cols-2'
                          : 'grid-cols-1'
                      }`}
                    >
                      {/* Button right between Before and After to open comparison popup */}
                      {compareMode === 'split' && (assetImageSrc || afterImageSrc) && (
                        <button
                          type="button"
                          onClick={() => setCompareModalOpen(true)}
                          title="Buka popup perbandingan Before vs After (zoom, download, link Drive & kemiripan)"
                          aria-label="Buka popup Before vs After Comparison"
                          className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface-container-highest border border-primary/70 text-primary shadow-[0_6px_18px_rgba(0,0,0,0.55)] hover:bg-primary hover:text-on-primary transition-colors cursor-pointer absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20"
                        >
                          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {/* BEFORE (Desain Figma) */}
                      {(compareMode === 'split' || compareMode === 'before' || compareMode === 'slider') && (
                        <div
                          onClick={() => setActivePasteSlot('before')}
                          className={`rounded-md border p-2 flex flex-col gap-1.5 bg-surface-container ${
                            activePasteSlot === 'before'
                              ? 'border-primary/70'
                              : 'border-outline'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 font-code text-[10px] font-semibold text-primary uppercase">
                              Before · Desain Figma
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActivePasteSlot('before');
                                  fileInputRef.current?.click();
                                }}
                                className="px-1.5 py-0.5 rounded bg-surface-container-high border border-outline text-[10px] text-on-surface-variant hover:text-primary cursor-pointer"
                              >
                                {assetImageSrc ? 'Ganti' : 'Upload'}
                              </button>
                              {assetImageSrc && (
                                <button
                                  type="button"
                                  title="Hapus gambar Before"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateAsset(currentScreen.id, currentAsset.id, (a) => ({
                                      ...a,
                                      dataUrl: null,
                                      externalUrl: a.sourceType === 'figma' ? a.externalUrl : null,
                                    }));
                                  }}
                                  className="p-0.5 text-on-surface-variant/60 hover:text-error cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          {assetImageSrc ? (
                            <div
                              onClick={handleImageClick}
                              className={`relative rounded overflow-hidden border border-outline bg-surface select-none ${
                                pinMode ? 'cursor-crosshair' : 'cursor-default'
                              }`}
                            >
                              <img
                                src={assetImageSrc}
                                alt={`Before Figma: ${currentAsset.label}`}
                                className="w-full max-h-[340px] object-contain block mx-auto"
                              />
                              {currentAsset.annotations.map((pin) => {
                                const selected = selectedPinId === pin.id;
                                return (
                                  <button
                                    key={pin.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedPinId(pin.id);
                                    }}
                                    style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                                    title={`#${pin.number} ${pin.label}`}
                                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center font-code text-[11px] font-bold border-2 shadow-lg cursor-pointer transition-transform ${
                                      selected
                                        ? 'bg-primary text-on-primary border-white scale-115 z-20'
                                        : 'bg-surface-container-highest text-on-surface border-primary z-10 hover:scale-110'
                                    }`}
                                  >
                                    {pin.number}
                                  </button>
                                );
                              })}
                            </div>
                          ) : currentAsset.externalUrl ? (
                            <a
                              href={currentAsset.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-2 px-3 py-4 rounded bg-surface border border-dashed border-primary/50 text-primary text-body-sm hover:border-primary"
                            >
                              <ExternalLink className="w-4 h-4 shrink-0" />
                              <span className="truncate">{currentAsset.externalUrl}</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="h-36 rounded border border-dashed border-outline bg-surface flex flex-col items-center justify-center gap-1 text-on-surface-variant hover:border-primary hover:text-primary cursor-pointer"
                            >
                              <ImageIcon className="w-5 h-5" />
                              <span className="text-[11px]">Upload / Ctrl+V gambar Figma</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* AFTER (Hasil Kodingan) */}
                      {(compareMode === 'split' || compareMode === 'after') && (
                        <div
                          onClick={() => setActivePasteSlot('after')}
                          className={`rounded-md border p-2 flex flex-col gap-1.5 bg-surface-container ${
                            activePasteSlot === 'after'
                              ? 'border-success/70'
                              : 'border-outline'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 font-code text-[10px] font-semibold text-on-success-container uppercase">
                              After · Hasil Kodingan
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActivePasteSlot('after');
                                  afterFileInputRef.current?.click();
                                }}
                                className="px-1.5 py-0.5 rounded bg-surface-container-high border border-outline text-[10px] text-on-surface-variant hover:text-success cursor-pointer"
                              >
                                {afterImageSrc ? 'Ganti' : 'Upload'}
                              </button>
                              {afterImageSrc && (
                                <button
                                  type="button"
                                  title="Hapus gambar After"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateAsset(currentScreen.id, currentAsset.id, (a) => ({
                                      ...a,
                                      afterDataUrl: null,
                                      afterExternalUrl: null,
                                      afterSourceType: null,
                                    }));
                                  }}
                                  className="p-0.5 text-on-surface-variant/60 hover:text-error cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          {afterImageSrc ? (
                            <div className="relative rounded overflow-hidden border border-outline bg-surface">
                              <img
                                src={afterImageSrc}
                                alt={`After Hasil Kodingan: ${currentAsset.label}`}
                                className="w-full max-h-[340px] object-contain block mx-auto"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setActivePasteSlot('after');
                                afterFileInputRef.current?.click();
                              }}
                              className="h-36 rounded border border-dashed border-outline bg-surface flex flex-col items-center justify-center gap-1 text-on-surface-variant hover:border-success hover:text-on-success-container cursor-pointer"
                            >
                              <Upload className="w-5 h-5" />
                              <span className="text-[11px]">Upload / Ctrl+V screenshot hasil</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Active pin editor */}
                  {currentPin && (
                    <div className="rounded-md bg-surface-container border border-primary/50 p-2.5 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="font-label text-[11px] text-primary">
                          Pin #{currentPin.number} ({currentPin.x}%,{' '}
                          {currentPin.y}%)
                        </span>
                        <button
                          type="button"
                          onClick={() => deletePin(currentPin.id)}
                          className="text-[11px] text-error hover:underline cursor-pointer"
                        >
                          Hapus pin
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={currentPin.label}
                          onChange={(e) => updatePin({ label: e.target.value })}
                          placeholder="Label elemen"
                          className="rounded bg-surface-container-low border border-outline px-2 py-1 text-[11.5px] text-on-surface"
                        />
                        <select
                          value={currentPin.elementType}
                          onChange={(e) =>
                            updatePin({
                              elementType: e.target
                                .value as ScreenAnnotationElementType,
                            })
                          }
                          className="rounded bg-surface-container-low border border-outline px-2 py-1 text-[11.5px] text-on-surface"
                        >
                          {ELEMENT_TYPES.map((et) => (
                            <option key={et} value={et}>
                              {et}
                            </option>
                          ))}
                        </select>
                        <select
                          value={currentPin.targetScreenId ?? ''}
                          onChange={(e) =>
                            updatePin({
                              targetScreenId: e.target.value || null,
                            })
                          }
                          className="rounded bg-surface-container-low border border-outline px-2 py-1 text-[11.5px] text-on-surface"
                        >
                          <option value="">Navigasi ke: (Tidak ada)</option>
                          {screens
                            .filter((s) => s.id !== currentScreen.id)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                → {s.title}
                              </option>
                            ))}
                        </select>
                      </div>
                      <textarea
                        rows={2}
                        value={currentPin.behavior}
                        onChange={(e) =>
                          updatePin({ behavior: e.target.value })
                        }
                        placeholder="Perilaku / interaksi elemen..."
                        className="rounded bg-surface-container-low border border-outline px-2 py-1 text-[11.5px] text-on-surface resize-y"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={currentPin.validation ?? ''}
                          onChange={(e) =>
                            updatePin({ validation: e.target.value || null })
                          }
                          placeholder="Aturan validasi (opsional)"
                          className="rounded bg-surface-container-low border border-outline px-2 py-1 text-[11.5px] text-on-surface"
                        />
                        <input
                          type="text"
                          value={currentPin.apiRef ?? ''}
                          onChange={(e) =>
                            updatePin({ apiRef: e.target.value || null })
                          }
                          placeholder="API / event (mis. POST /api/users)"
                          className="rounded bg-surface-container-low border border-outline px-2 py-1 font-code text-[11.5px] text-on-surface"
                        />
                      </div>
                    </div>
                  )}

                  {/* Annotation summary list */}
                  {currentAsset.annotations.length > 0 && (
                    <div className="flex flex-col gap-1">
                      {currentAsset.annotations.map((pin) => {
                        const target = pin.targetScreenId
                          ? screens.find((s) => s.id === pin.targetScreenId)
                          : null;
                        return (
                          <button
                            key={pin.id}
                            type="button"
                            onClick={() => setSelectedPinId(pin.id)}
                            className={`w-full text-left px-2.5 py-1.5 rounded border text-[11.5px] flex items-center gap-2 cursor-pointer ${
                              selectedPinId === pin.id
                                ? 'bg-primary/10 border-primary/60 text-on-surface'
                                : 'bg-surface-container border-outline text-on-surface-variant hover:text-on-surface'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-primary/20 text-primary font-code text-[10px] font-bold flex items-center justify-center shrink-0">
                              {pin.number}
                            </span>
                            <span className="font-title truncate">
                              {pin.label}
                            </span>
                            <span className="font-code text-[10px] text-on-surface-variant shrink-0">
                              {pin.elementType}
                            </span>
                            {target && (
                              <span className="ml-auto text-[10px] text-primary truncate">
                                → {target.title}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Description & Data Contract */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-[11px] font-label text-on-surface-variant">
                Deskripsi &amp; User Flow (Markdown / [[Wikilink]])
                <textarea
                  rows={4}
                  value={currentScreen.summary}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, { summary: e.target.value })
                  }
                  placeholder="Jelaskan tujuan layar, alur user, dan edge cases..."
                  className="rounded-md bg-surface-container-low border border-outline p-2 font-body text-body-sm text-on-surface resize-y"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-label text-on-surface-variant">
                Data / API Contract (opsional)
                <textarea
                  rows={4}
                  value={currentScreen.dataContract ?? ''}
                  onChange={(e) =>
                    updateScreen(currentScreen.id, {
                      dataContract: e.target.value,
                    })
                  }
                  placeholder="GET /api/users?search=&page=1"
                  className="rounded-md bg-surface-container-low border border-outline p-2 font-code text-[12px] text-on-surface resize-y"
                />
              </label>
            </div>

            {/* Acceptance Criteria Checklist */}
            <div className="rounded-lg bg-surface-container-low border border-outline p-2.5 flex flex-col gap-2">
              <span className="font-label text-[11px] text-on-surface">
                Acceptance Criteria (
                {currentScreen.acceptanceCriteria.filter((c) => c.done).length}/
                {currentScreen.acceptanceCriteria.length})
              </span>
              <div className="flex flex-col gap-1">
                {currentScreen.acceptanceCriteria.map((ac) => (
                  <div
                    key={ac.id}
                    className="flex items-center gap-2 text-body-sm"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        updateScreen(currentScreen.id, {
                          acceptanceCriteria:
                            currentScreen.acceptanceCriteria.map((item) =>
                              item.id === ac.id
                                ? { ...item, done: !item.done }
                                : item,
                            ),
                        })
                      }
                      className="cursor-pointer shrink-0"
                    >
                      {ac.done ? (
                        <CheckSquare className="w-4 h-4 text-success" />
                      ) : (
                        <Square className="w-4 h-4 text-on-surface-variant" />
                      )}
                    </button>
                    <span
                      className={`flex-1 min-w-0 ${
                        ac.done
                          ? 'line-through text-on-surface-variant/70'
                          : 'text-on-surface'
                      }`}
                    >
                      {ac.text}
                    </span>
                    <button
                      type="button"
                      aria-label={`Hapus kriteria ${ac.text}`}
                      onClick={() =>
                        updateScreen(currentScreen.id, {
                          acceptanceCriteria:
                            currentScreen.acceptanceCriteria.filter(
                              (item) => item.id !== ac.id,
                            ),
                        })
                      }
                      className="text-on-surface-variant/60 hover:text-error cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newAcText.trim();
                  if (!clean) return;
                  updateScreen(currentScreen.id, {
                    acceptanceCriteria: [
                      ...currentScreen.acceptanceCriteria,
                      {
                        id: `ac_${Date.now().toString(36)}`,
                        text: clean,
                        done: false,
                      },
                    ],
                  });
                  setNewAcText('');
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={newAcText}
                  onChange={(e) => setNewAcText(e.target.value)}
                  placeholder="+ Tambah acceptance criteria..."
                  className="flex-1 min-w-0 rounded bg-surface-container border border-outline px-2.5 py-1 text-body-sm text-on-surface"
                />
                <button
                  type="submit"
                  disabled={!newAcText.trim()}
                  className="px-2.5 py-1 rounded bg-primary text-on-primary text-[11px] font-label cursor-pointer disabled:opacity-50"
                >
                  Tambah
                </button>
              </form>
            </div>
          </div>
        )}
      </section>
      {compareModalOpen && currentScreen && currentAsset && (
        <BeforeAfterComparisonModal
          screen={currentScreen}
          asset={currentAsset}
          onUpdateAsset={(patch) =>
            updateAsset(currentScreen.id, currentAsset.id, (a) => ({
              ...a,
              ...patch,
            }))
          }
          onClose={() => setCompareModalOpen(false)}
        />
      )}
      {prototypeOpen && screens.length > 0 && (
        <PrototypePlayerModal
          screens={screens}
          initialScreenId={currentScreen?.id ?? screens[0].id}
          sourceMode={prototypeSourceMode}
          onChangeSourceMode={setPrototypeSourceMode}
          onUpdateScreenHotspots={(screenId, nextHotspots) =>
            updateScreen(screenId, { hotspots: nextHotspots })
          }
          onClose={() => setPrototypeOpen(false)}
        />
      )}
    </div>
  );
}

import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  MousePointerClick,
  Plus,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ScreenHotspot, ScreenItem } from '../types/flowmingo';
import {
  clampPercent,
  createHotspotId,
  getAssetImageUrl,
  getPrimaryAsset,
} from '../utils/planning';

export type PrototypeSourceMode = 'figma' | 'implementation';

interface PrototypePlayerModalProps {
  screens: ScreenItem[];
  initialScreenId: string;
  sourceMode: PrototypeSourceMode;
  onChangeSourceMode: (mode: PrototypeSourceMode) => void;
  onUpdateScreenHotspots: (screenId: string, nextHotspots: ScreenHotspot[]) => void;
  onClose: () => void;
}

export function PrototypePlayerModal({
  screens,
  initialScreenId,
  sourceMode,
  onChangeSourceMode,
  onUpdateScreenHotspots,
  onClose,
}: PrototypePlayerModalProps) {
  const [history, setHistory] = useState<string[]>([initialScreenId]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [showHotspots, setShowHotspots] = useState(true);
  const [flashHotspots, setFlashHotspots] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);

  // Draw new hotspot box in editMode
  const [drawBox, setDrawBox] = useState<{
    pointerId: number;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  // Drag/resize existing hotspot box in editMode
  const [hotspotDrag, setHotspotDrag] = useState<{
    id: string;
    mode: 'move' | 'resize';
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Hand-pan viewport state when zoomed & not in edit mode
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const imageWrapRef = useRef<HTMLDivElement | null>(null);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null>(null);

  const currentScreenId = history[historyIdx] ?? screens[0]?.id ?? '';
  const currentScreen = useMemo(
    () => screens.find((s) => s.id === currentScreenId) ?? screens[0] ?? null,
    [screens, currentScreenId],
  );
  const primaryAsset = currentScreen ? getPrimaryAsset(currentScreen) : null;
  const imgSrc = primaryAsset
    ? getAssetImageUrl(primaryAsset, sourceMode === 'figma' ? 'before' : 'after')
    : null;

  const customHotspots = useMemo(
    () => currentScreen?.hotspots ?? [],
    [currentScreen],
  );

  // Also include annotation pins that have targetScreenId so existing specs work immediately
  const annotationHotspots = useMemo(() => {
    if (!primaryAsset) return [];
    return primaryAsset.annotations
      .filter((a) => Boolean(a.targetScreenId))
      .map((a) => ({
        id: `ann:${a.id}`,
        x: Math.max(0, a.x - 4),
        y: Math.max(0, a.y - 3),
        width: 8,
        height: 6,
        targetScreenId: a.targetScreenId!,
        label: a.label,
        isAnnotation: true as const,
      }));
  }, [primaryAsset]);

  const selectedHotspot = useMemo(
    () => customHotspots.find((h) => h.id === selectedHotspotId) ?? null,
    [customHotspots, selectedHotspotId],
  );

  const outgoingFlowTargets = useMemo(() => {
    if (!currentScreen) return [];
    return (currentScreen.flowLinks ?? [])
      .map((link) => ({
        id: link.id,
        label: link.label,
        target: screens.find((s) => s.id === link.targetScreenId) ?? null,
      }))
      .filter((x) => x.target !== null);
  }, [currentScreen, screens]);

  function navigateTo(targetId: string) {
    if (!screens.some((s) => s.id === targetId)) return;
    if (targetId === currentScreen?.id) return;
    const nextHistory = history.slice(0, historyIdx + 1);
    nextHistory.push(targetId);
    setHistory(nextHistory);
    setHistoryIdx(nextHistory.length - 1);
    setSelectedHotspotId(null);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
      viewportRef.current.scrollLeft = 0;
    }
  }

  function goBack() {
    if (historyIdx > 0) {
      setHistoryIdx(historyIdx - 1);
      setSelectedHotspotId(null);
    }
  }

  function goForward() {
    if (historyIdx < history.length - 1) {
      setHistoryIdx(historyIdx + 1);
      setSelectedHotspotId(null);
    }
  }

  function restart() {
    setHistory([initialScreenId]);
    setHistoryIdx(0);
    setSelectedHotspotId(null);
  }

  function triggerFlash() {
    setFlashHotspots(true);
    window.setTimeout(() => setFlashHotspots(false), 650);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' || e.key === 'Backspace') goBack();
      else if (e.key === 'ArrowRight') goForward();
      else if (e.key.toLowerCase() === 'r') restart();
      else if (e.key.toLowerCase() === 'h') setShowHotspots((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyIdx, history.length]);

  function clientToImagePercent(clientX: number, clientY: number) {
    const rect = imageWrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clampPercent(((clientX - rect.left) / Math.max(1, rect.width)) * 100),
      y: clampPercent(((clientY - rect.top) / Math.max(1, rect.height)) * 100),
    };
  }

  // Hand pan handlers on viewport
  function onViewportPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (editMode || zoom <= 100 || !e.isPrimary || e.button !== 0 || !viewportRef.current) {
      return;
    }
    const target = e.target as HTMLElement;
    if (target.closest('[data-hotspot-btn]')) return;
    panRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop: viewportRef.current.scrollTop,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setPanning(true);
  }

  function onViewportPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const p = panRef.current;
    if (!p || p.pointerId !== e.pointerId || !viewportRef.current) return;
    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) p.moved = true;
    viewportRef.current.scrollLeft = p.scrollLeft - dx;
    viewportRef.current.scrollTop = p.scrollTop - dy;
  }

  function onViewportPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const p = panRef.current;
    if (!p || p.pointerId !== e.pointerId) return;
    panRef.current = null;
    setPanning(false);
    if (!p.moved && !editMode) {
      triggerFlash();
    }
  }

  // Free hotspot rectangle drawing handlers
  function onImagePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!editMode || !currentScreen || !e.isPrimary || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-hotspot-edit-box]')) return;
    const pt = clientToImagePercent(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawBox({
      pointerId: e.pointerId,
      startX: pt.x,
      startY: pt.y,
      curX: pt.x,
      curY: pt.y,
    });
  }

  function onImagePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (hotspotDrag && hotspotDrag.pointerId === e.pointerId && currentScreen) {
      const pt = clientToImagePercent(e.clientX, e.clientY);
      const dx = pt.x - hotspotDrag.startX;
      const dy = pt.y - hotspotDrag.startY;
      if (hotspotDrag.mode === 'move') {
        const nextX = clampPercent(Math.min(100 - hotspotDrag.origW, Math.max(0, hotspotDrag.origX + dx)));
        const nextY = clampPercent(Math.min(100 - hotspotDrag.origH, Math.max(0, hotspotDrag.origY + dy)));
        updateHotspot(hotspotDrag.id, { x: nextX, y: nextY });
      } else {
        const nextW = Math.max(3, Math.min(100 - hotspotDrag.origX, Math.round((hotspotDrag.origW + dx) * 10) / 10));
        const nextH = Math.max(3, Math.min(100 - hotspotDrag.origY, Math.round((hotspotDrag.origH + dy) * 10) / 10));
        updateHotspot(hotspotDrag.id, { width: nextW, height: nextH });
      }
      return;
    }
    if (!drawBox || drawBox.pointerId !== e.pointerId) return;
    const pt = clientToImagePercent(e.clientX, e.clientY);
    setDrawBox((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
  }

  function onImagePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (hotspotDrag && hotspotDrag.pointerId === e.pointerId) {
      setHotspotDrag(null);
      return;
    }
    if (!drawBox || drawBox.pointerId !== e.pointerId || !currentScreen) return;
    const x1 = Math.min(drawBox.startX, drawBox.curX);
    const y1 = Math.min(drawBox.startY, drawBox.curY);
    const w = Math.abs(drawBox.curX - drawBox.startX);
    const h = Math.abs(drawBox.curY - drawBox.startY);
    setDrawBox(null);

    // Allow either dragging a rectangle OR a single click to drop a default hotspot box
    const isClick = w < 2 && h < 2;
    const finalW = isClick ? 12 : Math.max(3, Math.round(w * 10) / 10);
    const finalH = isClick ? 7 : Math.max(3, Math.round(h * 10) / 10);
    const finalX = clampPercent(isClick ? Math.min(88, Math.max(0, x1 - finalW / 2)) : x1);
    const finalY = clampPercent(isClick ? Math.min(93, Math.max(0, y1 - finalH / 2)) : y1);

    const defaultTarget =
      outgoingFlowTargets[0]?.target?.id ??
      screens.find((s) => s.id !== currentScreen.id)?.id ??
      '';
    if (!defaultTarget) return;

    const newHotspot: ScreenHotspot = {
      id: createHotspotId(),
      x: finalX,
      y: finalY,
      width: finalW,
      height: finalH,
      targetScreenId: defaultTarget,
      label: '',
    };
    onUpdateScreenHotspots(currentScreen.id, [...customHotspots, newHotspot]);
    setSelectedHotspotId(newHotspot.id);
  }

  function updateHotspot(id: string, patch: Partial<ScreenHotspot>) {
    if (!currentScreen) return;
    onUpdateScreenHotspots(
      currentScreen.id,
      customHotspots.map((h) => (h.id === id ? { ...h, ...patch } : h)),
    );
  }

  function deleteHotspot(id: string) {
    if (!currentScreen) return;
    onUpdateScreenHotspots(
      currentScreen.id,
      customHotspots.filter((h) => h.id !== id),
    );
    if (selectedHotspotId === id) setSelectedHotspotId(null);
  }

  const drawRectStyle = drawBox
    ? {
        left: `${Math.min(drawBox.startX, drawBox.curX)}%`,
        top: `${Math.min(drawBox.startY, drawBox.curY)}%`,
        width: `${Math.max(1, Math.abs(drawBox.curX - drawBox.startX))}%`,
        height: `${Math.max(1, Math.abs(drawBox.curY - drawBox.startY))}%`,
      }
    : null;

  const canPan = !editMode && zoom > 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Prototype Player"
      className="fixed inset-0 z-[130] flex flex-col bg-[#0B0F1A] text-on-surface"
    >
      {/* Top Player Bar */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-outline bg-surface-container-low">
        <div className="flex items-center gap-2 min-w-0">
          <div className="inline-flex items-center rounded bg-surface-container border border-outline">
            <button
              type="button"
              disabled={historyIdx <= 0}
              onClick={goBack}
              title="Kembali (←)"
              className="p-1.5 hover:text-on-surface disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={historyIdx >= history.length - 1}
              onClick={goForward}
              title="Maju (→)"
              className="p-1.5 border-x border-outline hover:text-on-surface disabled:opacity-35 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={restart}
              title="Ulang dari awal (R)"
              className="p-1.5 hover:text-on-surface cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-title text-[13px] text-on-surface truncate">
                {currentScreen?.title ?? 'Prototype'}
              </span>
              <span className="font-code text-[10px] text-on-surface-variant shrink-0">
                {historyIdx + 1}/{history.length}
              </span>
            </div>
            <p className="font-code text-[10px] text-on-surface-variant truncate">
              {currentScreen?.figmaNodeId || currentScreen?.route || currentScreen?.module}
            </p>
          </div>
        </div>

        {/* Center: Prototype Source Switcher */}
        <div className="inline-flex items-center rounded-md bg-surface-container border border-outline p-0.5">
          <button
            type="button"
            onClick={() => onChangeSourceMode('figma')}
            className={`px-2.5 py-1 rounded text-[11px] font-label cursor-pointer transition-colors ${
              sourceMode === 'figma'
                ? 'bg-[#38BDF8] text-slate-950'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Prototype Figma
          </button>
          <button
            type="button"
            onClick={() => onChangeSourceMode('implementation')}
            className={`px-2.5 py-1 rounded text-[11px] font-label cursor-pointer transition-colors ${
              sourceMode === 'implementation'
                ? 'bg-success text-slate-950'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Prototype Implementasi
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            title="Klik atau tarik pada gambar untuk menambah area klik (hotspot) bebas seperti Figma"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-label cursor-pointer ${
              editMode
                ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#7DD3FC]'
                : 'bg-surface-container border-outline text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {editMode ? <Plus className="w-3.5 h-3.5" /> : <MousePointerClick className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{editMode ? 'Selesai Hotspot' : 'Atur Hotspot'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHotspots((v) => !v)}
            title="Tampilkan / sembunyikan area klik (H)"
            className="inline-flex items-center justify-center w-8 h-8 rounded bg-surface-container border border-outline text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            {showHotspots ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <div className="inline-flex items-center rounded bg-surface-container border border-outline">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(50, z - 25))}
              className="p-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(100)}
              title="Reset zoom 100%"
              className="px-1.5 font-code text-[10.5px] text-on-surface cursor-pointer min-w-[42px]"
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(300, z + 25))}
              className="p-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          {currentScreen?.figmaFrameUrl && (
            <a
              href={currentScreen.figmaFrameUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Buka frame asli di Figma"
              className="inline-flex items-center justify-center w-8 h-8 rounded bg-surface-container border border-outline text-[#7DD3FC] hover:border-[#38BDF8]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            aria-label="Tutup Prototype Player"
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded bg-surface-container border border-outline text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Canvas Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onPointerCancel={() => {
          panRef.current = null;
          setPanning(false);
        }}
        className={`flow-scroll flex-1 min-h-0 overflow-auto p-4 sm:p-6 flex items-start justify-center ${
          canPan ? (panning ? 'cursor-grabbing select-none' : 'cursor-grab select-none') : ''
        }`}
      >
        {imgSrc ? (
          <div
            ref={imageWrapRef}
            style={{ width: `${zoom}%`, maxWidth: zoom === 100 ? '1180px' : 'none' }}
            onPointerDown={onImagePointerDown}
            onPointerMove={onImagePointerMove}
            onPointerUp={onImagePointerUp}
            onClick={(e) => {
              if (!editMode && e.target === e.currentTarget) triggerFlash();
            }}
            className={`relative shrink-0 rounded-lg border border-outline-variant shadow-2xl overflow-hidden bg-white ${
              editMode ? 'cursor-crosshair select-none' : ''
            }`}
          >
            <img
              src={imgSrc}
              alt={currentScreen?.title ?? 'Prototype Screen'}
              draggable={false}
              className="w-full h-auto block select-none pointer-events-none"
            />

            {/* Annotation-derived hotspots */}
            {!editMode &&
              annotationHotspots.map((ah) => {
                const visible = showHotspots || flashHotspots;
                return (
                  <button
                    key={ah.id}
                    type="button"
                    data-hotspot-btn="true"
                    title={ah.label ? `Klik: ${ah.label}` : 'Navigasi screen'}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      navigateTo(ah.targetScreenId);
                    }}
                    style={{
                      left: `${ah.x}%`,
                      top: `${ah.y}%`,
                      width: `${ah.width}%`,
                      height: `${ah.height}%`,
                    }}
                    className={`absolute rounded cursor-pointer transition-all ${
                      visible
                        ? 'bg-[#38BDF8]/20 border-2 border-[#38BDF8] hover:bg-[#38BDF8]/35'
                        : 'bg-transparent border-transparent hover:bg-[#38BDF8]/15'
                    }`}
                  />
                );
              })}

            {/* Custom free-placed hotspots */}
            {customHotspots.map((hs) => {
              const target = screens.find((s) => s.id === hs.targetScreenId);
              const isSelected = editMode && selectedHotspotId === hs.id;
              const visible = editMode || showHotspots || flashHotspots;
              return (
                <button
                  key={hs.id}
                  type="button"
                  data-hotspot-btn="true"
                  data-hotspot-edit-box="true"
                  title={
                    editMode
                      ? `${hs.label || target?.title || 'Hotspot'} (seret untuk pindah, tarik pojok kanan bawah untuk ubah ukuran)`
                      : hs.label
                        ? `${hs.label} → ${target?.title ?? ''}`
                        : `→ ${target?.title ?? 'Screen'}`
                  }
                  onPointerDown={(ev) => {
                    if (!editMode || !ev.isPrimary || ev.button !== 0) return;
                    ev.stopPropagation();
                    const pt = clientToImagePercent(ev.clientX, ev.clientY);
                    setSelectedHotspotId(hs.id);
                    imageWrapRef.current?.setPointerCapture(ev.pointerId);
                    setHotspotDrag({
                      id: hs.id,
                      mode: 'move',
                      pointerId: ev.pointerId,
                      startX: pt.x,
                      startY: pt.y,
                      origX: hs.x,
                      origY: hs.y,
                      origW: hs.width,
                      origH: hs.height,
                    });
                  }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (editMode) {
                      setSelectedHotspotId(hs.id);
                    } else {
                      navigateTo(hs.targetScreenId);
                    }
                  }}
                  style={{
                    left: `${hs.x}%`,
                    top: `${hs.y}%`,
                    width: `${hs.width}%`,
                    height: `${hs.height}%`,
                  }}
                  className={`absolute rounded transition-colors flex items-end justify-start p-0.5 ${
                    editMode ? 'cursor-move' : 'cursor-pointer'
                  } ${
                    isSelected
                      ? 'bg-[#38BDF8]/35 border-2 border-[#7DD3FC] ring-2 ring-[#38BDF8]/50'
                      : visible
                        ? 'bg-[#38BDF8]/20 border-2 border-[#38BDF8] hover:bg-[#38BDF8]/35'
                        : 'bg-transparent border-transparent hover:bg-[#38BDF8]/10'
                  }`}
                >
                  {(editMode || visible) && hs.label && (
                    <span className="px-1 py-0.2 rounded bg-slate-950/85 text-[#7DD3FC] font-label text-[9px] truncate max-w-full pointer-events-none">
                      {hs.label}
                    </span>
                  )}
                  {editMode && (
                    <span
                      aria-hidden="true"
                      onPointerDown={(ev) => {
                        if (!ev.isPrimary || ev.button !== 0) return;
                        ev.stopPropagation();
                        const pt = clientToImagePercent(ev.clientX, ev.clientY);
                        setSelectedHotspotId(hs.id);
                        imageWrapRef.current?.setPointerCapture(ev.pointerId);
                        setHotspotDrag({
                          id: hs.id,
                          mode: 'resize',
                          pointerId: ev.pointerId,
                          startX: pt.x,
                          startY: pt.y,
                          origX: hs.x,
                          origY: hs.y,
                          origW: hs.width,
                          origH: hs.height,
                        });
                      }}
                      className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-sm bg-[#7DD3FC] border border-slate-950 cursor-nwse-resize"
                    />
                  )}
                </button>
              );
            })}

            {/* Live drawing preview box */}
            {drawRectStyle && (
              <div
                style={drawRectStyle}
                className="pointer-events-none absolute rounded border-2 border-dashed border-[#38BDF8] bg-[#38BDF8]/25"
              />
            )}
          </div>
        ) : (
          <div className="my-auto flex flex-col items-center justify-center gap-2 text-on-surface-variant text-center max-w-md">
            <ImageIcon className="w-8 h-8" />
            <p className="font-title text-title-sm text-on-surface">
              Belum ada gambar{' '}
              {sourceMode === 'figma' ? 'Before (Figma)' : 'After (Hasil Kodingan)'} untuk screen ini
            </p>
            <p className="text-body-sm">
              Unggah gambar pada tab Detail screen atau ganti mode sumber di atas.
            </p>
          </div>
        )}
      </div>

      {/* Selected Hotspot Editor (in Edit Mode) */}
      {editMode && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-[#38BDF8]/40 bg-surface-container-high text-[11.5px]">
          {selectedHotspot ? (
            <>
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <span className="font-label text-[#7DD3FC] shrink-0">Hotspot →</span>
                <select
                  value={selectedHotspot.targetScreenId}
                  onChange={(e) =>
                    updateHotspot(selectedHotspot.id, { targetScreenId: e.target.value })
                  }
                  className="rounded bg-surface-container border border-outline px-2 py-1 text-[11.5px] text-on-surface max-w-[260px]"
                >
                  {screens
                    .filter((s) => s.id !== currentScreen?.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={selectedHotspot.label ?? ''}
                  onChange={(e) =>
                    updateHotspot(selectedHotspot.id, { label: e.target.value })
                  }
                  placeholder="Label aksi (mis. Tombol Simpan)..."
                  className="rounded bg-surface-container border border-outline px-2 py-1 text-[11.5px] text-on-surface min-w-[160px] flex-1 max-w-[280px]"
                />
              </div>
              <button
                type="button"
                onClick={() => deleteHotspot(selectedHotspot.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-error/20 border border-error/40 text-error hover:bg-error/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Hotspot</span>
              </button>
            </>
          ) : (
            <span className="text-on-surface-variant">
              Klik atau tarik di atas gambar untuk membuat titik klik (hotspot) bebas seperti Figma Prototype.
            </span>
          )}
        </div>
      )}

      {/* Bottom Flow Board quick-nav bar */}
      {!editMode && outgoingFlowTargets.length > 0 && (
        <footer className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-2 border-t border-outline bg-surface-container-low text-[11px]">
          <span className="text-on-surface-variant shrink-0">Alur Flow Board:</span>
          {outgoingFlowTargets.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.target!.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#38BDF8]/15 border border-[#38BDF8]/40 text-[#7DD3FC] hover:bg-[#38BDF8]/25 cursor-pointer"
            >
              <span>→ {item.label ? `${item.label} (${item.target!.title})` : item.target!.title}</span>
            </button>
          ))}
        </footer>
      )}
    </div>
  );
}

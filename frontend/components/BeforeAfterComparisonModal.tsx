import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ScreenAsset, ScreenItem } from '../types/flowmingo';
import { copyToClipboard, isDesktopRuntime } from '../utils/desktop';
import { uploadComparisonImageToDrive } from '../utils/driveAuth';
import { slugify } from '../utils/graph';
import {
  computeImageSimilarityPercent,
  computePixelDiffCanvasDataUrl,
  getAssetImageUrl,
  getSimilarityMeta,
  renderBeforeAfterCompositePng,
} from '../utils/planning';

interface BeforeAfterComparisonModalProps {
  screen: ScreenItem;
  asset: ScreenAsset;
  onUpdateAsset: (patch: Partial<ScreenAsset>) => void;
  onClose: () => void;
}

const MIN_ZOOM = 50;
const MAX_ZOOM = 300;
const ZOOM_STEP = 25;

export function ZoomPanContainer({
  zoom,
  className = '',
  children,
}: {
  zoom: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const panState = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const canPan = zoom > 100;

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canPan || !e.isPrimary || e.button !== 0 || !ref.current) return;
    panState.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: ref.current.scrollLeft,
      scrollTop: ref.current.scrollTop,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const p = panState.current;
    if (!p || p.pointerId !== e.pointerId || !ref.current) return;
    ref.current.scrollLeft = p.scrollLeft - (e.clientX - p.startX);
    ref.current.scrollTop = p.scrollTop - (e.clientY - p.startY);
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (panState.current?.pointerId !== e.pointerId) return;
    panState.current = null;
    setDragging(false);
  }

  return (
    <div
      ref={ref}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        panState.current = null;
        setDragging(false);
      }}
      className={`${className} ${
        canPan ? (dragging ? 'cursor-grabbing select-none' : 'cursor-grab select-none') : ''
      }`}
    >
      {children}
    </div>
  );
}

export function BeforeAfterComparisonModal({
  screen,
  asset,
  onUpdateAsset,
  onClose,
}: BeforeAfterComparisonModalProps) {
  const [beforeZoom, setBeforeZoom] = useState(100);
  const [afterZoom, setAfterZoom] = useState(100);
  const [downloading, setDownloading] = useState(false);
  const [uploadingDrive, setUploadingDrive] = useState(false);
  const [copiedDrive, setCopiedDrive] = useState(false);
  const [calcBusy, setCalcBusy] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [diffUrl, setDiffUrl] = useState<string | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const beforeSrc = getAssetImageUrl(asset, 'before');
  const afterSrc = getAssetImageUrl(asset, 'after');

  const beforeLabel = asset.label || 'BEFORE_FIGMA.PNG';
  const afterLabel = asset.afterLabel || 'AFTER_RESULT.PNG';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function calculateSimilarity(silent = false) {
    if (!beforeSrc || !afterSrc) return;
    setCalcBusy(true);
    if (!silent) setErrorMessage('');
    try {
      const score = await computeImageSimilarityPercent(beforeSrc, afterSrc);
      onUpdateAsset({
        similarityScore: score,
        similarityUpdatedAt: new Date().toISOString(),
      });
      if (!silent) {
        setStatusMessage(`Tingkat kemiripan diperbarui: ${score.toFixed(1)}%`);
        window.setTimeout(() => setStatusMessage(''), 2200);
      }
    } catch (err) {
      if (!silent) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Tidak dapat menghitung kemiripan (pastikan gambar mendukung CORS).',
        );
      }
    } finally {
      setCalcBusy(false);
    }
  }

  useEffect(() => {
    if (
      beforeSrc &&
      afterSrc &&
      typeof asset.similarityScore !== 'number'
    ) {
      void calculateSimilarity(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id, beforeSrc, afterSrc]);

  async function toggleDiffMode() {
    if (showDiff) {
      setShowDiff(false);
      return;
    }
    if (!beforeSrc || !afterSrc) return;
    setDiffBusy(true);
    setErrorMessage('');
    try {
      const url = await computePixelDiffCanvasDataUrl(beforeSrc, afterSrc);
      setDiffUrl(url);
      setShowDiff(true);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat tampilan Pixel Diff.',
      );
    } finally {
      setDiffBusy(false);
    }
  }

  async function handleDownload() {
    setDownloading(true);
    setErrorMessage('');
    try {
      const pngDataUrl = await renderBeforeAfterCompositePng({
        title: screen.title,
        beforeSrc,
        afterSrc,
        beforeLabel,
        afterLabel,
        beforeCaption:
          asset.beforeCaption ||
          (screen.figmaNodeId
            ? `Figma node ${screen.figmaNodeId} — ${screen.title}`
            : screen.figmaFrameUrl || ''),
        afterCaption:
          asset.afterCaption ||
          `${screen.route || 'Hasil kodingan'} — ${screen.title}`,
        similarityScore: asset.similarityScore ?? null,
      });
      const link = document.createElement('a');
      link.href = pngDataUrl;
      link.download = `${slugify(screen.title)}-before-after.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setStatusMessage('Gambar Before vs After berhasil diunduh.');
      window.setTimeout(() => setStatusMessage(''), 2200);
    } catch (err) {
      // Fallback: download single available image
      const fallback = beforeSrc || afterSrc;
      if (fallback) {
        const a = document.createElement('a');
        a.href = fallback;
        a.download = `${slugify(screen.title)}.png`;
        a.target = '_blank';
        a.rel = 'noreferrer';
        a.click();
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Gagal mengunduh gambar.',
        );
      }
    } finally {
      setDownloading(false);
    }
  }

  async function handleCopyDriveLink() {
    setErrorMessage('');
    if (asset.driveCompareUrl) {
      await copyToClipboard(asset.driveCompareUrl);
      setCopiedDrive(true);
      setStatusMessage('Link Google Drive disalin!');
      window.setTimeout(() => {
        setCopiedDrive(false);
        setStatusMessage('');
      }, 2200);
      return;
    }

    if (!isDesktopRuntime()) {
      const fallback = asset.externalUrl || asset.afterExternalUrl;
      if (fallback) {
        await copyToClipboard(fallback);
        setCopiedDrive(true);
        setStatusMessage('Link gambar disalin (upload Drive tersedia di desktop).');
        window.setTimeout(() => {
          setCopiedDrive(false);
          setStatusMessage('');
        }, 2200);
      } else {
        setErrorMessage('Upload otomatis ke Google Drive tersedia di aplikasi desktop Flowmingo.');
      }
      return;
    }

    setUploadingDrive(true);
    try {
      const pngDataUrl = await renderBeforeAfterCompositePng({
        title: screen.title,
        beforeSrc,
        afterSrc,
        beforeLabel,
        afterLabel,
        beforeCaption:
          asset.beforeCaption ||
          (screen.figmaNodeId
            ? `Figma node ${screen.figmaNodeId} — ${screen.title}`
            : screen.figmaFrameUrl || ''),
        afterCaption:
          asset.afterCaption ||
          `${screen.route || 'Hasil kodingan'} — ${screen.title}`,
        similarityScore: asset.similarityScore ?? null,
      });
      const res = await uploadComparisonImageToDrive({
        fileName: `${slugify(screen.title)}-before-after.png`,
        imageBase64: pngDataUrl,
        existingFileId: asset.driveCompareFileId,
      });
      onUpdateAsset({
        driveCompareUrl: res.link,
        driveCompareFileId: res.fileId,
      });
      await copyToClipboard(res.link);
      setCopiedDrive(true);
      setStatusMessage('Diunggah ke Google Drive & link disalin!');
      window.setTimeout(() => {
        setCopiedDrive(false);
        setStatusMessage('');
      }, 2600);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah ke Google Drive. Pastikan akun Google Drive terhubung.',
      );
    } finally {
      setUploadingDrive(false);
    }
  }

  const score =
    typeof asset.similarityScore === 'number' ? asset.similarityScore : null;
  const scoreMeta = score !== null ? getSimilarityMeta(score) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Before vs After Comparison"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1280px] max-h-[92vh] rounded-xl bg-surface-container border border-outline-variant shadow-[0_24px_64px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-outline bg-surface-container-low">
          <div className="min-w-0">
            <h2 className="font-headline text-title-md sm:text-headline-md text-on-surface truncate">
              Before vs After Comparison
            </h2>
            <p className="font-body text-[11.5px] text-on-surface-variant truncate">
              {screen.title} · {asset.state} ({asset.viewport})
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={diffBusy || !beforeSrc || !afterSrc}
              onClick={() => void toggleDiffMode()}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md border font-label text-label-sm cursor-pointer disabled:opacity-50 ${
                showDiff
                  ? 'bg-[#F43F5E]/20 border-[#F43F5E]/70 text-[#FDA4AF]'
                  : 'bg-surface-container-high border-outline-variant text-on-surface hover:border-primary'
              }`}
            >
              {diffBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>{showDiff ? 'Tutup Diff' : 'Pixel Diff'}</span>
            </button>
            <button
              type="button"
              disabled={downloading || (!beforeSrc && !afterSrc)}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download</span>
            </button>
            <button
              type="button"
              disabled={uploadingDrive || (!beforeSrc && !afterSrc && !asset.driveCompareUrl)}
              onClick={() => void handleCopyDriveLink()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary/15 border border-primary/60 text-primary font-label text-label-sm hover:bg-primary/25 cursor-pointer disabled:opacity-50"
            >
              {uploadingDrive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : copiedDrive ? (
                <Check className="w-3.5 h-3.5 text-success" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {uploadingDrive
                  ? 'Mengunggah…'
                  : copiedDrive
                    ? 'Link Tersalin!'
                    : 'Copy Drive Link'}
              </span>
            </button>
            <button
              type="button"
              aria-label="Tutup popup perbandingan"
              onClick={onClose}
              className="inline-flex items-center justify-center w-9 h-9 rounded-md border border-outline text-on-surface-variant hover:text-on-surface hover:border-outline-variant cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: Side-by-side zoomable panels OR Pixel Diff view */}
        {showDiff && diffUrl ? (
          <div className="flex-1 min-h-0 flex flex-col p-4 sm:p-5 gap-2 overflow-hidden">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-code uppercase tracking-wide text-[#FDA4AF]">
                PIXEL DIFF · Area merah/magenta menunjukkan perbedaan antara Figma & Hasil Kodingan
              </span>
              <span className="font-code text-on-surface-variant">
                {score !== null ? `Kemiripan ${score.toFixed(1)}%` : ''}
              </span>
            </div>
            <ZoomPanContainer
              zoom={beforeZoom}
              className="flow-scroll flex-1 min-h-0 rounded-lg border border-[#F43F5E]/40 bg-[#0B0F1A] overflow-auto p-2 flex items-start justify-center"
            >
              <img
                src={diffUrl}
                alt="Pixel Diff Before vs After"
                draggable={false}
                style={{ width: `${beforeZoom}%` }}
                className="min-w-[60%] max-w-none h-auto block rounded pointer-events-none select-none"
              />
            </ZoomPanContainer>
          </div>
        ) : (
        <div className="flow-scroll flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* BEFORE Panel */}
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-code text-[11px] font-semibold uppercase tracking-wide text-primary truncate">
                BEFORE · {beforeLabel}
              </span>
              <div className="inline-flex items-center rounded border border-outline bg-surface-container-low shrink-0">
                <button
                  type="button"
                  aria-label="Zoom out gambar Before"
                  onClick={() => setBeforeZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
                  className="p-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Reset zoom ke 100%"
                  onClick={() => setBeforeZoom(100)}
                  className="px-2 py-1 font-code text-[11px] text-on-surface border-x border-outline cursor-pointer min-w-[48px]"
                >
                  {beforeZoom}%
                </button>
                <button
                  type="button"
                  aria-label="Zoom in gambar Before"
                  onClick={() => setBeforeZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
                  className="p-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <ZoomPanContainer
              zoom={beforeZoom}
              className="flow-scroll h-[360px] sm:h-[440px] rounded-lg border border-outline bg-surface overflow-auto p-2"
            >
              {beforeSrc ? (
                <div
                  style={{ width: `${beforeZoom}%` }}
                  className="min-w-full flex items-start justify-center"
                >
                  <img
                    src={beforeSrc}
                    alt={`Before Figma: ${beforeLabel}`}
                    draggable={false}
                    className="w-full h-auto block rounded pointer-events-none select-none"
                  />
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-1.5 text-on-surface-variant">
                  <ImageIcon className="w-6 h-6" />
                  <span className="text-body-sm">Belum ada gambar Before (Figma)</span>
                </div>
              )}
            </ZoomPanContainer>
            <input
              type="text"
              aria-label="Keterangan gambar Before"
              value={asset.beforeCaption ?? ''}
              onChange={(e) =>
                onUpdateAsset({ beforeCaption: e.target.value || null })
              }
              placeholder={
                screen.figmaNodeId
                  ? `Figma node ${screen.figmaNodeId} — ${screen.title}`
                  : 'Tambahkan keterangan gambar Before (Figma)...'
              }
              className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-body text-[12px] text-on-surface placeholder:text-on-surface-variant/60"
            />
          </div>

          {/* AFTER Panel */}
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-code text-[11px] font-semibold uppercase tracking-wide text-on-success-container truncate">
                AFTER · {afterLabel}
              </span>
              <div className="inline-flex items-center rounded border border-outline bg-surface-container-low shrink-0">
                <button
                  type="button"
                  aria-label="Zoom out gambar After"
                  onClick={() => setAfterZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
                  className="p-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Reset zoom ke 100%"
                  onClick={() => setAfterZoom(100)}
                  className="px-2 py-1 font-code text-[11px] text-on-surface border-x border-outline cursor-pointer min-w-[48px]"
                >
                  {afterZoom}%
                </button>
                <button
                  type="button"
                  aria-label="Zoom in gambar After"
                  onClick={() => setAfterZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
                  className="p-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <ZoomPanContainer
              zoom={afterZoom}
              className="flow-scroll h-[360px] sm:h-[440px] rounded-lg border border-outline bg-surface overflow-auto p-2"
            >
              {afterSrc ? (
                <div
                  style={{ width: `${afterZoom}%` }}
                  className="min-w-full flex items-start justify-center"
                >
                  <img
                    src={afterSrc}
                    alt={`After Hasil Kodingan: ${afterLabel}`}
                    draggable={false}
                    className="w-full h-auto block rounded pointer-events-none select-none"
                  />
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-1.5 text-on-surface-variant">
                  <ImageIcon className="w-6 h-6" />
                  <span className="text-body-sm">Belum ada gambar After (Hasil Kodingan)</span>
                </div>
              )}
            </ZoomPanContainer>
            <input
              type="text"
              aria-label="Keterangan gambar After"
              value={asset.afterCaption ?? ''}
              onChange={(e) =>
                onUpdateAsset({ afterCaption: e.target.value || null })
              }
              placeholder={
                screen.route
                  ? `Localhost (${screen.route}) — ${screen.title}`
                  : 'Tambahkan keterangan gambar After (Hasil Kodingan)...'
              }
              className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-body text-[12px] text-on-surface placeholder:text-on-surface-variant/60"
            />
          </div>
        </div>
        )}

        {/* Footer: Tingkat Kemiripan + Status */}
        <footer className="shrink-0 px-4 sm:px-5 py-3 border-t border-outline bg-surface-container-low flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-[240px]">
              <span className="font-label text-[12px] text-on-surface shrink-0">
                Tingkat Kemiripan
              </span>
              <div className="flex-1 h-2.5 rounded-full bg-surface-container-highest overflow-hidden min-w-[100px]">
                <div
                  className={`h-full rounded-full transition-all ${scoreMeta?.barClass ?? 'bg-outline-variant'}`}
                  style={{ width: `${score ?? 0}%` }}
                />
              </div>
              <span
                className={`font-code text-[12.5px] font-semibold tabular-nums shrink-0 ${
                  scoreMeta?.textClass ?? 'text-on-surface-variant'
                }`}
              >
                {score !== null ? `${score.toFixed(1)}%` : '—'}
              </span>
              {scoreMeta && (
                <span className="hidden sm:inline font-label text-[11px] text-on-surface-variant shrink-0">
                  {scoreMeta.label}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {asset.driveCompareUrl && (
                <a
                  href={asset.driveCompareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-code text-[11px] text-primary hover:underline truncate max-w-[220px]"
                >
                  Drive Link tersedia
                </a>
              )}
              <button
                type="button"
                disabled={calcBusy || !beforeSrc || !afterSrc}
                onClick={() => void calculateSimilarity(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-[11px] font-label text-on-surface hover:border-primary cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${calcBusy ? 'animate-spin' : ''}`} />
                <span>{calcBusy ? 'Menghitung…' : 'Hitung Ulang'}</span>
              </button>
            </div>
          </div>
          {(statusMessage || errorMessage) && (
            <p
              role={errorMessage ? 'alert' : 'status'}
              className={`text-[11.5px] ${errorMessage ? 'text-error' : 'text-on-success-container'}`}
            >
              {errorMessage || statusMessage}
            </p>
          )}
        </footer>
      </div>
    </div>
  );
}

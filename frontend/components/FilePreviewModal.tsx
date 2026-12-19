import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  X,
} from 'lucide-react';
import type { AttachmentPreviewPayload } from '../types/flowmingo';
import {
  copyToClipboard,
  isDesktopRuntime,
  openAttachmentExternally,
  readAttachmentPreview,
} from '../utils/desktop';

interface FilePreviewModalProps {
  filePath: string | null;
  rootPath?: string;
  onClose: () => void;
}

export function detectFileKind(rawPath: string): AttachmentPreviewPayload['kind'] {
  const lower = rawPath.trim().toLowerCase();
  if (lower.startsWith('data:image/')) return 'image';
  if (lower.startsWith('data:video/')) return 'video';
  if (lower.startsWith('data:audio/')) return 'audio';
  if (lower.startsWith('data:application/pdf')) return 'pdf';

  const clean = lower.split('?')[0].split('#')[0];
  const ext = clean.includes('.') ? clean.slice(clean.lastIndexOf('.') + 1) : '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico'].includes(ext)) {
    return 'image';
  }
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) {
    return 'video';
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return 'audio';
  }
  if (ext === 'pdf') {
    return 'pdf';
  }
  return 'text';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FilePreviewModal({
  filePath,
  rootPath = '',
  onClose,
}: FilePreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<AttachmentPreviewPayload | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!filePath) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filePath, onClose]);

  useEffect(() => {
    if (!filePath) {
      setPayload(null);
      setError('');
      return;
    }

    const kind = detectFileKind(filePath);
    const isDirectUrl =
      filePath.startsWith('data:') ||
      filePath.startsWith('blob:') ||
      filePath.startsWith('http://') ||
      filePath.startsWith('https://');

    if (isDirectUrl) {
      setPayload({
        fileName: filePath.split('/').pop()?.split('?')[0] || 'Lampiran',
        resolvedPath: filePath,
        mimeType: '',
        kind,
        sizeBytes: 0,
        dataUrl: filePath,
        textContent: null,
        tooLarge: false,
      });
      setError('');
      setLoading(false);
      return;
    }

    if (!isDesktopRuntime()) {
      setPayload({
        fileName: filePath.split(/[/\\]/).pop() || filePath,
        resolvedPath: filePath,
        mimeType: '',
        kind,
        sizeBytes: 0,
        dataUrl: null,
        textContent: null,
        tooLarge: false,
      });
      setError(
        'Pratinjau berkas lokal tersedia penuh pada aplikasi desktop Flowmingo (atau gunakan URL / Pilih File).',
      );
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    setPayload(null);
    void readAttachmentPreview(rootPath, filePath)
      .then((res) => {
        if (!cancelled) {
          setPayload(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filePath, rootPath]);

  if (!filePath) return null;

  const displayName =
    payload?.fileName || filePath.split(/[/\\]/).pop() || filePath;
  const kind = payload?.kind ?? detectFileKind(filePath);
  const KindIcon =
    kind === 'image'
      ? ImageIcon
      : kind === 'video'
        ? Film
        : kind === 'audio'
          ? Music
          : kind === 'pdf'
            ? FileText
            : FileCode2;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="file-preview-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-gutter-lg"
      onClick={(e) => {
        // Don't let the click bubble to a parent modal's backdrop (would close it too).
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] rounded-lg bg-surface-container border border-outline-variant shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-gutter-lg py-gutter-md border-b border-outline flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <KindIcon className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="file-preview-title"
                className="font-title text-title-md text-on-surface truncate"
              >
                {displayName}
              </h2>
              <p className="font-code text-[11px] text-on-surface-variant truncate">
                {payload?.resolvedPath || filePath}
                {payload && payload.sizeBytes > 0
                  ? ` · ${formatBytes(payload.sizeBytes)}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                void copyToClipboard(filePath);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Tersalin' : 'Salin Path'}</span>
            </button>
            {isDesktopRuntime() && (
              <button
                type="button"
                onClick={() => void openAttachmentExternally(rootPath, filePath)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Buka Eksternal</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Tutup pratinjau berkas"
              onClick={onClose}
              className="p-1.5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Preview Body */}
        <div className="flow-scroll flex-1 overflow-auto p-gutter-lg bg-surface-container-low flex items-center justify-center min-h-[280px]">
          {loading ? (
            <p className="font-body text-body-md text-on-surface-variant">
              Memuat pratinjau berkas…
            </p>
          ) : error ? (
            <div className="max-w-lg text-center flex flex-col items-center gap-2">
              <p className="rounded-md bg-error/15 border border-error/40 px-4 py-3 font-body text-body-sm text-error">
                {error}
              </p>
            </div>
          ) : payload?.tooLarge ? (
            <div className="text-center flex flex-col items-center gap-3">
              <p className="font-body text-body-md text-on-surface">
                Ukuran berkas ({formatBytes(payload.sizeBytes)}) melebihi batas pratinjau langsung (25 MB).
              </p>
              {isDesktopRuntime() && (
                <button
                  type="button"
                  onClick={() => void openAttachmentExternally(rootPath, filePath)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  <span>Buka di Aplikasi Default</span>
                </button>
              )}
            </div>
          ) : kind === 'image' && payload?.dataUrl ? (
            <img
              src={payload.dataUrl}
              alt={displayName}
              className="max-w-full max-h-[70vh] rounded border border-outline object-contain shadow-lg"
            />
          ) : kind === 'video' && payload?.dataUrl ? (
            <video
              src={payload.dataUrl}
              controls
              autoPlay
              className="max-w-full max-h-[70vh] rounded border border-outline bg-black"
            />
          ) : kind === 'audio' && payload?.dataUrl ? (
            <div className="w-full max-w-md rounded-lg bg-surface-container border border-outline p-6 flex flex-col items-center gap-4">
              <Music className="w-10 h-10 text-primary" aria-hidden="true" />
              <audio src={payload.dataUrl} controls className="w-full" />
            </div>
          ) : kind === 'pdf' && payload?.dataUrl ? (
            <iframe
              src={payload.dataUrl}
              title={displayName}
              className="w-full h-[70vh] rounded border border-outline bg-white"
            />
          ) : payload?.textContent !== undefined && payload?.textContent !== null ? (
            <pre className="flow-scroll w-full h-full max-h-[70vh] overflow-auto rounded-md bg-surface-container border border-outline p-4 font-code text-[12.5px] text-on-surface whitespace-pre-wrap break-words self-start">
              <code>{payload.textContent}</code>
            </pre>
          ) : (
            <div className="text-center flex flex-col items-center gap-2">
              <p className="font-body text-body-md text-on-surface-variant">
                Pratinjau langsung tidak tersedia untuk format berkas ini.
              </p>
              {isDesktopRuntime() && (
                <button
                  type="button"
                  onClick={() => void openAttachmentExternally(rootPath, filePath)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Buka di Aplikasi Default</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ExternalLink, Globe, X } from 'lucide-react';
import { isDesktopRuntime, isWebMirrorRuntime } from '../utils/desktop';

interface WebModeStatus {
  enabled: boolean;
  port: number | null;
  url: string | null;
  bindAddress: string;
}

const INACTIVE: WebModeStatus = {
  enabled: false,
  port: null,
  url: null,
  bindAddress: '127.0.0.1',
};

export function WebModeControl({ variant = 'standalone' }: { variant?: 'standalone' | 'grouped' } = {}) {
  const grouped = variant === 'grouped';
  const desktop = isDesktopRuntime();
  const webMirror = isWebMirrorRuntime();
  const [status, setStatus] = useState<WebModeStatus>(INACTIVE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    invoke<WebModeStatus>('get_web_mode_status')
      .then((next) => {
        if (!cancelled && next) setStatus(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [desktop]);

  const toggle = useCallback(async () => {
    if (busy || !desktop) return;
    setBusy(true);
    setError('');
    try {
      const next = await invoke<WebModeStatus>('set_web_mode', {
        enabled: !status.enabled,
      });
      setStatus(next || INACTIVE);
    } catch (failure) {
      setError(
        String(
          failure instanceof Error
            ? failure.message
            : failure || 'Gagal mengubah Mode Web.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }, [busy, desktop, status.enabled]);

  const openInBrowser = useCallback(async () => {
    if (!status.enabled || !status.port) return;
    setError('');
    try {
      await invoke('open_web_mode_url');
    } catch (failure) {
      setError(
        String(
          failure instanceof Error
            ? failure.message
            : failure || 'Gagal membuka browser lokal.',
        ),
      );
    }
  }, [status.enabled, status.port]);

  if (!desktop) {
    if (!webMirror) return null;
    return (
      <span
        title="Flowmingo sedang berjalan melalui Mode Web (tersinkron ke Desktop)"
        className={`inline-flex items-center gap-1 px-2 rounded font-code text-[11px] whitespace-nowrap shrink-0 text-on-success-container ${
          grouped ? 'h-7 bg-success-container/60' : 'h-8 border border-success/40 bg-success-container/60'
        }`}
      >
        <Globe className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Web</span>
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-1 shrink-0">
      <button
        type="button"
        aria-pressed={status.enabled}
        disabled={busy}
        onClick={() => void toggle()}
        title={
          status.enabled && status.port
            ? `Matikan Mode Web (aktif di http://localhost:${status.port})`
            : 'Aktifkan Mode Web agar Flowmingo bisa dibuka langsung di browser (http://localhost:4325)'
        }
        className={`inline-flex items-center gap-1 px-2 rounded font-label text-[11px] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
          grouped ? 'h-7' : 'h-8 border'
        } ${
          status.enabled
            ? grouped
              ? 'bg-success-container/70 text-on-success-container'
              : 'border-success/50 bg-success-container/70 text-on-success-container hover:border-success'
            : grouped
              ? 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest'
              : 'border-outline bg-surface-container-high text-on-surface-variant hover:text-on-surface hover:border-primary/60'
        }`}
      >
        <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className={grouped ? 'hidden xl:inline' : 'hidden sm:inline'}>Web</span>
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            status.enabled ? 'bg-success' : 'bg-on-surface-variant/50'
          }`}
          aria-hidden="true"
        />
      </button>

      {status.enabled && status.port && (
        <button
          type="button"
          onClick={() => void openInBrowser()}
          title={`Buka Flowmingo di browser: http://localhost:${status.port}`}
          aria-label={`Buka Mode Web di http://localhost:${status.port}`}
          className={`inline-flex items-center gap-1 px-2 rounded font-code text-[11px] text-on-surface transition-colors cursor-pointer whitespace-nowrap ${
            grouped ? 'h-7 hover:bg-surface-container-highest' : 'h-8 border border-outline bg-surface-container-high hover:border-primary/60'
          }`}
        >
          <span>:{status.port}</span>
          <ExternalLink className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
        </button>
      )}

      {error && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 max-w-[340px] rounded-md border border-error/50 bg-surface-container px-3 py-2 text-body-sm text-error shadow-xl"
        >
          <span className="min-w-0 break-words">{error}</span>
          <button
            type="button"
            aria-label="Tutup error Mode Web"
            onClick={() => setError('')}
            className="shrink-0 p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

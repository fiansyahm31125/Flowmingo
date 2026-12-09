import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react';
import pkg from '../../package.json';
import {
  RELEASE_NOTES,
  isNewerVersion,
  mergeReleaseNotes,
  normalizeVersion,
  type GitHubReleasePayload,
  type ReleaseNoteEntry,
} from '../data/releaseNotes';

export interface RemoteReleaseSummary {
  version: string;
  body?: string;
  date?: string;
  url?: string;
}

export interface AppUpdateState {
  desktop: boolean;
  version: string;
  update?: Update;
  remoteLatest?: RemoteReleaseSummary;
  status: string;
  busy: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  whatsNewOpen: boolean;
  setWhatsNewOpen: (open: boolean) => void;
  checkUpdate: (showResult: boolean) => Promise<void>;
  install: () => Promise<void>;
}

const RELEASE_REPO = 'fiansyahm31125/flowmingo-releases';
const GITHUB_RELEASES_URL = `https://github.com/${RELEASE_REPO}/releases`;
const GITHUB_RELEASES_API = `https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=8`;

async function fetchGitHubReleasesBrowser(): Promise<GitHubReleasePayload[]> {
  const resp = await fetch(GITHUB_RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!resp.ok) return [];
  const data = (await resp.json()) as Array<{
    draft?: boolean;
    tag_name?: string;
    name?: string;
    body?: string;
    published_at?: string;
    html_url?: string;
  }>;
  return (Array.isArray(data) ? data : [])
    .filter((rel) => !rel.draft)
    .map((rel) => ({
      tag: rel.tag_name ?? '',
      name: rel.name ?? '',
      body: rel.body ?? '',
      publishedAt: rel.published_at ?? '',
      url: rel.html_url ?? '',
    }));
}

export function useAppUpdate(onBeforeInstall?: () => Promise<void>): AppUpdateState {
  const desktop = isTauri();
  const [version, setVersion] = useState(() => (desktop ? '' : pkg.version));
  const [update, setUpdate] = useState<Update>();
  const [remoteLatest, setRemoteLatest] = useState<RemoteReleaseSummary>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);

  const checkUpdate = useCallback(
    async (showResult: boolean) => {
      setBusy(true);
      setStatus('Memeriksa pembaruan…');
      const currentVer = desktop
        ? await getVersion().catch(() => pkg.version)
        : pkg.version;

      try {
        if (desktop) {
          try {
            const result = await check();
            if (result) {
              setUpdate(result);
              setRemoteLatest(undefined);
              setStatus(`Flowmingo v${result.version} tersedia untuk dipasang.`);
              setOpen(true);
              return;
            }
            setUpdate(undefined);
          } catch {
            setUpdate(undefined);
          }
        }

        const list = desktop
          ? await invoke<GitHubReleasePayload[]>('fetch_release_notes')
          : await fetchGitHubReleasesBrowser();

        const latest = list[0];
        const latestVer = normalizeVersion(latest?.tag ?? '');
        if (latestVer && isNewerVersion(latestVer, currentVer)) {
          setRemoteLatest({
            version: latestVer,
            body: latest?.body,
            date: latest?.publishedAt,
            url: latest?.url || GITHUB_RELEASES_URL,
          });
          setStatus(`Flowmingo v${latestVer} tersedia di GitHub Releases.`);
          setOpen(true);
        } else {
          setRemoteLatest(undefined);
          setStatus('Flowmingo sudah menggunakan versi terbaru.');
          if (showResult) setOpen(true);
        }
      } catch {
        setStatus('Mode offline — pembaruan dapat dicek kembali saat terhubung internet.');
        if (showResult) setOpen(true);
      } finally {
        setBusy(false);
      }
    },
    [desktop],
  );

  useEffect(() => {
    if (desktop) {
      void getVersion()
        .then((v) => setVersion(v))
        .catch(() => setVersion(pkg.version));
      void checkUpdate(false);
    } else {
      setVersion(pkg.version);
    }
  }, [desktop, checkUpdate]);

  const install = useCallback(async () => {
    if (!update) return;
    setBusy(true);
    setStatus('Menyimpan data & mengunduh pembaruan…');
    try {
      await onBeforeInstall?.();
      let downloaded = 0;
      let contentLength = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          contentLength = event.data.contentLength ?? 0;
          setStatus('Mengunduh pembaruan 0%…');
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (contentLength > 0) {
            const pct = Math.min(100, Math.round((downloaded / contentLength) * 100));
            setStatus(`Mengunduh pembaruan ${pct}%…`);
          }
        } else if (event.event === 'Finished') {
          setStatus('Memasang pembaruan…');
        }
      });
      await onBeforeInstall?.();
      setStatus('Memulai ulang Flowmingo…');
      await relaunch();
    } catch (error) {
      setStatus(`Gagal memperbarui: ${String(error)}`);
      setBusy(false);
    }
  }, [update, onBeforeInstall]);

  return {
    desktop,
    version,
    update,
    remoteLatest,
    status,
    busy,
    open,
    setOpen,
    whatsNewOpen,
    setWhatsNewOpen,
    checkUpdate,
    install,
  };
}

export function UpdateStatusButton({ updater }: { updater: AppUpdateState }) {
  const hasAvail = Boolean(updater.update ?? updater.remoteLatest);
  const availVer = (updater.update ?? updater.remoteLatest)?.version;
  const label = hasAvail ? `Update v${availVer}` : `v${updater.version || '…'}`;

  return (
    <button
      id="update-status-btn"
      type="button"
      onClick={() => {
        updater.setOpen(true);
        void updater.checkUpdate(true);
      }}
      title={
        hasAvail
          ? `Flowmingo v${availVer} tersedia — klik untuk memperbarui`
          : `Flowmingo v${updater.version || '…'} · Klik untuk cek pembaruan & catatan rilis`
      }
      aria-label="Cek pembaruan dan catatan rilis"
      className={`inline-flex items-center gap-1.5 h-9 whitespace-nowrap rounded border px-3 font-label text-label-sm transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        hasAvail
          ? 'border-primary bg-primary text-on-primary shadow-[0_0_16px_-3px_rgba(249,115,22,0.5)] hover:bg-burnt-orange-glow'
          : 'border-outline bg-surface-container-high text-on-surface-variant hover:border-primary/60 hover:text-on-surface'
      }`}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full ${
          hasAvail ? 'bg-on-primary animate-pulse' : 'bg-success'
        }`}
      />
      <span className="tabular-nums">{label}</span>
    </button>
  );
}

const CATEGORY_BADGE: Record<'new' | 'improved' | 'fixed', { label: string; className: string }> = {
  new: {
    label: 'Baru',
    className: 'bg-success-container text-on-success-container border border-success/30',
  },
  improved: {
    label: 'Peningkatan',
    className: 'bg-burnt-orange-tint text-on-primary-container border border-primary/40',
  },
  fixed: {
    label: 'Perbaikan',
    className: 'bg-surface-container-highest text-on-surface border border-outline-variant',
  },
};

function WhatsNewModal({
  updater,
  notes,
  loadingRemote,
  onRefreshNotes,
}: {
  updater: AppUpdateState;
  notes: ReleaseNoteEntry[];
  loadingRemote: boolean;
  onRefreshNotes: () => void;
}) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const preferredVersion = normalizeVersion(
    updater.update?.version ??
      updater.remoteLatest?.version ??
      updater.version ??
      notes[0]?.version ??
      '',
  );
  const [selectedVersion, setSelectedVersion] = useState(preferredVersion);

  useEffect(() => {
    setSelectedVersion(preferredVersion);
  }, [preferredVersion]);

  useEffect(() => {
    closeBtn.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        updater.setWhatsNewOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [updater]);

  const activeEntry =
    notes.find((entry) => entry.version === selectedVersion) ?? notes[0] ?? RELEASE_NOTES[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
      onClick={() => updater.setWhatsNewOpen(false)}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-surface/75 backdrop-blur-xs p-gutter-lg"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85dvh] w-[min(94vw,580px)] flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container text-on-surface shadow-[0_24px_48px_-12px_rgba(0,0,0,0.75)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-outline bg-surface-container-low px-gutter-xl py-gutter-lg">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles size={17} className="shrink-0 text-primary" aria-hidden="true" />
              <h1 id="whats-new-title" className="font-headline text-headline-md text-on-surface">
                Apa yang Baru di Flowmingo
              </h1>
            </div>
            <p className="mt-1 font-body text-body-sm text-on-surface-variant">
              Terpasang: <span className="font-code text-on-surface">v{updater.version || '…'}</span>
              {updater.update ?? updater.remoteLatest ? (
                <span className="ml-2 font-label text-primary">
                  · Update v{(updater.update ?? updater.remoteLatest)!.version} tersedia
                </span>
              ) : (
                <span className="ml-2 text-success">· Versi terbaru</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={loadingRemote}
              onClick={onRefreshNotes}
              title="Muat ulang catatan rilis dari GitHub"
              aria-label="Muat ulang catatan rilis"
              className="cursor-pointer rounded p-2 text-on-surface-variant hover:bg-surface-container-high hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RefreshCw size={15} className={loadingRemote ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
            <button
              ref={closeBtn}
              type="button"
              aria-label="Tutup Apa yang Baru"
              onClick={() => updater.setWhatsNewOpen(false)}
              className="cursor-pointer rounded p-2 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <nav
          aria-label="Versi rilis"
          className="flow-scroll flex items-center gap-2 overflow-x-auto border-b border-outline bg-surface-container-low/60 px-gutter-xl py-gutter-sm"
        >
          {notes.map((entry) => {
            const isSelected = entry.version === activeEntry.version;
            const isCurrent = entry.version === normalizeVersion(updater.version || '');
            const isAvailable =
              Boolean(updater.update ?? updater.remoteLatest) &&
              entry.version ===
                normalizeVersion((updater.update ?? updater.remoteLatest)?.version ?? '');
            return (
              <button
                key={entry.version}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedVersion(entry.version)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-code text-label-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSelected
                    ? 'border-primary bg-primary text-on-primary'
                    : 'border-outline bg-surface-container-low text-on-surface-variant hover:border-outline-variant hover:text-on-surface'
                }`}
              >
                <span>v{entry.version}</span>
                {isAvailable && (
                  <span className="rounded-full bg-burnt-orange-tint px-1.5 py-0.5 font-label text-[10px] font-semibold text-on-primary-container">
                    Baru
                  </span>
                )}
                {!isAvailable && isCurrent && (
                  <span className="rounded-full bg-success-container px-1.5 py-0.5 font-label text-[10px] font-semibold text-on-success-container">
                    Aktif
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flow-scroll flex-1 space-y-4 overflow-y-auto px-gutter-xl py-gutter-lg">
          {activeEntry && (
            <>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-title text-title-md text-on-surface">
                    v{activeEntry.version} — {activeEntry.title}
                  </h2>
                  {activeEntry.date && (
                    <span className="font-code text-label-sm text-on-surface-variant">
                      {activeEntry.date}
                    </span>
                  )}
                </div>
                <p className="font-body text-body-md text-on-surface-variant">
                  {activeEntry.summary}
                </p>
              </div>

              <ul className="space-y-2.5">
                {activeEntry.items.map((item, idx) => {
                  const badge = CATEGORY_BADGE[item.category];
                  return (
                    <li
                      key={`${activeEntry.version}-${idx}`}
                      className="flex items-start gap-2.5 rounded-md border border-outline bg-surface-container-low px-gutter-md py-gutter-sm text-body-md"
                    >
                      <span
                        className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 font-label text-[10px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="min-w-0 leading-relaxed text-on-surface">{item.text}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-outline bg-surface-container-low px-gutter-xl py-gutter-md">
          <span className="font-body text-body-sm text-on-surface-variant truncate">
            {updater.status || `Flowmingo v${updater.version || '…'}`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {updater.update && (
              <button
                type="button"
                disabled={updater.busy}
                onClick={() => {
                  updater.setWhatsNewOpen(false);
                  void updater.install();
                }}
                className="cursor-pointer rounded bg-primary px-4 py-1.5 font-label text-label-md text-on-primary hover:bg-burnt-orange-glow disabled:opacity-50"
              >
                {updater.busy ? 'Memperbarui…' : `Pasang v${updater.update.version}`}
              </button>
            )}
            {!updater.update && updater.remoteLatest?.url && (
              <a
                href={updater.remoteLatest.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 font-label text-label-md text-on-primary hover:bg-burnt-orange-glow"
              >
                <span>Unduh Rilis</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              onClick={() => updater.setWhatsNewOpen(false)}
              className="cursor-pointer rounded border border-outline-variant bg-surface-container-high px-4 py-1.5 font-label text-label-md text-on-surface hover:border-primary/60"
            >
              Tutup
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function UpdateDialog({ updater }: { updater: AppUpdateState }) {
  const [remoteReleases, setRemoteReleases] = useState<GitHubReleasePayload[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);

  const loadRemoteNotes = useCallback(() => {
    setLoadingNotes(true);
    const fetcher = updater.desktop
      ? invoke<GitHubReleasePayload[]>('fetch_release_notes')
      : fetchGitHubReleasesBrowser();
    void fetcher
      .then((list) => {
        if (Array.isArray(list)) setRemoteReleases(list);
      })
      .catch(() => {})
      .finally(() => setLoadingNotes(false));
  }, [updater.desktop]);

  useEffect(() => {
    if (updater.open || updater.whatsNewOpen) {
      loadRemoteNotes();
    }
  }, [updater.open, updater.whatsNewOpen, loadRemoteNotes]);

  const notes = useMemo(() => {
    const mergedRemote = [...remoteReleases];
    const avail = updater.update ?? updater.remoteLatest;
    if (avail) {
      const updateTag = `v${normalizeVersion(avail.version)}`;
      if (
        !mergedRemote.some(
          (item) => normalizeVersion(item.tag ?? '') === normalizeVersion(updateTag),
        )
      ) {
        mergedRemote.unshift({
          tag: updateTag,
          name: `Flowmingo ${updateTag}`,
          body: avail.body ?? '',
          publishedAt: avail.date,
        });
      }
    }
    return mergeReleaseNotes(mergedRemote, updater.version);
  }, [remoteReleases, updater.update, updater.remoteLatest, updater.version]);

  const highlightEntry = useMemo(() => {
    const target = normalizeVersion(
      updater.update?.version ?? updater.remoteLatest?.version ?? updater.version ?? '',
    );
    return notes.find((entry) => entry.version === target) ?? notes[0];
  }, [notes, updater.update, updater.remoteLatest, updater.version]);

  const hasAvailUpdate = Boolean(updater.update ?? updater.remoteLatest);
  const availVersion = (updater.update ?? updater.remoteLatest)?.version;

  return (
    <>
      {updater.open && (
        <div
          id="update-popover"
          role="status"
          className="fixed top-16 right-4 sm:right-6 z-[100] w-[min(calc(100vw-32px),340px)] rounded-lg border border-outline-variant bg-surface-container p-4 text-on-surface shadow-[0_24px_48px_-12px_rgba(0,0,0,0.75)]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="font-headline text-title-md text-on-surface">
              Flowmingo v{updater.version || '…'}
            </p>
            <span
              className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                hasAvailUpdate
                  ? 'bg-primary text-on-primary'
                  : 'bg-success-container text-on-success-container border border-success/30'
              }`}
            >
              {hasAvailUpdate ? `v${availVersion} tersedia` : 'Terbaru'}
            </span>
          </div>

          <p className="mt-1.5 break-words font-body text-body-sm text-on-surface-variant">
            {updater.status}
          </p>

          {highlightEntry && (
            <div className="mt-3 rounded-md border border-outline bg-surface-container-low px-3 py-2.5">
              <p className="font-title text-title-sm text-on-surface">
                v{highlightEntry.version} · {highlightEntry.title}
              </p>
              <p className="mt-0.5 line-clamp-2 font-body text-body-sm text-on-surface-variant">
                {highlightEntry.summary}
              </p>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                updater.setOpen(false);
                updater.setWhatsNewOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-burnt-orange-tint/60 border border-primary/50 px-3 py-1.5 font-label text-label-sm text-primary hover:bg-burnt-orange-tint transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Apa yang baru?</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => updater.setOpen(false)}
                className="rounded border border-outline-variant bg-surface-container-high px-3 py-1.5 font-label text-label-sm text-on-surface hover:border-primary/60 cursor-pointer"
              >
                Tutup
              </button>
              {updater.update && (
                <button
                  type="button"
                  disabled={updater.busy}
                  onClick={() => void updater.install()}
                  className="rounded bg-primary px-3 py-1.5 font-label text-label-sm text-on-primary hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
                >
                  {updater.busy ? 'Memperbarui…' : 'Pasang & Restart'}
                </button>
              )}
              {!updater.update && updater.remoteLatest?.url && (
                <a
                  href={updater.remoteLatest.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 font-label text-label-sm text-on-primary hover:bg-burnt-orange-glow"
                >
                  <span>Lihat Rilis</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {updater.whatsNewOpen && (
        <WhatsNewModal
          updater={updater}
          notes={notes}
          loadingRemote={loadingNotes}
          onRefreshNotes={loadRemoteNotes}
        />
      )}
    </>
  );
}

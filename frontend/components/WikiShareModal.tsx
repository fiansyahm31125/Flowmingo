import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  Loader2,
  Share2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  SharedWikiSnapshot,
  WikiPage,
  WikiSharePairing,
} from '../types/flowmingo';
import { copyToClipboard, isDesktopRuntime } from '../utils/desktop';
import {
  authorizeSharedDriveAccess,
  listWikiShares,
  pushSharedWikisToDrive,
  readSharedWikisFromDrive,
  revokeWikiShare,
  shareWikisToDrive,
} from '../utils/driveAuth';

interface WikiShareModalProps {
  wikis: WikiPage[];
  activeSlug: string | null;
  driveConnected: boolean;
  onConnectDrive?: () => Promise<void> | void;
  onImportSharedWikis: (pages: WikiPage[]) => void;
  onClose: () => void;
  onAnnounce: (msg: string) => void;
}

export function WikiShareModal({
  wikis,
  activeSlug,
  driveConnected,
  onConnectDrive,
  onImportSharedWikis,
  onClose,
  onAnnounce,
}: WikiShareModalProps) {
  const [tab, setTab] = useState<'share' | 'open'>('share');
  const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (activeSlug) initial.add(activeSlug);
    else if (wikis[0]) initial.add(wikis[0].slug);
    return initial;
  });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'writer' | 'reader'>('writer');
  const [pairings, setPairings] = useState<WikiSharePairing[]>([]);
  const [lastLink, setLastLink] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [openLink, setOpenLink] = useState('');
  const [loadedShared, setLoadedShared] = useState<SharedWikiSnapshot | null>(
    null,
  );
  const [needsSharedScope, setNeedsSharedScope] = useState(false);

  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const desktop = isDesktopRuntime();

  useEffect(() => {
    if (!desktop || !driveConnected) return;
    let active = true;
    void listWikiShares()
      .then((list) => {
        if (active) setPairings(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [desktop, driveConnected]);

  function toggleSlug(slug: string) {
    setSelectedSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  }

  async function handleCopyLink(id: string, url: string) {
    await copyToClipboard(url);
    setCopiedId(id);
    onAnnounce('Link berbagi Wiki disalin ke clipboard');
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
  }

  async function handleShareSubmit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = wikis.filter((w) => selectedSlugs.has(w.slug));
    if (chosen.length === 0) {
      setError('Pilih minimal satu halaman Wiki untuk dibagikan.');
      return;
    }
    setBusy('Membagikan Wiki ke Google Drive…');
    setError('');
    setStatus('');
    try {
      const res = await shareWikisToDrive({
        email: email.trim(),
        role,
        wikis: chosen,
      });
      setLastLink(res.link);
      setStatus(
        `Berhasil membagikan ${chosen.length} halaman Wiki ke ${res.pairing.email} (${res.pairing.role === 'writer' ? 'Editor' : 'Reader'}).`,
      );
      setEmail('');
      const updated = await listWikiShares().catch(() => [res.pairing]);
      setPairings(updated);
      onAnnounce(`Wiki dibagikan ke ${res.pairing.email}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  async function handleRevoke(targetEmail: string) {
    setBusy(`Mencabut akses ${targetEmail}…`);
    setError('');
    setStatus('');
    try {
      await revokeWikiShare(targetEmail);
      setPairings((prev) => prev.filter((p) => p.email !== targetEmail));
      setStatus(`Akses berbagi untuk ${targetEmail} telah dicabut.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  async function handleReadShared(e: React.FormEvent) {
    e.preventDefault();
    if (!openLink.trim()) return;
    setBusy('Membaca Wiki bersama dari Google Drive…');
    setError('');
    setStatus('');
    setNeedsSharedScope(false);
    try {
      const snap = await readSharedWikisFromDrive(openLink.trim());
      setLoadedShared(snap);
      setStatus(
        `Ditemukan ${snap.wikis.length} halaman Wiki bersama dari ${snap.ownerEmail || 'kolaborator'}.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('DRIVE_FILE_ACCESS')) {
        setNeedsSharedScope(true);
      }
      setError(msg.replace(/^DRIVE_FILE_ACCESS:\s*/i, ''));
    } finally {
      setBusy('');
    }
  }

  async function handleGrantSharedAccess() {
    setBusy('Membuka izin akses file Google Drive di browser…');
    setError('');
    try {
      await authorizeSharedDriveAccess();
      setNeedsSharedScope(false);
      setStatus('Izin akses file Google Drive diberikan. Klik Buka Link lagi.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  async function handlePushEditsBack() {
    if (!loadedShared) return;
    const sharedSlugs = new Set(loadedShared.wikis.map((w) => w.slug));
    const localUpdated = wikis.filter((w) => sharedSlugs.has(w.slug));
    const payload = localUpdated.length > 0 ? localUpdated : loadedShared.wikis;
    setBusy('Mengirim pembaruan Wiki ke Google Drive bersama…');
    setError('');
    setStatus('');
    try {
      await pushSharedWikisToDrive(loadedShared.link, payload);
      setStatus(`Berhasil mengirim ${payload.length} halaman Wiki terbaru ke link bersama.`);
      onAnnounce('Perubahan Wiki berhasil dikirim ke Drive bersama');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wiki-share-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-gutter-lg"
    >
      <div className="w-full max-w-xl rounded-lg bg-surface-container border border-outline-variant shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)] flex flex-col max-h-[86vh]">
        {/* Header */}
        <div className="px-gutter-lg py-gutter-md border-b border-outline flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-primary" aria-hidden="true" />
            <h2
              id="wiki-share-title"
              className="font-headline text-headline-md text-on-surface"
            >
              Bagikan Wiki via Google Drive
            </h2>
          </div>
          <button
            type="button"
            aria-label="Tutup dialog bagikan wiki"
            onClick={onClose}
            className="p-1.5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-gutter-lg pt-gutter-md flex items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-surface-container-low border border-outline p-1">
            <button
              type="button"
              onClick={() => setTab('share')}
              className={`px-3 py-1 rounded-full font-label text-label-sm cursor-pointer ${
                tab === 'share'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Bagikan Wiki ({pairings.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('open')}
              className={`px-3 py-1 rounded-full font-label text-label-sm cursor-pointer ${
                tab === 'open'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Buka Wiki Bersama
            </button>
          </div>

          <span className="inline-flex items-center gap-1.5 font-code text-[11px] text-on-surface-variant">
            <span
              className={`w-2 h-2 rounded-full ${
                driveConnected ? 'bg-success' : 'bg-primary'
              }`}
            />
            <span>{driveConnected ? 'Drive Terhubung' : 'Drive Belum Terhubung'}</span>
          </span>
        </div>

        <div className="flow-scroll flex-1 overflow-y-auto p-gutter-lg flex flex-col gap-gutter-md">
          {!driveConnected && (
            <div className="rounded-md bg-burnt-orange-tint/40 border border-primary/50 p-gutter-md flex flex-wrap items-center justify-between gap-2">
              <p className="font-body text-body-sm text-on-surface">
                Hubungkan akun Google Drive terlebih dahulu untuk membagikan atau membuka Wiki bersama seperti PostDove.
              </p>
              {onConnectDrive && (
                <button
                  type="button"
                  onClick={() => void onConnectDrive()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Hubungkan Google Drive</span>
                </button>
              )}
            </div>
          )}

          {tab === 'share' ? (
            <>
              <form
                onSubmit={(e) => void handleShareSubmit(e)}
                className="flex flex-col gap-gutter-md"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-sm text-on-surface-variant">
                      Pilih Halaman Wiki yang Dibagikan ({selectedSlugs.size}/{wikis.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSlugs(
                          selectedSlugs.size === wikis.length
                            ? new Set(activeSlug ? [activeSlug] : [])
                            : new Set(wikis.map((w) => w.slug)),
                        )
                      }
                      className="font-label text-label-sm text-primary hover:underline cursor-pointer"
                    >
                      {selectedSlugs.size === wikis.length
                        ? 'Halaman Aktif Saja'
                        : 'Pilih Semua'}
                    </button>
                  </div>

                  <div className="flow-scroll max-h-40 overflow-y-auto rounded-md bg-surface-container-low border border-outline p-2 flex flex-col gap-1">
                    {wikis.map((w) => (
                      <label
                        key={w.slug}
                        className="flex items-center gap-2 px-2 py-1 rounded hover:bg-surface-container-high cursor-pointer text-body-sm text-on-surface"
                      >
                        <input
                          type="checkbox"
                          checked={selectedSlugs.has(w.slug)}
                          onChange={() => toggleSlug(w.slug)}
                          className="accent-primary"
                        />
                        <span className="truncate flex-1">{w.title}</span>
                        <span className="font-code text-[10px] text-on-surface-variant">
                          {w.slug}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-6">
                    <label
                      htmlFor="share-wiki-email"
                      className="sr-only-live"
                    >
                      Email Google penerima
                    </label>
                    <input
                      id="share-wiki-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Google teman (mis. rekan@gmail.com)"
                      className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-2 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label htmlFor="share-wiki-role" className="sr-only-live">
                      Peran akses
                    </label>
                    <select
                      id="share-wiki-role"
                      value={role}
                      onChange={(e) =>
                        setRole(e.target.value as 'writer' | 'reader')
                      }
                      className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-2 font-label text-label-sm text-on-surface"
                    >
                      <option value="writer">Editor (Bisa Edit)</option>
                      <option value="reader">Reader (Baca Saja)</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={!driveConnected || !desktop || Boolean(busy) || selectedSlugs.size === 0}
                    className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Bagikan</span>
                  </button>
                </div>
              </form>

              {lastLink && (
                <div className="rounded-md bg-success-container/60 border border-success/40 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block font-label text-label-sm text-on-success-container">
                      Link Berbagi Google Drive Siap Dikirim:
                    </span>
                    <code className="font-code text-[11px] text-on-surface truncate block">
                      {lastLink}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink('latest', lastLink)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container border border-outline text-on-surface font-label text-label-sm hover:border-primary cursor-pointer"
                  >
                    {copiedId === 'latest' ? (
                      <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedId === 'latest' ? 'Tersalin' : 'Salin Link'}</span>
                  </button>
                </div>
              )}

              {/* Active Pairings List */}
              <div className="flex flex-col gap-1.5 pt-2 border-t border-outline">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Akses Berbagi Aktif ({pairings.length})
                </span>
                {pairings.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant/80">
                    Belum ada Wiki yang dibagikan. File pribadi <code>Flowmingo Workspace.json</code> tetap aman &amp; terpisah.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {pairings.map((p) => {
                      const shareUrl = `https://drive.google.com/file/d/${p.fileId}/view`;
                      return (
                        <li
                          key={p.email}
                          className="rounded-md bg-surface-container-low border border-outline px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-code text-body-sm text-on-surface truncate">
                              {p.email}
                            </p>
                            <p className="font-body text-[11px] text-on-surface-variant">
                              {p.wikiSlugs.length} halaman ·{' '}
                              {p.role === 'writer' ? 'Editor' : 'Reader'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopyLink(p.email, shareUrl)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container-high border border-outline text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
                            >
                              {copiedId === p.email ? (
                                <Check className="w-3 h-3 text-success" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>Link</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void handleRevoke(p.email)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-error/10 border border-error/30 text-label-sm text-error hover:bg-error/20 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>Cabut</span>
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-gutter-md">
              <form
                onSubmit={(e) => void handleReadShared(e)}
                className="flex flex-col sm:flex-row gap-2"
              >
                <label htmlFor="open-shared-wiki-link" className="sr-only-live">
                  Tautan Google Drive Wiki bersama
                </label>
                <input
                  id="open-shared-wiki-link"
                  type="text"
                  required
                  value={openLink}
                  onChange={(e) => setOpenLink(e.target.value)}
                  placeholder="Tempel tautan https://drive.google.com/file/d/... atau ID file"
                  className="flex-1 rounded-md bg-surface-container-low border border-outline px-3 py-2 font-code text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
                <button
                  type="submit"
                  disabled={!driveConnected || !desktop || Boolean(busy)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Buka Link</span>
                </button>
              </form>

              {needsSharedScope && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void handleGrantSharedAccess()}
                  className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-high border border-primary/60 text-primary font-label text-label-sm hover:border-primary cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Izinkan Akses File Drive Bersama</span>
                </button>
              )}

              {loadedShared && (
                <div className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-3">
                  <div>
                    <p className="font-title text-title-sm text-on-surface">
                      Wiki Bersama ({loadedShared.wikis.length} halaman)
                    </p>
                    <p className="font-code text-[11px] text-on-surface-variant">
                      Pemilik: {loadedShared.ownerEmail || 'Kolaborator'}
                    </p>
                  </div>
                  <ul className="flex flex-wrap gap-1.5">
                    {loadedShared.wikis.map((w) => (
                      <li
                        key={w.slug}
                        className="px-2.5 py-1 rounded bg-surface-container border border-outline text-body-sm text-on-surface"
                      >
                        {w.title}
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onImportSharedWikis(loadedShared.wikis);
                        setStatus(
                          `${loadedShared.wikis.length} halaman Wiki diimpor ke Vault Wiki Anda.`,
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Impor ke Vault Wiki Saya</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void handlePushEditsBack()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer disabled:opacity-50"
                    >
                      <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Push Editan ke Drive Bersama</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {status && (
            <p
              role="status"
              className="rounded px-3 py-2 bg-success-container text-on-success-container border border-success/40 font-body text-body-sm"
            >
              {status}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="rounded px-3 py-2 bg-error/15 text-error border border-error/40 font-body text-body-sm break-words"
            >
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

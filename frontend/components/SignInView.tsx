import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Cloud, HardDrive, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import type { GoogleOAuthStatus } from '../types/flowmingo';
import { isDesktopRuntime } from '../utils/desktop';
import {
  getGoogleOAuthStatus,
  saveGoogleOAuthConfig,
} from '../utils/driveAuth';
import { prepareWebSignIn, webSignInConfigured } from '../utils/webDrive';
import { FlamingoLogo } from './FlamingoLogo';
import {
  type AppUpdateState,
  UpdateDialog,
  UpdateStatusButton,
} from './UpdateNotice';
import { WindowTitleControls } from './WindowTitleControls';

interface SignInViewProps {
  busy: boolean;
  error: string;
  updater: AppUpdateState;
  onSignInDrive: () => Promise<void>;
  /** Dev-only escape hatch; local mode is not offered to users. */
  onContinueLocal?: () => Promise<void>;
}

export function SignInView({
  busy,
  error,
  updater,
  onSignInDrive,
  onContinueLocal,
}: SignInViewProps) {
  const desktop = isDesktopRuntime();
  const [oauthStatus, setOauthStatus] = useState<GoogleOAuthStatus>({
    configured: desktop,
    source: desktop ? 'embedded' : webSignInConfigured ? 'env' : 'none',
    clientIdPreview: null,
  });
  const [oauthReady, setOauthReady] = useState(desktop || webSignInConfigured);
  const [showConfigForm, setShowConfigForm] = useState(false);
  const [clientIdInput, setClientIdInput] = useState('');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [configBusy, setConfigBusy] = useState(false);
  const [configMsg, setConfigMsg] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    let active = true;
    void getGoogleOAuthStatus().then((status) => {
      if (!active) return;
      setOauthStatus(status);
      if (desktop && !status.configured) {
        setShowConfigForm(true);
      }
      if (desktop) {
        setOauthReady(true);
      } else if (webSignInConfigured) {
        void prepareWebSignIn()
          .then(() => {
            if (active) setOauthReady(true);
          })
          .catch((err) => {
            if (active) setLocalError(String(err));
          });
      }
    });
    return () => {
      active = false;
    };
  }, [desktop]);

  async function handleSaveOAuthConfig(e: React.FormEvent) {
    e.preventDefault();
    setConfigBusy(true);
    setLocalError('');
    setConfigMsg('');
    try {
      const next = await saveGoogleOAuthConfig(
        clientIdInput,
        clientSecretInput,
      );
      setOauthStatus(next);
      setShowConfigForm(false);
      setClientSecretInput('');
      setConfigMsg('Konfigurasi Google OAuth tersimpan di perangkat ini.');
    } catch (err) {
      setLocalError(String(err));
    } finally {
      setConfigBusy(false);
    }
  }

  const combinedError = error || localError;
  const canClickGoogle = desktop ? oauthStatus.configured && oauthReady : oauthReady;

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-surface text-on-surface">
      {desktop && (
        <div
          data-tauri-drag-region
          className="h-9 w-full pl-3 bg-surface-container-low border-b border-outline flex items-center justify-between shrink-0 select-none"
        >
          <div
            data-tauri-drag-region
            className="flex items-center gap-2 min-w-0 pointer-events-none"
          >
            <FlamingoLogo className="w-4 h-4 text-primary shrink-0" />
            <span className="font-code text-[11px] text-on-surface-variant truncate">
              Flowmingo · Masuk Google Drive
            </span>
          </div>
          <div
            data-tauri-drag-region
            onDoubleClick={() => {
              try {
                void getCurrentWindow().toggleMaximize().catch(() => {});
              } catch {
                // Ignore when mocked in browser
              }
            }}
            className="flex-1 self-stretch"
          />
          <WindowTitleControls heightClass="h-9" />
        </div>
      )}

      <main className="flex-1 min-h-0 overflow-y-auto flow-scroll flex flex-col items-center justify-center px-gutter-lg py-gutter-xl">
        <section
          aria-labelledby="sign-in-title"
          className="w-full max-w-md rounded-lg bg-surface-container border border-outline p-gutter-xl shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)] flex flex-col gap-gutter-lg"
        >
          {/* Brand Lockup */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2" aria-label="Flowmingo">
              <div className="w-9 h-9 rounded bg-primary flex items-center justify-center text-on-primary shadow-[0_0_16px_-2px_rgba(249,115,22,0.5)] shrink-0">
                <FlamingoLogo className="w-6 h-6" />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-headline text-headline-md text-on-surface tracking-tight">
                  lowmingo
                </span>
                <span className="px-2 py-0.5 rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant">
                  {desktop ? 'Desktop' : 'Web'}
                </span>
              </div>
            </div>

            <UpdateStatusButton updater={updater} />
          </div>

          <header className="flex flex-col gap-1.5">
            <h1
              id="sign-in-title"
              className="font-headline text-headline-lg text-on-surface"
            >
              Masuk ke Flowmingo
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              Masuk dan hubungkan Google Drive untuk membuka serta menyinkronkan struktur fitur, Graph, dan Wiki pribadi Anda.
            </p>
          </header>

          {/* Primary Google Drive Sign-In Action */}
          <div className="flex flex-col gap-gutter-sm">
            <button
              id="google-drive-signin-btn"
              type="button"
              disabled={busy || !canClickGoogle}
              onClick={() => void onSignInDrive()}
              className="w-full inline-flex items-center justify-center gap-2 px-gutter-lg py-gutter-md rounded bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_20px_-4px_rgba(249,115,22,0.45)]"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {busy
                  ? 'Lanjutkan login di browser Anda…'
                  : 'Masuk dengan Google Drive'}
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 text-body-sm text-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
                <span>Folder privat My Drive/Flowmingo</span>
              </span>

              {desktop && (
                <button
                  type="button"
                  onClick={() => setShowConfigForm((v) => !v)}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-primary hover:underline cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  <span>{showConfigForm ? 'Tutup OAuth' : 'Atur OAuth'}</span>
                </button>
              )}
            </div>
          </div>

          {oauthStatus.configured && oauthStatus.clientIdPreview && (
            <div className="px-3 py-2 rounded bg-surface-container-low border border-outline font-code text-[11px] text-on-surface-variant flex items-center justify-between gap-2">
              <span className="truncate">
                OAuth aktif: {oauthStatus.clientIdPreview}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-success-container text-on-success-container uppercase text-[10px]">
                {oauthStatus.source}
              </span>
            </div>
          )}

          {!desktop && !webSignInConfigured && (
            <p className="font-body text-body-sm text-on-surface-variant" role="status">
              Google Web OAuth belum dikonfigurasi (
              <code className="font-code text-on-surface">
                VITE_FLOWMINGO_GOOGLE_WEB_CLIENT_ID
              </code>
              ). Masuk Google belum tersedia di build web ini.
            </p>
          )}

          {/* Optional Desktop OAuth Client ID Setup Form */}
          {desktop && showConfigForm && (
            <form
              onSubmit={handleSaveOAuthConfig}
              aria-label="Konfigurasi Google Desktop OAuth"
              className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-gutter-sm"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-title text-title-sm text-on-surface">
                  Konfigurasi Google Desktop OAuth
                </span>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Masukkan Client ID OAuth tipe <strong>Desktop app</strong> dari Google Cloud Console (izin <code>drive.file</code>).
                </span>
              </div>

              <div>
                <label
                  htmlFor="oauth-client-id"
                  className="block font-label text-label-sm text-on-surface-variant mb-1"
                >
                  Google Client ID
                </label>
                <input
                  id="oauth-client-id"
                  type="text"
                  required
                  value={clientIdInput}
                  onChange={(e) => setClientIdInput(e.target.value)}
                  placeholder="1234567890-xxxx.apps.googleusercontent.com"
                  className="w-full rounded bg-surface-container border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="oauth-client-secret"
                  className="block font-label text-label-sm text-on-surface-variant mb-1"
                >
                  Client Secret (opsional)
                </label>
                <input
                  id="oauth-client-secret"
                  type="password"
                  value={clientSecretInput}
                  onChange={(e) => setClientSecretInput(e.target.value)}
                  placeholder="GOCSPX-..."
                  className="w-full rounded bg-surface-container border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>

              <button
                type="submit"
                disabled={configBusy || !clientIdInput.trim()}
                className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-high border border-primary/60 text-on-surface font-label text-label-sm hover:border-primary cursor-pointer disabled:opacity-50"
              >
                <span>{configBusy ? 'Menyimpan…' : 'Simpan Konfigurasi OAuth'}</span>
              </button>
            </form>
          )}

          {configMsg && (
            <p
              className="rounded px-3 py-2 bg-success-container text-on-success-container border border-success/40 font-body text-body-sm"
              role="status"
            >
              {configMsg}
            </p>
          )}

          {combinedError && (
            <p
              className="rounded px-3 py-2 bg-error/15 text-error border border-error/40 font-body text-body-sm break-words"
              role="alert"
            >
              {combinedError}
            </p>
          )}

          {/* Dev-only local fallback (not shipped to users) */}
          {import.meta.env.DEV && onContinueLocal && (
          <div className="pt-gutter-sm border-t border-outline flex flex-col gap-gutter-sm">
            <button
              id="local-offline-btn"
              type="button"
              disabled={busy}
              onClick={() => void onContinueLocal?.()}
              className="w-full inline-flex items-center justify-center gap-2 px-gutter-md py-2 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary/60 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-50"
            >
              <HardDrive className="w-4 h-4" aria-hidden="true" />
              <span>Lanjut Mode Lokal (Offline)</span>
            </button>
            <p className="font-body text-body-sm text-on-surface-variant text-center">
              Khusus build pengembangan.
            </p>
          </div>
          )}
        </section>
      </main>

      <UpdateDialog updater={updater} />
    </div>
  );
}

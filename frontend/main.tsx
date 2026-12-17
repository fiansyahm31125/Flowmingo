import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/alata/latin-400.css';
import '@fontsource/instrument-sans/latin-400.css';
import '@fontsource/instrument-sans/latin-500.css';
import '@fontsource/instrument-sans/latin-600.css';
import '@fontsource/instrument-sans/latin-700.css';
import '@fontsource/source-code-pro/latin-400.css';
import '@fontsource/source-code-pro/latin-500.css';
import '@fontsource/source-code-pro/latin-600.css';
import './index.css';
import App from './App';
import { SignInView } from './components/SignInView';
import { UpdateDialog, useAppUpdate } from './components/UpdateNotice';
import type {
  AuthMode,
  FlowmingoWorkspaceState,
  GoogleAccountProfile,
} from './types/flowmingo';
import {
  backupBeforeUpdate,
  isDesktopRuntime,
  loadPersistedState,
} from './utils/desktop';
import {
  markLocalAuthMode,
  type RestoredAuthSession,
  restoreSavedSession,
  signInWithGoogleDrive,
} from './utils/driveAuth';
import { createInitialState } from './utils/flowmingo';
import { applyAppearanceToDocument, loadSavedAppearance } from './utils/themes';

applyAppearanceToDocument(loadSavedAppearance());

interface ActiveSession {
  mode: AuthMode;
  initialWorkspace: FlowmingoWorkspaceState;
  driveSession?: string;
  profile: GoogleAccountProfile | null;
  driveConnected?: boolean;
  driveError?: string;
}

function toActiveSession(res: RestoredAuthSession): ActiveSession {
  return {
    mode: res.mode,
    initialWorkspace: res.workspace,
    driveSession: res.driveSession,
    profile: res.profile,
    driveConnected: res.driveConnected,
    driveError: res.driveError,
  };
}

function FlowmingoShell() {
  const backupRef = useRef<(() => Promise<void>) | null>(null);
  const handleBeforeInstall = useCallback(async () => {
    if (backupRef.current) {
      await backupRef.current();
    } else {
      const local = await loadPersistedState();
      await backupBeforeUpdate(local ?? createInitialState());
    }
  }, []);

  const updater = useAppUpdate(handleBeforeInstall);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void restoreSavedSession()
      .then((restored) => {
        if (!active) return;
        if (restored) {
          setSession(toActiveSession(restored));
        }
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignInDrive() {
    setBusy(true);
    setError('');
    try {
      const res = await signInWithGoogleDrive();
      setSession({
        mode: 'drive',
        initialWorkspace: res.workspace,
        driveSession: res.session,
        profile: res.profile,
        driveConnected: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleContinueLocal() {
    setBusy(true);
    setError('');
    try {
      await markLocalAuthMode();
      const loaded = await loadPersistedState();
      setSession({
        mode: 'local',
        initialWorkspace: loaded ?? createInitialState(),
        profile: null,
        driveConnected: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (restoring) {
    return (
      <div className="h-screen flex items-center justify-center bg-surface text-on-surface-variant font-body text-body-sm">
        Memuat workspace Flowmingo…
      </div>
    );
  }

  if (!session) {
    return (
      <SignInView
        busy={busy}
        error={error}
        updater={updater}
        onSignInDrive={handleSignInDrive}
        onContinueLocal={handleContinueLocal}
      />
    );
  }

  return (
    <>
      <App
        initialWorkspace={session.initialWorkspace}
        authMode={session.mode}
        initialDriveSession={session.driveSession}
        initialProfile={session.profile}
        initialDriveConnected={session.driveConnected}
        initialDriveError={session.driveError}
        updater={updater}
        onRegisterBeforeUpdate={(fn) => {
          backupRef.current = fn;
        }}
        onLogout={() => {
          setSession(null);
          setError('');
        }}
      />
      <UpdateDialog updater={updater} />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FlowmingoShell />
  </StrictMode>,
);

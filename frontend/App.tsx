import { useCallback, useEffect, useRef, useState } from 'react';
import { StepAgentSelect } from './components/StepAgentSelect';
import { StepPrivacyPrompt } from './components/StepPrivacyPrompt';
import { TopBar } from './components/TopBar';
import { UpdateDialog, useAppUpdate } from './components/UpdateNotice';
import { WizardStepper } from './components/WizardStepper';
import { WorkspaceView } from './components/WorkspaceView';
import { SAMPLE_DEMO_PROJECT } from './data/agents';
import type {
  AgentId,
  CodingSessionEntry,
  FlowmingoPersistedState,
  PrivacyMode,
  ProjectScanResult,
  WizardStep,
} from './types/flowmingo';
import {
  backupBeforeUpdate,
  loadPersistedState,
  savePersistedState,
} from './utils/desktop';
import { createInitialState } from './utils/flowmingo';

export default function App() {
  const [state, setState] = useState<FlowmingoPersistedState>(createInitialState);
  const [hydrated, setHydrated] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    let active = true;
    void loadPersistedState().then((loaded) => {
      if (!active) return;
      if (loaded) {
        setState((prev) => ({ ...prev, ...loaded }));
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void savePersistedState(state);
  }, [state, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const onBeforeUnload = () => {
      void savePersistedState(stateRef.current);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hydrated]);

  const handleBeforeUpdateInstall = useCallback(async () => {
    await backupBeforeUpdate(stateRef.current);
  }, []);

  const updater = useAppUpdate(handleBeforeUpdateInstall);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  const handleSelectAgent = (agent: AgentId) => {
    setState((prev) => ({ ...prev, selectedAgent: agent }));
  };

  const handleSelectMode = (mode: PrivacyMode) => {
    setState((prev) => ({ ...prev, privacyMode: mode }));
  };

  const handleSelectStep = (step: WizardStep) => {
    if (step === 3 && !state.projectScan) return;
    setState((prev) => ({ ...prev, wizardStep: step }));
  };

  const handleUpdateScan = (scan: ProjectScanResult) => {
    const defaultPins = scan.files.slice(0, 4).map((f) => f.relativePath);
    setState((prev) => ({
      ...prev,
      projectScan: scan,
      pinnedFiles:
        prev.projectScan?.rootPath === scan.rootPath && prev.pinnedFiles.length > 0
          ? prev.pinnedFiles
          : defaultPins,
    }));
  };

  const handleTogglePinFile = (relativePath: string) => {
    setState((prev) => {
      const exists = prev.pinnedFiles.includes(relativePath);
      const nextPins = exists
        ? prev.pinnedFiles.filter((p) => p !== relativePath)
        : [...prev.pinnedFiles, relativePath];
      return { ...prev, pinnedFiles: nextPins };
    });
  };

  const handleCreateSession = (entry: CodingSessionEntry) => {
    setState((prev) => ({
      ...prev,
      sessions: [entry, ...prev.sessions],
    }));
  };

  const handleToggleSessionStep = (sessionId: string, stepId: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.id !== sessionId
          ? s
          : {
              ...s,
              steps: s.steps.map((st) =>
                st.id === stepId ? { ...st, done: !st.done } : st,
              ),
            },
      ),
    }));
  };

  const handleResetWizard = () => {
    setState((prev) => ({
      ...prev,
      wizardStep: 1,
    }));
    announce('Kembali ke langkah 1: Pilih Agent');
  };

  const activeScan = state.projectScan ?? SAMPLE_DEMO_PROJECT;
  const isWorkspace = state.wizardStep === 3;

  return (
    <div className="min-h-screen flex flex-col justify-between bg-surface text-on-surface">
      <TopBar
        wizardStep={state.wizardStep}
        projectName={state.projectScan?.projectName ?? null}
        hasSyncedProject={state.projectScan !== null}
        updater={updater}
        onResetWizard={handleResetWizard}
        onJumpToStep={handleSelectStep}
      />

      <main
        className={`flex-1 flex flex-col items-center px-gutter-xl ${
          isWorkspace ? 'py-gutter-xl justify-start' : 'py-section justify-center'
        }`}
      >
        <div
          className={`w-full flex flex-col gap-gutter-xl ${
            isWorkspace ? 'max-w-6xl flex-1' : 'max-w-2xl'
          }`}
        >
          <WizardStepper
            currentStep={state.wizardStep}
            hasSyncedProject={state.projectScan !== null}
            onSelectStep={handleSelectStep}
          />

          {state.wizardStep === 1 && (
            <StepAgentSelect
              selectedAgent={state.selectedAgent}
              privacyMode={state.privacyMode}
              onSelectAgent={handleSelectAgent}
              onSelectMode={handleSelectMode}
              onContinue={() => setState((prev) => ({ ...prev, wizardStep: 2 }))}
              onAnnounce={announce}
            />
          )}

          {state.wizardStep === 2 && (
            <StepPrivacyPrompt
              selectedAgent={state.selectedAgent}
              privacyMode={state.privacyMode}
              projectScan={state.projectScan}
              extraContextNote={state.extraContextNote}
              customIgnorePatterns={state.customIgnorePatterns}
              onSelectMode={handleSelectMode}
              onUpdateProjectScan={handleUpdateScan}
              onUpdateExtraNote={(note) =>
                setState((prev) => ({ ...prev, extraContextNote: note }))
              }
              onBack={() => setState((prev) => ({ ...prev, wizardStep: 1 }))}
              onConnect={() =>
                setState((prev) => ({
                  ...prev,
                  projectScan: prev.projectScan ?? SAMPLE_DEMO_PROJECT,
                  pinnedFiles:
                    prev.pinnedFiles.length > 0
                      ? prev.pinnedFiles
                      : SAMPLE_DEMO_PROJECT.files.slice(0, 4).map((f) => f.relativePath),
                  wizardStep: 3,
                }))
              }
              onAnnounce={announce}
            />
          )}

          {state.wizardStep === 3 && (
            <WorkspaceView
              selectedAgent={state.selectedAgent}
              privacyMode={state.privacyMode}
              projectScan={activeScan}
              pinnedFiles={state.pinnedFiles}
              extraContextNote={state.extraContextNote}
              sessions={state.sessions}
              onTogglePinFile={handleTogglePinFile}
              onUpdateProjectScan={handleUpdateScan}
              onCreateSession={handleCreateSession}
              onToggleSessionStep={handleToggleSessionStep}
              onChangeAgent={() => setState((prev) => ({ ...prev, wizardStep: 1 }))}
              onTogglePrivacyMode={(mode) => {
                handleSelectMode(mode);
                if (state.projectScan) {
                  setState((prev) => ({
                    ...prev,
                    privacyMode: mode,
                    projectScan: prev.projectScan ? { ...prev.projectScan, mode } : null,
                  }));
                }
              }}
              onAnnounce={announce}
            />
          )}
        </div>
      </main>

      <UpdateDialog updater={updater} />

      <div aria-live="polite" aria-atomic="true" className="sr-only-live">
        {announcement}
      </div>
    </div>
  );
}

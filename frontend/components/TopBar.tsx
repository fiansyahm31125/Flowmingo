import { RotateCcw, X } from 'lucide-react';
import type { WizardStep } from '../types/flowmingo';
import { FlamingoLogo } from './FlamingoLogo';
import { type AppUpdateState, UpdateStatusButton } from './UpdateNotice';
import { WindowTitleControls } from './WindowTitleControls';

interface TopBarProps {
  wizardStep: WizardStep;
  projectName: string | null;
  hasSyncedProject: boolean;
  updater?: AppUpdateState;
  onResetWizard: () => void;
  onJumpToStep: (step: WizardStep) => void;
}

export function TopBar({
  wizardStep,
  projectName,
  hasSyncedProject,
  updater,
  onResetWizard,
  onJumpToStep,
}: TopBarProps) {
  const pillLabel =
    wizardStep === 3 && projectName ? `${projectName} · Terhubung` : 'Sync Codebase';

  return (
    <header className="w-full border-b border-outline bg-surface-container-low/90 shrink-0 select-none">
      <div className="w-full max-w-6xl mx-auto px-gutter-xl py-gutter-md flex items-center justify-between gap-gutter-lg">
        <div
          data-tauri-drag-region
          aria-label="Flowmingo"
          className="flex items-center gap-1.5 min-w-0 flex-1 cursor-default"
        >
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-on-primary shadow-[0_0_16px_-2px_rgba(249,115,22,0.5)] shrink-0">
            <FlamingoLogo className="w-[22px] h-[22px]" />
          </div>
          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="sr-only-live">Flowmingo</span>
            <span
              aria-hidden="true"
              className="font-headline text-headline-md text-on-surface tracking-tight"
            >
              lowmingo
            </span>
            <span className="px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant truncate">
              {pillLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm shrink-0">
          {hasSyncedProject && wizardStep !== 3 && (
            <button
              type="button"
              onClick={() => onJumpToStep(3)}
              className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change ease-state-change cursor-pointer"
            >
              Buka Workspace
            </button>
          )}

          {updater && <UpdateStatusButton updater={updater} />}

          <button
            type="button"
            onClick={onResetWizard}
            aria-label={wizardStep === 3 ? 'Mulai ulang wizard sinkronisasi' : 'Tutup atau ulangi wizard'}
            title={wizardStep === 3 ? 'Sinkronisasi Proyek Baru' : 'Reset Wizard'}
            className="inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface hover:border-outline-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change ease-state-change cursor-pointer"
          >
            {wizardStep === 3 ? (
              <RotateCcw className="w-[17px] h-[17px]" aria-hidden="true" />
            ) : (
              <X className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
          </button>

          <WindowTitleControls />
        </div>
      </div>
    </header>
  );
}

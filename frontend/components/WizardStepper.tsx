import { Check } from 'lucide-react';
import type { WizardStep } from '../types/flowmingo';

interface WizardStepperProps {
  currentStep: WizardStep;
  hasSyncedProject: boolean;
  onSelectStep: (step: WizardStep) => void;
}

const STEPS: { step: WizardStep; label: string }[] = [
  { step: 1, label: '1. Pilih Agent' },
  { step: 2, label: '2. Mode Privasi & Prompt' },
  { step: 3, label: '3. Tersambung' },
];

export function WizardStepper({
  currentStep,
  hasSyncedProject,
  onSelectStep,
}: WizardStepperProps) {
  return (
    <nav aria-label="Langkah sinkronisasi codebase" className="w-full">
      <ol className="flex flex-wrap items-center justify-between gap-gutter-sm sm:gap-gutter-md">
        {STEPS.map(({ step, label }) => {
          const isActive = currentStep === step;
          const isCompleted = currentStep > step || (step === 3 && hasSyncedProject && currentStep === 3);
          const isClickable = step < currentStep || (step === 3 && hasSyncedProject) || step <= 2;

          const containerClasses = isActive
            ? 'bg-burnt-orange-tint/50 border-primary/60'
            : isCompleted
              ? 'bg-success-container/50 border-success/40 hover:border-success/70'
              : 'bg-surface-container border-outline hover:border-outline-variant';

          const badgeClasses = isActive
            ? 'bg-primary text-on-primary'
            : isCompleted
              ? 'bg-success text-on-success'
              : 'bg-surface-container-high text-on-surface-variant';

          const textClasses = isActive
            ? 'text-primary'
            : isCompleted
              ? 'text-on-success-container'
              : 'text-on-surface-variant';

          return (
            <li key={step} className="shrink-0">
              <button
                type="button"
                disabled={!isClickable}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => isClickable && onSelectStep(step)}
                className={`flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-full border transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${containerClasses} ${
                  isClickable ? 'cursor-pointer' : 'cursor-default opacity-80'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 shrink-0 rounded-full font-label text-label-md ${badgeClasses}`}
                >
                  {isCompleted && !isActive ? (
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                  ) : (
                    <span>{step}</span>
                  )}
                </span>
                <span className={`font-label text-label-md ${textClasses}`}>{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

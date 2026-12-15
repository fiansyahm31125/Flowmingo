import { Palette, X } from 'lucide-react';
import {
  type AppearanceSettings,
  COLOR_MODES,
  STYLES,
} from '../utils/themes';

interface AppearanceModalProps {
  open: boolean;
  appearance: AppearanceSettings;
  onChange: (next: AppearanceSettings) => void;
  onClose: () => void;
}

export function AppearanceModal({
  open,
  appearance,
  onChange,
  onClose,
}: AppearanceModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="appearance-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-gutter-lg"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[86vh] overflow-y-auto flow-scroll rounded-lg border border-outline-variant bg-surface-container p-gutter-xl text-on-surface shadow-[0_24px_56px_-12px_rgba(0,0,0,0.8)] flex flex-col gap-gutter-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-gutter-sm border-b border-outline">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-primary" aria-hidden="true" />
            <h2
              id="appearance-settings-title"
              className="font-headline text-headline-md text-on-surface"
            >
              Appearance / Tampilan
            </h2>
          </div>
          <button
            type="button"
            aria-label="Tutup pengaturan tampilan"
            onClick={onClose}
            className="p-1 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Color Mode */}
        <fieldset className="flex flex-col gap-2">
          <legend className="font-title text-title-sm text-on-surface">
            Mode Warna (Color Mode)
          </legend>
          <div className="inline-grid grid-cols-2 gap-1.5 rounded-md border border-outline bg-surface-container-low p-1 w-full sm:w-64">
            {COLOR_MODES.map(({ value, label }) => {
              const checked = appearance.mode === value;
              return (
                <label
                  key={value}
                  className={`flex items-center justify-center gap-2 rounded px-3 py-2 font-label text-label-md cursor-pointer transition-colors ${
                    checked
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <input
                    type="radio"
                    name="flowmingo-color-mode"
                    value={value}
                    checked={checked}
                    onChange={() => onChange({ ...appearance, mode: value })}
                    className="sr-only"
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Style Presets */}
        <fieldset className="flex flex-col gap-2">
          <legend className="font-title text-title-sm text-on-surface">
            Gaya Tema (Style)
          </legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {STYLES.map(({ value, label, swatchDark, swatchLight }) => {
              const checked = appearance.style === value;
              const [bg, card, accent] =
                appearance.mode === 'light' ? swatchLight : swatchDark;
              return (
                <label
                  key={value}
                  className={`cursor-pointer rounded-md border p-2.5 flex flex-col gap-2 transition-colors ${
                    checked
                      ? 'border-primary bg-surface-container-high ring-1 ring-primary'
                      : 'border-outline bg-surface-container-low hover:border-outline-variant'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="h-14 rounded border border-white/10 p-1.5 flex gap-1.5"
                    style={{ backgroundColor: bg }}
                  >
                    <div
                      className="w-1/4 rounded-sm"
                      style={{ backgroundColor: card }}
                    />
                    <div
                      className="flex-1 rounded-sm p-1.5 flex flex-col justify-between"
                      style={{ backgroundColor: card }}
                    >
                      <div
                        className="h-1.5 w-2/3 rounded-full"
                        style={{ backgroundColor: accent }}
                      />
                      <div className="flex gap-1">
                        <div className="h-1 w-1/2 rounded-full bg-current opacity-25" />
                        <div className="h-1 w-1/3 rounded-full bg-current opacity-25" />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-label text-label-sm text-on-surface truncate">
                      {label}
                    </span>
                    <input
                      type="radio"
                      name="flowmingo-style"
                      value={value}
                      checked={checked}
                      onChange={() => onChange({ ...appearance, style: value })}
                      className="accent-primary shrink-0"
                    />
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex justify-end pt-2 border-t border-outline">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}

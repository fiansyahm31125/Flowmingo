export const COLOR_MODES = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
] as const;

export const STYLES = [
  {
    value: 'flowmingo',
    label: 'Flowmingo Navy',
    defaultMode: 'dark',
    swatchDark: ['#0A1128', '#131B2E', '#F97316'],
    swatchLight: ['#F6F8FC', '#FFFFFF', '#EA580C'],
  },
  {
    value: 'obsidian',
    label: 'Obsidian Violet',
    defaultMode: 'dark',
    swatchDark: ['#11111B', '#1E1E2E', '#A78BFA'],
    swatchLight: ['#F7F5FF', '#FFFFFF', '#7C3AED'],
  },
  {
    value: 'minimalism',
    label: 'Minimalism Slate',
    defaultMode: 'dark',
    swatchDark: ['#0F172A', '#1E293B', '#38BDF8'],
    swatchLight: ['#F8FAFC', '#FFFFFF', '#0284C7'],
  },
  {
    value: 'forest',
    label: 'Forest Mint',
    defaultMode: 'dark',
    swatchDark: ['#071A15', '#0F2922', '#22C55E'],
    swatchLight: ['#F3FAF7', '#FFFFFF', '#16A34A'],
  },
  {
    value: 'terminal',
    label: 'Terminal Mono',
    defaultMode: 'dark',
    swatchDark: ['#090D0A', '#121A14', '#4ADE80'],
    swatchLight: ['#F4F6F4', '#FFFFFF', '#15803D'],
  },
  {
    value: 'rose',
    label: 'Flamingo Rose',
    defaultMode: 'dark',
    swatchDark: ['#1A0D16', '#281523', '#FB7185'],
    swatchLight: ['#FFF5F7', '#FFFFFF', '#E11D48'],
  },
] as const;

export type ColorMode = (typeof COLOR_MODES)[number]['value'];
export type VisualStyle = (typeof STYLES)[number]['value'];

export interface AppearanceSettings {
  mode: ColorMode;
  style: VisualStyle;
}

const STORAGE_KEY = 'flowmingo.appearance.v1';

export function resolveAppearance(
  saved?: Partial<AppearanceSettings> | null,
): AppearanceSettings {
  const style = STYLES.find((s) => s.value === saved?.style);
  const mode = COLOR_MODES.find((m) => m.value === saved?.mode);
  return {
    mode: mode?.value ?? style?.defaultMode ?? 'dark',
    style: style?.value ?? 'flowmingo',
  };
}

export function loadSavedAppearance(): AppearanceSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return resolveAppearance();
    return resolveAppearance(JSON.parse(raw) as Partial<AppearanceSettings>);
  } catch {
    return resolveAppearance();
  }
}

export function saveAppearance(next: AppearanceSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyAppearanceToDocument(appearance: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.mode = appearance.mode;
  root.dataset.style = appearance.style;
  root.classList.toggle('dark', appearance.mode === 'dark');
}

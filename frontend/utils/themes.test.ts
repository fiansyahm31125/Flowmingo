import { describe, expect, it } from 'vitest';
import { COLOR_MODES, resolveAppearance, STYLES } from './themes';

describe('Appearance theme resolver', () => {
  it('defaults to dark mode and flowmingo style when unset or invalid', () => {
    expect(resolveAppearance()).toEqual({ mode: 'dark', style: 'flowmingo' });
    expect(resolveAppearance(null)).toEqual({ mode: 'dark', style: 'flowmingo' });
    expect(
      resolveAppearance({
        mode: 'invalid' as 'dark',
        style: 'unknown' as 'flowmingo',
      }),
    ).toEqual({ mode: 'dark', style: 'flowmingo' });
  });

  it('preserves valid light/dark mode and all 6 style presets', () => {
    expect(COLOR_MODES.map((m) => m.value)).toEqual(['dark', 'light']);
    expect(STYLES.length).toBe(6);

    for (const style of STYLES) {
      expect(resolveAppearance({ mode: 'light', style: style.value })).toEqual({
        mode: 'light',
        style: style.value,
      });
      expect(resolveAppearance({ mode: 'dark', style: style.value })).toEqual({
        mode: 'dark',
        style: style.value,
      });
    }
  });
});

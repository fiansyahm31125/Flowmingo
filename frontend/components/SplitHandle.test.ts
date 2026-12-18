import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSplitSize, saveSplitSize } from './SplitHandle';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SplitHandle size persistence', () => {
  it('saves and restores clamped sidebar sizes', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });

    const key = 'test.split.width.v1';
    expect(loadSplitSize(key, 280, 200, 580)).toBe(280);

    saveSplitSize(key, 364.4);
    expect(loadSplitSize(key, 280, 200, 580)).toBe(364);

    saveSplitSize(key, 999);
    expect(loadSplitSize(key, 280, 200, 580)).toBe(580);

    saveSplitSize(key, 50);
    expect(loadSplitSize(key, 280, 200, 580)).toBe(200);
  });

  it('falls back safely when storage value is invalid', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => 'not-a-number',
        setItem: () => {},
      },
    });
    expect(loadSplitSize('bad.key', 300, 200, 580)).toBe(300);
  });
});

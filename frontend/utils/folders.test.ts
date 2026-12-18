import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFolderTree,
  collectOrderedFolderPaths,
  listAncestorPaths,
  loadCollapsedFolders,
  normalizeFolderPath,
  remapCollapsedFolders,
  remapNestedPath,
  removeCollapsedFolders,
  saveCollapsedFolders,
} from './folders';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('nested folders helper', () => {
  it('normalizes Windows/Unix slashes and trims extra separators', () => {
    expect(normalizeFolderPath(' \\UI\\\\Design//Tokens/ ')).toBe('UI/Design/Tokens');
    expect(normalizeFolderPath('///')).toBe('');
  });

  it('builds recursive tree with parent totals and ancestor discovery', () => {
    expect(listAncestorPaths('UI/Design/Tokens')).toEqual([
      'UI',
      'UI/Design',
      'UI/Design/Tokens',
    ]);

    const paths = collectOrderedFolderPaths(['Docs/Guides'], ['Docs/Guides/Auth']);
    expect(paths).toEqual(['Docs', 'Docs/Guides', 'Docs/Guides/Auth']);

    const items = new Map<string, string[]>([
      ['Docs', ['intro']],
      ['Docs/Guides/Auth', ['oauth', 'jwt']],
    ]);
    const tree = buildFolderTree(paths, items);
    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe('Docs');
    expect(tree[0].totalCount).toBe(3);
    expect(tree[0].children[0].children[0].name).toBe('Auth');
    expect(tree[0].children[0].children[0].totalCount).toBe(2);
  });

  it('remaps nested prefix safely without touching sibling names', () => {
    expect(remapNestedPath('UI/Design', 'UI', 'Frontend')).toBe('Frontend/Design');
    expect(remapNestedPath('UI-Kit/Design', 'UI', 'Frontend')).toBe('UI-Kit/Design');
  });

  it('persists, remaps, and prunes collapsed folder state safely', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });

    const key = 'test.collapsed.v1';
    saveCollapsedFolders(key, {
      'UI': true,
      'UI/Design': true,
      'Develop': false,
      '': true,
    });
    expect(loadCollapsedFolders(key)).toEqual({
      UI: true,
      'UI/Design': true,
    });

    const remapped = remapCollapsedFolders(loadCollapsedFolders(key), 'UI', 'Frontend');
    expect(remapped).toEqual({
      Frontend: true,
      'Frontend/Design': true,
    });

    expect(removeCollapsedFolders(remapped, 'Frontend')).toEqual({});
  });
});

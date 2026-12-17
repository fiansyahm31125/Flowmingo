import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  collectOrderedFolderPaths,
  listAncestorPaths,
  normalizeFolderPath,
  remapNestedPath,
} from './folders';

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
});

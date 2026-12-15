import { describe, expect, it } from 'vitest';
import { STARTER_FEATURES } from '../data/starterWorkspace';
import type { FeatureItem } from '../types/flowmingo';
import {
  buildFeatureTree,
  computeFeatureTimeline,
  filterFeatures,
  filterFeatureTree,
  flattenFeatureOptions,
  getFeatureAncestors,
  getFeatureProgress,
  nextFeatureStatus,
  wouldCreateCycle,
} from './flowmingo';

describe('flowmingo feature helpers', () => {
  it('cycles feature status cleanly: belum -> proses -> selesai -> belum', () => {
    expect(nextFeatureStatus('belum')).toBe('proses');
    expect(nextFeatureStatus('proses')).toBe('selesai');
    expect(nextFeatureStatus('selesai')).toBe('belum');
  });

  it('computes accurate feature completion counts and percentage', () => {
    const stats = getFeatureProgress(STARTER_FEATURES);
    expect(stats.total).toBe(9);
    expect(stats.done).toBe(5);
    expect(stats.inProgress).toBe(3);
    expect(stats.todo).toBe(1);
    expect(stats.percent).toBe(56);
  });

  it('filters flat features by query, status, and module', () => {
    const uiProses = filterFeatures(STARTER_FEATURES, '', 'proses', 'UI');
    expect(uiProses.map((f) => f.id)).toEqual([
      'manajemen-fitur-proyek',
      'graph-pengetahuan',
    ]);

    const byFile = filterFeatures(STARTER_FEATURES, 'mcp.rs', 'semua', 'semua');
    expect(byFile.map((f) => f.id)).toEqual(['sistem-mcp-hub', 'server-mcp-lokal']);
  });

  it('builds a root -> sub-feature tree with rolled-up subtree stats and ancestors', () => {
    const tree = buildFeatureTree(STARTER_FEATURES);
    expect(tree.map((n) => n.feature.id)).toEqual([
      'sistem-mcp-hub',
      'manajemen-fitur-proyek',
      'basis-pengetahuan-obsidian',
    ]);
    expect(tree[0].children.map((c) => c.feature.id)).toEqual([
      'server-mcp-lokal',
      'autentikasi-api-token',
    ]);
    expect(tree[0].subtreeStats).toEqual({
      total: 2,
      done: 2,
      inProgress: 0,
      todo: 0,
    });
    expect(tree[1].subtreeStats).toEqual({
      total: 2,
      done: 1,
      inProgress: 0,
      todo: 1,
    });
    expect(tree[1].children[0].parentTitle).toBe('Manajemen Pohon Fitur & Progres');
    expect(tree[1].children[0].ancestorTitles).toEqual([
      'Manajemen Pohon Fitur & Progres',
    ]);
  });

  it('retains parent root context when filtering matching sub-features', () => {
    const filtered = filterFeatureTree(STARTER_FEATURES, '', 'belum', 'semua');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].feature.id).toBe('manajemen-fitur-proyek');
    expect(filtered[0].matchedDirectly).toBe(false);
    expect(filtered[0].children.map((c) => c.feature.id)).toEqual([
      'ekspor-ringkasan-sprint',
    ]);
    expect(filtered[0].children[0].matchedDirectly).toBe(true);
  });

  it('guards against orphans, cycles, and formats indented parent options', () => {
    const base: FeatureItem[] = [
      {
        id: 'root-a',
        title: 'Root A',
        description: '',
        module: 'Core',
        status: 'proses',
        parentId: null,
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'child-a',
        title: 'Child A',
        description: '',
        module: 'Core',
        status: 'belum',
        parentId: 'root-a',
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'orphan-b',
        title: 'Orphan B',
        description: '',
        module: 'Core',
        status: 'belum',
        parentId: 'missing-parent',
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ];

    expect(wouldCreateCycle('root-a', 'child-a', base)).toBe(true);
    expect(wouldCreateCycle('root-a', 'root-a', base)).toBe(true);
    expect(wouldCreateCycle('orphan-b', 'child-a', base)).toBe(false);
    expect(getFeatureAncestors('child-a', base).map((f) => f.id)).toEqual(['root-a']);

    const tree = buildFeatureTree(base);
    expect(tree.map((n) => n.feature.id)).toEqual(['root-a', 'orphan-b']);

    const opts = flattenFeatureOptions(base);
    expect(opts.map((o) => ({ id: o.id, depth: o.depth }))).toEqual([
      { id: 'root-a', depth: 0 },
      { id: 'child-a', depth: 1 },
      { id: 'orphan-b', depth: 0 },
    ]);
  });

  it('computes earliest and latest timeline across checklist start/due dates and descendant sub-features', () => {
    const items: FeatureItem[] = [
      {
        id: 'epic-1',
        title: 'Epic 1',
        description: '',
        module: 'Core',
        status: 'proses',
        parentId: null,
        startDate: '2026-12-10',
        checklist: [
          {
            id: 'c1',
            text: 'Desain awal',
            done: true,
            startDate: '2026-12-05',
            dueDate: '2026-12-08',
          },
        ],
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'sub-1',
        title: 'Sub 1',
        description: '',
        module: 'Core',
        status: 'belum',
        parentId: 'epic-1',
        startDate: '2026-12-12',
        dueDate: '2026-12-20',
        checklist: [
          {
            id: 'c2',
            text: 'QA akhir',
            done: false,
            startDate: '2026-12-18',
            dueDate: '2026-12-25',
          },
        ],
        files: [],
        relatedFeatureIds: [],
        source: 'user',
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ];

    const tl = computeFeatureTimeline('epic-1', items);
    expect(tl.earliestDate).toBe('2026-12-05');
    expect(tl.latestDate).toBe('2026-12-25');
    expect(tl.subtaskEarliest).toBe('2026-12-05');
    expect(tl.subtaskLatest).toBe('2026-12-25');
    expect(tl.durationDays).toBe(21);
    expect(tl.fromSubtasks).toBe(true);
  });
});

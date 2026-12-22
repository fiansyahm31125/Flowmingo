import { describe, expect, it } from 'vitest';
import type { ScreenItem } from '../types/flowmingo';
import {
  buildFeatureFromScreen,
  buildScreenTree,
  clampPercent,
  formatPlanningSpecMarkdown,
  getAssetImageUrl,
  getPlanningEdges,
  isSafeAssetUrl,
  parseFigmaFrameUrl,
  removeScreenCascade,
  renumberAnnotations,
} from './planning';

function makeScreen(overrides: Partial<ScreenItem>): ScreenItem {
  return {
    id: 'scr_1',
    projectId: 'proj_1',
    module: 'Users',
    type: 'page',
    title: 'Daftar User',
    slug: 'daftar-user',
    parentScreenId: null,
    route: '/users',
    triggerLabel: null,
    summary: 'Daftar seluruh user.',
    status: 'approved',
    priority: 'tinggi',
    tags: ['admin'],
    featureIds: [],
    wikiSlug: null,
    dataContract: 'GET /api/users',
    acceptanceCriteria: [{ id: 'ac_1', text: 'Empty state tampil', done: false }],
    assets: [],
    position: { x: 40, y: 40 },
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
    ...overrides,
  };
}

describe('planning helpers', () => {
  it('builds nested screen tree and automatic edges from parent and pin targets', () => {
    const page = makeScreen({
      id: 'scr_page',
      title: 'Users Page',
      assets: [
        {
          id: 'ast_1',
          screenId: 'scr_page',
          label: 'Default',
          state: 'default',
          viewport: 'desktop',
          sourceType: 'url',
          externalUrl: 'https://example.com/mock.png',
          isPrimary: true,
          order: 1,
          annotations: [
            {
              id: 'ann_1',
              assetId: 'ast_1',
              number: 1,
              x: 80,
              y: 20,
              label: 'Tambah User',
              elementType: 'button',
              behavior: 'Buka modal tambah user',
              targetScreenId: 'scr_modal',
            },
          ],
        },
      ],
    });
    const modal = makeScreen({
      id: 'scr_modal',
      type: 'modal',
      title: 'Create User Modal',
      parentScreenId: 'scr_page',
      triggerLabel: '+ Tambah User',
    });

    const tree = buildScreenTree([page, modal]);
    expect(tree).toHaveLength(1);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].screen.id).toBe('scr_modal');

    const edges = getPlanningEdges([page, modal]);
    expect(edges).toHaveLength(2);
    expect(edges.some((e) => e.kind === 'parent' && e.source === 'scr_page' && e.target === 'scr_modal')).toBe(true);
    expect(edges.some((e) => e.kind === 'action' && e.label?.includes('Tambah User'))).toBe(true);
  });

  it('cleans dangling parentScreenId and targetScreenId on cascade delete', () => {
    const page = makeScreen({
      id: 'scr_page',
      assets: [
        {
          id: 'ast_1',
          screenId: 'scr_page',
          label: 'Default',
          state: 'default',
          viewport: 'desktop',
          sourceType: 'url',
          isPrimary: true,
          order: 1,
          annotations: [
            {
              id: 'ann_1',
              assetId: 'ast_1',
              number: 1,
              x: 50,
              y: 50,
              label: 'Open',
              elementType: 'button',
              behavior: 'open',
              targetScreenId: 'scr_modal',
            },
          ],
        },
      ],
    });
    const modal = makeScreen({ id: 'scr_modal', parentScreenId: 'scr_page' });
    const child = makeScreen({
      id: 'scr_child',
      parentScreenId: 'scr_modal',
      flowLinks: [{ id: 'flw_1', targetScreenId: 'scr_modal', label: 'Kembali' }],
    });

    const after = removeScreenCascade([page, modal, child], 'scr_modal');
    expect(after).toHaveLength(2);
    expect(after.find((s) => s.id === 'scr_child')?.parentScreenId).toBeNull();
    expect(after.find((s) => s.id === 'scr_child')?.flowLinks).toEqual([]);
    expect(after.find((s) => s.id === 'scr_page')?.assets[0].annotations[0].targetScreenId).toBeNull();
  });

  it('includes manual flowLinks in graph edges and markdown spec export', () => {
    const a = makeScreen({
      id: 'scr_a',
      title: 'Onboard',
      flowLinks: [{ id: 'flw_1', targetScreenId: 'scr_b', label: 'Lanjut' }],
    });
    const b = makeScreen({ id: 'scr_b', title: 'Topic Settings' });

    const edges = getPlanningEdges([a, b]);
    expect(edges).toContainEqual({
      id: 'flow:scr_a->scr_b:flw_1',
      source: 'scr_a',
      target: 'scr_b',
      kind: 'flow',
      label: 'Lanjut',
      linkId: 'flw_1',
    });

    const md = formatPlanningSpecMarkdown(a, [a, b]);
    expect(md).toContain('## Alur Navigasi (Flow Board)');
    expect(md).toContain('**Topic Settings**');
    expect(md).toContain('Lanjut');
  });

  it('renumbers annotations, clamps coordinates, and validates safe asset urls', () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(145.2)).toBe(100);
    expect(clampPercent(33.37)).toBe(33.4);

    const renumbered = renumberAnnotations([
      { id: 'a', assetId: 'ast', number: 5, x: 10, y: 10, label: 'A', elementType: 'button', behavior: '' },
      { id: 'b', assetId: 'ast', number: 9, x: 20, y: 20, label: 'B', elementType: 'input', behavior: '' },
    ]);
    expect(renumbered.map((r) => r.number)).toEqual([1, 2]);

    expect(isSafeAssetUrl('https://example.com/a.png')).toBe(true);
    expect(isSafeAssetUrl('data:image/webp;base64,AAAA')).toBe(true);
    expect(isSafeAssetUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAssetUrl('data:image/svg+xml;base64,AAAA')).toBe(false);

    expect(
      parseFigmaFrameUrl(
        'https://www.figma.com/design/AbCdEf123/App?node-id=123-456&t=xyz',
      ),
    ).toEqual({ fileKey: 'AbCdEf123', nodeId: '123:456' });
    expect(parseFigmaFrameUrl('https://evil.com/design/abc?node-id=1-2')).toBeNull();
  });

  it('exports handoff markdown and converts screen to feature idempotently', () => {
    const screen = makeScreen({
      id: 'scr_users',
      title: 'Users Page',
      featureIds: ['feat_existing'],
      assets: [
        {
          id: 'ast_1',
          screenId: 'scr_users',
          label: 'Default Desktop',
          state: 'default',
          viewport: 'desktop',
          sourceType: 'url',
          externalUrl: 'https://example.com/users.png',
          isPrimary: true,
          order: 1,
          annotations: [
            {
              id: 'ann_1',
              assetId: 'ast_1',
              number: 1,
              x: 86.5,
              y: 14.2,
              label: 'Tombol Simpan',
              elementType: 'button',
              behavior: 'Simpan data user',
              validation: 'Email wajib valid',
              apiRef: 'POST /api/users',
            },
          ],
        },
      ],
    });

    const md = formatPlanningSpecMarkdown(screen, [screen]);
    expect(md).toContain('# [PAGE] Users Page');
    expect(md).toContain('Before (Figma):');
    expect(md).toContain('After (Hasil Kodingan):');
    expect(md).toContain('Tombol Simpan');
    expect(md).toContain('POST /api/users');
    expect(md).toContain('Empty state tampil');

    const beforeOnlyAsset = {
      ...screen.assets[0],
      afterDataUrl: 'data:image/webp;base64,BBBB',
      afterSourceType: 'upload' as const,
    };
    expect(getAssetImageUrl(beforeOnlyAsset, 'before')).toBe('https://example.com/users.png');
    expect(getAssetImageUrl(beforeOnlyAsset, 'after')).toBe('data:image/webp;base64,BBBB');

    const feat = buildFeatureFromScreen(screen, null);
    expect(feat.title).toBe('Users Page');
    expect(feat.checklist).toHaveLength(1);
    expect(feat.status).toBe('proses');
  });
});

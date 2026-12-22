import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain ESM script without type declarations
import { handleLocalJsonRpc } from '../../mcp/flowmingo-core.mjs';
import catalog from '../../mcp/tools.json';

type Json = Record<string, any>;

function call(state: Json, name: string, args: Json = {}) {
  return handleLocalJsonRpc(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    state,
  ).result;
}

function listed(state: Json): string[] {
  return handleLocalJsonRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, state).result.tools.map(
    (t: Json) => t.name,
  );
}

describe('flowmingo-mcp stdio bridge', () => {
  it('has a handler for every tool in tools.json', () => {
    for (const tool of catalog.tools) {
      const state: Json = {};
      const res = call(state, tool.name);
      const text = res.content?.[0]?.text ?? '';
      expect(text, tool.name).not.toContain('Tool MCP tidak dikenal');
    }
  });

  it('filters tools/list and denies disabled scopes', () => {
    const state: Json = {};
    const tools = listed(state);
    expect(tools).toContain('list_projects');
    expect(tools).not.toContain('switch_project');
    expect(tools).not.toContain('read_project_file');

    state.mcpSettings.permissions.wiki = { read: true, write: false };
    expect(listed(state)).not.toContain('upsert_wiki');
    const res = call(state, 'upsert_wiki', { title: 'X', content: 'y' });
    expect(res.isError).toBe(true);
    expect(state.mcpLogs[0].status).toBe('denied');

    state.mcpSettings.enabled = false;
    expect(listed(state)).toEqual([]);
  });

  it('merges feature updates instead of overwriting', () => {
    const state: Json = {
      features: [
        {
          id: 'login', title: 'Login', description: 'lama', module: 'Auth', status: 'proses',
          projectId: 'web', priority: 'tinggi', checklist: [{ id: 'c1', text: 'form', done: true }],
          files: [], relatedFeatureIds: [], source: 'user', updatedAt: 'x',
        },
      ],
    };
    call(state, 'upsert_feature', { title: 'Login', status: 'selesai' });
    expect(state.features).toHaveLength(1);
    expect(state.features[0]).toMatchObject({
      status: 'selesai', projectId: 'web', priority: 'tinggi', description: 'lama', source: 'user',
    });
    expect(state.features[0].checklist[0].id).toBe('c1');
  });

  it('manages projects and keeps mcpSettings across project switches', () => {
    const state: Json = { projectName: 'A' };
    call(state, 'upsert_project', { name: 'Mobile' });
    call(state, 'upsert_feature', { title: 'Checkout', children: [{ title: 'Bayar' }] });
    call(state, 'assign_feature_project', { featureId: 'checkout', projectId: 'mobile' });
    expect(call(state, 'list_features', { projectId: 'mobile' }).structuredContent.total).toBe(2);

    state.mcpSettings.permissions.savedProjects = { read: true, write: true };
    call(state, 'create_project', { name: 'B' });
    expect(state.projectName).toBe('B');
    expect(state.mcpSettings.permissions.savedProjects.write).toBe(true);
    call(state, 'switch_project', { id: 'a' });
    expect(state.projectName).toBe('A');
    expect(state.features.map((f: Json) => f.title)).toContain('Checkout');
  });

  it('handles checklist items and cascade delete', () => {
    const state: Json = {};
    call(state, 'upsert_feature', { title: 'Root', children: [{ title: 'Mid', children: [{ title: 'Leaf' }] }] });
    const item = call(state, 'upsert_checklist_item', { featureId: 'mid', text: 'tes' }).structuredContent;
    expect(call(state, 'toggle_checklist_item', { featureId: 'mid', itemId: item.id }).structuredContent.done).toBe(true);
    call(state, 'delete_feature', { id: 'mid' });
    expect(state.features.find((f: Json) => f.id === 'leaf').parentId).toBe('root');
    call(state, 'delete_feature', { id: 'root', cascade: true });
    expect(state.features).toHaveLength(0);
  });

  it('supports full CRUD for skill categories, wiki folders, saved projects, and MCP logs', () => {
    const state: Json = {};

    // Skill categories nested CRUD + move_skill
    call(state, 'upsert_skill_category', { name: 'Frontend/UI' });
    call(state, 'upsert_skill', { name: 'tailwind-pro', category: 'Frontend/UI', instructions: 'use tokens' });
    expect(call(state, 'list_skills', { category: 'Frontend' }).structuredContent.total).toBe(1);
    expect(call(state, 'list_skill_categories').structuredContent.categories).toContain('Frontend/UI');
    call(state, 'rename_skill_category', { oldName: 'Frontend', newName: 'Web' });
    expect(state.skills[0].category).toBe('Web/UI');
    call(state, 'move_skill', { id: 'tailwind-pro', category: 'Develop/CSS' });
    expect(state.skills[0].category).toBe('Develop/CSS');
    call(state, 'delete_skill_category', { name: 'Develop' });
    expect(state.skills[0].category).toBe('Umum');

    // Wiki folders nested CRUD
    call(state, 'upsert_wiki_folder', { folder: 'Specs/API' });
    call(state, 'upsert_wiki', { title: 'Auth Spec', folder: 'Specs/API', content: '# Auth' });
    expect(call(state, 'list_wiki', { folder: 'Specs' }).structuredContent.total).toBe(1);
    call(state, 'rename_wiki_folder', { oldName: 'Specs', newName: 'Docs' });
    expect(state.wikis[0].folder).toBe('Docs/API');
    call(state, 'delete_wiki_folder', { folder: 'Docs', deletePages: false });
    expect(state.wikis[0].folder).toBeUndefined();

    // Saved projects delete + MCP logs clear
    state.mcpSettings.permissions.savedProjects = { read: true, write: true };
    call(state, 'create_project', { name: 'TempProj' });
    expect(call(state, 'list_saved_projects').structuredContent.total).toBe(1);
    const savedId = state.savedProjects[0].id;
    call(state, 'delete_saved_project', { id: savedId });
    expect(call(state, 'list_saved_projects').structuredContent.total).toBe(0);

    state.mcpSettings.permissions.logs = { read: true, write: true };
    const cleared = call(state, 'clear_mcp_logs').structuredContent.cleared;
    expect(cleared).toBeGreaterThan(0);
    expect(call(state, 'list_mcp_logs').structuredContent.total).toBe(0);
  });

  it('lists Before/After screen comparisons and filters by similarityScore', () => {
    const state: Json = {
      screens: [
        {
          id: 'scr_form',
          title: 'Generate Form',
          module: 'Insight',
          type: 'page',
          status: 'review',
          fidelityGoal: '1:1',
          figmaNodeId: '22676:10478',
          assets: [
            {
              id: 'ast_1',
              label: 'FIGMA_01_GENERATE_FORM.PNG',
              state: 'default',
              viewport: 'desktop',
              dataUrl: 'data:image/webp;base64,AAA',
              afterDataUrl: 'data:image/webp;base64,BBB',
              driveCompareUrl: 'https://drive.google.com/file/d/abc123456/view',
              similarityScore: 93.5,
              similarityUpdatedAt: '2026-12-22T00:00:00Z',
            },
            {
              id: 'ast_2',
              label: 'EMPTY_STATE.PNG',
              state: 'empty',
              viewport: 'desktop',
              dataUrl: 'data:image/webp;base64,CCC',
              afterDataUrl: 'data:image/webp;base64,DDD',
              similarityScore: 62.0,
            },
          ],
        },
      ],
    };

    const all = call(state, 'list_screen_comparisons').structuredContent;
    expect(all.total).toBe(2);
    expect(all.comparisons[0].similarityScore).toBe(93.5);
    expect(all.comparisons[0].driveCompareUrl).toContain('drive.google.com');

    const needsFix = call(state, 'list_screen_comparisons', { maxSimilarity: 80 }).structuredContent;
    expect(needsFix.total).toBe(1);
    expect(needsFix.comparisons[0].assetId).toBe('ast_2');
  });

  it('connects, lists, updates, and removes Flow Board screen links via MCP', () => {
    const state: Json = {
      screens: [
        { id: 'scr_1', slug: 'onboard', title: 'Onboard', module: 'Auth', figmaFrameUrl: 'https://www.figma.com/design/abc/App?node-id=1-2', figmaNodeId: '1:2', position: { x: 40, y: 40 } },
        { id: 'scr_2', slug: 'settings', title: 'Settings', module: 'Auth', position: { x: 300, y: 40 } },
      ],
    };

    const created = call(state, 'upsert_screen_flow', {
      sourceScreenId: 'onboard',
      targetScreenId: 'settings',
      label: 'Klik Lanjut',
    }).structuredContent;
    expect(created.updated).toBe(false);
    expect(created.link.label).toBe('Klik Lanjut');

    const updated = call(state, 'upsert_screen_flow', {
      sourceScreenId: 'scr_1',
      targetScreenId: 'scr_2',
      label: 'Simpan & Lanjut',
    }).structuredContent;
    expect(updated.updated).toBe(true);
    expect(updated.link.label).toBe('Simpan & Lanjut');

    const listedFlow = call(state, 'list_screen_flows').structuredContent;
    expect(listedFlow.totalScreens).toBe(2);
    expect(listedFlow.totalEdges).toBe(1);
    expect(listedFlow.screens[0].figmaNodeId).toBe('1:2');

    const removed = call(state, 'remove_screen_flow', {
      sourceScreenId: 'scr_1',
      targetScreenId: 'scr_2',
    }).structuredContent;
    expect(removed.removed).toBe(1);
    expect(call(state, 'list_screen_flows').structuredContent.totalEdges).toBe(0);
  });
});

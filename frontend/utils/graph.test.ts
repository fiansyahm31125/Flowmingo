import { describe, expect, it } from 'vitest';
import { STARTER_FEATURES, STARTER_WIKIS } from '../data/starterWorkspace';
import {
  buildKnowledgeGraph,
  extractWikiLinks,
  getBacklinks,
  getOutgoingWikiLinks,
  slugify,
} from './graph';
import {
  parseInlineTokens,
  parseMarkdownBlocks,
  toggleMarkdownCheckboxLine,
} from './markdown';

describe('graph & wiki markdown engine', () => {
  it('slugifies titles and extracts unique [[Wikilinks]] including aliases', () => {
    expect(slugify('Arsitektur MCP Flowmingo!')).toBe('arsitektur-mcp-flowmingo');
    const links = extractWikiLinks(
      'Lihat [[Arsitektur MCP]] dan [[Panduan Wiki Obsidian|Panduan]] serta [[arsitektur mcp]].',
    );
    expect(links).toEqual(['Arsitektur MCP', 'Panduan Wiki Obsidian']);
  });

  it('computes bidirectional backlinks from wiki pages and features', () => {
    const backlinks = getBacklinks('arsitektur-mcp', STARTER_FEATURES, STARTER_WIKIS);
    expect(backlinks.some((b) => b.kind === 'feature' && b.id === 'server-mcp-lokal')).toBe(true);
    expect(backlinks.some((b) => b.kind === 'wiki' && b.id === 'alur-fitur-dan-status')).toBe(true);
  });

  it('builds a deterministic knowledge graph with finite coordinates and degrees', () => {
    const graph = buildKnowledgeGraph(STARTER_FEATURES, STARTER_WIKIS);
    expect(graph.nodes.some((n) => n.kind === 'feature')).toBe(true);
    expect(graph.nodes.some((n) => n.kind === 'wiki')).toBe(true);
    expect(graph.nodes.some((n) => n.kind === 'module')).toBe(true);
    expect(graph.edges.some((e) => e.kind === 'wikilink')).toBe(true);
    expect(graph.edges.some((e) => e.kind === 'docs')).toBe(true);
    expect(graph.edges.some((e) => e.kind === 'hierarchy')).toBe(true);
    expect(
      graph.edges.some(
        (e) =>
          e.kind === 'hierarchy' &&
          e.source === 'feature:sistem-mcp-hub' &&
          e.target === 'feature:server-mcp-lokal',
      ),
    ).toBe(true);

    for (const node of graph.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });

  it('parses markdown headings, lists, italic, links, tags, and inline [[Wikilink]] tokens safely', () => {
    const blocks = parseMarkdownBlocks('# Judul\n\n- [x] Tugas dengan [[Wiki Target]]\n- Biasa');
    expect(blocks[0]).toEqual({ type: 'heading', level: 1, text: 'Judul' });
    expect(blocks[1]).toEqual({
      type: 'list',
      ordered: false,
      items: [
        { checked: true, text: 'Tugas dengan [[Wiki Target]]', lineIndex: 2 },
        { text: 'Biasa' },
      ],
    });

    const toggled = toggleMarkdownCheckboxLine('# Judul\n\n- [x] Tugas\n- [ ] Baru', 3);
    expect(toggled).toContain('- [x] Baru');

    const inline = parseInlineTokens(
      'This is *vault*, [[create a link]], [Importer](obsidian://show-plugin?id=obsidian-importer), `kode` #catatan',
    );
    expect(inline).toEqual([
      { type: 'text', value: 'This is ' },
      { type: 'italic', value: 'vault' },
      { type: 'text', value: ', ' },
      { type: 'wikilink', target: 'create a link', label: 'create a link' },
      { type: 'text', value: ', ' },
      {
        type: 'link',
        label: 'Importer',
        url: 'obsidian://show-plugin?id=obsidian-importer',
      },
      { type: 'text', value: ', ' },
      { type: 'code', value: 'kode' },
      { type: 'text', value: ' ' },
      { type: 'tag', tag: 'catatan' },
    ]);
  });

  it('creates unresolved ghost nodes in Graph and tracks outgoing links like Obsidian', () => {
    const wikis = [
      {
        slug: 'welcome',
        title: 'Welcome',
        content: 'Make a note of something, [[create a link]]!',
        tags: [],
        source: 'user' as const,
        updatedAt: '2026-12-15T00:00:00Z',
      },
    ];
    const outgoing = getOutgoingWikiLinks(wikis[0].content, wikis);
    expect(outgoing).toEqual([
      {
        target: 'create a link',
        slug: 'create-a-link',
        exists: false,
        title: 'create a link',
      },
    ]);

    const graph = buildKnowledgeGraph([], wikis, { showFeatures: false, showModules: false });
    const ghost = graph.nodes.find((n) => n.id === 'wiki:create-a-link');
    expect(ghost).toBeDefined();
    expect(ghost?.unresolved).toBe(true);
    expect(
      graph.edges.some(
        (e) =>
          e.source === 'wiki:welcome' &&
          e.target === 'wiki:create-a-link' &&
          e.kind === 'wikilink',
      ),
    ).toBe(true);
  });
});

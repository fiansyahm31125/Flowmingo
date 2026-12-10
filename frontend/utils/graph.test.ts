import { describe, expect, it } from 'vitest';
import { STARTER_FEATURES, STARTER_WIKIS } from '../data/starterWorkspace';
import {
  buildKnowledgeGraph,
  extractWikiLinks,
  getBacklinks,
  slugify,
} from './graph';
import { parseInlineTokens, parseMarkdownBlocks } from './markdown';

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

  it('parses markdown headings, lists, and inline [[Wikilink]] tokens safely', () => {
    const blocks = parseMarkdownBlocks('# Judul\n\n- [x] Tugas dengan [[Wiki Target]]\n- Biasa');
    expect(blocks[0]).toEqual({ type: 'heading', level: 1, text: 'Judul' });
    expect(blocks[1]).toEqual({
      type: 'list',
      ordered: false,
      items: [
        { checked: true, text: 'Tugas dengan [[Wiki Target]]' },
        { text: 'Biasa' },
      ],
    });

    const inline = parseInlineTokens('Cek `kode` dan [[Wiki Target|Tautan]]');
    expect(inline).toEqual([
      { type: 'text', value: 'Cek ' },
      { type: 'code', value: 'kode' },
      { type: 'text', value: ' dan ' },
      { type: 'wikilink', target: 'Wiki Target', label: 'Tautan' },
    ]);
  });
});

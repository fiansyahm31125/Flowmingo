import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAiBootstrapPrompt, buildMcpConfigSnippet } from './mcpConfig';

describe('mcpConfig & stdio MCP bridge integration', () => {
  it('generates valid HTTP and Stdio MCP JSON config snippets', () => {
    const httpSnippet = JSON.parse(buildMcpConfigSnippet('cursor', 'http', 'http://127.0.0.1:4319/mcp'));
    expect(httpSnippet.mcpServers.flowmingo.url).toBe('http://127.0.0.1:4319/mcp');

    const stdioSnippet = JSON.parse(buildMcpConfigSnippet('antigravity', 'stdio'));
    expect(stdioSnippet.mcpServers.flowmingo.command).toBe('node');
    expect(stdioSnippet.mcpServers.flowmingo.args[0]).toContain('flowmingo-mcp.mjs');
  });

  it('builds a clear Indonesian bootstrap prompt mentioning MCP tools and hierarchy', () => {
    const prompt = buildAiBootstrapPrompt('claude-code', 'TokoKita');
    expect(prompt).toContain('Claude Code');
    expect(prompt).toContain('sync_project_structure');
    expect(prompt).toContain('upsert_wiki');
    expect(prompt).toContain('parentId');
    expect(prompt).toContain('children');
    expect(prompt).toContain('TokoKita');
  });

  it('executes real MCP JSON-RPC calls via mcp/flowmingo-mcp.mjs against a temp state file', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowmingo-mcp-test-'));
    const dataPath = path.join(tempDir, 'flowmingo_state.json');
    const scriptPath = path.resolve(process.cwd(), 'mcp', 'flowmingo-mcp.mjs');

    const rpcLines = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'upsert_feature',
          arguments: { title: 'Login OAuth', module: 'Auth', status: 'belum' },
        },
      }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'set_feature_status',
          arguments: { id: 'login-oauth', status: 'selesai' },
        },
      }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'upsert_wiki',
          arguments: {
            title: 'Alur OAuth',
            content: 'Terhubung dengan [[Keamanan Token]].',
            tags: ['auth'],
          },
        },
      }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'sync_project_structure',
          arguments: {
            features: [
              {
                title: 'Pembayaran Gateway',
                module: 'Billing',
                status: 'proses',
                children: [
                  {
                    title: 'Webhook Midtrans',
                    status: 'selesai',
                    files: ['src/webhook.ts'],
                  },
                ],
              },
            ],
          },
        },
      }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'get_graph',
          arguments: {},
        },
      }),
    ].join('\n');

    try {
      const stdout = execFileSync(process.execPath, [scriptPath], {
        input: `${rpcLines}\n`,
        encoding: 'utf8',
        env: { ...process.env, FLOWMINGO_DATA_PATH: dataPath },
      });

      const responses = stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));

      expect(responses).toHaveLength(7);
      expect(responses[0].result.serverInfo.name).toBe('flowmingo-mcp-stdio');
      expect(responses[1].result.tools.some((t: { name: string }) => t.name === 'upsert_feature')).toBe(true);
      expect(responses[3].result.structuredContent.status).toBe('selesai');
      expect(responses[5].result.structuredContent.syncedFeatures).toBe(2);
      expect(
        responses[6].result.structuredContent.edges.some(
          (e: { source: string; target: string; kind: string }) =>
            e.kind === 'hierarchy' &&
            e.source === 'feature:pembayaran-gateway' &&
            e.target === 'feature:webhook-midtrans',
        ),
      ).toBe(true);

      const saved = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
      expect(saved.features[0].title).toBe('Login OAuth');
      expect(saved.features[0].status).toBe('selesai');
      expect(saved.features.find((f: { id: string }) => f.id === 'webhook-midtrans')?.parentId).toBe(
        'pembayaran-gateway',
      );
      expect(saved.wikis[0].slug).toBe('alur-oauth');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

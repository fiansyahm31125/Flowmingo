#!/usr/bin/env node
// Flowmingo MCP stdio bridge.
// - When the desktop app is running, every JSON-RPC line is forwarded to its HTTP server.
// - Otherwise the tools in ./flowmingo-core.mjs run directly against flowmingo_state.json.
import http from 'node:http';
import readline from 'node:readline';
import { handleLocalJsonRpc } from './flowmingo-core.mjs';

const DEFAULT_PORT = Number(process.env.FLOWMINGO_MCP_PORT || 4319);

function forwardToDesktopHttp(rawLine) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: DEFAULT_PORT,
        path: '/mcp',
        method: 'POST',
        timeout: 1200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(rawLine, 'utf8'),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode || 200, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.write(rawLine);
    req.end();
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  if (!process.env.FLOWMINGO_DATA_PATH) {
    try {
      const resp = await forwardToDesktopHttp(trimmed);
      if (resp.body && resp.status !== 202) {
        process.stdout.write(`${resp.body.trim()}\n`);
      }
      return;
    } catch {
      // Desktop app not running: fall back to direct local store
    }
  }

  try {
    const parsed = JSON.parse(trimmed);
    const result = handleLocalJsonRpc(parsed);
    if (result) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } })}\n`);
  }
});

import { CODING_AGENTS } from '../data/agents';
import type { AgentId } from '../types/flowmingo';

export type McpTransport = 'http' | 'stdio';

export function getAgentLabel(agentId: AgentId): string {
  return CODING_AGENTS.find((a) => a.id === agentId)?.label ?? 'Antigravity';
}

export function buildMcpConfigSnippet(
  agentId: AgentId,
  transport: McpTransport,
  endpoint = 'http://127.0.0.1:4319/mcp',
  stdioScriptPath = 'E:/github/Flowmingo/mcp/flowmingo-mcp.mjs',
): string {
  if (transport === 'http') {
    if (agentId === 'claude-code' || agentId === 'opencode') {
      return JSON.stringify(
        {
          mcpServers: {
            flowmingo: {
              type: 'http',
              url: endpoint,
            },
          },
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        mcpServers: {
          flowmingo: {
            serverUrl: endpoint,
            url: endpoint,
          },
        },
      },
      null,
      2,
    );
  }

  return JSON.stringify(
    {
      mcpServers: {
        flowmingo: {
          command: 'node',
          args: [stdioScriptPath],
        },
      },
    },
    null,
    2,
  );
}

export function buildAiBootstrapPrompt(
  agentId: AgentId,
  projectName: string,
  rootPath?: string,
): string {
  const agentName = getAgentLabel(agentId);
  const pathHint = rootPath?.trim()
    ? `Folder repo: ${rootPath.trim()}`
    : 'Baca struktur codebase proyek yang sedang terbuka saat ini.';

  return [
    `Halo ${agentName}, gunakan MCP server \`flowmingo\` untuk memetakan proyek "${projectName || 'Proyek Aktif'}" tanpa membuat proyek baru.`,
    pathHint,
    '',
    'Langkah:',
    '1. Panggil `sync_project_structure` untuk memasukkan daftar fitur secara hierarkis (fitur root/utama beserta sub-fiturnya menggunakan `parentId` atau array `children`), modul, file terkait, dan status (`selesai` / `proses` / `belum`).',
    '2. Untuk setiap fitur utama atau modul penting, panggil `upsert_wiki` untuk menulis catatan arsitektur singkat dengan tautan `[[Nama Halaman]]` ala Obsidian.',
    '3. Setiap kali menyelesaikan, memulai, atau menambah sub-fitur baru, panggil `set_feature_status` atau `upsert_feature` (sertakan `parentId` / `parentTitle` agar jelas bagian dari fitur root mana).',
    '4. Gunakan `get_workspace`, `list_projects`, dan `get_summary` untuk melihat proyek aktif, daftar proyek, dan progres; checklist sub-task dikelola lewat `upsert_checklist_item` / `toggle_checklist_item`.',
    '',
    'Catatan: tool yang tidak muncul berarti aksesnya sedang dimatikan oleh pengguna di Flowmingo › MCP › Akses Fitur MCP.',
  ].join('\n');
}

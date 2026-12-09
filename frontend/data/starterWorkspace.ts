import type { FeatureItem, FlowmingoWorkspaceState, WikiPage } from '../types/flowmingo';

export const STARTER_FEATURES: FeatureItem[] = [
  {
    id: 'server-mcp-lokal',
    title: 'Server MCP Lokal & Sinkronisasi Real-Time',
    description: 'Menyediakan tool MCP agar coding agent membaca serta mengisi struktur fitur dan wiki langsung.',
    module: 'Core',
    status: 'selesai',
    files: ['src-tauri/src/mcp.rs', 'mcp/flowmingo-mcp.mjs'],
    wikiSlug: 'arsitektur-mcp',
    relatedFeatureIds: ['pelacak-fitur-proyek', 'graph-pengetahuan'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:00:00Z',
  },
  {
    id: 'pelacak-fitur-proyek',
    title: 'Daftar & Status Fitur Proyek',
    description: 'Kelola fitur proyek yang sudah berjalan dengan status Belum, Proses, dan Selesai.',
    module: 'UI',
    status: 'selesai',
    files: ['frontend/components/FeaturesView.tsx'],
    wikiSlug: 'alur-fitur-dan-status',
    relatedFeatureIds: ['server-mcp-lokal'],
    source: 'user',
    updatedAt: '2026-12-09T09:05:00Z',
  },
  {
    id: 'graph-pengetahuan',
    title: 'Knowledge Graph Interaktif ala Obsidian',
    description: 'Visualisasi hubungan modul, fitur, dan tautan [[Wikilink]] secara interaktif.',
    module: 'UI',
    status: 'proses',
    files: ['frontend/components/GraphView.tsx', 'frontend/utils/graph.ts'],
    wikiSlug: 'peta-graph-pengetahuan',
    relatedFeatureIds: ['wiki-markdown-obsidian'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:10:00Z',
  },
  {
    id: 'wiki-markdown-obsidian',
    title: 'Wiki Markdown dengan Backlinks',
    description: 'Dokumentasi proyek dua arah memakai [[Wikilink]] yang terhubung otomatis dengan fitur.',
    module: 'Docs',
    status: 'selesai',
    files: ['frontend/components/WikiView.tsx', 'frontend/utils/markdown.ts'],
    wikiSlug: 'panduan-wiki-obsidian',
    relatedFeatureIds: ['graph-pengetahuan'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:12:00Z',
  },
  {
    id: 'autentikasi-api-token',
    title: 'Validasi Token & Filter Berkas Sensitif',
    description: 'Otomatis mengecualikan .env, kunci privat, dan kredensial saat membaca struktur repo.',
    module: 'Security',
    status: 'selesai',
    files: ['src-tauri/src/main.rs'],
    wikiSlug: 'keamanan-codebase',
    relatedFeatureIds: [],
    source: 'mcp',
    updatedAt: '2026-12-09T09:15:00Z',
  },
  {
    id: 'ekspor-ringkasan-sprint',
    title: 'Ringkasan Progres Fitur ke Markdown',
    description: 'Menghasilkan rekap fitur yang sudah selesai maupun yang masih belum dikerjakan.',
    module: 'Docs',
    status: 'belum',
    files: ['frontend/utils/flowmingo.ts'],
    wikiSlug: 'alur-fitur-dan-status',
    relatedFeatureIds: ['pelacak-fitur-proyek'],
    source: 'user',
    updatedAt: '2026-12-09T09:18:00Z',
  },
];

export const STARTER_WIKIS: WikiPage[] = [
  {
    slug: 'arsitektur-mcp',
    title: 'Arsitektur MCP',
    tags: ['mcp', 'core', 'integrasi'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:00:00Z',
    content: `# Arsitektur MCP Flowmingo

Flowmingo berjalan sebagai **MCP Hub lokal** untuk proyek yang sudah ada — tanpa perlu membuat proyek baru.

## Cara Kerja
- Backend Rust membuka endpoint \`http://127.0.0.1:4319/mcp\` dan menyimpan state secara atomik.
- Coding agent (Antigravity, Claude Code, Cursor, Codex, dll.) memanggil \`sync_project_structure\`, \`upsert_feature\`, dan \`upsert_wiki\`.
- Setiap perubahan langsung memicu event ke UI [[Alur Fitur dan Status]] serta [[Peta Graph Pengetahuan]].

## Keamanan
Lihat [[Keamanan Codebase]] untuk aturan pemblokiran file sensitif.`,
  },
  {
    slug: 'alur-fitur-dan-status',
    title: 'Alur Fitur dan Status',
    tags: ['fitur', 'workflow'],
    source: 'user',
    updatedAt: '2026-12-09T09:05:00Z',
    content: `# Alur Fitur dan Status

Setiap fitur memiliki tiga status jelas:
- **Belum** — baru dicatat oleh user atau AI lewat [[Arsitektur MCP]].
- **Proses** — sedang dikerjakan oleh coding agent atau developer.
- **Selesai** — implementasi dan verifikasi sudah tuntas.

User dapat menambah fitur manual di tab **Fitur** atau menyuruh AI mengisinya otomatis via \`upsert_feature\`. Semua halaman dokumentasi mengikuti format [[Panduan Wiki Obsidian]].`,
  },
  {
    slug: 'peta-graph-pengetahuan',
    title: 'Peta Graph Pengetahuan',
    tags: ['graph', 'obsidian'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:10:00Z',
    content: `# Peta Graph Pengetahuan

Graph memvisualisasikan keterkaitan antara:
1. **Modul** (pengelompokan area kode seperti Core, UI, Security, Docs)
2. **Fitur** (diwarnai sesuai status: hijau = selesai, oranye = proses, abu = belum)
3. **Wiki** (terhubung lewat sintaks \`[[Nama Halaman]]\` seperti [[Panduan Wiki Obsidian]] dan [[Arsitektur MCP]])`,
  },
  {
    slug: 'panduan-wiki-obsidian',
    title: 'Panduan Wiki Obsidian',
    tags: ['wiki', 'markdown', 'obsidian'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:12:00Z',
    content: `# Panduan Wiki Obsidian

Gunakan sintaks \`[[Nama Halaman]]\` untuk menautkan antar catatan. Flowmingo otomatis membuat:
- Link klik langsung di mode Preview
- Daftar **Tautan Balik (Backlinks)** di bagian bawah halaman
- Garis penghubung di [[Peta Graph Pengetahuan]]

Coba klik [[Arsitektur MCP]] atau [[Keamanan Codebase]] untuk berpindah cepat.`,
  },
  {
    slug: 'keamanan-codebase',
    title: 'Keamanan Codebase',
    tags: ['keamanan', 'privasi'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:15:00Z',
    content: `# Keamanan Codebase

Pemindaian folder lokal di [[Arsitektur MCP]] otomatis melewati direktori berat (\`node_modules\`, \`target\`, \`.git\`) dan memblokir file sensitif seperti \`.env\`, \`*.key\`, dan \`*.pem\`.`,
  },
];

export function createStarterWorkspaceState(): FlowmingoWorkspaceState {
  return {
    projectName: 'Flowmingo Workspace',
    rootPath: '',
    selectedAgent: 'antigravity',
    features: STARTER_FEATURES,
    wikis: STARTER_WIKIS,
    mcpLogs: [
      {
        id: 'mcp-seed-1',
        tool: 'sync_project_structure',
        summary: 'Sinkronisasi awal 6 fitur & 5 halaman wiki proyek',
        timestamp: '2026-12-09T09:18:00Z',
      },
    ],
  };
}

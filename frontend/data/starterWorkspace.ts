import type {
  FeatureItem,
  FlowmingoWorkspaceState,
  SkillItem,
  WikiPage,
} from '../types/flowmingo';

export const STARTER_FEATURES: FeatureItem[] = [
  {
    id: 'sistem-mcp-hub',
    title: 'Sistem MCP & Sinkronisasi Codebase',
    description: 'Hub koneksi lokal untuk AI coding agent agar membaca struktur proyek dan menulis fitur/wiki.',
    module: 'Core',
    status: 'selesai',
    parentId: null,
    files: ['src-tauri/src/mcp.rs', 'mcp/flowmingo-mcp.mjs'],
    wikiSlug: 'arsitektur-mcp',
    relatedFeatureIds: ['manajemen-fitur-proyek', 'basis-pengetahuan-obsidian'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:00:00Z',
  },
  {
    id: 'server-mcp-lokal',
    title: 'Server MCP Lokal (HTTP & Stdio)',
    description: 'Menyediakan endpoint JSON-RPC HTTP localhost:4319/mcp dan bridge stdio tanpa membuat proyek baru.',
    module: 'Core',
    status: 'selesai',
    parentId: 'sistem-mcp-hub',
    files: ['src-tauri/src/mcp.rs', 'mcp/flowmingo-mcp.mjs'],
    wikiSlug: 'arsitektur-mcp',
    relatedFeatureIds: [],
    source: 'mcp',
    updatedAt: '2026-12-09T09:02:00Z',
  },
  {
    id: 'autentikasi-api-token',
    title: 'Filter Berkas Sensitif & Validasi Keamanan',
    description: 'Otomatis mengecualikan .env, kunci privat, dan kredensial saat membaca struktur repo.',
    module: 'Security',
    status: 'selesai',
    parentId: 'sistem-mcp-hub',
    files: ['src-tauri/src/main.rs'],
    wikiSlug: 'keamanan-codebase',
    relatedFeatureIds: [],
    source: 'mcp',
    updatedAt: '2026-12-09T09:04:00Z',
  },
  {
    id: 'manajemen-fitur-proyek',
    title: 'Manajemen Pohon Fitur & Progres',
    description: 'Mengelola struktur fitur utama (root) beserta sub-fitur dan progres penyelesaiannya.',
    module: 'UI',
    status: 'proses',
    parentId: null,
    files: ['frontend/components/FeaturesView.tsx', 'frontend/utils/flowmingo.ts'],
    wikiSlug: 'alur-fitur-dan-status',
    relatedFeatureIds: ['sistem-mcp-hub'],
    source: 'user',
    updatedAt: '2026-12-09T09:05:00Z',
  },
  {
    id: 'pelacak-fitur-proyek',
    title: 'Daftar Root & Status Sub-Fitur',
    description: 'Kelola fitur proyek yang sudah berjalan dengan status Belum, Proses, dan Selesai dalam pohon root.',
    module: 'UI',
    status: 'selesai',
    parentId: 'manajemen-fitur-proyek',
    files: ['frontend/components/FeaturesView.tsx'],
    wikiSlug: 'alur-fitur-dan-status',
    relatedFeatureIds: [],
    source: 'user',
    updatedAt: '2026-12-09T09:08:00Z',
  },
  {
    id: 'ekspor-ringkasan-sprint',
    title: 'Ringkasan Progres Fitur ke Markdown',
    description: 'Menghasilkan rekap fitur yang sudah selesai maupun yang masih belum dikerjakan.',
    module: 'Docs',
    status: 'belum',
    parentId: 'manajemen-fitur-proyek',
    files: ['frontend/utils/flowmingo.ts'],
    wikiSlug: 'alur-fitur-dan-status',
    relatedFeatureIds: [],
    source: 'user',
    updatedAt: '2026-12-09T09:09:00Z',
  },
  {
    id: 'basis-pengetahuan-obsidian',
    title: 'Basis Pengetahuan ala Obsidian',
    description: 'Catatan proyek berbasis Markdown dengan [[Wikilink]], backlink otomatis, dan Knowledge Graph.',
    module: 'Docs',
    status: 'proses',
    parentId: null,
    files: ['frontend/components/WikiView.tsx', 'frontend/components/GraphView.tsx'],
    wikiSlug: 'panduan-wiki-obsidian',
    relatedFeatureIds: ['sistem-mcp-hub'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:10:00Z',
  },
  {
    id: 'graph-pengetahuan',
    title: 'Knowledge Graph Interaktif',
    description: 'Visualisasi hubungan root -> sub-fitur, modul, dan tautan [[Wikilink]] secara interaktif.',
    module: 'UI',
    status: 'proses',
    parentId: 'basis-pengetahuan-obsidian',
    files: ['frontend/components/GraphView.tsx', 'frontend/utils/graph.ts'],
    wikiSlug: 'peta-graph-pengetahuan',
    relatedFeatureIds: ['wiki-markdown-obsidian'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:12:00Z',
  },
  {
    id: 'wiki-markdown-obsidian',
    title: 'Wiki Markdown & Backlinks [[Wikilink]]',
    description: 'Dokumentasi proyek dua arah memakai [[Wikilink]] yang terhubung otomatis dengan fitur.',
    module: 'Docs',
    status: 'selesai',
    parentId: 'basis-pengetahuan-obsidian',
    files: ['frontend/components/WikiView.tsx', 'frontend/utils/markdown.ts'],
    wikiSlug: 'panduan-wiki-obsidian',
    relatedFeatureIds: ['graph-pengetahuan'],
    source: 'mcp',
    updatedAt: '2026-12-09T09:15:00Z',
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

Setiap fitur disusun dalam pohon **Root (Fitur Utama) -> Sub-fitur** dan memiliki tiga status jelas:
- **Belum** — baru dicatat oleh user atau AI lewat [[Arsitektur MCP]].
- **Proses** — sedang dikerjakan oleh coding agent atau developer.
- **Selesai** — implementasi dan verifikasi sudah tuntas.

User dapat menambah root maupun sub-fitur langsung di tab **Fitur** atau menyuruh AI mengisinya otomatis via \`upsert_feature\` dengan \`parentId\`. Semua halaman dokumentasi mengikuti format [[Panduan Wiki Obsidian]].`,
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
2. **Hierarki Root -> Sub-fitur** (garis panah oranye yang menunjukkan sub-fitur milik root mana)
3. **Fitur** (diwarnai sesuai status: hijau = selesai, oranye = proses, abu = belum)
4. **Wiki** (terhubung lewat sintaks \`[[Nama Halaman]]\` seperti [[Panduan Wiki Obsidian]] dan [[Arsitektur MCP]])`,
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

export const STARTER_SKILLS: SkillItem[] = [
  {
    id: 'clean-feature-delivery',
    name: 'clean-feature-delivery',
    category: 'Develop',
    description:
      'Gunakan saat mengerjakan fitur atau sub-fitur baru agar tetap selaras dengan pohon fitur Flowmingo, Wiki arsitektur, dan verifikasi otomatis.',
    triggers: ['kerjakan fitur', 'tambah fitur', 'implementasi sub-fitur'],
    instructions: `## Alur Kerja
1. Baca struktur Root -> Sub-fitur terkait lewat MCP \`list_features\` dan dokumentasi di \`get_wiki\`.
2. Ubah status fitur ke \`proses\` lewat \`set_feature_status\`.
3. Implementasikan perubahan minimal, bersih, dan tambahkan unit test yang relevan.
4. Jalankan build & test hingga lulus tanpa warning.
5. Perbarui status fitur ke \`selesai\` dan catat ringkasan arsitektur di Wiki.`,
    tags: ['workflow', 'mcp', 'delivery'],
    linkedModules: ['Core', 'UI'],
    source: 'mcp',
    updatedAt: '2026-12-15T09:00:00Z',
  },
  {
    id: 'bug-to-regression-test',
    name: 'bug-to-regression-test',
    category: 'Testing',
    description:
      'Gunakan setiap kali memperbaiki bug agar akar masalah ditutup permanen dengan regression test dan guardrail deterministik.',
    triggers: ['perbaiki bug', 'fix error', 'regresi'],
    instructions: `## Guardrail Wajib
1. Reproduksi bug terlebih dahulu dengan test yang gagal atau langkah deterministik.
2. Perbaiki akar masalah (bukan sekadar gejala).
3. Tambahkan unit test regresi yang gagal jika bug kembali muncul.
4. Jangan pernah mematikan typecheck atau lint untuk menutupi error.`,
    tags: ['testing', 'quality', 'security'],
    linkedModules: ['Security', 'Core'],
    source: 'user',
    updatedAt: '2026-12-15T09:05:00Z',
  },
  {
    id: 'obsidian-doc-writer',
    name: 'obsidian-doc-writer',
    category: 'Docs',
    description:
      'Gunakan saat menulis atau memperbarui dokumentasi Wiki agar konsisten memakai [[Wikilink]], ringkas, dan mudah ditelusuri di Knowledge Graph.',
    triggers: ['tulis wiki', 'dokumentasi', 'catatan arsitektur'],
    instructions: `## Standar Dokumentasi Obsidian
1. Mulai dengan ringkasan 2 kalimat tentang tujuan fitur/modul.
2. Tautkan konsep terkait menggunakan sintaks \`[[Nama Halaman]]\`.
3. Gunakan daftar checklist \`- [ ]\` untuk tindak lanjut terbuka.
4. Sinkronkan ke Flowmingo melalui MCP \`upsert_wiki\`.`,
    tags: ['obsidian', 'wiki', 'docs'],
    linkedModules: ['Docs'],
    source: 'mcp',
    updatedAt: '2026-12-15T09:10:00Z',
  },
];

export function createStarterWorkspaceState(): FlowmingoWorkspaceState {
  return {
    projectName: 'Flowmingo Workspace',
    rootPath: '',
    selectedAgent: 'antigravity',
    features: STARTER_FEATURES,
    wikis: STARTER_WIKIS,
    skills: STARTER_SKILLS,
    skillCategories: ['UI', 'Develop', 'Testing', 'Docs', 'DevOps'],
    mcpLogs: [
      {
        id: 'mcp-seed-1',
        tool: 'sync_project_structure',
        summary: 'Sinkronisasi awal 3 root fitur, 6 sub-fitur (total 9), 5 wiki & 3 skill proyek',
        timestamp: '2026-12-09T09:18:00Z',
      },
    ],
  };
}

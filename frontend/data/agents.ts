import type { AgentOption, CodingTaskMode, ProjectScanResult } from '../types/flowmingo';

export const CODING_AGENTS: AgentOption[] = [
  {
    id: 'antigravity',
    label: 'Antigravity',
    tagline: 'Agentik IDE multi-file & subagent',
    contextFormat: 'AGENTS.md / Task Prompt',
    iconKey: 'rocket',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    tagline: 'CLI agent berbasis terminal',
    contextFormat: 'CLAUDE.md / CLI Prompt',
    iconKey: 'terminal',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    tagline: 'Editor AI dengan @file rules',
    contextFormat: '.cursor/rules / Composer',
    iconKey: 'cursor',
  },
  {
    id: 'codex',
    label: 'Codex',
    tagline: 'Agen eksekusi kode terstruktur',
    contextFormat: 'AGENTS.md / Patch Flow',
    iconKey: 'blocks',
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    tagline: 'Asisten CLI Gemini konteks besar',
    contextFormat: 'GEMINI.md / CLI Context',
    iconKey: 'sparkles',
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    tagline: 'Flow Cascade & edit lintas file',
    contextFormat: '.windsurfrules / Cascade',
    iconKey: 'wind',
  },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot',
    tagline: 'Copilot Workspace & Agent Mode',
    contextFormat: '.github/copilot-instructions.md',
    iconKey: 'hub',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    tagline: 'Terminal coding agent open-source',
    contextFormat: 'opencode.json / Context',
    iconKey: 'integration',
  },
  {
    id: 'lainnya',
    label: 'Lainnya',
    tagline: 'Agent kustom atau prompt manual',
    contextFormat: 'Markdown Context Pack',
    iconKey: 'more',
  },
];

export const TASK_MODES: { id: CodingTaskMode; label: string; hint: string }[] = [
  { id: 'fitur', label: 'Buat Fitur', hint: 'Rancang modul baru & alur end-to-end' },
  { id: 'refactor', label: 'Refactor', hint: 'Rapikan struktur tanpa ubah perilaku' },
  { id: 'debug', label: 'Debug', hint: 'Lacak akar masalah & kunci dengan tes' },
  { id: 'arsitektur', label: 'Arsitektur', hint: 'Peta komponen & batas tanggung jawab' },
];

export const DEFAULT_IGNORE_PATTERNS = [
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  'secrets.*',
  'node_modules/',
  'target/',
  'dist/',
];

export const SAMPLE_DEMO_PROJECT: ProjectScanResult = {
  rootPath: 'E:/github/Flowmingo-Demo',
  projectName: 'Flowmingo-Demo',
  mode: 'basic',
  totalFiles: 9,
  totalBytes: 24860,
  ignoredSensitiveCount: 2,
  detectedStacks: ['Node.js', 'React', 'Rust', 'Tauri v2', 'TypeScript', 'Vite'],
  files: [
    { relativePath: 'package.json', extension: 'json', language: 'JSON', sizeBytes: 780, lineCount: 28 },
    { relativePath: 'tsconfig.json', extension: 'json', language: 'JSON', sizeBytes: 410, lineCount: 16 },
    { relativePath: 'vite.config.ts', extension: 'ts', language: 'TypeScript', sizeBytes: 220, lineCount: 8 },
    { relativePath: 'src-tauri/Cargo.toml', extension: 'toml', language: 'TOML', sizeBytes: 490, lineCount: 18 },
    { relativePath: 'src-tauri/tauri.conf.json', extension: 'json', language: 'JSON', sizeBytes: 980, lineCount: 38 },
    { relativePath: 'src-tauri/src/main.rs', extension: 'rs', language: 'Rust', sizeBytes: 8420, lineCount: 245 },
    { relativePath: 'frontend/App.tsx', extension: 'tsx', language: 'React TSX', sizeBytes: 6150, lineCount: 184 },
    { relativePath: 'frontend/utils/flowmingo.ts', extension: 'ts', language: 'TypeScript', sizeBytes: 4320, lineCount: 132 },
    { relativePath: 'frontend/index.css', extension: 'css', language: 'CSS', sizeBytes: 3090, lineCount: 112 },
  ],
};

export const SAMPLE_DEMO_FILE_CONTENTS: Record<string, string> = {
  'package.json': `{
  "name": "flowmingo-demo",
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite frontend --port 1422",
    "build": "tsc --noEmit && vite build frontend",
    "test": "vitest run"
  }
}`,
  'frontend/App.tsx': `export function App() {
  // Demo workspace entry point for Flowmingo
  return <main className="bg-surface text-on-surface">Flowmingo Workspace</main>;
}`,
  'frontend/utils/flowmingo.ts': `export function buildContextSummary(files: string[]): string {
  return files.map((file) => \`- \${file}\`).join('\\n');
}`,
  'src-tauri/src/main.rs': `fn main() {
    // Tauri v2 desktop entry point
    println!("Flowmingo Desktop Ready");
}`,
};

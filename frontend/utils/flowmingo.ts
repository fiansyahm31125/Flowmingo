import { CODING_AGENTS } from '../data/agents';
import type {
  AgentId,
  CodingSessionEntry,
  CodingTaskMode,
  FlowmingoPersistedState,
  PrivacyMode,
  ProjectFileEntry,
  ProjectScanResult,
} from '../types/flowmingo';

export function getAgentLabel(agentId: AgentId): string {
  return CODING_AGENTS.find((item) => item.id === agentId)?.label ?? 'Antigravity';
}

export function buildSyncCommand(agentId: AgentId, mode: PrivacyMode): string {
  const modeFlag = mode === 'basic' ? '--ignore-env' : '--encrypted-context';
  return `npx @flowmingo/cli sync --agent ${agentId} --mode ${mode} ${modeFlag}`;
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function filterProjectFiles(files: ProjectFileEntry[], query: string): ProjectFileEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return files;
  return files.filter(
    (file) =>
      file.relativePath.toLowerCase().includes(needle) ||
      file.language.toLowerCase().includes(needle),
  );
}

export interface BuildAgentPromptParams {
  agentId: AgentId;
  privacyMode: PrivacyMode;
  projectScan: ProjectScanResult | null;
  pinnedFiles: string[];
  extraContextNote?: string;
  goal?: string;
  taskMode?: CodingTaskMode;
  ignorePatterns?: string[];
}

export function buildAgentPrompt(params: BuildAgentPromptParams): string {
  const agentName = getAgentLabel(params.agentId);
  const modeLabel =
    params.privacyMode === 'basic'
      ? 'Basic Sync (hanya peta file & metadata, .env diabaikan)'
      : 'Full Code Context (cuplikan kode terenkripsi lokal, .env tetap diblokir)';
  const projectName = params.projectScan?.projectName ?? 'Proyek Lokal';
  const rootPath = params.projectScan?.rootPath ?? '<pilih folder proyek>';
  const stacks =
    params.projectScan && params.projectScan.detectedStacks.length > 0
      ? params.projectScan.detectedStacks.join(', ')
      : 'Belum terdeteksi';

  const fileList =
    params.pinnedFiles.length > 0
      ? params.pinnedFiles
      : (params.projectScan?.files.slice(0, 8).map((f) => f.relativePath) ?? []);

  const fileLines =
    fileList.length > 0
      ? fileList.map((f) => `- @${f}`).join('\n')
      : '- (Belum ada file terpindai)';

  const ignoreNote =
    params.ignorePatterns && params.ignorePatterns.length > 0
      ? params.ignorePatterns.join(', ')
      : '.env, .env.*, *.key, *.pem';

  const taskHeader = params.taskMode
    ? `Mode Tugas: ${params.taskMode.toUpperCase()}`
    : 'Mode Tugas: SINKRONISASI AWAL';

  const goalText = params.goal?.trim()
    ? params.goal.trim()
    : 'Pahami struktur codebase, petakan dependensi utama, dan siapkan langkah implementasi bertahap.';

  const noteBlock = params.extraContextNote?.trim()
    ? `\nCatatan Tambahan:\n${params.extraContextNote.trim()}\n`
    : '';

  return [
    `# Flowmingo Context Pack -> ${agentName}`,
    `Proyek: ${projectName} (${rootPath})`,
    `Tech Stack: ${stacks}`,
    `Privasi: ${modeLabel}`,
    `Filter Aman: ${ignoreNote}`,
    taskHeader,
    '',
    'Tujuan Ngoding:',
    goalText,
    '',
    'Berkas Fokus (@context):',
    fileLines,
    noteBlock,
    'Aturan Eksekusi:',
    '1. Gunakan struktur file di atas sebagai sumber kebenaran; jangan menebak path yang tidak ada.',
    '2. Jalankan verifikasi build & tes setelah perubahan selesai.',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export interface GenerateBlueprintParams {
  agentId: AgentId;
  privacyMode: PrivacyMode;
  taskMode: CodingTaskMode;
  goal: string;
  projectScan: ProjectScanResult | null;
  pinnedFiles: string[];
  extraContextNote?: string;
}

function inferVerifyCommand(scan: ProjectScanResult | null): string {
  const stacks = scan?.detectedStacks ?? [];
  const hasRust = stacks.includes('Rust') || stacks.includes('Tauri v2');
  if (hasRust && stacks.includes('Node.js')) {
    return 'npm run build && cargo test --manifest-path src-tauri/Cargo.toml';
  }
  if (hasRust) {
    return 'cargo test';
  }
  if (stacks.includes('Python')) {
    return 'pytest';
  }
  if (stacks.includes('Go')) {
    return 'go test ./...';
  }
  return 'npm test && npm run build';
}

export function generateCodingBlueprint(params: GenerateBlueprintParams): CodingSessionEntry {
  const cleanGoal = params.goal.trim();
  const agentName = getAgentLabel(params.agentId);
  const fallbackFiles = params.projectScan?.files.slice(0, 3).map((f) => f.relativePath) ?? [];
  const impactedFiles = params.pinnedFiles.length > 0 ? [...params.pinnedFiles] : fallbackFiles;
  const verifyCommand = inferVerifyCommand(params.projectScan);

  const stepTemplates: Record<CodingTaskMode, { summaryPrefix: string; steps: [string, string, string] }> = {
    fitur: {
      summaryPrefix: `Rencana pembuatan fitur baru untuk ${agentName}`,
      steps: [
        'Petakan kontrak tipe data & antarmuka komponen yang perlu ditambah',
        'Implementasikan logika inti beserta integrasi state UI secara modular',
        'Tambahkan pengujian unit dan verifikasi alur penuh di aplikasi',
      ],
    },
    refactor: {
      summaryPrefix: `Rencana refactor aman untuk ${agentName}`,
      steps: [
        'Kunci perilaku awal dengan tes regresi sebelum menyentuh kode',
        'Ekstrak helper bersama untuk menghapus duplikasi logika',
        'Jalankan ulang build & tes untuk memastikan perilaku identik',
      ],
    },
    debug: {
      summaryPrefix: `Alur investigasi bug untuk ${agentName}`,
      steps: [
        'Reproduksi gejala dan identifikasi batas modul penyebab error',
        'Terapkan perbaikan pada akar masalah beserta guard validasi',
        'Tambahkan tes regresi agar bug tidak kembali muncul',
      ],
    },
    arsitektur: {
      summaryPrefix: `Pemetaan arsitektur codebase untuk ${agentName}`,
      steps: [
        'Identifikasi batas lapisan UI, domain logic, dan backend native',
        'Dokumentasikan aliran data dan kontrak IPC antar modul',
        'Tetapkan daftar perbaikan prioritas tanpa memutus fitur aktif',
      ],
    },
  };

  const tpl = stepTemplates[params.taskMode];
  const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const generatedPrompt = buildAgentPrompt({
    agentId: params.agentId,
    privacyMode: params.privacyMode,
    projectScan: params.projectScan,
    pinnedFiles: impactedFiles,
    extraContextNote: params.extraContextNote,
    goal: cleanGoal,
    taskMode: params.taskMode,
  });

  return {
    id: uid,
    createdAt: new Date().toISOString(),
    taskMode: params.taskMode,
    goal: cleanGoal,
    agentId: params.agentId,
    privacyMode: params.privacyMode,
    pinnedFiles: impactedFiles,
    summary: `${tpl.summaryPrefix}: "${cleanGoal}"`,
    steps: tpl.steps.map((title, index) => ({
      id: `${uid}-step-${index + 1}`,
      title,
      detail:
        impactedFiles[index] !== undefined
          ? `Fokus pada ${impactedFiles[index]}`
          : 'Sesuaikan dengan struktur proyek aktif',
      done: false,
    })),
    impactedFiles,
    verifyCommand,
    generatedPrompt,
  };
}

export function createInitialState(): FlowmingoPersistedState {
  return {
    selectedAgent: 'antigravity',
    privacyMode: 'basic',
    wizardStep: 1,
    customIgnorePatterns: ['.env', '.env.*', '*.key', '*.pem'],
    extraContextNote: '',
    projectScan: null,
    pinnedFiles: [],
    sessions: [],
  };
}

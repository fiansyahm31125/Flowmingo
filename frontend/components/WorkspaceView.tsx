import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  FileCode2,
  FolderSync,
  Lock,
  Pin,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { CODING_AGENTS, TASK_MODES } from '../data/agents';
import type {
  AgentId,
  CodingSessionEntry,
  CodingTaskMode,
  PrivacyMode,
  ProjectFileEntry,
  ProjectScanResult,
} from '../types/flowmingo';
import { copyToClipboard, readProjectFileSnippet, scanProjectFolder } from '../utils/desktop';
import {
  buildAgentPrompt,
  buildSyncCommand,
  estimateTokens,
  filterProjectFiles,
  formatBytes,
  generateCodingBlueprint,
  getAgentLabel,
} from '../utils/flowmingo';
import { AgentIcon } from './AgentIcon';

interface WorkspaceViewProps {
  selectedAgent: AgentId;
  privacyMode: PrivacyMode;
  projectScan: ProjectScanResult;
  pinnedFiles: string[];
  extraContextNote: string;
  sessions: CodingSessionEntry[];
  onTogglePinFile: (relativePath: string) => void;
  onUpdateProjectScan: (scan: ProjectScanResult) => void;
  onCreateSession: (entry: CodingSessionEntry) => void;
  onToggleSessionStep: (sessionId: string, stepId: string) => void;
  onChangeAgent: () => void;
  onTogglePrivacyMode: (mode: PrivacyMode) => void;
  onAnnounce: (message: string) => void;
}

export function WorkspaceView({
  selectedAgent,
  privacyMode,
  projectScan,
  pinnedFiles,
  extraContextNote,
  sessions,
  onTogglePinFile,
  onUpdateProjectScan,
  onCreateSession,
  onToggleSessionStep,
  onChangeAgent,
  onTogglePrivacyMode,
  onAnnounce,
}: WorkspaceViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [taskMode, setTaskMode] = useState<CodingTaskMode>('fitur');
  const [goalInput, setGoalInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<ProjectFileEntry | null>(
    projectScan.files[0] ?? null,
  );
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeAgent = CODING_AGENTS.find((a) => a.id === selectedAgent) ?? CODING_AGENTS[0];
  const filteredFiles = useMemo(
    () => filterProjectFiles(projectScan.files, searchQuery),
    [projectScan.files, searchQuery],
  );

  const liveContextPrompt = useMemo(
    () =>
      buildAgentPrompt({
        agentId: selectedAgent,
        privacyMode,
        projectScan,
        pinnedFiles,
        extraContextNote,
        goal: goalInput,
        taskMode,
      }),
    [selectedAgent, privacyMode, projectScan, pinnedFiles, extraContextNote, goalInput, taskMode],
  );

  const estimatedPromptTokens = useMemo(
    () => estimateTokens(liveContextPrompt) + pinnedFiles.length * 140,
    [liveContextPrompt, pinnedFiles.length],
  );

  const syncCommand = buildSyncCommand(selectedAgent, privacyMode);

  async function handleInspectFile(file: ProjectFileEntry) {
    setSelectedFile(file);
    if (privacyMode !== 'full') {
      setFileContent(null);
      return;
    }
    setLoadingFile(true);
    try {
      const content = await readProjectFileSnippet(projectScan.rootPath, file.relativePath);
      setFileContent(content);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFileContent(`// ${msg}`);
    } finally {
      setLoadingFile(false);
    }
  }

  async function handleRescan() {
    setRescanning(true);
    try {
      const next = await scanProjectFolder(projectScan.rootPath, privacyMode);
      onUpdateProjectScan(next);
      onAnnounce(`Proyek disinkronkan ulang: ${next.totalFiles} berkas`);
    } finally {
      setRescanning(false);
    }
  }

  async function handleCopy(id: string, text: string, label: string) {
    await copyToClipboard(text);
    setCopiedId(id);
    onAnnounce(`${label} disalin ke clipboard`);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  }

  function handleSubmitGoal() {
    const trimmed = goalInput.trim();
    if (!trimmed) return;
    const blueprint = generateCodingBlueprint({
      agentId: selectedAgent,
      privacyMode,
      taskMode,
      goal: trimmed,
      projectScan,
      pinnedFiles,
      extraContextNote,
    });
    onCreateSession(blueprint);
    setGoalInput('');
    onAnnounce(`Alur ngoding baru dibuat untuk ${getAgentLabel(selectedAgent)}`);
  }

  return (
    <div className="w-full flex flex-col gap-gutter-lg flex-1 min-h-0">
      {/* Status Banner */}
      <section
        aria-label="Status koneksi codebase"
        className="rounded-lg bg-surface-container border border-outline px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md"
      >
        <div className="flex items-center gap-gutter-md flex-wrap min-w-0">
          <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container border border-success/30 font-label text-label-sm">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tersambung</span>
          </span>

          <div className="flex items-center gap-gutter-sm min-w-0">
            <h1 className="font-headline text-headline-md text-on-surface truncate">
              {projectScan.projectName}
            </h1>
            <span className="font-code text-body-sm text-on-surface-variant truncate max-w-xs hidden md:inline">
              {projectScan.rootPath}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm flex-wrap">
          <button
            type="button"
            onClick={() => void handleRescan()}
            disabled={rescanning}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-60"
          >
            <FolderSync className="w-4 h-4" aria-hidden="true" />
            <span>{rescanning ? 'Menyinkronkan...' : 'Sinkronkan Ulang'}</span>
          </button>

          <button
            type="button"
            onClick={onChangeAgent}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-burnt-orange-tint/50 border border-primary/60 text-primary font-label text-label-md hover:bg-burnt-orange-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>Ganti Agent ({activeAgent.label})</span>
          </button>
        </div>
      </section>

      {/* 3-Column AI Coding Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg flex-1 min-h-0">
        {/* Left: File Map & Code Context Pinning */}
        <aside
          aria-label="Peta berkas codebase"
          className="lg:col-span-3 rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-md min-h-[340px] max-h-[640px]"
        >
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-title text-title-sm text-on-surface">
              Peta Berkas ({filteredFiles.length})
            </h2>
            <span className="font-label text-label-sm text-primary">
              {pinnedFiles.length} disematkan
            </span>
          </div>

          <div className="relative">
            <label htmlFor="file-search-input" className="sr-only-live">
              Cari berkas proyek
            </label>
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="file-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari file atau bahasa..."
              className="w-full rounded-md bg-surface-container-low border border-outline pl-9 pr-3 py-gutter-sm font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <ul className="flow-scroll flex-1 overflow-y-auto flex flex-col gap-1 pr-1">
            {filteredFiles.map((file) => {
              const isPinned = pinnedFiles.includes(file.relativePath);
              const isActive = selectedFile?.relativePath === file.relativePath;
              return (
                <li
                  key={file.relativePath}
                  className={`rounded-md border px-gutter-sm py-gutter-sm flex items-center justify-between gap-gutter-xs transition-colors duration-state-change ${
                    isActive
                      ? 'bg-surface-container-high border-primary/60'
                      : 'bg-surface-container-low/60 border-transparent hover:border-outline'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleInspectFile(file)}
                    className="min-w-0 flex-1 text-left flex items-center gap-gutter-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                  >
                    <FileCode2
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-primary' : 'text-on-surface-variant'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-code text-body-sm text-on-surface truncate">
                        {file.relativePath}
                      </p>
                      <p className="font-label text-label-sm text-on-surface-variant">
                        {file.language} · {file.lineCount} baris
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={isPinned}
                    aria-label={
                      isPinned
                        ? `Lepas sematan ${file.relativePath}`
                        : `Sematkan ${file.relativePath} ke konteks AI`
                    }
                    title={isPinned ? 'Lepas dari konteks AI' : 'Sematkan ke konteks AI'}
                    onClick={() => onTogglePinFile(file.relativePath)}
                    className={`w-7 h-7 rounded inline-flex items-center justify-center shrink-0 transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isPinned
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container-high text-on-surface-variant hover:text-primary'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Center: AI Coding Flow Composer & Blueprints */}
        <section
          aria-label="Alur ngoding bersama AI"
          className="lg:col-span-6 flex flex-col gap-gutter-md min-h-0"
        >
          {/* Composer Card */}
          <div className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm">
                <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-title text-title-md text-on-surface">
                  Flow Composer — Ngoding dengan {activeAgent.label}
                </h2>
              </div>

              <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Mode tugas AI">
                {TASK_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={taskMode === m.id}
                    title={m.hint}
                    onClick={() => setTaskMode(m.id)}
                    className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm border transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      taskMode === m.id
                        ? 'bg-burnt-orange-tint/60 border-primary text-primary'
                        : 'bg-surface-container-low border-outline text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="ai-goal-input" className="font-label text-label-md text-on-surface-variant">
                Instruksi atau Fitur yang Ingin Dibangun
              </label>
              <textarea
                id="ai-goal-input"
                rows={3}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmitGoal();
                  }
                }}
                placeholder="Contoh: Tambahkan halaman riwayat sinkronisasi beserta filter status dan ekspor prompt Markdown..."
                className="w-full rounded-md bg-surface-container-low border border-outline p-gutter-md font-body text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-xs flex-wrap">
                {pinnedFiles.slice(0, 3).map((path) => (
                  <span
                    key={path}
                    className="px-gutter-sm py-gutter-xs rounded bg-surface-container-high border border-outline font-code text-label-sm text-on-surface-variant"
                  >
                    @{path}
                  </span>
                ))}
                {pinnedFiles.length > 3 && (
                  <span className="font-label text-label-sm text-on-surface-variant">
                    +{pinnedFiles.length - 3} lainnya
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={!goalInput.trim()}
                onClick={handleSubmitGoal}
                className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change shadow-[0_0_16px_-4px_rgba(249,115,22,0.5)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Generate Alur &amp; Prompt</span>
              </button>
            </div>
          </div>

          {/* Generated Blueprints or Selected File Inspector */}
          <div className="flow-scroll flex-1 overflow-y-auto flex flex-col gap-gutter-md pr-1 max-h-[430px]">
            {selectedFile && (
              <div className="rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <FileCode2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    <span className="font-code text-code-md text-on-surface truncate">
                      {selectedFile.relativePath}
                    </span>
                  </div>
                  <span className="font-label text-label-sm text-on-surface-variant shrink-0">
                    {selectedFile.language} · {formatBytes(selectedFile.sizeBytes)}
                  </span>
                </div>

                {privacyMode === 'basic' ? (
                  <p className="font-body text-body-sm text-on-surface-variant bg-surface-container-low rounded p-gutter-sm border border-outline/60">
                    Mode <strong>Basic Sync</strong> aktif: hanya metadata ({selectedFile.lineCount} baris) yang dibaca. Aktifkan <strong>Full Code Context</strong> di panel kanan untuk melihat cuplikan kode.
                  </p>
                ) : (
                  <pre className="flow-scroll max-h-40 overflow-auto rounded bg-surface border border-outline/70 p-gutter-sm font-code text-body-sm text-on-surface-variant whitespace-pre-wrap">
                    {loadingFile ? 'Memuat isi berkas...' : (fileContent ?? '// Pilih berkas untuk melihat cuplikan')}
                  </pre>
                )}
              </div>
            )}

            {sessions.length === 0 ? (
              <div className="rounded-lg bg-surface-container-low border border-dashed border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <Sparkles className="w-6 h-6 text-primary" aria-hidden="true" />
                <p className="font-title text-title-sm text-on-surface">
                  Siap Membuat Alur Ngoding AI Pertama
                </p>
                <p className="font-body text-body-sm text-on-surface-variant max-w-md">
                  Sematkan file penting dari panel kiri, tuliskan tujuan fitur atau bug di atas, lalu klik <strong>Generate Alur &amp; Prompt</strong>.
                </p>
              </div>
            ) : (
              sessions.map((session) => (
                <article
                  key={session.id}
                  className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md"
                >
                  <div className="flex items-start justify-between gap-gutter-md">
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-gutter-sm flex-wrap">
                        <span className="px-gutter-sm py-gutter-xs rounded-full bg-burnt-orange-tint/50 border border-primary/50 font-label text-label-sm text-primary uppercase">
                          {session.taskMode}
                        </span>
                        <span className="font-label text-label-sm text-on-surface-variant">
                          {getAgentLabel(session.agentId)}
                        </span>
                      </div>
                      <h3 className="font-title text-title-md text-on-surface">
                        {session.goal}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(session.id, session.generatedPrompt, 'Prompt sesi')
                      }
                      className="shrink-0 inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer"
                    >
                      {copiedId === session.id ? (
                        <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedId === session.id ? 'Tersalin!' : 'Salin Prompt Agent'}</span>
                    </button>
                  </div>

                  <ul className="flex flex-col gap-gutter-xs">
                    {session.steps.map((step) => (
                      <li key={step.id}>
                        <button
                          type="button"
                          onClick={() => onToggleSessionStep(session.id, step.id)}
                          className="w-full text-left rounded-md bg-surface-container-low border border-outline/80 px-gutter-md py-gutter-sm flex items-start gap-gutter-sm hover:border-outline-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer"
                        >
                          {step.done ? (
                            <CheckCircle2
                              className="w-4 h-4 text-success shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                          ) : (
                            <Circle
                              className="w-4 h-4 text-on-surface-variant shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className={`font-body text-body-md ${
                                step.done
                                  ? 'line-through text-on-surface-variant'
                                  : 'text-on-surface'
                              }`}
                            >
                              {step.title}
                            </p>
                            <p className="font-code text-body-sm text-on-surface-variant">
                              {step.detail}
                            </p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-outline/70">
                    <span className="font-code text-body-sm text-on-surface-variant">
                      Verifikasi: <code className="text-on-surface">{session.verifyCommand}</code>
                    </span>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        {/* Right: Agent & Privacy Inspector */}
        <aside
          aria-label="Inspektor agent dan keamanan"
          className="lg:col-span-3 rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-md max-h-[640px]"
        >
          <div className="rounded-md bg-burnt-orange-tint/35 border border-primary/50 p-gutter-md flex items-center gap-gutter-md">
            <span className="w-10 h-10 rounded bg-primary/20 text-primary inline-flex items-center justify-center shrink-0">
              <AgentIcon iconKey={activeAgent.iconKey} className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-title text-title-sm text-on-surface">{activeAgent.label}</p>
              <p className="font-body text-body-sm text-on-surface-variant truncate">
                {activeAgent.contextFormat}
              </p>
            </div>
          </div>

          <div className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-title text-title-sm text-on-surface">Privasi Konteks</span>
              {privacyMode === 'basic' ? (
                <span className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Aman
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded-full bg-burnt-orange-tint text-primary font-label text-label-sm">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  Full Code
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                aria-pressed={privacyMode === 'basic'}
                onClick={() => onTogglePrivacyMode('basic')}
                className={`py-1.5 px-2 rounded font-label text-label-sm border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  privacyMode === 'basic'
                    ? 'bg-surface-container-high border-primary/70 text-on-surface'
                    : 'bg-surface border-outline text-on-surface-variant'
                }`}
              >
                Basic Sync
              </button>
              <button
                type="button"
                aria-pressed={privacyMode === 'full'}
                onClick={() => onTogglePrivacyMode('full')}
                className={`py-1.5 px-2 rounded font-label text-label-sm border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  privacyMode === 'full'
                    ? 'bg-surface-container-high border-primary/70 text-on-surface'
                    : 'bg-surface border-outline text-on-surface-variant'
                }`}
              >
                Full Context
              </button>
            </div>

            <p className="font-body text-body-sm text-on-surface-variant">
              {projectScan.ignoredSensitiveCount} berkas sensitif otomatis diblokir dari konteks.
            </p>
          </div>

          <div className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-gutter-xs">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-sm text-on-surface">Estimasi Konteks</span>
              <span className="font-code text-label-md text-primary">
                ~{estimatedPromptTokens} token
              </span>
            </div>
            <p className="font-body text-body-sm text-on-surface-variant">
              {pinnedFiles.length} berkas disematkan · {projectScan.detectedStacks.join(', ') || 'Umum'}
            </p>
          </div>

          <div className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-gutter-sm mt-auto">
            <div className="flex items-center gap-gutter-xs text-primary">
              <Terminal className="w-4 h-4" aria-hidden="true" />
              <span className="font-title text-title-sm text-on-surface">Perintah CLI Sync</span>
            </div>
            <code className="font-code text-body-sm text-on-surface-variant break-all">
              {syncCommand}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy('cli', syncCommand, 'Perintah CLI')}
              className="w-full inline-flex items-center justify-center gap-gutter-sm py-gutter-sm px-gutter-md rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer"
            >
              {copiedId === 'cli' ? (
                <Check className="w-4 h-4 text-success" aria-hidden="true" />
              ) : (
                <Copy className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{copiedId === 'cli' ? 'Tersalin!' : 'Salin Perintah'}</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

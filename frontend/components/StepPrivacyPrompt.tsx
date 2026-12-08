import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  FolderOpen,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { DEFAULT_IGNORE_PATTERNS, SAMPLE_DEMO_PROJECT } from '../data/agents';
import type { AgentId, PrivacyMode, ProjectScanResult } from '../types/flowmingo';
import { copyToClipboard, isDesktopRuntime, pickProjectFolder, scanProjectFolder } from '../utils/desktop';
import { buildAgentPrompt, formatBytes, getAgentLabel } from '../utils/flowmingo';

interface StepPrivacyPromptProps {
  selectedAgent: AgentId;
  privacyMode: PrivacyMode;
  projectScan: ProjectScanResult | null;
  extraContextNote: string;
  customIgnorePatterns: string[];
  onSelectMode: (mode: PrivacyMode) => void;
  onUpdateProjectScan: (scan: ProjectScanResult) => void;
  onUpdateExtraNote: (note: string) => void;
  onBack: () => void;
  onConnect: () => void;
  onAnnounce: (message: string) => void;
}

export function StepPrivacyPrompt({
  selectedAgent,
  privacyMode,
  projectScan,
  extraContextNote,
  customIgnorePatterns,
  onSelectMode,
  onUpdateProjectScan,
  onUpdateExtraNote,
  onBack,
  onConnect,
  onAnnounce,
}: StepPrivacyPromptProps) {
  const [pathInput, setPathInput] = useState(
    projectScan?.rootPath ?? (isDesktopRuntime() ? '' : SAMPLE_DEMO_PROJECT.rootPath),
  );
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const agentLabel = getAgentLabel(selectedAgent);
  const promptPreview = buildAgentPrompt({
    agentId: selectedAgent,
    privacyMode,
    projectScan,
    pinnedFiles: projectScan?.files.slice(0, 6).map((f) => f.relativePath) ?? [],
    extraContextNote,
    ignorePatterns: customIgnorePatterns.length > 0 ? customIgnorePatterns : DEFAULT_IGNORE_PATTERNS,
  });

  async function runScan(targetPath: string, modeOverride?: PrivacyMode) {
    setScanning(true);
    setScanError(null);
    try {
      const scan = await scanProjectFolder(targetPath, modeOverride ?? privacyMode);
      setPathInput(scan.rootPath);
      onUpdateProjectScan(scan);
      onAnnounce(`Berhasil memindai ${scan.totalFiles} berkas di ${scan.projectName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setScanError(msg);
      onAnnounce(`Gagal memindai proyek: ${msg}`);
    } finally {
      setScanning(false);
    }
  }

  async function handlePickFolder() {
    try {
      const picked = await pickProjectFolder();
      if (picked) {
        await runScan(picked);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setScanError(msg);
    }
  }

  async function handleCopyPrompt() {
    await copyToClipboard(promptPreview);
    setCopiedPrompt(true);
    onAnnounce('Prompt konteks awal disalin ke clipboard');
    window.setTimeout(() => setCopiedPrompt(false), 1800);
  }

  function handleSwitchMode(nextMode: PrivacyMode) {
    onSelectMode(nextMode);
    if (projectScan) {
      onUpdateProjectScan({ ...projectScan, mode: nextMode });
    }
  }

  return (
    <article className="w-full rounded-lg bg-surface-container border border-outline p-gutter-xl sm:p-section shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)] flex flex-col gap-gutter-xl">
      <header className="flex flex-col gap-gutter-xs text-center">
        <h1 className="font-headline text-headline-lg text-on-surface text-balance">
          Mode Privasi &amp; Prompt Konteks {agentLabel}
        </h1>
        <p className="font-body text-body-md text-on-surface-variant text-pretty max-w-xl mx-auto">
          Pilih folder proyek lokal untuk dipetakan secara aman sebelum masuk ke ruang ngoding AI
        </p>
      </header>

      {/* Folder Picker & Scan Bar */}
      <section aria-label="Pemilih folder proyek" className="flex flex-col gap-gutter-sm">
        <label htmlFor="project-folder-input" className="font-title text-title-sm text-on-surface">
          Folder Proyek Lokal
        </label>
        <div className="flex flex-col sm:flex-row gap-gutter-sm">
          <input
            id="project-folder-input"
            type="text"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="Contoh: E:\github\proyek-anda"
            aria-describedby="project-folder-hint"
            className="flex-1 min-w-0 rounded-md bg-surface-container-low border border-outline px-gutter-md py-gutter-sm font-code text-code-md text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <div className="flex items-center gap-gutter-sm shrink-0">
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              disabled={scanning}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-60"
            >
              <FolderOpen className="w-4 h-4" aria-hidden="true" />
              <span>Pilih Folder</span>
            </button>
            <button
              type="button"
              onClick={() => void runScan(pathInput || SAMPLE_DEMO_PROJECT.rootPath)}
              disabled={scanning}
              className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded bg-primary/20 border border-primary/50 text-primary font-label text-label-md hover:bg-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-60"
            >
              {scanning ? 'Memindai...' : 'Pindai Repo'}
            </button>
            <button
              type="button"
              onClick={() => void runScan(SAMPLE_DEMO_PROJECT.rootPath)}
              disabled={scanning}
              className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded bg-surface-container-low border border-outline text-on-surface-variant font-label text-label-md hover:text-on-surface hover:border-outline-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-60"
            >
              Gunakan Demo
            </button>
          </div>
        </div>
        <p id="project-folder-hint" className="font-body text-body-sm text-on-surface-variant">
          Pemindaian berjalan lokal di perangkat Anda. Direktori berat (`node_modules`, `target`, `.git`) dan file rahasia otomatis dilewati.
        </p>

        {scanError && (
          <div
            role="alert"
            className="rounded-md bg-error/15 border border-error/50 px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface"
          >
            {scanError}
          </div>
        )}
      </section>

      {/* Scan Summary */}
      {projectScan && (
        <section
          aria-label="Ringkasan hasil pemindaian"
          className="rounded-md bg-surface-container-low border border-outline p-gutter-lg flex flex-col gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm flex-wrap">
              <span className="font-title text-title-sm text-on-surface">
                {projectScan.projectName}
              </span>
              <span className="px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant">
                {projectScan.totalFiles} berkas · {formatBytes(projectScan.totalBytes)}
              </span>
            </div>
            <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container border border-success/30 font-label text-label-sm">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{projectScan.ignoredSensitiveCount} file sensitif (.env/key) diabaikan</span>
            </span>
          </div>

          {projectScan.detectedStacks.length > 0 && (
            <div className="flex flex-wrap items-center gap-gutter-xs">
              {projectScan.detectedStacks.map((stack) => (
                <span
                  key={stack}
                  className="px-gutter-sm py-gutter-xs rounded bg-burnt-orange-tint/40 border border-primary/40 font-label text-label-sm text-on-primary-container"
                >
                  {stack}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Privacy Mode & Extra Instruction */}
      <section aria-label="Pengaturan privasi dan catatan agent" className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
        <div className="flex flex-col gap-gutter-sm">
          <span className="font-title text-title-sm text-on-surface">Tingkat Akses Kode</span>
          <div className="flex flex-col gap-gutter-sm">
            <button
              type="button"
              aria-pressed={privacyMode === 'basic'}
              onClick={() => handleSwitchMode('basic')}
              className={`rounded-md p-gutter-md text-left border transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                privacyMode === 'basic'
                  ? 'bg-surface-container-high border-primary/70'
                  : 'bg-surface-container-low border-outline hover:border-outline-variant'
              }`}
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-title text-title-sm text-on-surface">Basic Sync</span>
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Aman
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant mt-1">
                Hanya peta file &amp; metadata, isi kode tidak dibuka otomatis.
              </p>
            </button>

            <button
              type="button"
              aria-pressed={privacyMode === 'full'}
              onClick={() => handleSwitchMode('full')}
              className={`rounded-md p-gutter-md text-left border transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                privacyMode === 'full'
                  ? 'bg-surface-container-high border-primary/70'
                  : 'bg-surface-container-low border-outline hover:border-outline-variant'
              }`}
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-title text-title-sm text-on-surface">Full Code Context</span>
                <Lock className="w-4 h-4 text-primary" aria-hidden="true" />
              </div>
              <p className="font-body text-body-sm text-on-surface-variant mt-1">
                Izinkan pratinjau cuplikan kode lokal (.env tetap terblokir).
              </p>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-gutter-sm">
          <label htmlFor="extra-context-note" className="font-title text-title-sm text-on-surface">
            Aturan Khusus untuk {agentLabel} (Opsional)
          </label>
          <textarea
            id="extra-context-note"
            rows={5}
            value={extraContextNote}
            onChange={(e) => onUpdateExtraNote(e.target.value)}
            placeholder="Misal: Gunakan TypeScript strict, jangan ubah skema database, jalankan vitest setelah edit."
            className="w-full flex-1 rounded-md bg-surface-container-low border border-outline p-gutter-md font-body text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
          />
        </div>
      </section>

      {/* Prompt Preview */}
      <section
        aria-label="Pratinjau prompt konteks"
        className="rounded-md bg-surface-container-low border border-outline p-gutter-lg flex flex-col gap-gutter-sm"
      >
        <div className="flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <span className="font-title text-title-sm text-on-surface">
              Pratinjau Prompt Konteks Awal
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer"
          >
            {copiedPrompt ? (
              <Check className="w-4 h-4 text-success" aria-hidden="true" />
            ) : (
              <Copy className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{copiedPrompt ? 'Tersalin!' : 'Salin Prompt'}</span>
          </button>
        </div>
        <pre className="flow-scroll max-h-44 overflow-auto rounded bg-surface border border-outline/70 p-gutter-md font-code text-code-md text-on-surface-variant whitespace-pre-wrap">
          {promptPreview}
        </pre>
      </section>

      <footer className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md pt-gutter-sm border-t border-outline">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-md rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer"
        >
          <ArrowLeft className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>Kembali</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (!projectScan) {
              void runScan(pathInput || SAMPLE_DEMO_PROJECT.rootPath).then(() => {
                onConnect();
              });
            } else {
              onConnect();
            }
          }}
          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container transition-colors duration-state-change shadow-[0_0_20px_-4px_rgba(249,115,22,0.5)] cursor-pointer"
        >
          <span>Hubungkan &amp; Buka Workspace</span>
          <ArrowRight className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </footer>
    </article>
  );
}

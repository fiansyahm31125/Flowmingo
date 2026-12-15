import { useState } from 'react';
import {
  Check,
  Copy,
  FolderOpen,
  Plug,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { CODING_AGENTS } from '../data/agents';
import type { AgentId, McpActivityEntry, McpServerStatus, McpSettings } from '../types/flowmingo';
import { pickProjectFolder, scanProjectFolder } from '../utils/desktop';
import { copyToClipboard } from '../utils/desktop';
import {
  buildAiBootstrapPrompt,
  buildMcpConfigSnippet,
  getAgentLabel,
  type McpTransport,
} from '../utils/mcpConfig';
import { AgentIcon } from './AgentIcon';
import { McpAccessPanel } from './McpAccessPanel';
import { countEnabledTools } from '../utils/mcpPermissions';

interface McpConnectViewProps {
  selectedAgent: AgentId;
  projectName: string;
  rootPath: string;
  mcpStatus: McpServerStatus;
  mcpLogs: McpActivityEntry[];
  mcpSettings: McpSettings;
  onChangeMcpSettings: (next: McpSettings) => void;
  onSelectAgent: (agent: AgentId) => void;
  onAttachExistingProject: (projectName: string, rootPath: string) => void;
  onSimulateMcpSync: () => void;
  onAnnounce: (msg: string) => void;
}

export function McpConnectView({
  selectedAgent,
  projectName,
  rootPath,
  mcpStatus,
  mcpLogs,
  mcpSettings,
  onChangeMcpSettings,
  onSelectAgent,
  onAttachExistingProject,
  onSimulateMcpSync,
  onAnnounce,
}: McpConnectViewProps) {
  const [transport, setTransport] = useState<McpTransport>('http');
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const configSnippet = buildMcpConfigSnippet(
    selectedAgent,
    transport,
    mcpStatus.endpoint,
  );
  const bootstrapPrompt = buildAiBootstrapPrompt(selectedAgent, projectName, rootPath);

  async function handleCopyConfig() {
    await copyToClipboard(configSnippet);
    setCopiedConfig(true);
    onAnnounce('Konfigurasi MCP disalin ke clipboard');
    window.setTimeout(() => setCopiedConfig(false), 1800);
  }

  async function handleCopyPrompt() {
    await copyToClipboard(bootstrapPrompt);
    setCopiedPrompt(true);
    onAnnounce('Prompt awal AI disalin ke clipboard');
    window.setTimeout(() => setCopiedPrompt(false), 1800);
  }

  async function handlePickExistingFolder() {
    const picked = await pickProjectFolder();
    if (!picked) return;
    try {
      const scan = await scanProjectFolder(picked, 'basic');
      onAttachExistingProject(scan.projectName, scan.rootPath);
      onAnnounce(`Proyek aktif diarahkan ke ${scan.projectName}`);
    } catch {
      const name = picked.split(/[/\\]/).filter(Boolean).pop() ?? 'Proyek Aktif';
      onAttachExistingProject(name, picked);
    }
  }

  return (
    <div className="w-full max-w-4xl mx-auto flex flex-col gap-gutter-lg">
      {/* Live MCP Status Banner */}
      <section className="rounded-lg bg-surface-container border border-outline p-gutter-xl flex flex-col gap-gutter-lg shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)]">
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Plug className="w-5 h-5 text-primary" aria-hidden="true" />
              <h1 className="font-headline text-headline-md text-on-surface">
                Hubungkan Coding Agent lewat MCP
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container border border-success/30 font-label text-label-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-success" />
                <span>{mcpStatus.running ? 'Aktif Lokal' : 'Siap Pakai'}</span>
              </span>
            </div>
            <p className="font-body text-body-sm text-on-surface-variant">
              Tempel konfigurasi MCP di bawah ke AI coding agent Anda, lalu biarkan AI memetakan struktur fitur proyek yang sudah ada dan menulis Wiki otomatis.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handlePickExistingFolder()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" aria-hidden="true" />
              <span>{rootPath ? `Folder: ${projectName}` : 'Pilih Folder Repo (Opsional)'}</span>
            </button>
          </div>
        </div>

        {/* 3x3 Coding Agent Selector */}
        <div className="grid grid-cols-3 sm:grid-cols-3 gap-gutter-sm">
          {CODING_AGENTS.map((agent) => {
            const isSelected = selectedAgent === agent.id;
            return (
              <button
                key={agent.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectAgent(agent.id)}
                className={`relative rounded-md p-gutter-md flex items-center gap-gutter-sm border text-left transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSelected
                    ? 'bg-burnt-orange-tint/40 border-primary shadow-[0_0_20px_-6px_rgba(249,115,22,0.55)]'
                    : 'bg-surface-container-low border-outline hover:border-outline-variant hover:bg-surface-container-high'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded inline-flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-primary/20 text-primary'
                      : 'bg-surface-container-high text-on-surface-variant'
                  }`}
                >
                  <AgentIcon iconKey={agent.iconKey} className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="font-title text-title-sm text-on-surface truncate">{agent.label}</p>
                  <p className="font-body text-[11px] text-on-surface-variant truncate">
                    {agent.contextFormat}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Transport & Config JSON */}
        <div className="rounded-md bg-surface-container-low border border-outline p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="font-title text-title-sm text-on-surface">
                Config MCP untuk {getAgentLabel(selectedAgent)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex rounded bg-surface border border-outline p-0.5">
                <button
                  type="button"
                  aria-pressed={transport === 'http'}
                  onClick={() => setTransport('http')}
                  className={`px-2.5 py-1 rounded font-label text-label-sm cursor-pointer ${
                    transport === 'http'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  HTTP Lokal (:4319)
                </button>
                <button
                  type="button"
                  aria-pressed={transport === 'stdio'}
                  onClick={() => setTransport('stdio')}
                  className={`px-2.5 py-1 rounded font-label text-label-sm cursor-pointer ${
                    transport === 'stdio'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Stdio (Node)
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyConfig()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary hover:text-primary cursor-pointer"
              >
                {copiedConfig ? (
                  <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedConfig ? 'Tersalin!' : 'Salin Config MCP'}</span>
              </button>
            </div>
          </div>

          <pre className="flow-scroll overflow-x-auto rounded bg-surface border border-outline/70 p-gutter-md font-code text-code-md text-on-surface">
            {configSnippet}
          </pre>

          <p className="font-body text-body-sm text-on-surface-variant">
            {countEnabledTools(mcpSettings)} tool MCP aktif (proyek, fitur &amp; checklist, wiki, skill, graf,
            ringkasan, dan lainnya). Atur mana yang boleh diakses AI di panel{' '}
            <span className="text-on-surface">Akses Fitur MCP</span> di bawah.
          </p>
        </div>

        {/* Prompt Awal untuk AI */}
        <div className="rounded-md bg-surface-container-low border border-outline p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="font-title text-title-sm text-on-surface">
                Prompt Awal ke AI (Agar AI Mengisi Fitur &amp; Wiki Proyek)
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
            >
              {copiedPrompt ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedPrompt ? 'Tersalin!' : 'Salin Prompt'}</span>
            </button>
          </div>

          <pre className="flow-scroll overflow-x-auto rounded bg-surface border border-outline/70 p-gutter-md font-code text-body-sm text-on-surface-variant whitespace-pre-wrap">
            {bootstrapPrompt}
          </pre>
        </div>
      </section>

      <McpAccessPanel settings={mcpSettings} onChange={onChangeMcpSettings} onAnnounce={onAnnounce} />

      {/* MCP Activity Log & Quick Simulation */}
      <section className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <h2 className="font-title text-title-md text-on-surface">
            Aktivitas MCP Terbaru ({mcpLogs.length})
          </h2>
          <button
            type="button"
            onClick={onSimulateMcpSync}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-burnt-orange-tint/60 border border-primary/50 text-primary font-label text-label-sm hover:bg-burnt-orange-tint cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tes Simulasi Sinkronisasi MCP</span>
          </button>
        </div>

        {mcpLogs.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-variant">
            Belum ada panggilan MCP masuk.
          </p>
        ) : (
          <ul className="flow-scroll max-h-48 overflow-y-auto space-y-1.5 pr-1">
            {mcpLogs.map((log) => (
              <li
                key={log.id}
                className={`rounded-md bg-surface-container-low border px-3 py-2 flex items-center justify-between gap-3 ${
                  log.status === 'denied' ? 'border-error/60' : 'border-outline'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded bg-surface-container-high border border-outline font-code text-[11px] shrink-0 ${
                      log.status === 'denied' ? 'text-error' : 'text-primary'
                    }`}
                  >
                    {log.tool}
                  </span>
                  <span className="font-body text-body-sm text-on-surface truncate">
                    {log.summary}
                  </span>
                </div>
                <span className="font-code text-[11px] text-on-surface-variant shrink-0">
                  {log.timestamp.slice(0, 19).replace('T', ' ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

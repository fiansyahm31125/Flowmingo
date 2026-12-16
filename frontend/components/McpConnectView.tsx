import { useState } from 'react';
import {
  Check,
  Copy,
  FolderOpen,
  Sparkles,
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

  const [promptOpen, setPromptOpen] = useState(false);
  const lastLog = mcpLogs[0];
  const stepBadge =
    'w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 font-label text-label-md';

  return (
    <div className="w-full grid gap-gutter-lg grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_380px] items-start">
      {/* Agent list */}
      <nav
        aria-label="Pilih coding agent"
        className="rounded-lg bg-surface-container-low border border-outline p-2 flex flex-row lg:flex-col gap-1 overflow-x-auto lg:overflow-visible flow-scroll"
      >
        <div className="hidden lg:block px-2 pt-1 pb-2 font-label text-[11px] uppercase tracking-wider text-on-surface-variant">
          Coding agent
        </div>
        {CODING_AGENTS.map((agent) => {
          const isSelected = selectedAgent === agent.id;
          return (
            <button
              key={agent.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectAgent(agent.id)}
              className={`shrink-0 lg:w-full flex items-center gap-2.5 min-h-12 px-2.5 py-1.5 rounded-md border text-left cursor-pointer transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isSelected
                  ? 'bg-surface-container-high border-primary'
                  : 'border-transparent hover:bg-surface-container'
              }`}
            >
              <span
                className={`w-7 h-7 rounded inline-flex items-center justify-center shrink-0 ${
                  isSelected ? 'bg-primary/20 text-primary' : 'bg-surface-container-high text-on-surface-variant'
                }`}
              >
                <AgentIcon iconKey={agent.iconKey} className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block font-title text-title-sm text-on-surface truncate">{agent.label}</span>
                <span className="block font-body text-[11px] text-on-surface-variant truncate">
                  {agent.contextFormat}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* Setup steps */}
      <div className="min-w-0 flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-end gap-gutter-sm">
          <div className="flex-1 min-w-[240px]">
            <h1 className="font-headline text-headline-md text-on-surface">
              Hubungkan {getAgentLabel(selectedAgent)}
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
              Tiga langkah. Setelah terhubung, agent bisa membaca dan menulis fitur serta wiki proyek ini.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handlePickExistingFolder()}
            title={rootPath || 'Pilih folder repo (opsional)'}
            className="inline-flex items-center gap-1.5 h-10 px-3 max-w-[260px] rounded-md border border-outline-variant bg-surface-container text-on-surface font-label text-label-md hover:border-primary/60 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span className="truncate">{rootPath ? `Folder: ${projectName}` : 'Pilih folder repo'}</span>
          </button>
        </div>

        {/* Step 1 */}
        <section className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span className={`${stepBadge} bg-primary text-on-primary`}>1</span>
            <h2 className="flex-1 min-w-[200px] font-title text-title-md text-on-surface">
              Tempel config ke {getAgentLabel(selectedAgent)}
            </h2>
            <div role="group" aria-label="Jenis koneksi" className="flex rounded-md bg-surface border border-outline p-0.5">
              {(['http', 'stdio'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={transport === t}
                  onClick={() => setTransport(t)}
                  className={`h-8 px-3 rounded font-label text-label-sm cursor-pointer ${
                    transport === t ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {t === 'http' ? `HTTP :${mcpStatus.port}` : 'Stdio (Node)'}
                </button>
              ))}
            </div>
          </div>
          <div className="relative">
            <pre className="flow-scroll overflow-x-auto rounded-md bg-surface border border-outline/70 p-gutter-md pr-28 font-code text-code-md text-on-surface">
              {configSnippet}
            </pre>
            <button
              type="button"
              onClick={() => void handleCopyConfig()}
              className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer"
            >
              {copiedConfig ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              <span>{copiedConfig ? 'Tersalin' : 'Salin'}</span>
            </button>
          </div>
          <p className="font-body text-body-sm text-on-surface-variant">
            {countEnabledTools(mcpSettings)} tool MCP aktif. Atur mana yang boleh dipakai AI di panel Akses Fitur.
          </p>
        </section>

        {/* Step 2 */}
        <section className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span className={`${stepBadge} bg-surface-container-highest text-on-surface`}>2</span>
            <div className="flex-1 min-w-[220px]">
              <h2 className="font-title text-title-md text-on-surface">Kirim prompt awal</h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Meminta agent memetakan fitur dan wiki dari folder repo ke proyek ini.
              </p>
            </div>
            <button
              type="button"
              aria-expanded={promptOpen}
              onClick={() => setPromptOpen((o) => !o)}
              className="h-10 px-3 rounded-md border border-outline-variant text-on-surface font-label text-label-md hover:border-primary/60 cursor-pointer"
            >
              {promptOpen ? 'Sembunyikan' : 'Lihat'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-md bg-surface-container-highest border border-outline-variant text-on-surface font-label text-label-md hover:border-primary cursor-pointer"
            >
              {copiedPrompt ? <Check className="w-4 h-4 text-success" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              <span>{copiedPrompt ? 'Tersalin' : 'Salin prompt'}</span>
            </button>
          </div>
          {promptOpen && (
            <pre className="flow-scroll overflow-x-auto max-h-72 rounded-md bg-surface border border-outline/70 p-gutter-md font-code text-body-sm text-on-surface-variant whitespace-pre-wrap">
              {bootstrapPrompt}
            </pre>
          )}
        </section>

        {/* Step 3 */}
        <section className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-wrap items-center gap-gutter-sm">
          <span className={`${stepBadge} bg-surface-container-highest text-on-surface`}>3</span>
          <div className="flex-1 min-w-[220px]">
            <h2 className="font-title text-title-md text-on-surface">Cek koneksi</h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              Panggilan pertama dari agent akan muncul di Aktivitas.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-2 font-label text-label-md ${
              lastLog ? 'text-on-success-container' : 'text-on-surface-variant'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${mcpStatus.running ? 'bg-success' : 'bg-primary'}`}
            />
            {lastLog
              ? `Terakhir: ${lastLog.timestamp.slice(0, 16).replace('T', ' ')}`
              : mcpStatus.running
                ? 'Server aktif, menunggu agent'
                : 'Server belum aktif'}
          </span>
          <button
            type="button"
            onClick={onSimulateMcpSync}
            className="inline-flex items-center gap-1.5 h-10 px-3 rounded-md border border-outline-variant text-on-surface font-label text-label-md hover:border-primary/60 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Tes simulasi</span>
          </button>
        </section>
      </div>

      {/* Access + activity */}
      <div className="lg:col-span-2 xl:col-span-1 min-w-0 flex flex-col gap-gutter-md">
        <McpAccessPanel settings={mcpSettings} onChange={onChangeMcpSettings} onAnnounce={onAnnounce} />

        <section className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-sm">
          <h2 className="font-title text-title-md text-on-surface">
            Aktivitas ({mcpLogs.length})
          </h2>
          {mcpLogs.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-variant">Belum ada panggilan MCP masuk.</p>
          ) : (
            <ol className="flow-scroll max-h-72 overflow-y-auto flex flex-col gap-1.5 pr-1">
              {mcpLogs.map((log) => (
                <li key={log.id} className="flex items-start gap-2.5 py-1">
                  <span className="font-code text-[11px] text-on-surface-variant shrink-0 pt-0.5 tabular-nums">
                    {log.timestamp.slice(11, 16) || log.timestamp.slice(0, 10)}
                  </span>
                  <span className="min-w-0 font-body text-body-sm">
                    <span className={`font-code text-[12px] ${log.status === 'denied' ? 'text-error' : 'text-primary'}`}>
                      {log.tool}
                    </span>
                    <span className={log.status === 'denied' ? 'text-error' : 'text-on-surface'}>
                      {' · '}
                      {log.status === 'denied' ? 'ditolak · ' : ''}
                      {log.summary}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

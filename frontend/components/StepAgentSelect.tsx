import { useState } from 'react';
import { ArrowRight, Check, Copy, Lock, ShieldCheck, Terminal } from 'lucide-react';
import { CODING_AGENTS } from '../data/agents';
import type { AgentId, PrivacyMode } from '../types/flowmingo';
import { buildSyncCommand } from '../utils/flowmingo';
import { copyToClipboard } from '../utils/desktop';
import { AgentIcon } from './AgentIcon';

interface StepAgentSelectProps {
  selectedAgent: AgentId;
  privacyMode: PrivacyMode;
  onSelectAgent: (agent: AgentId) => void;
  onSelectMode: (mode: PrivacyMode) => void;
  onContinue: () => void;
  onAnnounce: (message: string) => void;
}

export function StepAgentSelect({
  selectedAgent,
  privacyMode,
  onSelectAgent,
  onSelectMode,
  onContinue,
  onAnnounce,
}: StepAgentSelectProps) {
  const [copied, setCopied] = useState(false);
  const command = buildSyncCommand(selectedAgent, privacyMode);

  async function handleCopy() {
    await copyToClipboard(command);
    setCopied(true);
    onAnnounce('Perintah sinkronisasi disalin ke clipboard');
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <article className="w-full rounded-lg bg-surface-container border border-outline p-gutter-xl sm:p-section shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)] flex flex-col gap-gutter-xl">
      {/* Card Header */}
      <header className="flex flex-col gap-gutter-xs text-center">
        <h1 className="font-headline text-headline-lg text-on-surface text-balance">
          Sinkronkan Proyek yang Sudah Jalan
        </h1>
        <p className="font-body text-body-md text-on-surface-variant text-pretty max-w-xl mx-auto">
          Pilih coding agent yang Anda gunakan untuk membaca struktur repo secara aman
        </p>
      </header>

      {/* 3x3 Selectable Icon Grid of Coding Agents */}
      <section aria-label="Pilih coding agent">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-gutter-md items-stretch">
          {CODING_AGENTS.map((agent) => {
            const isSelected = selectedAgent === agent.id;
            return (
              <button
                key={agent.id}
                type="button"
                data-agent={agent.id}
                aria-pressed={isSelected}
                onClick={() => {
                  onSelectAgent(agent.id);
                  onAnnounce(`Agent ${agent.label} dipilih`);
                }}
                className={`relative rounded-md p-gutter-lg flex flex-col items-center justify-center gap-gutter-sm transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
                  isSelected
                    ? 'bg-burnt-orange-tint/40 border border-primary shadow-[0_0_20px_-4px_rgba(249,115,22,0.45)]'
                    : 'bg-surface-container-low border border-outline hover:border-outline-variant hover:bg-surface-container-high'
                }`}
              >
                {isSelected && (
                  <span className="absolute top-2.5 right-2.5 w-5 h-5 rounded-full bg-primary text-on-primary inline-flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                  </span>
                )}
                <span
                  className={`w-10 h-10 rounded inline-flex items-center justify-center ${
                    isSelected
                      ? 'bg-primary/20 text-primary'
                      : 'bg-surface-container-high text-on-surface-variant'
                  }`}
                >
                  <AgentIcon iconKey={agent.iconKey} className="w-[22px] h-[22px]" />
                </span>
                <span className="font-title text-title-sm text-on-surface">
                  {agent.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact 2-Option Security Toggle */}
      <section aria-label="Mode privasi sinkronisasi" className="flex flex-col gap-gutter-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md items-stretch">
          <button
            type="button"
            data-mode="basic"
            aria-pressed={privacyMode === 'basic'}
            onClick={() => {
              onSelectMode('basic');
              onAnnounce('Mode privasi Basic Sync dipilih');
            }}
            className={`rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm text-left transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
              privacyMode === 'basic'
                ? 'bg-surface-container-high border border-primary/70'
                : 'bg-surface-container-low border border-outline hover:border-outline-variant'
            }`}
          >
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-sm flex-wrap">
                <span className="font-title text-title-sm text-on-surface">Basic Sync</span>
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container border border-success/30 font-label text-label-sm">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Aman</span>
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                Hanya peta file &amp; metadata, .env diabaikan
              </p>
            </div>
          </button>

          <button
            type="button"
            data-mode="full"
            aria-pressed={privacyMode === 'full'}
            onClick={() => {
              onSelectMode('full');
              onAnnounce('Mode privasi Full Code Context dipilih');
            }}
            className={`rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm text-left transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
              privacyMode === 'full'
                ? 'bg-surface-container-high border border-primary/70'
                : 'bg-surface-container-low border border-outline hover:border-outline-variant'
            }`}
          >
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-sm">
                <span className="font-title text-title-sm text-on-surface">
                  Full Code Context
                </span>
                <Lock className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                Cuplikan kode terenkripsi
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Monospace Command / Prompt Preview Box */}
      <section
        aria-label="Pratinjau perintah sinkronisasi"
        className="rounded-md bg-surface-container-low border border-outline p-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
      >
        <div className="flex items-center gap-gutter-md min-w-0 flex-1">
          <Terminal className="w-[18px] h-[18px] text-primary shrink-0" aria-hidden="true" />
          <code className="font-code text-code-md text-on-surface break-all">
            {command}
          </code>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="shrink-0 inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change ease-state-change cursor-pointer"
        >
          {copied ? (
            <Check className="w-4 h-4 text-success" aria-hidden="true" />
          ) : (
            <Copy className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{copied ? 'Tersalin!' : 'Salin Perintah'}</span>
        </button>
      </section>

      {/* Card Footer with Solid Orange CTA */}
      <footer className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md pt-gutter-sm border-t border-outline">
        <p className="font-body text-body-sm text-on-surface-variant">
          Koneksi terenkripsi lokal — file sensitif tidak pernah dikirim.
        </p>
        <button
          type="button"
          onClick={onContinue}
          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container transition-colors duration-state-change ease-state-change shadow-[0_0_20px_-4px_rgba(249,115,22,0.5)] cursor-pointer"
        >
          <span>Lanjutkan</span>
          <ArrowRight className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </footer>
    </article>
  );
}

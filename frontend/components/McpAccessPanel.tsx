import { useState } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Eye,
  Lock,
  Pencil,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { McpScope, McpSettings } from '../types/flowmingo';
import {
  MCP_SCOPES,
  MCP_TOOLS,
  allEnabledMcpSettings,
  countEnabledTools,
  defaultMcpSettings,
  isAllEnabled,
  readOnlyMcpSettings,
  setScopePermission,
  toolsForScope,
} from '../utils/mcpPermissions';

interface McpAccessPanelProps {
  settings: McpSettings;
  onChange: (next: McpSettings) => void;
  onAnnounce: (msg: string) => void;
}

interface SwitchProps {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (value: boolean) => void;
}

function Switch({ checked, disabled, label, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      } ${checked ? 'bg-primary border-primary' : 'bg-surface-container-high border-outline-variant'}`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-on-primary shadow transition-transform duration-state-change ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px] bg-on-surface-variant'
        }`}
      />
    </button>
  );
}

export function McpAccessPanel({ settings, onChange, onAnnounce }: McpAccessPanelProps) {
  const [expanded, setExpanded] = useState<McpScope | null>(null);
  const allOn = isAllEnabled(settings);
  const activeTools = countEnabledTools(settings);

  const apply = (next: McpSettings, msg: string) => {
    onChange(next);
    onAnnounce(msg);
  };

  const scopeLabel = (id: McpScope) => MCP_SCOPES.find((s) => s.id === id)?.label ?? id;

  return (
    <section className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" aria-hidden="true" />
            <h2 className="font-title text-title-md text-on-surface">Akses Fitur MCP</h2>
            <span className="px-2 py-0.5 rounded-full bg-surface-container-high border border-outline font-label text-label-sm text-on-surface-variant">
              {activeTools} / {MCP_TOOLS.length} tool aktif
            </span>
          </div>
          <p className="font-body text-body-sm text-on-surface-variant">
            Pilih data apa saja yang boleh dibaca atau diubah AI. Fitur yang dimatikan tidak terlihat oleh AI
            dan setiap percobaan aksesnya ditolak serta dicatat di log.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 font-label text-label-sm text-on-surface shrink-0">
          <span>{settings.enabled ? 'MCP aktif' : 'MCP mati'}</span>
          <Switch
            checked={settings.enabled}
            label="Saklar utama akses MCP"
            onChange={(v) =>
              apply({ ...settings, enabled: v }, v ? 'Akses MCP diaktifkan' : 'Akses MCP dimatikan')
            }
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={allOn}
          onClick={() => apply(allEnabledMcpSettings(), 'Semua fitur MCP diaktifkan')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-60 disabled:cursor-default"
        >
          <CheckCheck className="w-4 h-4" aria-hidden="true" />
          <span>{allOn ? 'Semua Fitur Aktif' : 'Aktifkan Semua'}</span>
        </button>
        <button
          type="button"
          onClick={() => apply(readOnlyMcpSettings(settings), 'Akses MCP diatur hanya baca')}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer"
        >
          <Eye className="w-4 h-4" aria-hidden="true" />
          <span>Hanya Baca</span>
        </button>
        <button
          type="button"
          onClick={() => apply(defaultMcpSettings(), 'Akses MCP dikembalikan ke default')}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>Reset Default</span>
        </button>
      </div>

      <div className={`rounded-md border border-outline overflow-hidden ${settings.enabled ? '' : 'opacity-50'}`}>
        <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-gutter-md px-3 py-2 bg-surface-container-low border-b border-outline font-label text-label-sm text-on-surface-variant">
          <span>Kelompok Fitur</span>
          <span className="inline-flex items-center gap-1 w-12 justify-center"><Eye className="w-3.5 h-3.5" aria-hidden="true" />Baca</span>
          <span className="inline-flex items-center gap-1 w-12 justify-center"><Pencil className="w-3.5 h-3.5" aria-hidden="true" />Tulis</span>
          <span className="w-16 text-right">Tool</span>
        </div>
        <ul>
          {MCP_SCOPES.map((scope) => {
            const perm = settings.permissions[scope.id] ?? { read: false, write: false };
            const tools = toolsForScope(scope.id);
            const isOpen = expanded === scope.id;
            const hasRisky = tools.some((t) => t.risky && t.access === 'write');
            return (
              <li key={scope.id} className="border-b border-outline last:border-b-0">
                <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-gutter-md px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
                      {scope.id === 'files' && <Lock className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />}
                      {scope.label}
                      {hasRisky && perm.write && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-error"
                          aria-label="Termasuk aksi berisiko (hapus / pindah proyek)"
                        />
                      )}
                    </p>
                    <p className="font-body text-[12px] text-on-surface-variant truncate">{scope.description}</p>
                  </div>
                  <span className="w-12 inline-flex justify-center">
                    <Switch
                      checked={perm.read}
                      disabled={!settings.enabled}
                      label={`Izinkan AI membaca ${scope.label}`}
                      onChange={(v) =>
                        apply(
                          setScopePermission(settings, scope.id, 'read', v),
                          `${scopeLabel(scope.id)}: baca ${v ? 'diizinkan' : 'dimatikan'}`,
                        )
                      }
                    />
                  </span>
                  <span className="w-12 inline-flex justify-center">
                    {scope.hasWrite ? (
                      <Switch
                        checked={perm.write}
                        disabled={!settings.enabled}
                        label={`Izinkan AI mengubah ${scope.label}`}
                        onChange={(v) =>
                          apply(
                            setScopePermission(settings, scope.id, 'write', v),
                            `${scopeLabel(scope.id)}: tulis ${v ? 'diizinkan' : 'dimatikan'}`,
                          )
                        }
                      />
                    ) : (
                      <span className="text-on-surface-variant" aria-label="Tidak ada aksi tulis">—</span>
                    )}
                  </span>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : scope.id)}
                    className="w-16 inline-flex items-center justify-end gap-0.5 font-label text-label-sm text-on-surface-variant hover:text-primary cursor-pointer"
                  >
                    <span>{tools.length}</span>
                    {isOpen ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronRight className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
                {isOpen && (
                  <ul className="px-3 pb-3 flex flex-col gap-1">
                    {tools.map((t) => {
                      const enabled = settings.enabled && perm.read && (t.access === 'read' || perm.write);
                      return (
                        <li
                          key={t.name}
                          className={`rounded bg-surface-container-low border border-outline px-2.5 py-1.5 flex items-start gap-2 ${enabled ? '' : 'opacity-50'}`}
                        >
                          <code className="font-code text-[11px] text-primary shrink-0 pt-0.5">{t.name}</code>
                          <span className="font-body text-[12px] text-on-surface-variant flex-1">{t.description}</span>
                          <span className="font-label text-[10px] uppercase tracking-wide text-on-surface-variant shrink-0 pt-0.5 inline-flex items-center gap-1">
                            {t.risky && <AlertTriangle className="w-3 h-3 text-error" aria-label="Berisiko" />}
                            {t.access === 'read' ? 'baca' : 'tulis'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

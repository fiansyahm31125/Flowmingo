import { BookOpen, Layers, Network, Plug } from 'lucide-react';
import type { ActiveTab, McpServerStatus } from '../types/flowmingo';
import { FlamingoLogo } from './FlamingoLogo';
import { type AppUpdateState, UpdateStatusButton } from './UpdateNotice';
import { WindowTitleControls } from './WindowTitleControls';

interface TopBarProps {
  activeTab: ActiveTab;
  projectName: string;
  featureCount: number;
  doneCount: number;
  mcpStatus: McpServerStatus;
  updater?: AppUpdateState;
  onSelectTab: (tab: ActiveTab) => void;
}

const TABS: { id: ActiveTab; label: string; icon: typeof Layers }[] = [
  { id: 'features', label: 'Fitur', icon: Layers },
  { id: 'graph', label: 'Graph', icon: Network },
  { id: 'wiki', label: 'Wiki', icon: BookOpen },
  { id: 'mcp', label: 'Hubungkan MCP', icon: Plug },
];

export function TopBar({
  activeTab,
  projectName,
  featureCount,
  doneCount,
  mcpStatus,
  updater,
  onSelectTab,
}: TopBarProps) {
  return (
    <header className="w-full border-b border-outline bg-surface-container-low/95 shrink-0 select-none">
      <div className="w-full max-w-7xl mx-auto px-gutter-lg sm:px-gutter-xl py-2.5 flex flex-wrap items-center justify-between gap-gutter-md">
        {/* Brand lockup with Flamingo icon replacing letter F */}
        <div
          data-tauri-drag-region
          aria-label="Flowmingo"
          className="flex items-center gap-1.5 min-w-0 cursor-default"
        >
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-on-primary shadow-[0_0_16px_-2px_rgba(249,115,22,0.5)] shrink-0">
            <FlamingoLogo className="w-[22px] h-[22px]" />
          </div>
          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="sr-only-live">Flowmingo</span>
            <span
              aria-hidden="true"
              className="font-headline text-headline-md text-on-surface tracking-tight"
            >
              lowmingo
            </span>
            <span className="hidden md:inline-block px-gutter-sm py-0.5 rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant truncate max-w-[180px]">
              {projectName}
            </span>
          </div>
        </div>

        {/* 4-Tab Navigation */}
        <nav aria-label="Navigasi utama Flowmingo" className="order-3 sm:order-2 w-full sm:w-auto">
          <div
            role="tablist"
            className="flex items-center gap-1 rounded-full bg-surface-container border border-outline p-1 overflow-x-auto"
          >
            {TABS.map(({ id, label, icon: Icon }) => {
              const isSelected = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-label text-label-md whitespace-nowrap transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSelected
                      ? 'bg-primary text-on-primary shadow-[0_0_12px_-3px_rgba(249,115,22,0.6)]'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  {id === 'features' && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full font-code text-[10px] ${
                        isSelected
                          ? 'bg-on-primary/15 text-on-primary'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      {doneCount}/{featureCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Status pills & Window controls */}
        <div className="order-2 sm:order-3 flex items-center gap-gutter-sm shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('mcp')}
            title={
              mcpStatus.running
                ? `Server MCP lokal aktif di ${mcpStatus.endpoint}`
                : 'Klik untuk lihat panduan koneksi MCP'
            }
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-outline bg-surface-container-high font-code text-label-sm text-on-surface-variant hover:border-primary/60 hover:text-on-surface transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${
                mcpStatus.running ? 'bg-success' : 'bg-primary'
              }`}
            />
            <span>MCP :{mcpStatus.port}</span>
          </button>

          {updater && <UpdateStatusButton updater={updater} />}

          <WindowTitleControls />
        </div>
      </div>
    </header>
  );
}

import { useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Cloud,
  CloudAlert,
  FolderKanban,
  Info,
  KeyRound,
  Layers,
  LogOut,
  Network,
  Palette,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  AuthMode,
  DriveSyncState,
  GoogleAccountProfile,
  McpServerStatus,
  SavedProjectSnapshot,
} from '../types/flowmingo';
import { FlamingoLogo } from './FlamingoLogo';
import { type AppUpdateState, UpdateStatusButton } from './UpdateNotice';
import { WebModeControl } from './WebModeControl';

interface TopBarProps {
  activeTab: ActiveTab;
  projectName: string;
  featureCount: number;
  doneCount: number;
  mcpStatus: McpServerStatus;
  updater?: AppUpdateState;
  authMode?: AuthMode;
  accountProfile?: GoogleAccountProfile | null;
  driveConnected?: boolean;
  driveSyncState?: DriveSyncState;
  accountBusy?: boolean;
  skillCount?: number;
  savedProjects?: SavedProjectSnapshot[];
  onSwitchProject?: (projectId: string) => void;
  onCreateProject?: (projectName: string) => void;
  onRenameProject?: (nextName: string) => void;
  onDeleteSavedProject?: (projectId: string) => void;
  onOpenAppearance?: () => void;
  onOpenCommandPalette?: () => void;
  onSyncDriveNow?: () => void;
  onReconnectDrive?: () => void;
  onConfigureOAuth?: () => void;
  onLogout?: () => void;
  onSelectTab: (tab: ActiveTab) => void;
}

const TABS: { id: ActiveTab; label: string; icon: typeof Layers }[] = [
  { id: 'features', label: 'Fitur', icon: Layers },
  { id: 'graph', label: 'Graph', icon: Network },
  { id: 'wiki', label: 'Wiki', icon: BookOpen },
  { id: 'skills', label: 'Skills', icon: Sparkles },
  { id: 'mcp', label: 'MCP', icon: Plug },
];

export function TopBar({
  activeTab,
  projectName,
  featureCount,
  doneCount,
  mcpStatus,
  updater,
  authMode = 'local',
  accountProfile = null,
  driveConnected = false,
  driveSyncState = 'idle',
  accountBusy = false,
  skillCount = 0,
  savedProjects = [],
  onSwitchProject,
  onCreateProject,
  onRenameProject,
  onDeleteSavedProject,
  onOpenAppearance,
  onOpenCommandPalette,
  onSyncDriveNow,
  onReconnectDrive,
  onConfigureOAuth,
  onLogout,
  onSelectTab,
}: TopBarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [renamingProject, setRenamingProject] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  const initialLetter = accountProfile?.email?.[0]?.toUpperCase();
  const updateAvailable = Boolean(updater && (updater.update ?? updater.remoteLatest));
  const isDriveActive = authMode === 'drive' && driveConnected;
  const syncStatusText =
    driveSyncState === 'saving'
      ? 'Menyimpan ke Google Drive…'
      : driveSyncState === 'conflict'
        ? 'Konflik sinkronisasi Google Drive'
        : driveSyncState === 'error'
          ? 'Gagal sinkronisasi ke Drive'
          : isDriveActive
            ? driveSyncState === 'saved'
              ? 'Tersinkron ke Google Drive'
              : 'Google Drive terhubung'
            : authMode === 'drive'
              ? 'Google Drive terputus'
              : 'Mode Lokal (Offline)';

  return (
    <header className="w-full border-b border-outline bg-surface-container-low/95 shrink-0 select-none">
      <div className="w-full max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2">
        {/* Brand + project switcher */}
        <div className="flex items-center gap-gutter-sm min-w-0 shrink-0">
          <div
            aria-label="Flowmingo"
            className="flex items-center gap-1.5 shrink-0 cursor-default"
          >
            <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-on-primary shadow-[0_0_16px_-2px_rgba(249,115,22,0.5)] shrink-0">
              <FlamingoLogo className="w-[22px] h-[22px]" />
            </div>
            <span className="sr-only-live">Flowmingo</span>
            <span
              aria-hidden="true"
              className="hidden xl:inline font-headline text-headline-md text-on-surface tracking-tight"
            >
              lowmingo
            </span>
          </div>

          <div className="relative min-w-0">
            <button
              id="project-switcher-btn"
              type="button"
              aria-haspopup="menu"
              aria-expanded={projectMenuOpen}
              onClick={() => setProjectMenuOpen((o) => !o)}
              title="Ganti, buat, atau ubah nama proyek"
              disabled={!onCreateProject}
              className="inline-flex items-center gap-1.5 h-9 max-w-[150px] xl:max-w-[220px] px-3 rounded-md border border-outline-variant bg-surface-container text-on-surface font-label text-label-md hover:border-primary/60 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <FolderKanban className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="truncate">{projectName}</span>
              {onCreateProject && (
                <ChevronDown className="w-3.5 h-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
              )}
            </button>
            {projectMenuOpen && onCreateProject && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setProjectMenuOpen(false)} />
                <div
                  role="menu"
                  aria-label="Pilih proyek"
                  className="absolute left-0 mt-1.5 w-72 rounded-md bg-surface-container border border-outline-variant shadow-[0_18px_40px_-8px_rgba(0,0,0,0.75)] p-1.5 z-50 text-body-sm"
                >
                    {onCreateProject && (
                      <div className="p-1 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
                          <span className="flex items-center gap-1">
                            <FolderKanban className="w-3 h-3 text-primary" aria-hidden="true" />
                            <span>Proyek ({savedProjects.length + 1})</span>
                          </span>
                          {onRenameProject && !renamingProject && (
                            <button
                              type="button"
                              aria-label="Ubah nama proyek aktif"
                              title="Ubah nama proyek aktif"
                              onClick={() => {
                                setRenameDraft(projectName);
                                setRenamingProject(true);
                              }}
                              className="p-0.5 rounded text-on-surface-variant hover:text-primary cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {renamingProject && onRenameProject ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const clean = renameDraft.trim();
                              if (clean) onRenameProject(clean);
                              setRenamingProject(false);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              autoFocus
                              className="flex-1 min-w-0 rounded bg-surface-container-low border border-primary px-2 py-0.5 text-[11px] text-on-surface"
                            />
                            <button
                              type="submit"
                              aria-label="Simpan nama proyek"
                              className="p-1 rounded bg-primary text-on-primary cursor-pointer"
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Batal ubah nama proyek"
                              onClick={() => setRenamingProject(false)}
                              className="p-1 rounded bg-surface-container-high text-on-surface-variant cursor-pointer"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </form>
                        ) : (
                          <div className="px-2 py-1.5 rounded bg-primary/10 border border-primary/30 text-body-sm font-medium text-on-surface truncate">
                            ● {projectName}
                          </div>
                        )}
                        {savedProjects.length > 0 && onSwitchProject && (
                          <div className="flex flex-col gap-0.5 max-h-56 overflow-y-auto flow-scroll">
                            {savedProjects.map((proj) => (
                              <div
                                key={proj.id}
                                className="flex items-center gap-1 rounded hover:bg-surface-container-high"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setProjectMenuOpen(false);
                                    onSwitchProject(proj.id);
                                  }}
                                  className="flex-1 min-w-0 text-left px-2 py-1.5 text-body-sm text-on-surface-variant hover:text-on-surface truncate cursor-pointer"
                                >
                                  ↳ {proj.projectName}
                                </button>
                                {onDeleteSavedProject && (
                                  <button
                                    type="button"
                                    aria-label={`Hapus proyek ${proj.projectName}`}
                                    title={`Hapus proyek ${proj.projectName}`}
                                    onClick={() => {
                                      if (
                                        window.confirm(
                                          `Hapus proyek tersimpan "${proj.projectName}" beserta fitur, wiki, dan skill-nya? Tindakan ini tidak bisa dibatalkan.`,
                                        )
                                      ) {
                                        onDeleteSavedProject(proj.id);
                                      }
                                    }}
                                    className="p-1 rounded text-on-surface-variant hover:text-error cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const clean = newProjectName.trim();
                            if (!clean) return;
                            onCreateProject(clean);
                            setNewProjectName('');
                            setProjectMenuOpen(false);
                          }}
                          className="flex gap-1"
                        >
                          <input
                            type="text"
                            value={newProjectName}
                            onChange={(e) => setNewProjectName(e.target.value)}
                            placeholder="+ Proyek baru..."
                            className="flex-1 min-w-0 rounded bg-surface-container-low border border-outline px-2 py-1 text-[11px] text-on-surface placeholder:text-on-surface-variant/60"
                          />
                          <button
                            type="submit"
                            disabled={!newProjectName.trim()}
                            aria-label="Buat proyek baru"
                            className="px-2 py-1 rounded bg-primary text-on-primary cursor-pointer disabled:opacity-50"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </form>
                      </div>
                    )}

                </div>
              </>
            )}
          </div>
        </div>

        {/* 5-Tab Navigation (wraps cleanly on narrow desktop, single row on lg+) */}
        <nav aria-label="Navigasi utama Flowmingo" className="order-3 lg:order-2 w-full lg:w-auto min-w-0 lg:shrink-0">
          <div
            role="tablist"
            className="flex items-center justify-center lg:justify-start gap-0.5 rounded-full bg-surface-container border border-outline p-1"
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
                  className={`inline-flex items-center gap-1 px-2 lg:px-2.5 py-1 rounded-full font-label text-[12px] lg:text-label-md whitespace-nowrap transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSelected
                      ? 'bg-primary text-on-primary shadow-[0_0_12px_-3px_rgba(249,115,22,0.6)]'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  {id === 'features' && (
                    <span
                      className={`hidden xl:inline px-1.5 py-0.2 rounded-full font-code text-[10px] ${
                        isSelected
                          ? 'bg-on-primary/15 text-on-primary'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      {doneCount}/{featureCount}
                    </span>
                  )}
                  {id === 'skills' && skillCount > 0 && (
                    <span
                      className={`hidden xl:inline px-1.5 py-0.2 rounded-full font-code text-[10px] ${
                        isSelected
                          ? 'bg-on-primary/15 text-on-primary'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      {skillCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Status pills, Web Mode, Command Palette, Update button & Account Menu */}
        <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
          {onOpenCommandPalette && (
            <button
              id="command-palette-btn"
              type="button"
              onClick={onOpenCommandPalette}
              title="Command Palette (Ctrl+K)"
              aria-label="Buka Command Palette"
              className="inline-flex items-center gap-2 h-9 px-2.5 xl:min-w-[200px] rounded-md border border-outline bg-surface text-on-surface-variant hover:border-primary/60 hover:text-on-surface transition-colors duration-state-change cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline flex-1 text-left font-body text-body-sm">Cari atau perintah…</span>
              <span className="hidden lg:inline font-code text-[10px] px-1.5 py-0.5 rounded border border-outline-variant">Ctrl K</span>
            </button>
          )}
          <div
            role="group"
            aria-label="Status koneksi"
            className="inline-flex items-center gap-1 h-9 pl-1 pr-1 rounded-md border border-outline bg-surface-container-high"
          >
            <WebModeControl variant="grouped" />
            <button
              type="button"
              onClick={() => onSelectTab('mcp')}
              title={
                mcpStatus.running
                  ? `Server MCP lokal aktif di ${mcpStatus.endpoint}`
                  : 'Klik untuk lihat panduan koneksi MCP'
              }
              className="inline-flex items-center gap-1.5 h-7 px-2 rounded font-code text-label-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${
                  mcpStatus.running ? 'bg-success' : 'bg-primary'
                }`}
              />
              <span>
                <span className="hidden xl:inline">MCP </span>:{mcpStatus.port}
              </span>
            </button>
          </div>

          {updater && (updateAvailable || !onLogout) && (
            <UpdateStatusButton updater={updater} />
          )}

          {/* PostDove-style Account Menu & Quick Logout */}
          {onLogout && (
            <div className="relative">
              <button
                id="account-menu-btn"
                type="button"
                aria-label="Menu akun"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                title={
                  accountProfile?.email
                    ? `Akun: ${accountProfile.email}`
                    : 'Akun & Google Drive'
                }
                onClick={() => setAccountMenuOpen((o) => !o)}
                className="relative inline-flex items-center justify-center h-9 w-9 bg-surface-container-high hover:border-primary/60 border border-outline rounded text-on-surface transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary/20 text-primary font-label text-label-sm font-bold">
                  {initialLetter || <User className="w-3.5 h-3.5" aria-hidden="true" />}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ring-surface-container-low ${
                    driveSyncState === 'conflict' || driveSyncState === 'error'
                      ? 'bg-error'
                      : isDriveActive
                        ? 'bg-success'
                        : 'bg-primary'
                  }`}
                />
              </button>

              {accountMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAccountMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    aria-label="Aksi akun dan Google Drive"
                    className="absolute right-0 mt-1.5 w-64 rounded-md bg-surface-container border border-outline-variant shadow-[0_18px_40px_-8px_rgba(0,0,0,0.75)] p-1.5 z-50 text-body-sm"
                  >
                    <div className="px-2.5 py-2 space-y-0.5 border-b border-outline mb-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
                        Akun Aktif
                      </div>
                      {accountProfile?.name && (
                        <div className="font-semibold text-on-surface truncate">
                          {accountProfile.name}
                        </div>
                      )}
                      <div className="font-code text-[11px] text-on-surface-variant truncate">
                        {accountProfile?.email || 'Mode Lokal (Offline)'}
                      </div>
                      <div className="pt-1 flex items-center gap-1.5 text-[11px]">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            driveSyncState === 'conflict' ||
                            driveSyncState === 'error'
                              ? 'bg-error'
                              : isDriveActive
                                ? 'bg-success'
                                : 'bg-primary'
                          }`}
                        />
                        <span className="text-on-surface-variant truncate">
                          {syncStatusText}
                        </span>
                      </div>
                    </div>

                    {authMode === 'drive' && onSyncDriveNow && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={accountBusy}
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onSyncDriveNow();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>Sinkronkan ke Drive Sekarang</span>
                      </button>
                    )}

                    {onReconnectDrive && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={accountBusy}
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onReconnectDrive();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer disabled:opacity-50"
                      >
                        {driveSyncState === 'conflict' ||
                        driveSyncState === 'error' ? (
                          <CloudAlert className="w-3.5 h-3.5 text-error shrink-0" aria-hidden="true" />
                        ) : (
                          <Cloud className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {isDriveActive
                            ? 'Hubungkan Ulang Google Drive'
                            : 'Hubungkan Google Drive'}
                        </span>
                      </button>
                    )}

                    {onOpenAppearance && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onOpenAppearance();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                      >
                        <Palette className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>Appearance / Tampilan</span>
                      </button>
                    )}

                    {onConfigureOAuth && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onConfigureOAuth();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
                        <span>Atur Google OAuth</span>
                      </button>
                    )}

                    {updater && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          updater.setOpen(true);
                          void updater.checkUpdate(true);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                      >
                        <Info className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span className="flex-1">Versi &amp; catatan rilis</span>
                        <span className="font-code text-[11px]">v{updater.version || '…'}</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-outline" />

                    <button
                      id="account-signout-btn"
                      type="button"
                      role="menuitem"
                      disabled={accountBusy}
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left font-medium text-error hover:bg-error/15 cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{accountBusy ? 'Keluar…' : 'Keluar (Sign out)'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

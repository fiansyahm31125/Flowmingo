import { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock3,
  Cpu,
  FileCode2,
  Network,
  Plus,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import type { FeatureItem, FeatureStatus } from '../types/flowmingo';
import {
  filterFeatures,
  getFeatureProgress,
  nextFeatureStatus,
} from '../utils/flowmingo';

interface FeaturesViewProps {
  projectName: string;
  features: FeatureItem[];
  onAddFeature: (input: {
    title: string;
    module: string;
    status: FeatureStatus;
    description: string;
  }) => void;
  onUpdateFeatureStatus: (id: string, status: FeatureStatus) => void;
  onDeleteFeature: (id: string) => void;
  onOpenWikiForFeature: (feature: FeatureItem) => void;
  onViewInGraph: (featureId: string) => void;
}

const STATUS_META: Record<
  FeatureStatus,
  { label: string; badgeClass: string; icon: typeof Circle }
> = {
  belum: {
    label: 'Belum',
    badgeClass: 'bg-surface-container-high text-on-surface-variant border-outline-variant',
    icon: Circle,
  },
  proses: {
    label: 'Proses',
    badgeClass: 'bg-burnt-orange-tint/60 text-primary border-primary/50',
    icon: Clock3,
  },
  selesai: {
    label: 'Selesai',
    badgeClass: 'bg-success-container text-on-success-container border-success/40',
    icon: CheckCircle2,
  },
};

export function FeaturesView({
  projectName,
  features,
  onAddFeature,
  onUpdateFeatureStatus,
  onDeleteFeature,
  onOpenWikiForFeature,
  onViewInGraph,
}: FeaturesViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FeatureStatus | 'semua'>('semua');
  const [moduleFilter, setModuleFilter] = useState<string>('semua');

  const [newTitle, setNewTitle] = useState('');
  const [newModule, setNewModule] = useState('Umum');
  const [newStatus, setNewStatus] = useState<FeatureStatus>('belum');
  const [newDescription, setNewDescription] = useState('');

  const modules = useMemo(() => {
    const set = new Set<string>(['semua']);
    for (const f of features) {
      if (f.module.trim()) set.add(f.module.trim());
    }
    return [...set];
  }, [features]);

  const progress = useMemo(() => getFeatureProgress(features), [features]);
  const filtered = useMemo(
    () => filterFeatures(features, query, statusFilter, moduleFilter),
    [features, query, statusFilter, moduleFilter],
  );

  function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    onAddFeature({
      title: cleanTitle,
      module: newModule.trim() || 'Umum',
      status: newStatus,
      description: newDescription.trim(),
    });
    setNewTitle('');
    setNewDescription('');
    setNewStatus('belum');
  }

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-gutter-lg">
      {/* Header & Progress Bar */}
      <section
        aria-label="Ringkasan fitur proyek"
        className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">
              Struktur Fitur — {projectName}
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
              AI mengisi &amp; memperbarui fitur proyek yang sudah ada lewat MCP, atau Anda bisa tambah dan ubah statusnya langsung di sini.
            </p>
          </div>

          <div className="flex items-center gap-gutter-sm shrink-0">
            <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container border border-success/30 font-label text-label-sm">
              {progress.done} Selesai
            </span>
            <span className="px-3 py-1 rounded-full bg-burnt-orange-tint/60 text-primary border border-primary/40 font-label text-label-sm">
              {progress.inProgress} Proses
            </span>
            <span className="px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant border border-outline-variant font-label text-label-sm">
              {progress.todo} Belum
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-md">
          <div className="flex-1 h-2.5 rounded-full bg-surface-container-low border border-outline overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-primary to-success transition-all duration-surface-enter"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <span className="font-code text-label-md text-on-surface tabular-nums shrink-0">
            {progress.done}/{progress.total} ({progress.percent}%)
          </span>
        </div>
      </section>

      {/* Simple 1-Row Quick Add Feature Bar */}
      <form
        onSubmit={handleQuickAdd}
        aria-label="Tambah fitur baru"
        className="rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-sm"
      >
        <div className="flex flex-col sm:flex-row gap-gutter-sm">
          <div className="flex-1 min-w-0">
            <label htmlFor="quick-feature-title" className="sr-only-live">
              Nama fitur baru
            </label>
            <input
              id="quick-feature-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Tambah fitur baru... (contoh: Ekspor laporan PDF atau Refresh token otomatis)"
              className="w-full rounded-md bg-surface-container-low border border-outline px-gutter-md py-gutter-sm font-body text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm shrink-0">
            <label htmlFor="quick-feature-module" className="sr-only-live">
              Nama modul
            </label>
            <input
              id="quick-feature-module"
              type="text"
              value={newModule}
              onChange={(e) => setNewModule(e.target.value)}
              placeholder="Modul"
              className="w-28 rounded-md bg-surface-container-low border border-outline px-3 py-gutter-sm font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />

            <label htmlFor="quick-feature-status" className="sr-only-live">
              Status awal fitur
            </label>
            <select
              id="quick-feature-status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as FeatureStatus)}
              className="rounded-md bg-surface-container-low border border-outline px-3 py-gutter-sm font-label text-label-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="belum">Belum</option>
              <option value="proses">Proses</option>
              <option value="selesai">Selesai</option>
            </select>

            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-burnt-orange-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Tambah Fitur</span>
            </button>
          </div>
        </div>

        {newTitle.trim().length > 0 && (
          <div>
            <label htmlFor="quick-feature-desc" className="sr-only-live">
              Catatan singkat fitur (opsional)
            </label>
            <input
              id="quick-feature-desc"
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Catatan singkat / kriteria selesai (opsional)..."
              className="w-full rounded-md bg-surface-container-low border border-outline px-gutter-md py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
        )}
      </form>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status fitur">
          {(['semua', 'belum', 'proses', 'selesai'] as const).map((st) => {
            const active = statusFilter === st;
            const label =
              st === 'semua'
                ? 'Semua'
                : st === 'belum'
                  ? 'Belum'
                  : st === 'proses'
                    ? 'Proses'
                    : 'Selesai';
            return (
              <button
                key={st}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-full border font-label text-label-sm transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  active
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container border-outline text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            );
          })}

          <label htmlFor="module-filter-select" className="sr-only-live">
            Filter modul
          </label>
          <select
            id="module-filter-select"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="ml-1 rounded-full bg-surface-container border border-outline px-3 py-1.5 font-label text-label-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {modules.map((m) => (
              <option key={m} value={m}>
                {m === 'semua' ? 'Semua Modul' : `Modul: ${m}`}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <label htmlFor="feature-search-input" className="sr-only-live">
            Cari fitur
          </label>
          <Search
            className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="feature-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari fitur atau file..."
            className="w-full rounded-md bg-surface-container border border-outline pl-9 pr-3 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>
      </div>

      {/* Feature List */}
      {filtered.length === 0 ? (
        <div className="rounded-lg bg-surface-container border border-dashed border-outline-variant p-gutter-xl text-center">
          <p className="font-title text-title-sm text-on-surface">
            Belum ada fitur yang cocok dengan filter ini
          </p>
          <p className="font-body text-body-sm text-on-surface-variant mt-1">
            Tambahkan fitur lewat form di atas atau sinkronkan langsung dari AI via MCP.
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          {filtered.map((feat) => {
            const meta = STATUS_META[feat.status];
            const StatusIcon = meta.icon;
            return (
              <li
                key={feat.id}
                className="rounded-lg bg-surface-container border border-outline p-gutter-lg flex flex-col justify-between gap-gutter-md hover:border-outline-variant transition-colors duration-state-change"
              >
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateFeatureStatus(feat.id, nextFeatureStatus(feat.status))
                      }
                      title="Klik untuk ubah status (Belum → Proses → Selesai)"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-label text-label-sm shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${meta.badgeClass}`}
                    >
                      <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{meta.label}</span>
                    </button>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      <span className="px-2 py-0.5 rounded bg-surface-container-high border border-outline font-label text-label-sm text-on-surface-variant">
                        {feat.module}
                      </span>
                      <span
                        title={feat.source === 'mcp' ? 'Ditambahkan/diperbarui oleh AI via MCP' : 'Ditambahkan manual oleh user'}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline font-code text-[11px] text-on-surface-variant"
                      >
                        {feat.source === 'mcp' ? (
                          <Cpu className="w-3 h-3 text-primary" aria-hidden="true" />
                        ) : (
                          <User className="w-3 h-3 text-on-surface-variant" aria-hidden="true" />
                        )}
                        <span>{feat.source === 'mcp' ? 'MCP' : 'Manual'}</span>
                      </span>
                    </div>
                  </div>

                  <div>
                    <h2
                      className={`font-title text-title-md ${
                        feat.status === 'selesai'
                          ? 'text-on-surface'
                          : 'text-on-surface'
                      }`}
                    >
                      {feat.title}
                    </h2>
                    {feat.description && (
                      <p className="font-body text-body-sm text-on-surface-variant mt-1">
                        {feat.description}
                      </p>
                    )}
                  </div>

                  {feat.files.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {feat.files.slice(0, 3).map((file) => (
                        <span
                          key={file}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline font-code text-[11px] text-on-surface-variant"
                        >
                          <FileCode2 className="w-3 h-3 text-primary" aria-hidden="true" />
                          <span>{file}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-outline/70">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenWikiForFeature(feat)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface hover:border-primary/60 font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{feat.wikiSlug ? 'Buka Wiki' : 'Buat Wiki'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewInGraph(feat.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-primary hover:border-primary/60 font-label text-label-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <Network className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Graph</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    aria-label={`Hapus fitur ${feat.title}`}
                    title="Hapus fitur"
                    onClick={() => onDeleteFeature(feat.id)}
                    className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

import { useRef, useState } from 'react';
import {
  Calendar,
  CalendarRange,
  CheckSquare,
  FileCode2,
  FileText,
  Film,
  Flag,
  FolderKanban,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FeatureChecklistItem,
  FeatureItem,
  FeaturePriority,
  FeatureStatus,
  ProjectItem,
} from '../types/flowmingo';
import { isDesktopRuntime, pickProjectFiles } from '../utils/desktop';
import {
  computeFeatureTimeline,
  flattenFeatureOptions,
  formatShortDateId,
} from '../utils/flowmingo';
import { detectFileKind, FilePreviewModal } from './FilePreviewModal';

interface FeatureDetailModalProps {
  feature: FeatureItem;
  allFeatures: FeatureItem[];
  projects?: ProjectItem[];
  rootPath?: string;
  onSave: (updated: FeatureItem) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function FeatureDetailModal({
  feature,
  allFeatures,
  projects = [],
  rootPath = '',
  onSave,
  onDelete,
  onClose,
}: FeatureDetailModalProps) {
  const [title, setTitle] = useState(feature.title);
  const [description, setDescription] = useState(feature.description);
  const [module, setModule] = useState(feature.module);
  const [projectId, setProjectId] = useState<string>(
    feature.projectId ?? '',
  );
  const [status, setStatus] = useState<FeatureStatus>(feature.status);
  const [priority, setPriority] = useState<FeaturePriority>(
    feature.priority ?? 'sedang',
  );
  const [parentId, setParentId] = useState<string>(feature.parentId ?? '');
  const [startDate, setStartDate] = useState<string>(feature.startDate ?? '');
  const [dueDate, setDueDate] = useState<string>(feature.dueDate ?? '');
  const [checklist, setChecklist] = useState<FeatureChecklistItem[]>(
    () => feature.checklist ?? [],
  );
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskStartDate, setNewTaskStartDate] = useState('');
  const [newTaskDate, setNewTaskDate] = useState('');
  const [files, setFiles] = useState<string[]>(() => feature.files ?? []);
  const [newFile, setNewFile] = useState('');
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parentOptions = flattenFeatureOptions(allFeatures, feature.id);
  const doneTasks = checklist.filter((c) => c.done).length;
  const liveFeatures = allFeatures.map((f) =>
    f.id === feature.id
      ? {
          ...f,
          startDate: startDate || undefined,
          dueDate: dueDate || undefined,
          checklist,
        }
      : f,
  );
  const timeline = computeFeatureTimeline(feature.id, liveFeatures);

  function handleAddChecklistItem() {
    const clean = newTaskText.trim();
    if (!clean) return;
    setChecklist((prev) => [
      ...prev,
      {
        id: `chk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        text: clean,
        done: false,
        startDate: newTaskStartDate || undefined,
        dueDate: newTaskDate || undefined,
      },
    ]);
    setNewTaskText('');
    setNewTaskStartDate('');
    setNewTaskDate('');
  }

  function handleAddFile() {
    const clean = newFile.trim();
    if (!clean || files.includes(clean)) return;
    setFiles((prev) => [...prev, clean]);
    setNewFile('');
  }

  async function handlePickFiles() {
    if (isDesktopRuntime()) {
      const picked = await pickProjectFiles();
      if (picked.length > 0) {
        setFiles((prev) => Array.from(new Set([...prev, ...picked])));
      }
      return;
    }
    fileInputRef.current?.click();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    onSave({
      ...feature,
      title: cleanTitle,
      description: description.trim(),
      module: module.trim() || 'Umum',
      projectId: projectId || null,
      status,
      priority,
      parentId: parentId || null,
      startDate: startDate || undefined,
      dueDate: dueDate || undefined,
      checklist,
      files,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feature-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-gutter-lg"
      onClick={(e) => {
        // Only a click on the dimmed backdrop itself closes; clicks bubbling from the
        // nested file preview or from a drag that ended here must not discard edits.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] rounded-lg bg-surface-container border border-outline-variant shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-gutter-lg py-gutter-md border-b border-outline flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <h2
              id="feature-detail-title"
              className="font-headline text-headline-md text-on-surface truncate"
            >
              Detail &amp; Edit Fitur (Trello Card)
            </h2>
          </div>
          <button
            type="button"
            aria-label="Tutup detail fitur"
            onClick={onClose}
            className="p-1.5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flow-scroll flex-1 overflow-y-auto p-gutter-lg flex flex-col gap-gutter-md">
          <div>
            <label
              htmlFor="edit-feature-title"
              className="block font-label text-label-sm text-on-surface-variant mb-1"
            >
              Judul Fitur / Sub-fitur
            </label>
            <input
              id="edit-feature-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-2 font-title text-title-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
            <div>
              <label
                htmlFor="edit-feature-status"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Status
              </label>
              <select
                id="edit-feature-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as FeatureStatus)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
              >
                <option value="belum">Belum</option>
                <option value="proses">Proses</option>
                <option value="selesai">Selesai</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-feature-priority"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Prioritas
              </label>
              <select
                id="edit-feature-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as FeaturePriority)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
              >
                <option value="rendah">Rendah</option>
                <option value="sedang">Sedang</option>
                <option value="tinggi">Tinggi</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-feature-module"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Modul
              </label>
              <input
                id="edit-feature-module"
                type="text"
                value={module}
                onChange={(e) => setModule(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
              />
            </div>

            <div>
              <label
                htmlFor="edit-feature-parent"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Induk / Root
              </label>
              <select
                id="edit-feature-parent"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
              >
                <option value="">Root (Fitur Utama)</option>
                {parentOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {`${'— '.repeat(opt.depth)}${opt.label}`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {projects.length > 0 && (
            <div>
              <label
                htmlFor="edit-feature-project"
                className="flex items-center gap-1 font-label text-label-sm text-on-surface-variant mb-1"
              >
                <FolderKanban className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span>Proyek</span>
              </label>
              <select
                id="edit-feature-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-2.5 py-1.5 font-label text-label-sm text-on-surface"
              >
                <option value="">— Tanpa Proyek Khusus —</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {timeline.earliestDate && timeline.latestDate && (
            <div className="rounded-md bg-surface-container-low border border-primary/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-body-sm">
                <CalendarRange className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span className="font-label text-on-surface">
                  Timeline {timeline.fromSubtasks ? '(Gabungan Sub-task & Sub-fitur)' : 'Fitur'}:
                </span>
                <span className="font-code text-primary font-semibold">
                  {formatShortDateId(timeline.earliestDate)} → {formatShortDateId(timeline.latestDate)}
                </span>
              </div>
              {timeline.durationDays !== null && (
                <span className="px-2 py-0.5 rounded-full bg-primary/15 border border-primary/30 font-code text-[11px] text-primary">
                  {timeline.durationDays} hari
                </span>
              )}
            </div>
          )}

          {/* Dates Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <div>
              <label
                htmlFor="edit-feature-start"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Tanggal Mulai
              </label>
              <input
                id="edit-feature-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface"
              />
            </div>
            <div>
              <label
                htmlFor="edit-feature-due"
                className="block font-label text-label-sm text-on-surface-variant mb-1"
              >
                Tenggat Waktu (Due Date)
              </label>
              <input
                id="edit-feature-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline px-3 py-1.5 font-code text-body-sm text-on-surface"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="edit-feature-desc"
              className="block font-label text-label-sm text-on-surface-variant mb-1"
            >
              Deskripsi &amp; Kriteria Selesai
            </label>
            <textarea
              id="edit-feature-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tulis detail implementasi, catatan teknis, atau acceptance criteria..."
              className="w-full rounded-md bg-surface-container-low border border-outline p-3 font-body text-body-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          {/* Trello-style Dated Task Checklist */}
          <div className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
                <Flag className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span>
                  Checklist Tugas ({doneTasks}/{checklist.length})
                </span>
              </span>
            </div>

            {checklist.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {checklist.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center gap-2 rounded bg-surface-container border border-outline px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setChecklist((prev) =>
                          prev.map((c) =>
                            c.id === item.id ? { ...c, done: !c.done } : c,
                          ),
                        )
                      }
                      className="cursor-pointer shrink-0"
                      aria-label={
                        item.done ? 'Tandai belum selesai' : 'Tandai selesai'
                      }
                    >
                      {item.done ? (
                        <CheckSquare className="w-4 h-4 text-success" />
                      ) : (
                        <Square className="w-4 h-4 text-on-surface-variant" />
                      )}
                    </button>
                    <input
                      type="text"
                      value={item.text}
                      onChange={(e) =>
                        setChecklist((prev) =>
                          prev.map((c) =>
                            c.id === item.id
                              ? { ...c, text: e.target.value }
                              : c,
                          ),
                        )
                      }
                      className={`flex-1 min-w-[140px] bg-transparent font-body text-body-sm focus:outline-none ${
                        item.done
                          ? 'line-through text-on-surface-variant'
                          : 'text-on-surface'
                      }`}
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="date"
                        title="Tanggal awal tugas"
                        aria-label={`Tanggal awal tugas ${item.text}`}
                        value={item.startDate ?? ''}
                        onChange={(e) =>
                          setChecklist((prev) =>
                            prev.map((c) =>
                              c.id === item.id
                                ? { ...c, startDate: e.target.value || undefined }
                                : c,
                            ),
                          )
                        }
                        className="rounded bg-surface-container-low border border-outline px-1.5 py-0.5 font-code text-[11px] text-on-surface-variant"
                      />
                      <span className="text-[10px] text-on-surface-variant">→</span>
                      <input
                        type="date"
                        title="Tanggal akhir tugas"
                        aria-label={`Tanggal akhir tugas ${item.text}`}
                        value={item.dueDate ?? ''}
                        onChange={(e) =>
                          setChecklist((prev) =>
                            prev.map((c) =>
                              c.id === item.id
                                ? { ...c, dueDate: e.target.value || undefined }
                                : c,
                            ),
                          )
                        }
                        className="rounded bg-surface-container-low border border-outline px-1.5 py-0.5 font-code text-[11px] text-on-surface-variant"
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus tugas ${item.text}`}
                      onClick={() =>
                        setChecklist((prev) =>
                          prev.filter((c) => c.id !== item.id),
                        )
                      }
                      className="p-1 text-on-surface-variant hover:text-error cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-1.5">
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddChecklistItem();
                  }
                }}
                placeholder="+ Tambah tugas checklist..."
                className="flex-1 min-w-[180px] rounded bg-surface-container border border-outline px-2.5 py-1.5 font-body text-body-sm text-on-surface"
              />
              <div className="flex items-center gap-1">
                <input
                  type="date"
                  title="Tanggal awal tugas baru"
                  aria-label="Tanggal awal tugas baru"
                  value={newTaskStartDate}
                  onChange={(e) => setNewTaskStartDate(e.target.value)}
                  className="rounded bg-surface-container border border-outline px-2 py-1.5 font-code text-[11px] text-on-surface"
                />
                <span className="text-[10px] text-on-surface-variant">→</span>
                <input
                  type="date"
                  title="Tanggal akhir tugas baru"
                  aria-label="Tanggal akhir tugas baru"
                  value={newTaskDate}
                  onChange={(e) => setNewTaskDate(e.target.value)}
                  className="rounded bg-surface-container border border-outline px-2 py-1.5 font-code text-[11px] text-on-surface"
                />
              </div>
              <button
                type="button"
                onClick={handleAddChecklistItem}
                disabled={!newTaskText.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm hover:border-primary cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
            </div>
          </div>

          {/* Related Files / Attachments */}
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-label-sm text-on-surface-variant flex items-center gap-1">
              <FileCode2 className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
              <span>Berkas &amp; Lampiran Terkait ({files.length}) — klik berkas untuk pratinjau</span>
            </span>
            {files.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {files.map((f) => {
                  const kind = detectFileKind(f);
                  const FIcon =
                    kind === 'image'
                      ? ImageIcon
                      : kind === 'video'
                        ? Film
                        : kind === 'audio'
                          ? Music
                          : kind === 'pdf'
                            ? FileText
                            : FileCode2;
                  const shortLabel = f.startsWith('data:')
                    ? `Lampiran (${kind})`
                    : f.split(/[/\\]/).pop() || f;
                  return (
                    <span
                      key={f}
                      className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded bg-surface-container-low border border-outline hover:border-primary/60 font-code text-[11px] text-on-surface"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewFile(f)}
                        title={`Klik untuk membuka pratinjau ${f}`}
                        className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"
                      >
                        <FIcon className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                        <span className="max-w-[200px] truncate">{shortLabel}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFiles((prev) => prev.filter((item) => item !== f))
                        }
                        className="p-0.5 text-on-surface-variant hover:text-error cursor-pointer"
                        aria-label={`Hapus file ${shortLabel}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  for (const file of list) {
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') {
                        const resultUrl = reader.result;
                        setFiles((prev) =>
                          prev.includes(resultUrl) ? prev : [...prev, resultUrl],
                        );
                      }
                    };
                    reader.readAsDataURL(file);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => void handlePickFiles()}
                title="Pilih gambar, video, PDF, atau file kode dari komputer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high border border-primary/45 text-primary font-label text-label-sm hover:bg-burnt-orange-tint/40 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pilih File…</span>
              </button>
              <input
                type="text"
                value={newFile}
                onChange={(e) => setNewFile(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddFile();
                  }
                }}
                placeholder="Atau ketik path / URL (mis. src/auth.ts)..."
                className="flex-1 min-w-[180px] rounded bg-surface-container-low border border-outline px-2.5 py-1.5 font-code text-body-sm text-on-surface"
              />
              <button
                type="button"
                onClick={handleAddFile}
                disabled={!newFile.trim()}
                className="px-3 py-1.5 rounded bg-surface-container-high border border-outline text-label-sm text-on-surface cursor-pointer disabled:opacity-50"
              >
                + Tambah
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-gutter-lg py-gutter-md border-t border-outline flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onDelete(feature.id);
              onClose();
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-error/10 border border-error/30 text-error font-label text-label-sm hover:bg-error/20 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Hapus Fitur</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-surface-container-high border border-outline text-on-surface-variant hover:text-on-surface font-label text-label-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
            >
              Simpan Perubahan
            </button>
          </div>
        </div>
      </form>

      <FilePreviewModal
        filePath={previewFile}
        rootPath={rootPath}
        onClose={() => setPreviewFile(null)}
      />
    </div>
  );
}

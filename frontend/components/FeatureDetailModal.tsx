import { useState } from 'react';
import {
  Calendar,
  CheckSquare,
  FileCode2,
  Flag,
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
} from '../types/flowmingo';
import { flattenFeatureOptions } from '../utils/flowmingo';

interface FeatureDetailModalProps {
  feature: FeatureItem;
  allFeatures: FeatureItem[];
  onSave: (updated: FeatureItem) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function FeatureDetailModal({
  feature,
  allFeatures,
  onSave,
  onDelete,
  onClose,
}: FeatureDetailModalProps) {
  const [title, setTitle] = useState(feature.title);
  const [description, setDescription] = useState(feature.description);
  const [module, setModule] = useState(feature.module);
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
  const [newTaskDate, setNewTaskDate] = useState('');
  const [files, setFiles] = useState<string[]>(() => feature.files ?? []);
  const [newFile, setNewFile] = useState('');

  const parentOptions = flattenFeatureOptions(allFeatures, feature.id);
  const doneTasks = checklist.filter((c) => c.done).length;

  function handleAddChecklistItem() {
    const clean = newTaskText.trim();
    if (!clean) return;
    setChecklist((prev) => [
      ...prev,
      {
        id: `chk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        text: clean,
        done: false,
        dueDate: newTaskDate || undefined,
      },
    ]);
    setNewTaskText('');
    setNewTaskDate('');
  }

  function handleAddFile() {
    const clean = newFile.trim();
    if (!clean || files.includes(clean)) return;
    setFiles((prev) => [...prev, clean]);
    setNewFile('');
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
      onClick={onClose}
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
                    <input
                      type="date"
                      aria-label={`Tanggal tugas ${item.text}`}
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
              <input
                type="date"
                aria-label="Tanggal tugas baru"
                value={newTaskDate}
                onChange={(e) => setNewTaskDate(e.target.value)}
                className="rounded bg-surface-container border border-outline px-2 py-1.5 font-code text-[11px] text-on-surface"
              />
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

          {/* Related Files */}
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-label-sm text-on-surface-variant flex items-center gap-1">
              <FileCode2 className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
              <span>Berkas Kode Terkait ({files.length})</span>
            </span>
            {files.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {files.map((f) => (
                  <span
                    key={f}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low border border-outline font-code text-[11px] text-on-surface"
                  >
                    <span>{f}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setFiles((prev) => prev.filter((item) => item !== f))
                      }
                      className="text-on-surface-variant hover:text-error cursor-pointer"
                      aria-label={`Hapus file ${f}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-1.5">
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
                placeholder="Tambah path file (mis. src/auth.ts)..."
                className="flex-1 rounded bg-surface-container-low border border-outline px-2.5 py-1.5 font-code text-body-sm text-on-surface"
              />
              <button
                type="button"
                onClick={handleAddFile}
                disabled={!newFile.trim()}
                className="px-3 py-1.5 rounded bg-surface-container-high border border-outline text-label-sm text-on-surface cursor-pointer disabled:opacity-50"
              >
                + File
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
    </div>
  );
}

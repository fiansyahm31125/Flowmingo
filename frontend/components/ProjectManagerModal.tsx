import { useState } from 'react';
import {
  Check,
  FolderKanban,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ProjectItem } from '../types/flowmingo';

const PROJECT_COLORS = [
  '#F97316',
  '#38BDF8',
  '#22C55E',
  '#A78BFA',
  '#FB7185',
  '#F59E0B',
  '#14B8A6',
];

interface ProjectManagerModalProps {
  open: boolean;
  projects: ProjectItem[];
  featureCounts: Record<string, number>;
  onCreateProject: (input: {
    name: string;
    description: string;
    color: string;
    rootPath?: string;
  }) => void;
  onUpdateProject: (updated: ProjectItem) => void;
  onDeleteProject: (id: string) => void;
  onClose: () => void;
}

export function ProjectManagerModal({
  open,
  projects,
  featureCounts,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onClose,
}: ProjectManagerModalProps) {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newColor, setNewColor] = useState(PROJECT_COLORS[0]);
  const [newRootPath, setNewRootPath] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editColor, setEditColor] = useState(PROJECT_COLORS[0]);
  const [editRootPath, setEditRootPath] = useState('');

  if (!open) return null;

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    onCreateProject({
      name: clean,
      description: newDesc.trim(),
      color: newColor,
      rootPath: newRootPath.trim() || undefined,
    });
    setNewName('');
    setNewDesc('');
    setNewRootPath('');
  }

  function startEdit(p: ProjectItem) {
    setEditingId(p.id);
    setEditName(p.name);
    setEditDesc(p.description ?? '');
    setEditColor(p.color || PROJECT_COLORS[0]);
    setEditRootPath(p.rootPath ?? '');
  }

  function commitEdit(p: ProjectItem) {
    const clean = editName.trim();
    if (!clean) return;
    onUpdateProject({
      ...p,
      name: clean,
      description: editDesc.trim(),
      color: editColor,
      rootPath: editRootPath.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
    setEditingId(null);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-manager-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-gutter-lg"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86vh] rounded-lg bg-surface-container border border-outline-variant shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden"
      >
        <div className="px-gutter-lg py-gutter-md border-b border-outline flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-primary" aria-hidden="true" />
            <div>
              <h2
                id="project-manager-title"
                className="font-headline text-headline-md text-on-surface"
              >
                Kelola Proyek (CRUD)
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Buat, ubah, atau hapus proyek. Proyek yang dibuat langsung muncul di pilihan saat menambah/edit Fitur.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Tutup kelola proyek"
            onClick={onClose}
            className="p-1.5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flow-scroll flex-1 overflow-y-auto p-gutter-lg flex flex-col gap-gutter-lg">
          {/* Create Form */}
          <form
            onSubmit={handleCreate}
            className="rounded-md bg-surface-container-low border border-outline p-gutter-md flex flex-col gap-gutter-sm"
          >
            <h3 className="font-title text-title-sm text-on-surface">
              + Tambah Proyek Baru
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama proyek (mis. Mobile App, Backend API)..."
                className="rounded-md bg-surface-container border border-outline px-3 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Deskripsi singkat (opsional)..."
                className="rounded-md bg-surface-container border border-outline px-3 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Warna:
                </span>
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Pilih warna ${c}`}
                    onClick={() => setNewColor(c)}
                    className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                      newColor === c
                        ? 'ring-2 ring-on-surface ring-offset-2 ring-offset-surface-container-low scale-110'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={!newName.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tambah Proyek</span>
              </button>
            </div>
          </form>

          {/* Project List */}
          <div className="flex flex-col gap-2">
            <h3 className="font-title text-title-sm text-on-surface">
              Daftar Proyek ({projects.length})
            </h3>
            {projects.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant">
                Belum ada proyek. Tambahkan proyek pertama di atas.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {projects.map((p) => {
                  const isEditing = editingId === p.id;
                  const count = featureCounts[p.id] ?? 0;
                  return (
                    <li
                      key={p.id}
                      className="rounded-md bg-surface-container-low border border-outline p-3 flex flex-col gap-2"
                    >
                      {isEditing ? (
                        <div className="flex flex-col gap-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="rounded bg-surface-container border border-primary px-2.5 py-1 font-title text-title-sm text-on-surface"
                              autoFocus
                            />
                            <input
                              type="text"
                              value={editDesc}
                              onChange={(e) => setEditDesc(e.target.value)}
                              placeholder="Deskripsi..."
                              className="rounded bg-surface-container border border-outline px-2.5 py-1 font-body text-body-sm text-on-surface"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              {PROJECT_COLORS.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setEditColor(c)}
                                  className={`w-4 h-4 rounded-full cursor-pointer ${
                                    editColor === c
                                      ? 'ring-2 ring-on-surface ring-offset-1 ring-offset-surface-container-low'
                                      : 'opacity-70'
                                  }`}
                                  style={{ backgroundColor: c }}
                                />
                              ))}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-2.5 py-1 rounded bg-surface-container-high border border-outline text-on-surface-variant font-label text-label-sm cursor-pointer"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                onClick={() => commitEdit(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-label-sm cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Simpan</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: p.color || '#F97316' }}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-title text-title-sm text-on-surface truncate">
                                  {p.name}
                                </span>
                                <span className="px-1.5 py-0.2 rounded-full bg-surface-container-high border border-outline font-code text-[10px] text-on-surface-variant">
                                  {count} fitur
                                </span>
                              </div>
                              {p.description && (
                                <p className="font-body text-[12px] text-on-surface-variant truncate">
                                  {p.description}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEdit(p)}
                              aria-label={`Ubah proyek ${p.name}`}
                              className="p-1.5 rounded text-on-surface-variant hover:text-primary hover:bg-surface-container-high cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteProject(p.id)}
                              disabled={projects.length <= 1}
                              title={
                                projects.length <= 1
                                  ? 'Minimal harus ada 1 proyek aktif'
                                  : `Hapus proyek ${p.name}`
                              }
                              aria-label={`Hapus proyek ${p.name}`}
                              className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer disabled:opacity-35"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="px-gutter-lg py-gutter-md border-t border-outline flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-burnt-orange-glow cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}

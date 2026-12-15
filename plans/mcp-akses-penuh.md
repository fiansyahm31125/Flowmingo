# Rencana: MCP Akses Penuh + Panel Izin Fitur

Status: **diimplementasikan di v0.1.17** (semua tahap sekaligus) · 2026-12-16

## 1. Kondisi sekarang

MCP diimplementasikan dua kali dan harus selalu sama:

| Lokasi | Peran |
|---|---|
| `src-tauri/src/mcp.rs` | Server HTTP `127.0.0.1:4319/mcp` di dalam app desktop (sumber utama, memancarkan event `workspace-updated` ke UI). |
| `mcp/flowmingo-mcp.mjs` | Jembatan stdio: meneruskan ke HTTP, atau (jika app mati) baca/tulis langsung `flowmingo_state.json`. |

Tool yang ada (12): `list_features`, `upsert_feature`, `set_feature_status`, `sync_project_structure`, `list_wiki`, `get_wiki`, `upsert_wiki`, `get_graph`, `list_skills`, `get_skill`, `upsert_skill`. Resource: `features`, `wiki`, `skills`, `graph`.

### Yang belum bisa diakses AI

| Data / fitur di app | Field state | Status MCP |
|---|---|---|
| Daftar proyek terkelola (warna, rootPath) | `projects[]` | ❌ tidak ada |
| Fitur per proyek | `features[].projectId` | ❌ tidak bisa filter / set |
| Proyek aktif (nama, rootPath, agent) | `projectName`, `rootPath`, `selectedAgent` | ⚠️ hanya bisa ditulis lewat `sync_project_structure`, tidak bisa dibaca |
| Proyek tersimpan & pindah proyek | `savedProjects[]` | ❌ tidak ada |
| Checklist sub-task fitur | `features[].checklist` | ⚠️ hanya ditimpa total, tidak bisa centang satu item |
| Hapus fitur / wiki / skill | — | ❌ tidak ada |
| Folder wiki | `wikiFolders[]` | ⚠️ hanya implisit lewat `upsert_wiki` |
| Kategori skill | `skillCategories[]` | ❌ |
| Log aktivitas MCP | `mcpLogs[]` | ❌ tidak bisa dibaca AI |
| Ringkasan / progres (sprint summary, jumlah selesai, tenggat) | dihitung di UI | ❌ |
| Pindai folder & baca file proyek | perintah Tauri `scan_project_directory`, `read_project_file` | ❌ |
| Drive / berbagi wiki, tampilan (appearance) | `drive::*`, `appearance` | ❌ (sengaja tidak dibuka, lihat §4) |

### Bug yang ditemukan saat survei (perlu diperbaiki sekalian)

1. **`upsert_feature` menimpa seluruh objek** (Rust & Node). Field yang tidak dikirim AI (`projectId`, `checklist`, `priority`, `dueDate`, `source: 'user'`) hilang. Harus diubah jadi *merge* dengan item lama.
2. `upsert_wiki` / `upsert_skill` sama: menimpa total.
3. `list_skills` tidak mengembalikan `category`.

## 2. Tujuan

1. AI bisa membaca & mengelola **semua** data workspace yang relevan (proyek, fitur, checklist, wiki, skill, ringkasan, file proyek).
2. Di tab **MCP** ada panel **"Akses Fitur MCP"** berisi tombol (toggle) per kelompok fitur. Kelompok yang dimatikan **tidak muncul di `tools/list`** dan **ditolak di `tools/call`** (dobel pengaman).
3. Pengaturan izin tersimpan di state, dipatuhi oleh server Rust **dan** jembatan stdio Node.

## 3. Desain izin

### 3.1 Kelompok izin (scope)

Izin per kelompok, dipisah **baca** dan **tulis**, supaya user bisa memberi "boleh lihat, tidak boleh ubah".

| Kelompok | Baca (`*.read`) | Tulis (`*.write`) | Default |
|---|---|---|---|
| `workspace` – info proyek aktif & ringkasan | `get_workspace`, `get_summary` | `update_workspace` | baca ✅ tulis ✅ |
| `projects` – proyek terkelola | `list_projects`, `get_project` | `upsert_project`, `delete_project`, `assign_feature_project` | baca ✅ tulis ✅ |
| `savedProjects` – proyek tersimpan / switch | `list_saved_projects` | `switch_project`, `create_project` | baca ✅ tulis ❌ |
| `features` – fitur & checklist | `list_features`, `get_feature` | `upsert_feature`, `set_feature_status`, `delete_feature`, `upsert_checklist_item`, `toggle_checklist_item`, `sync_project_structure` | ✅ ✅ |
| `wiki` | `list_wiki`, `get_wiki`, `search_wiki`, `list_wiki_folders` | `upsert_wiki`, `delete_wiki`, `move_wiki` | ✅ ✅ |
| `skills` | `list_skills`, `get_skill`, `list_skill_categories` | `upsert_skill`, `delete_skill` | ✅ ✅ |
| `graph` | `get_graph` | — | ✅ |
| `files` – baca file di `rootPath` | `scan_project`, `read_project_file` | — | ❌ (opt‑in, privasi) |
| `logs` | `list_mcp_logs` | — | ✅ |

Tool penghapusan (`delete_*`) dan `switch_project` ditandai **berisiko** di UI (ikon peringatan) karena mengubah banyak data sekaligus.

### 3.2 Bentuk data di state

```ts
// frontend/types/flowmingo.ts
export type McpScope =
  | 'workspace' | 'projects' | 'savedProjects' | 'features'
  | 'wiki' | 'skills' | 'graph' | 'files' | 'logs';

export interface McpScopePermission { read: boolean; write: boolean }

export interface McpSettings {
  enabled: boolean;                                  // saklar utama server
  permissions: Record<McpScope, McpScopePermission>;
}

// FlowmingoWorkspaceState
mcpSettings?: McpSettings;
```

- `normalize_workspace_state` (Rust) & `normalizeState` (Node) mengisi default bila kosong → workspace lama tetap jalan seperti sekarang.
- Satu tabel pemetaan `tool → (scope, 'read'|'write')` di masing‑masing implementasi; dites agar Rust dan Node identik.

### 3.3 Penegakan

- `tools/list` → filter `tool_definitions()` dengan izin aktif.
- `tools/call` → cek izin dulu; jika ditolak balas `isError: true`, pesan `"Akses '<scope>' (tulis) dimatikan di Flowmingo › MCP"`, dan catat ke `mcpLogs` sebagai `denied`.
- `resources/list` / `resources/read` → ikut difilter.
- Saat izin berubah dari UI: server Rust membaca state terbaru (sudah lewat `save_state` → `McpSharedState`) dan mengirim notifikasi `notifications/tools/list_changed` (capability `listChanged: true` sudah dideklarasikan) — opsional di tahap 1, karena banyak klien cukup memanggil ulang `tools/list`.
- **Perubahan izin hanya dari UI**, tidak ada tool MCP untuk mengubah `mcpSettings` (AI tidak boleh memberi izin untuk dirinya sendiri). `update_workspace` mengabaikan field `mcpSettings`.

## 4. Sengaja tidak dibuka

- Login Google / Drive / berbagi wiki (`drive::*`) – menyangkut akun & token.
- `appearance` – kosmetik, tidak berguna untuk agent.
- Menulis/menghapus file di disk proyek – agent coding sudah punya akses file sendiri; Flowmingo cukup *baca*.

## 5. UI: panel "Akses Fitur MCP"

Lokasi: `frontend/components/McpConnectView.tsx`, kartu baru di atas log aktivitas.

```
┌ Akses Fitur MCP ───────────────────────── [● Server aktif] ┐
│ Kelompok            Baca    Tulis    Tool                    │
│ Info Workspace      [on]    [on]     3 tool   ▸              │
│ Proyek              [on]    [on]     5 tool   ▸              │
│ Proyek Tersimpan    [on]    [off] ⚠  3 tool   ▸              │
│ Fitur & Checklist   [on]    [on]     10 tool  ▸              │
│ Wiki                [on]    [on]     7 tool   ▸              │
│ Skill               [on]    [on]     5 tool   ▸              │
│ Graf                [on]     —       1 tool                  │
│ File Proyek 🔒      [off]    —       2 tool   ▸              │
│ Log MCP             [on]     —       1 tool                  │
│ [Izinkan semua]  [Hanya baca]  [Reset default]               │
└──────────────────────────────────────────────────────────────┘
```

- `▸` membuka daftar nama tool + deskripsi singkat (diambil dari metadata yang sama dengan server, disimpan di `frontend/data/mcpTools.ts`).
- Mematikan "Baca" otomatis mematikan "Tulis".
- Preset cepat: **Izinkan semua**, **Hanya baca**, **Reset default**.
- Log aktivitas menampilkan baris `denied` berwarna merah supaya user tahu AI mencoba akses yang dimatikan.
- `buildAiBootstrapPrompt` (`frontend/utils/mcpConfig.ts`) ikut menyebut tool yang aktif saja.

## 6. Tool baru – spesifikasi ringkas

| Tool | Input | Output |
|---|---|---|
| `get_workspace` | – | `projectName, rootPath, selectedAgent, counts{features,wikis,skills,projects}` |
| `get_summary` | `projectId?` | progres per status, fitur lewat tenggat, prioritas tinggi yang belum selesai, ringkasan markdown (pakai logika yang sama dengan `buildSprintSummaryMarkdown`) |
| `update_workspace` | `projectName?, rootPath?, selectedAgent?` | workspace |
| `list_projects` | – | `projects[]` + jumlah fitur & progres per proyek (jika `projects` kosong, kembalikan proyek default seperti `managedProjects` di `App.tsx`) |
| `get_project` | `id` | proyek + fiturnya |
| `upsert_project` | `id?, name, description?, color?, rootPath?` | proyek |
| `delete_project` | `id` | – (fitur dilepas: `projectId = null`, sama seperti UI; tolak jika tinggal 1) |
| `assign_feature_project` | `featureId, projectId\|null` | fitur |
| `list_saved_projects` | – | id, nama, rootPath, jumlah fitur/wiki, updatedAt (tanpa isi penuh) |
| `switch_project` / `create_project` | `id` / `name` | workspace baru (logika dipindah dari `App.tsx` ke fungsi bersama, lihat §7) |
| `list_features` | + filter `projectId`, `priority`, `dueBefore`, `query` | – |
| `get_feature` | `id` | fitur + anak + wiki terkait |
| `delete_feature` | `id, cascade?` | anak dilepas ke root kecuali `cascade` |
| `upsert_checklist_item` / `toggle_checklist_item` | `featureId, itemId?, text?, done?, dueDate?` | checklist |
| `search_wiki` | `query` | slug, judul, cuplikan |
| `delete_wiki`, `move_wiki` | `slug`, `folder` | – |
| `list_wiki_folders`, `list_skill_categories` | – | string[] |
| `delete_skill` | `id` | – |
| `scan_project` | `mode: basic` | hasil `scan_directory_impl` untuk `rootPath` aktif |
| `read_project_file` | `relativePath` | isi file (pakai `read_project_file_impl`, sudah ada guard path traversal & file sensitif) |
| `list_mcp_logs` | `limit?` | entri log |

`upsert_feature` mendapat parameter `projectId` dan berubah ke mode **merge**.

## 7. Langkah implementasi (bertahap, tiap tahap = 1 rilis)

### Tahap 1 – Fondasi izin + perbaikan bug (v0.1.17)
1. Tambah tipe `McpScope`, `McpSettings`, field `mcpSettings` + default di `frontend/types`, `normalize_workspace_state`, `normalizeState`.
2. Tabel `tool → scope` + filter `tools/list` / guard `tools/call` / `resources/*` di `mcp.rs` dan `flowmingo-mcp.mjs`.
3. Ubah `upsert_feature/wiki/skill` jadi merge; `list_skills` sertakan `category`.
4. Panel "Akses Fitur MCP" di `McpConnectView` + handler `onChangeMcpSettings` di `App.tsx`.
5. Tes Rust: tool yang dimatikan hilang dari `tools/list` & ditolak di `tools/call`; merge tidak menghapus `projectId`/`checklist`. Tes Vitest: komponen toggle & preset.

### Tahap 2 – Proyek & workspace (v0.1.18)
1. `get_workspace`, `get_summary`, `update_workspace`.
2. `list_projects`, `get_project`, `upsert_project`, `delete_project`, `assign_feature_project`; filter `projectId` di `list_features`.
3. `list_saved_projects`. Untuk `switch_project`/`create_project`: pindahkan logika snapshot dari `App.tsx` ke modul bersama (Rust sebagai sumber kebenaran, UI menerima hasilnya lewat event `workspace-updated`) agar perilaku UI dan MCP sama.

### Tahap 3 – Kelengkapan CRUD (v0.1.19)
1. `get_feature`, `delete_feature`, checklist tools, `search_wiki`, `delete_wiki`, `move_wiki`, `delete_skill`, daftar folder/kategori, `list_mcp_logs`.

### Tahap 4 – Akses file proyek (v0.1.20, opt‑in)
1. `scan_project`, `read_project_file` memakai fungsi yang sudah ada di `main.rs` (pindahkan ke modul yang bisa dipanggil `mcp.rs`). Default **mati**. Jalur stdio Node: hanya tersedia jika app desktop berjalan (tidak diimplementasi ulang di Node).

### Penutup tiap tahap
- Perbarui `README.md`, `docs/index.html`, `frontend/data/releaseNotes.ts`, versi `serverInfo`.
- Uji manual: hubungkan Claude Code ke `http://127.0.0.1:4319/mcp`, matikan satu toggle, pastikan tool hilang dari daftar tanpa restart app.

## 8. Risiko & keputusan terbuka

1. **Duplikasi Rust ↔ Node** makin besar dengan ~35 tool. Opsi: jembatan Node hanya *proxy* ke app (tanpa fallback tulis lokal), fallback lokal cukup baca‑saja. → *Perlu keputusan.*
2. **Dua konsep proyek** (`projects` terkelola vs `savedProjects` snapshot) membingungkan AI. Rencana ini membuka keduanya dengan nama tool yang jelas; alternatifnya menyatukan model data — di luar cakupan ini.
3. **Konflik tulis**: UI menyimpan seluruh state lewat `save_state`; jika AI menulis bersamaan, salah satu bisa tertimpa. Sudah ada event `workspace-updated`, tapi perlu dicek UI tidak menimpa balik dengan state lama (pertimbangkan `revision` counter).
4. Default izin: apakah `savedProjects.write` & `files.read` default mati (usulan) atau semua hidup?

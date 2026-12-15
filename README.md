# Flowmingo

Aplikasi desktop **Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4** sebagai **MCP Feature Hub + Obsidian Graph & Wiki** untuk memetakan fitur proyek yang sudah ada, melacak status pengerjaan (`Belum`, `Proses`, `Selesai`), serta mengelola dokumentasi `[[Wikilink]]`.

## Integrasi MCP Lokal

- **HTTP MCP (otomatis aktif saat aplikasi berjalan):** `http://127.0.0.1:4319/mcp`
- **Stdio MCP Bridge (Node.js):** `node mcp/flowmingo-mcp.mjs`
- **36 tool MCP** untuk workspace & ringkasan progres, proyek terkelola, proyek tersimpan, fitur & checklist, wiki, skill, graf, file proyek, dan log. Daftar lengkap ada di [`mcp/tools.json`](mcp/tools.json) (sumber tunggal untuk server Rust, jembatan stdio, dan UI).
- **Akses Fitur MCP:** di tab MCP setiap kelompok fitur punya saklar Baca/Tulis, plus tombol **Aktifkan Semua**, **Hanya Baca**, dan **Reset Default**. Tool yang dimatikan tidak tampil ke AI dan panggilannya ditolak serta dicatat di log. Default: semua aktif kecuali tulis Proyek Tersimpan dan akses File Proyek.

## Pengembangan Lokal

Butuh Node.js 24+ dan Rust stable toolchain:

```powershell
npm ci
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

Untuk menjalankan mode desktop lokal:

```powershell
npm run tauri dev
```

## Rilis & Auto-Update lewat Repo Terpisah (`flowmingo-releases`)

Workflow [build-desktop.yml](.github/workflows/build-desktop.yml) menerbitkan installer lintas platform (Windows `.exe`, Linux `.deb`, macOS `.dmg` ARM64 & x64) ke repositori source (`fiansyahm31125/Flowmingo`) sekaligus ke repositori rilis publik terpisah (`fiansyahm31125/flowmingo-releases`), mirip pola `rdpwebsite` → `rdpwebsite-releases`.

### Setup di GitHub

1. **Buat repositori publik** `https://github.com/fiansyahm31125/flowmingo-releases` (kosong/dengan README).
2. **Tambahkan Secret `RELEASE_REPO_TOKEN`** di repo `fiansyahm31125/Flowmingo` (*Settings → Secrets and variables → Actions*):
   - Personal Access Token (Fine-grained / Classic) dengan izin **Contents: Read and write** pada `fiansyahm31125/flowmingo-releases`.
3. **(Opsional untuk auto-update 1-klik signed Tauri)** Generate keypair Tauri (`npx tauri signer generate`), simpan private key & password sebagai GitHub Secrets:
   - `TAURI_SIGNING_PRIVATE_KEY`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
   Lalu tambahkan blok `plugins.updater` berikut di `src-tauri/tauri.conf.json`:

```json
"plugins": {
  "updater": {
    "pubkey": "<ISI_PUBLIC_KEY_TAURI>",
    "endpoints": [
      "https://github.com/fiansyahm31125/flowmingo-releases/releases/latest/download/latest.json"
    ]
  }
}
```

# Flowmingo

Aplikasi desktop **Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4** untuk menyinkronkan codebase lokal ke AI coding agent secara aman lewat alur 3 langkah (*Pilih Agent*, *Mode Privasi & Prompt*, *Tersambung Workspace*).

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

export interface ReleaseNoteItem {
  category: 'new' | 'improved' | 'fixed';
  text: string;
}

export interface ReleaseNoteEntry {
  version: string;
  title: string;
  date?: string;
  summary: string;
  url?: string;
  items: ReleaseNoteItem[];
}

export interface GitHubReleasePayload {
  tag?: string;
  name?: string;
  body?: string;
  publishedAt?: string;
  url?: string;
}

export const RELEASE_NOTES: ReleaseNoteEntry[] = [
  {
    version: '0.1.44',
    title: 'Fitur & Planning Jadi Satu Papan: Ringkasan, PRD, Roadmap, Task',
    date: '2026-12-30',
    summary:
      'Pohon fitur dan Planning kini satu halaman berbentuk papan (bukan daftar satu-satu): tab Ringkasan dengan peta mini, PRD terbaca yang digenerate dari fitur/screen/checklist/wiki, Roadmap berisi kartu fitur → screen → task, dan kanban Task dari checklist + sub-fitur.',
    items: [
      {
        category: 'new',
        text: 'Tab Fitur kini berpapan ala referensi bikinpakeai — Ringkasan (peta mini Perencanaan/Prototipe/Implementasi + kartu PRD, Roadmap, Task), PRD (dokumen terbaca dari data proyek + tombol Salin PRD MD), Roadmap (kartu fitur root dengan sub-fitur di dalamnya, kartu screen prototipe, dan task fitur terpilih), dan Task (kanban Belum mulai/Dikerjakan/Selesai dari checklist semua fitur + sub-fitur, lengkap filter per fitur utama).',
      },
      {
        category: 'improved',
        text: 'Panel Planning (Tree/Flow Board, mockup before-after, pin anotasi) tetap di halaman yang sama di bawah papan; klik kartu screen di Roadmap langsung fokus ke screen tersebut di panel Planning.',
      },
    ],
  },
  {
    version: '0.1.43',
    title: 'Cegah Echo-Save Timpa Data MCP & Auto-Reconnect SSE',
    date: '2026-12-23',
    summary:
      'Menghilangkan risiko state lama dari UI menimpa perubahan MCP (echo-save) serta menambahkan auto-reconnect SSE dan refresh saat jendela/tab kembali fokus.',
    items: [
      {
        category: 'fixed',
        text: 'State yang baru masuk dari MCP (atau load awal) tidak lagi dikirim balik (echo) oleh savePersistedState sehingga tidak pernah menimpa mutasi MCP terbaru.',
      },
      {
        category: 'improved',
        text: 'Koneksi SSE Web Mode kini otomatis menyambung ulang jika terputus dan langsung menyegarkan state terbaru saat jendela/tab kembali fokus.',
      },
    ],
  },
  {
    version: '0.1.42',
    title: 'Sinkronisasi Real-Time MCP Tanpa Refresh (Desktop & Web Mode)',
    date: '2026-12-23',
    summary:
      'Memperbaiki masalah data Wiki/Fitur/Skills di Flowmingo (terutama Web Mode) yang masih menampilkan cache lama setelah perubahan masuk lewat MCP sehingga tidak perlu lagi menekan F5.',
    items: [
      {
        category: 'fixed',
        text: 'Server MCP kini memanggil notify_workspace_changed() setiap kali ada perubahan data agar seluruh tab Web Mode langsung menerima pembaruan secara real-time via SSE.',
      },
      {
        category: 'fixed',
        text: 'Memperbaiki race condition EventSource pada Web Mode (subscribeWorkspaceUpdates) dan menambahkan auto-refresh saat tab aktif kembali (visibilitychange) atau koneksi SSE terhubung ulang.',
      },
      {
        category: 'new',
        text: 'Watcher file flowmingo_state.json di background agar perubahan dari bridge MCP stdio eksternal ikut langsung tampil di Desktop maupun Web Mode tanpa cache.',
      },
    ],
  },
  {
    version: '0.1.41',
    title: 'Drag & Resize Hotspot, Pixel Diff, Auto-Layout Flow Board & Toggle Web Mode di Tray',
    date: '2026-12-23',
    summary:
      'Meningkatkan Prototype Player, Before/After Comparison, Flow Board, dan kontrol System Tray agar alur desain-ke-kode jauh lebih cepat.',
    items: [
      {
        category: 'new',
        text: 'Drag & Resize Hotspot: di mode Atur Hotspot pada Prototype Player, kotak area klik kini bisa digeser dan diubah ukurannya langsung dari pojok kanan bawah.',
      },
      {
        category: 'new',
        text: 'Mode Pixel Diff di popup Before vs After Comparison: menyorot piksel yang berbeda antara desain Figma dan hasil kodingan dengan warna merah/magenta.',
      },
      {
        category: 'new',
        text: 'Tombol Rapikan (Auto-Layout) di Flow Board untuk menyusun ulang posisi kartu per modul secara otomatis, ditambah badge persentase kemiripan (%) langsung di kartu.',
      },
      {
        category: 'new',
        text: 'Menu Mulai / Hentikan Web Mode langsung dari klik kanan ikon System Tray dengan tooltip status dinamis.',
      },
    ],
  },
  {
    version: '0.1.40',
    title: 'Perbaikan Build Rust & Close-to-Tray',
    date: '2026-12-23',
    summary:
      'Memperbaiki error kompilasi Rust E0373 pada closure setup() di v0.1.39 sehingga build semua platform berhasil dan Flowmingo tetap berjalan di system tray.',
    items: [
      {
        category: 'fixed',
        text: 'Menambahkan keyword move pada closure .setup(move |app| ...) di main.rs agar Arc<AtomicBool> quitting_setup memenuhi lifetime \'static Tauri v2.',
      },
      {
        category: 'fixed',
        text: 'Mempertahankan hide_to_tray dan guard RunEvent::ExitRequested agar tombol × menyembunyikan Flowmingo ke background tanpa keluar.',
      },
    ],
  },
  {
    version: '0.1.39',
    title: 'Perbaikan Close-to-Tray & Build Cross-Platform',
    date: '2026-12-23',
    summary:
      'Memperbaiki error kompilasi Rust pada v0.1.38 (app.manage(tray)) sekaligus mempertahankan perbaikan tombol × agar Flowmingo tetap hidup di system tray.',
    items: [
      {
        category: 'fixed',
        text: 'Menghapus app.manage(tray) karena TrayIcon tidak Send/Sync di Tauri v2 dan sudah dikelola internal oleh AppHandle.',
      },
      {
        category: 'fixed',
        text: 'Mempertahankan command hide_to_tray dan guard RunEvent::ExitRequested agar tombol × selalu menyembunyikan Flowmingo ke background.',
      },
    ],
  },
  {
    version: '0.1.38',
    title: 'Perbaikan Close-to-Tray agar Tidak Ikut Keluar dari Background',
    date: '2026-12-23',
    summary:
      'Memperbaiki masalah tombol × yang masih menutup Flowmingo sepenuhnya saat disembunyikan ke system tray.',
    items: [
      {
        category: 'fixed',
        text: 'Tombol × pada titlebar kini memanggil command hide_to_tray langsung sehingga jendela disembunyikan ke tray tanpa memicu penutupan aplikasi.',
      },
      {
        category: 'fixed',
        text: 'Menambahkan guard RunEvent::ExitRequested dan menyimpan instance TrayIcon agar proses background MCP & Web Mode tetap hidup sampai pengguna memilih Keluar Sepenuhnya dari menu tray.',
      },
    ],
  },
  {
    version: '0.1.37',
    title: 'Mode Background & System Tray ala Komodoro',
    date: '2026-12-23',
    summary:
      'Flowmingo kini dapat berjalan di latar belakang melalui system tray sehingga server MCP dan Web Mode tetap aktif meskipun jendela utama ditutup.',
    items: [
      {
        category: 'new',
        text: 'System Tray bawaan Tauri: klik kiri ikon tray untuk membuka kembali jendela Flowmingo, atau klik kanan untuk membuka Web Mode di browser maupun keluar sepenuhnya.',
      },
      {
        category: 'new',
        text: 'Close-to-Tray: menekan tombol × pada jendela utama menyembunyikan Flowmingo ke system tray dan menurunkan pemakaian memori WebView2 tanpa mematikan layanan MCP/Web Mode.',
      },
    ],
  },
  {
    version: '0.1.36',
    title: 'Nested Folder & Drag-and-Drop di Planning Tree (Auto-Putus Prototype)',
    date: '2026-12-22',
    summary:
      'Panel Tree pada Fitur · Planning Mode kini mendukung folder bersarang (nested) dan drag-and-drop seperti halaman Wiki, lengkap dengan pemutusan otomatis koneksi prototype/flow ketika screen atau folder dipisahkan dari induk/foldernya.',
    items: [
      {
        category: 'new',
        text: 'Nested Folder di Planning Tree: buat folder/subfolder (+ Folder), ubah nama folder, serta simpan status buka/tutup setiap folder.',
      },
      {
        category: 'new',
        text: 'Drag-and-Drop folder & screen seperti Wiki: seret screen ke folder, seret screen ke screen lain untuk menjadikannya sub-screen, seret folder ke folder lain untuk nesting, atau lepas ke Root.',
      },
      {
        category: 'new',
        text: 'Auto-Putus Prototype: memindahkan screen atau folder keluar dari parent/folder lamanya otomatis memutus tautan parentScreenId, flowLinks, hotspot prototype, dan targetScreenId anotasi yang melintasi batas folder, disertai notifikasi jumlah koneksi yang diputus.',
      },
    ],
  },
  {
    version: '0.1.35',
    title: 'Mode Prototype Interaktif ala Figma, Hand-Pan Zoom & Fix Scroll Pohon Fitur',
    date: '2026-12-22',
    summary:
      'Menambahkan mode Prototype Player interaktif seperti Figma di Flow Board (dengan pilihan Prototype Figma / Prototype Implementasi dan titik hotspot bebas), kursor tangan (hand-pan) saat gambar di-zoom pada popup Before vs After, serta perbaikan scroll baris bawah di Tab Fitur.',
    items: [
      {
        category: 'new',
        text: 'Mode Prototype Player di Flow Board: tombol Play untuk menjalankan alur klik layar sungguhan dengan riwayat navigasi (Back / Forward / Restart), flash hotspot biru saat klik area kosong, serta quick-jump dari koneksi Flow Board.',
      },
      {
        category: 'new',
        text: 'Pilihan sumber Prototype Figma vs Prototype Implementasi: mengganti pilihan langsung menukar gambar kartu Flow Board maupun layar di dalam Prototype Player.',
      },
      {
        category: 'new',
        text: 'Hotspot bebas ala Figma: aktifkan Atur Hotspot untuk klik/tarik kotak area klik di mana saja pada gambar lalu hubungkan ke screen tujuan.',
      },
      {
        category: 'improved',
        text: 'Kursor tangan (grab/grabbing) saat gambar di-zoom >100% pada popup Before vs After Comparison maupun Prototype Player agar mudah digeser-geser.',
      },
      {
        category: 'fixed',
        text: 'Baris bawah tabel Pohon Fitur (Tab Fitur) kini tidak lagi terpotong sehingga seluruh fitur dapat di-scroll dengan normal.',
      },
    ],
  },
  {
    version: '0.1.34',
    title: 'Flow Board Ala Figma (Sambung Kartu & Akses Figma) + Popup Before/After & MCP',
    date: '2026-12-22',
    summary:
      'Menghadirkan Flow Board interaktif ala Figma yang bisa disambungkan antar kartu dengan drag connector, akses cepat ke frame Figma langsung dari kartu, popup perbandingan Before vs After (zoom, Download PNG, Copy Drive Link, skor kemiripan %), serta tool MCP baru.',
    items: [
      {
        category: 'new',
        text: 'Flow Board ala Figma: tarik titik konektor dari sisi kanan kartu ke kartu lain untuk membuat koneksi alur (flow link), klik garis untuk memberi label atau menghapus koneksi, kontrol zoom (- / 100% / +), serta kanvas dinamis agar puluhan screen tetap rapi.',
      },
      {
        category: 'new',
        text: 'Akses Figma langsung di Flow Board: tombol buka frame Figma pada kartu, badge node ID, dan tool MCP upsert_screen_flow / remove_screen_flow / list_screen_flows agar AI agent atau integrasi Figma bisa membaca dan menyambungkan alur layar.',
      },
      {
        category: 'new',
        text: 'Popup Before vs After Comparison: tombol buka popup tepat di antara panel Before (Figma) dan After (Hasil Kodingan), lengkap dengan kontrol zoom in/out mandiri (50%–300%) per gambar serta keterangan (caption) di bawah masing-masing gambar.',
      },
      {
        category: 'new',
        text: 'Tombol Download (unduh gambar gabungan Before vs After PNG) dan Copy Drive Link (unggah otomatis ke My Drive/Flowmingo dan salin tautan Google Drive).',
      },
      {
        category: 'new',
        text: 'Tingkat Kemiripan otomatis (0–100%) di bagian bawah popup perbandingan dengan indikator warna, tombol Hitung Ulang, dan tool MCP list_screen_comparisons.',
      },
    ],
  },
  {
    version: '0.1.33',
    title: 'Lebih Cepat dan Lebih Rapi',
    date: '2026-12-22',
    summary:
      'Pindah tab dan mengetik lebih ringan pada workspace besar, serta tampilan Fitur, Graph, Wiki, dan Skills dirapikan.',
    items: [
      {
        category: 'improved',
        text: 'Tab Fitur, Wiki, dan Skills terbuka lebih cepat, dan mengetik instruksi skill tidak lagi tersendat saat daftar skill panjang.',
      },
      {
        category: 'improved',
        text: 'Header dan kartu progres Fitur lebih ringkas, label Graph tidak lagi bertumpuk, dan tombol aksi folder muncul saat disorot.',
      },
      {
        category: 'improved',
        text: 'Pencarian skill dan catatan menampilkan pesan saat tidak ada yang cocok.',
      },
      {
        category: 'fixed',
        text: 'Scrollbar ganda di tepi kanan jendela dan judul Skill Hub yang terpotong.',
      },
    ],
  },
  {
    version: '0.1.32',
    title: 'Perbandingan Visual Before (Figma) & After (Hasil Kodingan) ala TestRail PostDove',
    date: '2026-12-21',
    summary:
      'Planning Mode di dalam Tab Fitur kini memakai perbandingan gambar Before (desain Figma) dan After (hasil kodingan) seperti TestRail di PostDove, untuk memudahkan verifikasi kesesuaian 1:1.',
    items: [
      {
        category: 'new',
        text: 'Slot gambar Before (Desain Figma) dan After (Hasil Kodingan) terpisah pada setiap mockup/state dengan tombol Upload, URL, serta paste Ctrl+V ke slot aktif.',
      },
      {
        category: 'new',
        text: '4 mode tampilan perbandingan: Before / After (berdampingan), Slider (overlay geser 0–100%), Figma saja (dengan pin anotasi bernomor), dan Hasil saja.',
      },
      {
        category: 'improved',
        text: 'Export Markdown Spec (Salin Spec MD) kini mencantumkan status dan tautan gambar Before (Figma) maupun After (Hasil Kodingan).',
      },
    ],
  },
  {
    version: '0.1.31',
    title: 'Planning Mode di Tab Fitur (Target Figma 1:1) & Lisensi MIT',
    date: '2026-12-21',
    summary:
      'Menambahkan Planning Mode per page/modal langsung di dalam Tab Fitur tanpa mengubah tab lain, lengkap dengan target frame Figma 1:1, mockup multi-state, anotasi pin bernomor, Flow Board, serta file lisensi MIT.',
    items: [
      {
        category: 'new',
        text: 'Mode Planning di dalam Tab Fitur (toggle Pohon Fitur | Planning): rancang screen bertipe page, modal, drawer, tab, dan component dengan sub-tampilan Tree View & Flow Board (kartu bisa digeser + panah otomatis).',
      },
      {
        category: 'new',
        text: 'Target Frame Figma 1:1 pada setiap screen: tempel URL frame Figma untuk otomatis mengekstrak node-id, atur ukuran frame, dan tandai target fidelity 1:1 agar ikut terbawa di export Markdown Spec.',
      },
      {
        category: 'new',
        text: 'Mockup multi-state (upload terkompresi WebP, paste Ctrl+V, URL/Figma), pin anotasi bernomor (x, y persentase) dengan targetScreenId, Acceptance Criteria checklist, Salin Spec MD, dan konversi idempoten ke Feature.',
      },
      {
        category: 'new',
        text: 'Menambahkan file LICENSE (MIT License) pada root repositori Flowmingo.',
      },
    ],
  },
  {
    version: '0.1.30',
    title: 'Jauh lebih hemat RAM',
    date: '2026-12-20',
    summary:
      'Pemakaian memori turun dari sekitar 437 MB menjadi sekitar 277 MB saat dibuka, dan sekitar 100 MB saat jendela tidak sedang dipakai.',
    items: [
      { category: 'improved', text: 'Memori WebView2 otomatis dipangkas saat jendela tidak fokus atau diminimalkan, dan dikembalikan saat Anda kembali ke Flowmingo.' },
      { category: 'improved', text: 'Opsi browser engine dihemat: proses GPU digabung ke proses utama, layanan latar (sinkronisasi, pembaruan komponen, ekstensi) dimatikan, dan heap JavaScript dibatasi.' },
      { category: 'improved', text: 'Workspace tidak lagi disalin ganda ke localStorage di aplikasi desktop, sehingga memori dan penulisan disk berkurang.' },
      { category: 'improved', text: 'Build rilis dioptimalkan untuk ukuran: file aplikasi turun dari sekitar 16 MB menjadi sekitar 11 MB.' },
    ],
  },
  {
    version: '0.1.29',
    title: 'Audit keamanan & stabilitas data',
    date: '2026-12-19',
    summary:
      'Menutup celah akses ke server MCP dan Web Mode dari situs luar, mencegah kehilangan data saat menutup aplikasi atau saat bridge MCP gagal membaca file, serta merapikan Graph dan beberapa input.',
    items: [
      { category: 'fixed', text: 'Server MCP dan Web Mode kini hanya menerima permintaan dari localhost; situs web lain tidak bisa lagi membaca atau mengubah workspace.' },
      { category: 'fixed', text: 'Bridge MCP tidak lagi menimpa workspace dengan data kosong jika file gagal dibaca, dan tidak menjalankan perintah dua kali saat aplikasi lambat merespons.' },
      { category: 'fixed', text: 'Perubahan yang belum tersimpan kini disimpan sebelum jendela ditutup atau update dipasang; loop simpan antara tab Web Mode dan desktop dihentikan.' },
      { category: 'fixed', text: 'Daftar kosong tidak lagi memunculkan data contoh; berpindah proyek tidak lagi menghilangkan daftar proyek dan folder wiki.' },
      { category: 'fixed', text: 'Membuat skill atau catatan bernama sama tidak lagi menimpa yang lama; koma dan spasi pada kolom Trigger, Modul, dan Tags tidak lagi hilang saat mengetik.' },
      { category: 'fixed', text: '"Sinkron Ulang" setelah gagal simpan kini mengunggah ulang edit Anda, bukan membuangnya.' },
      { category: 'improved', text: 'Graph mengisi seluruh kanvas dan otomatis pas ke layar; geser latar dan seret node kini berfungsi benar.' },
      { category: 'improved', text: 'Memilih skill atau fitur dari Command Palette langsung membukanya; hapus folder Wiki dan proyek tersimpan kini meminta konfirmasi.' },
    ],
  },
  {
    version: '0.1.28',
    title: 'Panel Wiki & Skill Hub Fleksibel (Bebas Ditarik) + Simpan State Folder',
    date: '2026-12-18',
    summary:
      'Pembatas panel kiri dan kanan di Vault Wiki maupun Skill Hub kini bebas ditarik untuk mengatur lebar/tinggi secara fleksibel, lengkap dengan penyimpanan otomatis status buka/tutup folder.',
    items: [
      {
        category: 'new',
        text: 'Pembatas panel fleksibel (SplitHandle) di Wiki & Skill Hub: seret pemisah antar panel untuk melebarkan atau mengecilkan sidebar (atau klik dua kali untuk reset) dengan ukuran tersimpan otomatis.',
      },
      {
        category: 'fixed',
        text: 'Persistensi status buka/tutup folder di Wiki & Skill Hub: folder yang ditutup atau dibuka tidak lagi kembali terbuka semua saat berpindah tab atau setelah restart aplikasi.',
      },
      {
        category: 'improved',
        text: 'Sinkronisasi otomatis status folder saat diubah nama (rename), dipindahkan ke folder lain (drag & drop), atau dihapus, serta tetap menampilkan hasil pencarian meski folder tertutup.',
      },
    ],
  },
  {
    version: '0.1.27',
    title: 'Lebih ringan, splash baru, dan Skill tanpa folder',
    date: '2026-12-17',
    summary:
      'Aplikasi terasa lebih ringan saat mengetik dan membuka, layar memuat kini bermerek, skill tanpa folder tampil langsung di root Skill Hub, dan masuk kini lewat Google Drive saja.',
    items: [
      { category: 'improved', text: 'Penyimpanan workspace diberi jeda singkat sehingga mengetik di Skill, Wiki, dan Fitur tidak lagi menyimpan seluruh workspace di setiap ketikan.' },
      { category: 'improved', text: 'Tab Graph, Wiki, Skills, dan MCP dimuat saat pertama dibuka sehingga aplikasi lebih cepat terbuka.' },
      { category: 'new', text: 'Layar memuat baru dengan logo Flowmingo dan indikator progres, tampil sejak jendela pertama kali terbuka.' },
      { category: 'improved', text: 'Folder "Umum" di Skill Hub dihapus: skill tanpa folder kini tampil langsung di root dan berlabel "Tanpa folder".' },
      { category: 'fixed', text: 'Bilah atas tidak lagi terpotong keluar garis pada jendela yang lebih sempit.' },
      { category: 'improved', text: 'Mode Lokal (Offline) dihapus dari layar masuk; workspace lokal yang ada otomatis dibawa ke Google Drive saat masuk.' },
    ],
  },
  {
    version: '0.1.26',
    title: 'Sesi Login Persisten (Tidak Minta Login Tiap Buka) & Auto-Refresh Token Google Drive',
    date: '2026-12-17',
    summary:
      'Sesi Google Drive dan pilihan mode lokal kini tersimpan persisten di perangkat sehingga aplikasi langsung terbuka tanpa login ulang setiap kali dijalankan, disertai auto-refresh token yang tahan gangguan jaringan.',
    items: [
      {
        category: 'fixed',
        text: 'Tidak perlu login ulang setiap membuka aplikasi: sesi Google Drive (profil & refresh token) maupun mode lokal kini disimpan aman di folder data aplikasi (google_session.json) dan dipulihkan otomatis saat Flowmingo dibuka.',
      },
      {
        category: 'fixed',
        text: 'Tidak mudah logout/kedaluwarsa mendadak: Flowmingo selalu meminta refresh token Google saat otorisasi awal, menyegarkan token akses secara otomatis 2 menit sebelum habis dengan lock anti-race, serta retry otomatis bila menerima HTTP 401.',
      },
      {
        category: 'improved',
        text: 'Tahan offline: gangguan internet sementara tidak lagi menghapus sesi login atau memaksa keluar; perubahan tersimpan lokal dan otomatis sinkron kembali saat koneksi tersambung.',
      },
    ],
  },
  {
    version: '0.1.25',
    title: 'Nested Folder Vault Wiki, Audit Bug Wiki/Skill & Sinkronisasi MCP move_skill',
    date: '2026-12-17',
    summary:
      'Vault Wiki kini mendukung folder bertingkat (nested) lengkap dengan subfolder & drag-and-drop lintas level, sekaligus memperbaiki bug folder Wiki ter-reset saat edit dan menyelaraskan Skill Hub & MCP.',
    items: [
      {
        category: 'new',
        text: 'Nested Folder di Vault Wiki: tampilkan struktur subfolder bertingkat, tombol buat subfolder langsung pada setiap folder, jumlah catatan rekursif, serta drag-and-drop antar level folder.',
      },
      {
        category: 'fixed',
        text: 'Perbaikan bug kritis Wiki: mengedit judul, isi markdown, menyisipkan [[wikilink]], atau mencentang checkbox kini tetap mempertahankan folder catatan (sebelumnya ikut ter-reset ke Root).',
      },
      {
        category: 'improved',
        text: 'Audit Skill Hub & Wiki: hitungan folder induk di dropdown filter Skill Hub kini rekursif mencakup seluruh subfolder, duplikasi catatan/skill otomatis memberi nomor unik, dan folder otomatis terbuka saat catatan dibuat/dibuka.',
      },
      {
        category: 'new',
        text: 'MCP Wiki & Skill diperbarui (Desktop Rust & Node stdio): tambah tool move_skill, cascade path bertingkat (/) pada rename/delete kategori skill, serta filter subfolder otomatis di list_wiki dan list_skills.',
      },
    ],
  },
  {
    version: '0.1.24',
    title: 'Bar Aksi Graph Ringkas, Nested Folder Skill Hub & Drag-and-Drop Urutan PostDove',
    date: '2026-12-17',
    summary:
      'Menghilangkan popup besar yang menutupi Graph saat node diklik dan menggantinya dengan bar aksi ringkas di pojok kanan bawah, serta menghadirkan nested folder bertingkat dan drag-and-drop urutan ala PostDove di Skill Hub.',
    items: [
      {
        category: 'improved',
        text: 'Graph View: klik node kini memunculkan bar aksi tipis satu baris di pojok kanan bawah ([dot] Judul · jumlah koneksi | Buka / Buat Wiki | Local | ×) sehingga kanvas graph tetap lapang dan bebas halangan.',
      },
      {
        category: 'new',
        text: 'Nested Folder di Skill Hub: dukung struktur subfolder bertingkat (mis. UI/Design, Develop/Backend) dengan tombol buat subfolder langsung pada setiap folder.',
      },
      {
        category: 'new',
        text: 'Drag-and-Drop Halus ala PostDove di Skill Hub: seret skill untuk memindahkan folder atau mengubah urutannya (sebelum/sesudah), serta seret folder untuk mengatur urutan posisi, menyarangkan ke dalam folder lain, atau mengembalikan ke Root.',
      },
    ],
  },
  {
    version: '0.1.23',
    title: 'CRUD Lengkap di Semua Fitur (Folder Skill, Folder Wiki, Duplikat Wiki) & 8 Tool MCP Baru',
    date: '2026-12-17',
    summary:
      'Melengkapi operasi Create/Read/Update/Delete pada folder grup Skill, duplikasi halaman Wiki, serta menambahkan 8 tool CRUD baru di server MCP (Desktop Rust & Node stdio).',
    items: [
      {
        category: 'new',
        text: 'CRUD Lengkap Folder Grup Skill di UI: kini bisa membuat folder kosong, ubah nama (Rename) folder grup inline beserta seluruh skill di dalamnya, tambah skill langsung ke folder tertentu (+), serta hapus folder.',
      },
      {
        category: 'new',
        text: 'Tombol Duplikat pada halaman Wiki di Vault Wiki untuk menyalin catatan beserta tag dan foldernya dalam 1 klik.',
      },
      {
        category: 'new',
        text: '8 Tool CRUD MCP baru (sinkron di mcp/tools.json, flowmingo-core.mjs, dan src-tauri/src/mcp.rs): upsert_skill_category, rename_skill_category, delete_skill_category, upsert_wiki_folder, rename_wiki_folder, delete_wiki_folder, delete_saved_project, dan clear_mcp_logs.',
      },
    ],
  },
  {
    version: '0.1.22',
    title: 'Perbaikan "Browser Not Found" & Koneksi Mode Web',
    date: '2026-12-17',
    summary:
      'Membuka Mode Web dan login Google Drive kini tidak lagi gagal dengan "browser not found", dan Mode Web lebih stabil saat dibuka lewat http://localhost.',
    items: [
      {
        category: 'fixed',
        text: 'Membuka browser (tombol Mode Web dan login Google Drive) kini memakai peluncur bawaan sistem lewat path lengkap dengan beberapa cadangan, sehingga tidak gagal dengan "not found" dan URL login berisi & tidak terpotong. Bila tetap gagal, pesan error menampilkan URL untuk dibuka manual.',
      },
      {
        category: 'fixed',
        text: 'Mode Web kini juga mendengarkan di IPv6 (::1), sehingga http://localhost:4325 tidak lagi kadang menolak koneksi di Windows.',
      },
    ],
  },
  {
    version: '0.1.21',
    title: 'Redesign Tampilan: Fitur, MCP, Graph, Wiki, Skills & TopBar',
    date: '2026-12-17',
    summary:
      'Tampilan baru yang lebih ringkas dan fokus: pohon fitur jadi daftar satu baris dengan panel detail, halaman MCP tiga kolom, Graph kanvas penuh dengan panel node, Wiki langsung dalam mode Baca, dan TopBar yang lebih rapi.',
    items: [
      {
        category: 'improved',
        text: 'Fitur: pohon fitur kini berupa daftar ringkas (modul, status, sub-fitur) dengan panel detail di kanan untuk status, deskripsi, file, sub-fitur, Prompt AI, Wiki, dan Graph. Progres dan filter status digabung, form tambah fitur jadi satu baris.',
      },
      {
        category: 'improved',
        text: 'MCP: tiga kolom — daftar coding agent, tiga langkah pemasangan (config, prompt awal, cek koneksi), serta panel akses fitur dan aktivitas.',
      },
      {
        category: 'improved',
        text: 'Graph: kanvas penuh dengan toolbar mengambang, kontrol zoom, dan panel detail node berisi tetangga yang bisa diklik serta tombol Sorot tetangga.',
      },
      {
        category: 'improved',
        text: 'Wiki terbuka dalam mode Baca (Edit dan Split tetap tersedia); Tautan keluar dan Backlink pindah ke kolom kanan.',
      },
      {
        category: 'improved',
        text: 'TopBar: pemilih proyek di samping logo, kotak Cari atau perintah (Ctrl K), status Web dan MCP digabung, versi pindah ke menu akun. Skills: tombol utama Ekspor ke Agent, Duplikat dan Hapus di menu ⋯.',
      },
    ],
  },
  {
    version: '0.1.20',
    title: 'Mode Web Lokal (http://localhost:4325) & Perbaikan Tumpang Tindih Wiki + TopBar',
    date: '2026-12-16',
    summary:
      'Menambahkan Mode Web tertanam (seperti PostDove / Shellcrab) agar Flowmingo bisa dibuka langsung di browser dengan sinkronisasi real-time ke Desktop, serta memperbaiki tumpang tindih Outgoing Links di Wiki dan clipping sisi kanan TopBar.',
    items: [
      {
        category: 'new',
        text: 'Mode Web Lokal: klik tombol Web di TopBar untuk menyalakan server web tertanam di http://localhost:4325 dan buka Flowmingo langsung dari browser, lengkap dengan sinkronisasi real-time (SSE) dua arah dengan aplikasi Desktop.',
      },
      {
        category: 'fixed',
        text: 'Perbaikan bug flexbox di Vault Wiki yang menyebabkan Tautan Keluar / Backlinks menumpuk di atas Preview Markdown (kini memakai alur blok bersih yang mustahil tumpang tindih).',
      },
      {
        category: 'fixed',
        text: 'Perbaikan TopBar responsif (`lg:flex-nowrap`) agar tombol versi, Mode Web, MCP, dan Menu Akun tidak lagi terpotong di tepi kanan pada jendela desktop 860–1024px.',
      },
    ],
  },
  {
    version: '0.1.19',
    title: 'Desain Ulang UX: Graph Murni Full-Canvas, Wiki & Skill Hub 2-Kolom Fleksibel & TopBar Rapi',
    date: '2026-12-16',
    summary:
      'Merancang ulang tata letak Graph, Wiki, Skill Hub, dan TopBar agar jauh lebih nyaman dan tidak kaku di ukuran jendela desktop standar (860px+).',
    items: [
      {
        category: 'improved',
        text: 'Graph kini 100% murni kanvas graf penuh tanpa panel inspektor wiki yang menyempitkan layar; klik ganda node (atau tombol pill mengambang) untuk langsung membuka/membuat Wiki.',
      },
      {
        category: 'improved',
        text: 'Vault Wiki dirancang ulang menjadi tata letak 2-kolom desktop sejak 768px dengan tombol sembunyikan/tampilkan sidebar dan scroll halus agar editor Markdown, Preview, serta Backlinks selalu lega.',
      },
      {
        category: 'improved',
        text: 'Skill Hub dirancang ulang agar nyaman untuk 200+ skill: filter grup ringkas via dropdown, sidebar folder yang lega, serta area editor & isi instruksi SKILL.md yang bisa di-scroll penuh.',
      },
      {
        category: 'fixed',
        text: 'Tab navigasi di TopBar dibuat lebih ringkas sehingga seluruh tab tampil utuh tanpa scrollbar horizontal.',
      },
    ],
  },
  {
    version: '0.1.18',
    title: 'Rilis Ulang MCP Akses Penuh',
    date: '2026-12-16',
    summary:
      'Merilis fitur MCP akses penuh dan panel Akses Fitur MCP dari v0.1.17, yang installer-nya batal terbit karena tes build Windows gagal.',
    items: [
      {
        category: 'fixed',
        text: 'Logika jembatan MCP stdio dipisah ke mcp/flowmingo-core.mjs sehingga tes tidak lagi gagal di Windows akibat baris shebang pada file ber-CRLF.',
      },
    ],
  },
  {
    version: '0.1.17',
    title: 'MCP Akses Penuh & Panel Izin Fitur',
    date: '2026-12-16',
    summary:
      'AI kini dapat mengakses seluruh data workspace lewat MCP (proyek, proyek tersimpan, ringkasan progres, checklist, wiki, skill, log, dan file proyek), dengan panel Akses Fitur MCP untuk mengatur izin baca/tulis per kelompok fitur serta tombol Aktifkan Semua.',
    items: [
      {
        category: 'new',
        text: 'Panel Akses Fitur MCP di tab MCP: saklar Baca/Tulis per kelompok fitur, saklar utama MCP, serta tombol Aktifkan Semua, Hanya Baca, dan Reset Default.',
      },
      {
        category: 'new',
        text: '25 tool MCP baru, antara lain get_workspace, get_summary, list_projects, upsert_project, assign_feature_project, list_saved_projects, switch_project, checklist, search_wiki, delete_*, scan_project, read_project_file, dan list_mcp_logs.',
      },
      {
        category: 'improved',
        text: 'Tool yang dimatikan tidak tampil ke AI dan setiap percobaan aksesnya ditolak serta dicatat merah di log aktivitas MCP.',
      },
      {
        category: 'fixed',
        text: 'upsert_feature, upsert_wiki, dan upsert_skill kini menggabungkan perubahan sehingga proyek, checklist, prioritas, dan tenggat yang tidak dikirim AI tidak lagi terhapus.',
      },
      {
        category: 'fixed',
        text: 'Waktu updatedAt dan log dari MCP kini memakai format ISO yang benar, dan pengaturan MCP tetap tersimpan saat berpindah atau membuat proyek.',
      },
    ],
  },
  {
    version: '0.1.16',
    title: 'Google OAuth Tertanam Otomatis di Installer Rilis',
    date: '2026-12-16',
    summary:
      'Menanamkan kredensial Google Desktop OAuth langsung pada build rilis dan menambahkan validasi di workflow GitHub Actions agar pengguna tidak perlu mengisi Client ID secara manual.',
    items: [
      {
        category: 'fixed',
        text: 'Workflow build rilis kini memvalidasi secret FLOWMINGO_GOOGLE_CLIENT_ID agar setiap installer membawa konfigurasi Google OAuth bawaan.',
      },
    ],
  },
  {
    version: '0.1.15',
    title: 'Tata Letak Tanpa Scroll Ganda & Graph Fokus Wiki Saja',
    date: '2026-12-15',
    summary:
      'Menghilangkan scroll ganda/berlapis di seluruh tampilan Flowmingo agar pas penuh terhadap tinggi jendela, serta menyederhanakan Obsidian Graph agar fokus menampilkan halaman Wiki dan tautan [[Wikilink]] saja.',
    items: [
      {
        category: 'fixed',
        text: 'Layout Wiki, Graph, dan Skill Hub kini memakai tinggi penuh viewport tanpa scroll luar ganda (hanya area yang membutuhkan scroll yang menggulung dengan rapi).',
      },
      {
        category: 'improved',
        text: 'Obsidian Graph kini fokus hanya menampilkan node Wiki, Wiki Baru ([[link]]), dan tautan antar-Wiki tanpa noise Modul, Skill, atau Fitur.',
      },
    ],
  },
  {
    version: '0.1.14',
    title: 'Header Titlebar (Minimize, Maximize, Exit) & TopBar Tetap Fixed Saat Scroll',
    date: '2026-12-15',
    summary:
      'Memperbaiki shell layout aplikasi agar bar judul desktop (Minimize, Maximize, Exit) serta TopBar navigasi selalu tetap menempel (fixed) di atas dan tidak ikut tergulung saat konten halaman di-scroll.',
    items: [
      {
        category: 'fixed',
        text: 'Header Titlebar (Minimize, Maximize, Exit) dan TopBar kini fixed di bagian atas layar (`h-screen overflow-hidden` + scroll terisolasi pada area konten utama).',
      },
    ],
  },
  {
    version: '0.1.13',
    title: 'Pengelompokan Skill ala Bookmark Browser & Pratinjau Berkas Task (Gambar, Video, PDF, Kode)',
    date: '2026-12-15',
    summary:
      'Skill Hub kini dapat dikelompokkan dalam folder/grup seperti bookmark browser (UI, Develop, Testing, Docs, DevOps, atau grup kustom), dan tombol berkas pada kartu Fitur/Task kini dapat diklik untuk membuka popup pratinjau Gambar, Video, Audio, PDF, dan Kode.',
    items: [
      {
        category: 'new',
        text: 'Pengelompokan Skill ala Browser: filter cepat grup di bagian atas, folder yang bisa dibuka/tutup di sidebar Skill Hub, pembuatan grup kustom (+ Grup), dan pemilih kelompok di editor Skill.',
      },
      {
        category: 'new',
        text: 'Berkas & Lampiran Task Klik-Buka + Popup Pratinjau: klik file di kartu Fitur atau modal Edit untuk melihat popup pratinjau Gambar, Video, Audio, PDF, dan file Kode/Teks, lengkap dengan tombol Pilih File… dan Buka Eksternal.',
      },
    ],
  },
  {
    version: '0.1.12',
    title: 'Perbaikan Overflow Split Wiki & Obsidian Visual Map Graph (Groups, Forces, Animate, Local)',
    date: '2026-12-15',
    summary:
      'Memperbaiki tumpang tindih antara panel Editor/Preview Markdown dengan Tautan Balik/Keluar di Wiki, serta menghadirkan kontrol Visual Map lengkap ala Obsidian di Graph View.',
    items: [
      {
        category: 'fixed',
        text: 'Perbaikan layout Split/Preview di Vault Wiki agar tinggi editor & preview tidak meluap menabrak bagian Tautan Keluar dan Tautan Balik (Backlinks).',
      },
      {
        category: 'new',
        text: 'Pengaturan Visual Map Graph ala Obsidian: panel Groups (pewarnaan node berdasarkan tag:#... atau folder:...), Filters (Orphan & Existing-only), Display (Arrows toggle, Ukuran Node, Ketebalan Garis, Text Fade Threshold), serta Forces sliders (Center, Repel, Link Force, Link Distance).',
      },
      {
        category: 'new',
        text: 'Mode Local Graph (isolasi node terpilih & tetangganya) dan tombol Animate (simulasi pertumbuhan graph bertahap).',
      },
    ],
  },
  {
    version: '0.1.11',
    title: 'Pointer Drag & Drop Wiki Se-Smooth PostDove (Portal Ghost & Auto-Scroll)',
    date: '2026-12-15',
    summary:
      'Mengganti HTML5 draggable pada Vault Wiki dengan arsitektur Pointer Events + requestAnimationFrame + GPU translate3d Portal Ghost + Auto-Scroll seperti PostDove agar pemindahan folder dan catatan jauh lebih halus tanpa flicker di Windows WebView2.',
    items: [
      {
        category: 'improved',
        text: 'Pointer-based Drag & Drop ala PostDove: threshold 5px (klik tetap responsif), pointer capture, floating preview pill via React Portal (translate3d 60fps), auto-scroll otomatis saat mendekati tepi atas/bawah, serta tombol Esc untuk batal.',
      },
      {
        category: 'improved',
        text: 'Zona drop presisi (sebelum / di dalam / sesudah) dengan garis indikator halus untuk mengurutkan folder maupun catatan, serta memasukkan catatan/folder ke dalam folder lain atau ke Root.',
      },
    ],
  },
  {
    version: '0.1.10',
    title: 'Wiki Drag & Drop ala PostDove, Knowledge Graph Modern, Timeline Subtask & CRUD Proyek',
    date: '2026-12-15',
    summary:
      'Drag & drop catatan/folder di Vault Wiki seperti PostDove, pembaruan visual Knowledge Graph (kurva Bézier, glow, mode Force/Radial, adaptif Dark/Light), perhitungan Timeline otomatis dari tanggal terawal sampai terakhir seluruh subtask/checklist, serta CRUD Proyek yang dapat dipilih langsung saat membuat Fitur.',
    items: [
      {
        category: 'new',
        text: 'Drag & Drop di Vault Wiki ala PostDove: seret catatan ke folder, urutkan antar catatan, seret folder ke dalam folder lain, atau lepas ke dropzone Root.',
      },
      {
        category: 'new',
        text: 'Timeline Subtask Otomatis + Tanggal Awal & Akhir di Checklist Tugas: setiap Fitur/Task kini menampilkan rentang waktu terawal → terakhir (beserta durasi hari) yang dihitung otomatis dari checklist bertanggal (awal–akhir) dan seluruh sub-fitur di bawahnya.',
      },
      {
        category: 'new',
        text: 'CRUD Proyek (Kelola Proyek): tambah, ubah nama/deskripsi/warna, dan hapus proyek, lalu pilih proyek langsung dari dropdown saat membuat atau mengedit Fitur serta filter berdasarkan proyek.',
      },
      {
        category: 'improved',
        text: 'Upgrade Knowledge Graph: tata letak Force dengan anti-overlap & mode Radial, garis lengkung Bézier dengan panah arah, glow node, label pill yang adaptif di mode Dark & Light, serta toggle Label.',
      },
    ],
  },
  {
    version: '0.1.9',
    title: 'Obsidian Folder & Note CRUD, Trello Task Dates/Checklist & PostDove Appearance',
    date: '2026-12-15',
    summary:
      'Penuh CRUD untuk folder & catatan Obsidian Vault, kartu Fitur/Task ala Trello dengan tanggal mulai, deadline, prioritas, dan checklist bertanggal, pengaturan Appearance (Dark/Light + 6 tema) di Menu Akun ala PostDove, serta CRUD lengkap untuk Skill & Proyek.',
    items: [
      {
        category: 'new',
        text: 'Appearance Settings ala PostDove di Menu Akun: pilih mode Dark/Light dan 6 preset tema (Flowmingo Navy, Obsidian Violet, Minimalism Slate, Forest Mint, Terminal Mono, Flamingo Rose).',
      },
      {
        category: 'new',
        text: 'Obsidian Vault Folder & Note CRUD: buat folder, rename folder, hapus folder, pindah catatan antar folder, edit tag & konten, serta Impor/Ekspor folder Obsidian yang mempertahankan struktur subfolder.',
      },
      {
        category: 'new',
        text: 'Kartu Fitur/Task ala Trello: modal detail lengkap untuk tanggal mulai, tenggat waktu (overdue/hari ini/selesai), prioritas (rendah/sedang/tinggi), checklist sub-task bertanggal, dan daftar file terkait.',
      },
      {
        category: 'improved',
        text: 'CRUD lengkap untuk Skill (tambah, edit, duplikat, hapus) dan Proyek di Menu Akun (buat, pindah, rename proyek aktif, hapus proyek tersimpan), serta dukungan field baru pada server MCP.',
      },
    ],
  },
  {
    version: '0.1.8',
    title: 'Share Wiki ala PostDove, Skill Hub (SKILL.md), Prompt AI & Command Palette',
    date: '2026-12-15',
    summary:
      'Rilis besar: berbagi & membuka Wiki bersama via Google Drive seperti PostDove, Skill Hub (SKILL.md + MCP tools + ekspor ke folder agent), tombol Prompt AI per fitur, Impor/Ekspor Obsidian Vault, Command Palette (Ctrl+K), dan Multi-Proyek.',
    items: [
      {
        category: 'new',
        text: 'Share Wiki via Google Drive ala PostDove: bagikan halaman Wiki terpilih ke email rekan (Editor/Reader), salin link Drive, cabut akses, buka & impor Wiki bersama, serta push editan kembali ke Drive.',
      },
      {
        category: 'new',
        text: 'Tab Skills (Skill Hub): kelola SKILL.md dengan YAML frontmatter, ekspor 1-klik ke folder agent (.agents/skills, .claude/skills, dll.), node Skill di Graph, dan MCP tools list_skills / get_skill / upsert_skill.',
      },
      {
        category: 'new',
        text: 'Tombol Prompt AI 1-klik di setiap kartu Fitur/Sub-fitur (merakit jalur Root -> Sub-fitur + Wiki + Skill + perintah MCP), generator AGENTS.md & Rekap Sprint Markdown.',
      },
      {
        category: 'new',
        text: 'Impor & Ekspor folder Obsidian Vault (.md), Command Palette global (Ctrl+K), serta Multi-Project Switcher di Menu Akun.',
      },
    ],
  },
  {
    version: '0.1.7',
    title: 'Wiki & Graph Autentik ala Obsidian (Auto-Buat Wikilink & Ghost Node)',
    date: '2026-12-15',
    summary:
      'Meningkatkan Wiki & Knowledge Graph agar bekerja autentik seperti Obsidian: klik [[create a link]] langsung membuat wiki baru + backlink, autocomplete [[, riwayat navigasi, dan node ghost di Graph.',
    items: [
      {
        category: 'new',
        text: 'Dukungan penuh sintaks *italic*, **bold**, [label](url), #tag klik filter, checkbox interaktif, autocomplete [[ di editor, serta riwayat navigasi Kembali/Maju.',
      },
      {
        category: 'new',
        text: 'Tautan Keluar (Outgoing Links) di samping Backlinks serta tombol 1-klik buat halaman wiki baru dari [[wikilink]] yang belum ada.',
      },
      {
        category: 'improved',
        text: 'Knowledge Graph kini menampilkan node ghost (Wiki Belum Dibuat) bergaris putus-putus lengkap dengan tombol Buat Halaman Wiki Ini di Inspektor.',
      },
    ],
  },
  {
    version: '0.1.6',
    title: 'Deteksi Otomatis Google Desktop OAuth dari Environment Lokal',
    date: '2026-12-15',
    summary:
      'Flowmingo kini otomatis membaca kredensial Google Desktop OAuth yang sudah terpasang di environment lokal (termasuk fallback POSTDOVE_GOOGLE_CLIENT_ID) agar login Google Drive langsung aktif 1-klik tanpa input manual.',
    items: [
      {
        category: 'fixed',
        text: 'Menambahkan fallback otomatis ke variabel environment Google Desktop OAuth lokal (POSTDOVE_GOOGLE_CLIENT_ID / POSTDOVE_GOOGLE_CLIENT_SECRET) saat FLOWMINGO_GOOGLE_CLIENT_ID belum diatur.',
      },
    ],
  },
  {
    version: '0.1.5',
    title: 'Perbaikan TopBar 1 Baris & Modal Konfigurasi Google OAuth',
    date: '2026-12-15',
    summary:
      'Merapikan TopBar desktop menjadi 1 baris tanpa membungkus serta memisahkan banner error OAuth dari konflik Drive lengkap dengan modal Atur Google OAuth di dalam aplikasi.',
    items: [
      {
        category: 'fixed',
        text: 'Memperbaiki banner error Google OAuth agar tidak lagi menampilkan tombol konflik Drive, serta menambahkan tombol Tutup dan Atur Google OAuth.',
      },
      {
        category: 'new',
        text: 'Menambahkan modal Atur Google Desktop OAuth langsung di dalam aplikasi dan pada Menu Akun.',
      },
      {
        category: 'improved',
        text: 'Merapikan layout TopBar menjadi 1 baris penuh pada jendela desktop sehingga tombol MCP, versi, dan akun sejajar rapi.',
      },
    ],
  },
  {
    version: '0.1.4',
    title: 'Login Google Drive & Sinkronisasi Workspace Privat',
    date: '2026-12-15',
    summary:
      'Menambahkan sistem login Google OAuth (PKCE) & sinkronisasi otomatis workspace privat ke Google Drive (My Drive/Flowmingo) beserta Menu Akun dan Sign Out ala PostDove.',
    items: [
      {
        category: 'new',
        text: 'Layar Masuk ke Flowmingo dengan opsi Masuk dengan Google Drive (OAuth 2.0 PKCE loopback), konfigurasi OAuth lokal, serta Lanjut Mode Lokal (Offline).',
      },
      {
        category: 'new',
        text: 'Sinkronisasi otomatis workspace fitur, Graph, dan Wiki ke folder privat My Drive/Flowmingo/Flowmingo Workspace.json lengkap dengan deteksi konflik SHA-256 & ETag.',
      },
      {
        category: 'improved',
        text: 'Menu Akun di TopBar dengan status koneksi Drive, tombol Sinkronkan Sekarang, Hubungkan Ulang Google Drive, dan Keluar (Sign out).',
      },
    ],
  },
  {
    version: '0.1.3',
    title: 'Kontrol Jendela Desktop & Pohon Fitur Root → Sub-fitur',
    date: '2026-12-10',
    summary:
      'Menghadirkan titlebar desktop khusus dengan tombol Minimize/Maximize/Exit yang selalu terlihat di pojok kanan atas serta daftar fitur hierarkis Root → Sub-fitur yang terhubung ke Graph dan MCP.',
    items: [
      {
        category: 'fixed',
        text: 'Memasang titlebar frameless khusus di tepi atas dengan tombol Minimize, Maximize/Restore, dan Exit yang konsisten pada jendela desktop Flowmingo.',
      },
      {
        category: 'new',
        text: 'Struktur pohon fitur Root → Sub-fitur lengkap dengan tombol + Sub-fitur, badge "Bagian dari: <Root>", lipat/buka cabang, dan progres sub-fitur.',
      },
      {
        category: 'improved',
        text: 'Garis hierarki Root → Sub-fitur pada Knowledge Graph Obsidian, navigasi induk/anak di Inspektor, serta dukungan parentId dan children bersarang di MCP HTTP & Stdio.',
      },
    ],
  },
  {
    version: '0.1.2',
    title: 'Auto-Update Otomatis Signed Tauri & Progress Unduhan',
    date: '2026-12-09',
    summary:
      'Mengaktifkan signed updater artifacts (latest.json + .sig) pada rilis Flowmingo sehingga pembaruan aplikasi berjalan otomatis 1-klik dengan indikator progres.',
    items: [
      {
        category: 'fixed',
        text: 'Mengaktifkan bundle.createUpdaterArtifacts dan penandatanganan rilis TAURI_SIGNING_PRIVATE_KEY agar latest.json selalu diterbitkan di flowmingo-releases.',
      },
      {
        category: 'improved',
        text: 'Menambahkan persentase progres pengunduhan pembaruan secara langsung di dialog update sebelum aplikasi restart otomatis.',
      },
    ],
  },
  {
    version: '0.1.1',
    title: 'MCP Feature Hub, Obsidian Graph & Wiki',
    date: '2026-12-09',
    summary:
      'Flowmingo kini hadir dengan server MCP lokal bawaan (HTTP & Stdio), manajemen fitur proyek berstatus, serta Knowledge Graph & Wiki Markdown ala Obsidian.',
    items: [
      {
        category: 'new',
        text: 'Server MCP lokal built-in di http://127.0.0.1:4319/mcp dan stdio bridge (mcp/flowmingo-mcp.mjs) dengan 8 tools (sync_project_structure, upsert_feature, set_feature_status, list_features, upsert_wiki, get_wiki, list_wiki, get_graph).',
      },
      {
        category: 'new',
        text: 'Tab Fitur dengan tambah cepat manual atau sinkronisasi otomatis via MCP, status Belum/Proses/Selesai, filter modul, dan progress bar.',
      },
      {
        category: 'new',
        text: 'Tab Graph interaktif (pan, zoom, drag node, filter tipe, inspektor relasi) dan tab Wiki Markdown dengan [[Wikilink]] klik langsung serta Tautan Balik (Backlinks).',
      },
    ],
  },
  {
    version: '0.1.0',
    title: 'Rilis Perdana Flowmingo Desktop',
    date: '2026-12-08',
    summary:
      'Aplikasi desktop Tauri v2 untuk menyinkronkan codebase lokal ke AI coding agent secara aman dengan alur 3 langkah dan Flow Composer.',
    items: [
      {
        category: 'new',
        text: 'Wizard Sync Codebase 3 langkah (Pilih Agent, Mode Privasi & Prompt, Tersambung) dengan dukungan 9 coding agent (Antigravity, Claude Code, Cursor, Codex, Gemini CLI, Windsurf, GitHub Copilot, OpenCode, Lainnya).',
      },
      {
        category: 'new',
        text: 'Pemindaian folder lokal di backend Rust yang otomatis melewati node_modules/target/.git serta memblokir file sensitif (.env, *.key, *.pem, secrets.*).',
      },
      {
        category: 'new',
        text: 'Workspace 3 kolom dengan peta berkas searchable, sematan konteks @file, dan Flow Composer untuk membuat langkah ngoding & prompt siap salin.',
      },
      {
        category: 'new',
        text: 'Sistem cek pembaruan aplikasi, catatan rilis "Apa yang Baru di Flowmingo", dan ikon burung Flamingo menggantikan huruf F.',
      },
    ],
  },
];

export function normalizeVersion(tagOrVersion: string): string {
  return tagOrVersion.trim().replace(/^v/i, '');
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const aParts = normalizeVersion(candidate).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const bParts = normalizeVersion(current).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < len; i++) {
    const a = aParts[i] ?? 0;
    const b = bParts[i] ?? 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return false;
}

export function parseGitHubRelease(rel: GitHubReleasePayload): ReleaseNoteEntry | null {
  const version = normalizeVersion(rel.tag ?? '');
  if (!version) return null;
  const embedded = RELEASE_NOTES.find((entry) => entry.version === version);
  const rawBody = (rel.body ?? '').trim();
  const parsedItems: ReleaseNoteItem[] = [];

  if (rawBody) {
    let currentCategory: ReleaseNoteItem['category'] = 'new';
    for (const rawLine of rawBody.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^#{1,4}\s*(fix|bug|perbaik)/i.test(line)) {
        currentCategory = 'fixed';
        continue;
      }
      if (/^#{1,4}\s*(improv|change|update|enhance|peningkat)/i.test(line)) {
        currentCategory = 'improved';
        continue;
      }
      if (/^#{1,4}\s*(new|feat|what|baru)/i.test(line)) {
        currentCategory = 'new';
        continue;
      }
      const bullet = line.match(/^[-*•]\s+(.+)$/);
      if (bullet) {
        parsedItems.push({
          category: currentCategory,
          text: bullet[1].replace(/\*\*/g, '').trim(),
        });
      }
    }
  }

  if (parsedItems.length > 0) {
    return {
      version,
      title: (rel.name ?? '').replace(/^Flowmingo\s*/i, '').trim() || `Rilis v${version}`,
      date: rel.publishedAt ? rel.publishedAt.slice(0, 10) : embedded?.date,
      summary: embedded?.summary ?? parsedItems[0].text,
      url: rel.url || embedded?.url,
      items: parsedItems,
    };
  }

  if (embedded) {
    return {
      ...embedded,
      date: rel.publishedAt ? rel.publishedAt.slice(0, 10) : embedded.date,
      url: rel.url || embedded.url,
    };
  }

  return rawBody
    ? {
        version,
        title: (rel.name ?? '').trim() || `Rilis v${version}`,
        date: rel.publishedAt ? rel.publishedAt.slice(0, 10) : undefined,
        summary: rawBody.split(/\r?\n/)[0]?.slice(0, 140) || `Flowmingo v${version}`,
        url: rel.url,
        items: [{ category: 'new', text: rawBody }],
      }
    : null;
}

export function mergeReleaseNotes(
  remote: GitHubReleasePayload[],
  currentVersion?: string,
): ReleaseNoteEntry[] {
  const byVersion = new Map<string, ReleaseNoteEntry>();
  for (const entry of RELEASE_NOTES) {
    byVersion.set(entry.version, entry);
  }
  for (const rel of remote) {
    const parsed = parseGitHubRelease(rel);
    if (parsed) {
      const existing = byVersion.get(parsed.version);
      if (!existing || parsed.items.length >= existing.items.length) {
        byVersion.set(parsed.version, parsed);
      }
    }
  }
  const cleanCurrent = currentVersion ? normalizeVersion(currentVersion) : '';
  return [...byVersion.values()].sort((a, b) => {
    if (a.version === cleanCurrent && b.version !== cleanCurrent) return -1;
    if (b.version === cleanCurrent && a.version !== cleanCurrent) return 1;
    return isNewerVersion(b.version, a.version) ? 1 : isNewerVersion(a.version, b.version) ? -1 : 0;
  });
}

# CaturLab

Aplikasi analisis dan latihan catur yang berjalan sepenuhnya di browser (web dan Android).
Stockfish 19 dijalankan lewat WebAssembly, lalu 3 langkah terbaiknya digambar sebagai panah bernomor di papan.

*A browser-based chess analysis & training app: Stockfish 19 (WebAssembly) with top-3 move arrows, reviews of finished chess.com games, a sparring bot, and game-history statistics. Vanilla JS, PWA, Android via Capacitor.*

![Mode analisis](docs/analisis.png)

| Review game (Opera Game, Morphy 1858) | HP: analisis | HP: lawan bot (tema gelap) |
| --- | --- | --- |
| ![Review](docs/review.png) | ![HP analisis](docs/hp-analisis.png) | ![HP lawan bot](docs/hp-lawan-bot.png) |

## Fitur

- **Analisis posisi.** Papan bebas untuk kedua warna, Stockfish MultiPV 3, panah 1–2–3 (tebal ke tipis), bilah evaluasi, lembar notasi, muat FEN/PGN, salin FEN.
- **Review game.** Ambil game chess.com milikmu yang *sudah selesai* lewat API publik, atau tempel PGN. Setiap langkah dinilai (★ terbaik, ?! kurang tepat, ? kesalahan, ?? blunder), lengkap dengan akurasi kedua pemain, grafik peluang menang, dan saran langkah terbaik.
- **Lawan bot.** Level 1–8, tombol "Tunjukkan 3 langkah" sebagai hint, ambil kembali, menyerah, lalu langsung review game yang barusan dimainkan.
- **Statistik riwayat game.** Dari 3/6/12 bulan terakhir: persentase menang, tren rating per jenis waktu, hasil sebagai putih/hitam, opening paling sukses dan paling merepotkan, cara menang/kalah, jam bermain terbaik, akurasi dari chess.com, dan kesalahan per fase dari game yang sudah kamu review.
- **PWA dan Android.** Bisa di-install dan dibuka offline. Versi APK dibuat dengan Capacitor dari kode yang sama.

## Soal fair play

CaturLab dibuat untuk **belajar**, bukan untuk dipakai saat bertanding. Karena itu:

- aplikasi ini tidak membaca papan dari game yang sedang berlangsung di situs mana pun;
- data chess.com hanya diambil dari **arsip bulanan**, yang isinya game yang sudah selesai (endpoint game yang sedang berjalan tidak dipakai);
- di mode lawan bot, bilah evaluasi disembunyikan.

Memakai engine saat bermain game rated melanggar aturan Fair Play chess.com.

## Menjalankan di laptop

Aplikasi ini memakai ES module dan Web Worker, jadi harus dibuka lewat web server (bukan `file://`).

```bash
git clone https://github.com/rbrtary/caturlab.git
cd caturlab
npm start            # sama dengan: python3 -m http.server 8080 --directory www
```

Buka `http://localhost:8080`. Tidak perlu `npm install` untuk versi web, karena semua library sudah ada di `www/vendor` dan `www/engine`.

## Struktur folder

```
caturlab/
├── www/                      ← seluruh aplikasi web (inilah yang di-deploy)
│   ├── index.html
│   ├── css/app.css           ← token warna, tata letak desktop & HP, tema gelap
│   ├── js/
│   │   ├── app.js            ← titik masuk: engine, papan, perpindahan mode, PWA
│   │   ├── engine.js         ← pembungkus Stockfish (Web Worker + protokol UCI)
│   │   ├── board.js          ← chessground + panah 1–2–3 + pilihan promosi
│   │   ├── evaluation.js     ← skor → peluang menang, klasifikasi langkah, akurasi, fase
│   │   ├── gameline.js       ← satu jalur permainan (posisi awal, langkah, ply)
│   │   ├── lines.js          ← baris engine dalam notasi SAN
│   │   ├── scoresheet.js     ← lembar notasi
│   │   ├── evalbar.js        ← bilah evaluasi
│   │   ├── chesscom.js       ← klien API publik chess.com
│   │   ├── charts.js         ← grafik SVG buatan sendiri (garis, kolom, bar)
│   │   ├── storage.js, ui.js
│   │   └── modes/            ← analysis.js, review.js, bot.js, stats.js
│   ├── vendor/               ← chess.js, chessground (disalin dari npm)
│   ├── engine/               ← stockfish-19-lite-single.js + .wasm (±1,8 MB)
│   ├── fonts/, icons/
│   ├── manifest.webmanifest
│   └── sw.js                 ← service worker (cache offline)
├── assets/                   ← sumber ikon & splash untuk Android
├── scripts/vendor.mjs        ← salin ulang library dari node_modules (npm run vendor)
├── capacitor.config.json     ← konfigurasi aplikasi Android
└── .github/workflows/        ← deploy GitHub Pages & build APK
```

## Cara kerjanya

**1. Engine di browser.** `engine.js` membuat Web Worker dari `stockfish-19-lite-single.js`. Komunikasinya teks UCI:

```
uci
setoption name MultiPV value 3
position fen <FEN>
go depth 18
```

Engine membalas baris `info depth … multipv 2 score cp 34 pv e2e4 e7e5 …` lalu `bestmove …`.
`MultiPV 3` membuat engine mencari 3 variasi terbaik sekaligus; langkah pertama tiap variasi menjadi panah 1, 2, dan 3. Kalau posisi berubah saat engine masih berpikir, pekerjaan lama dihentikan dengan `stop` sebelum pekerjaan baru dimulai.

**2. Skor jadi peluang menang.** Skor centipawn (dari sisi Putih) diubah ke peluang menang 0–100 dengan rumus yang juga dipakai lichess:

```
peluang = 50 + 50 × (2 / (1 + e^(−0,00368208 × cp)) − 1)
```

**3. Menilai langkah.** Untuk tiap langkah dihitung turunnya peluang menang pihak yang melangkah: turun ≥ 5 poin = kurang tepat (?!), ≥ 10 = kesalahan (?), ≥ 15 = blunder (??). Langkah yang sama dengan pilihan engine ditandai ★.

**4. Akurasi.** Akurasi per langkah = `103,1668 × e^(−0,04354 × penurunan) − 3,1669`. Akurasi game = rata-rata dari mean dan harmonic mean akurasi per langkah, supaya satu blunder besar tetap terasa.

**5. Koreksi efek horizon.** Engine versi ringan di kedalaman rendah kadang belum melihat kombinasi panjang (misalnya korban menteri yang berujung skakmat). Kalau langkah yang dimainkan sama dengan langkah terbaik engine, nilai posisi sebelumnya disamakan dengan nilai posisi sesudahnya, yang dihitung satu langkah lebih dalam. Tanpa koreksi ini, 15. Bxd7+ milik Morphy di Opera Game ikut dicap blunder.

**6. Data chess.com.** Permintaan dikirim satu per satu (serial) sesuai anjuran chess.com supaya tidak kena batas 429. Kalau browser memblokir respons karena CORS, aplikasi mencoba lagi lewat JSONP (didukung resmi oleh API chess.com). Di aplikasi Android, permintaan dikirim lewat HTTP native Capacitor. Ringkasan game dari bulan yang sudah lewat disimpan di `localStorage`, jadi memuat ulang statistik hanya mengambil bulan berjalan.

## Deploy ke GitHub Pages

1. Buat repo baru bernama `caturlab` di GitHub (public).
2. Dari folder proyek:

   ```bash
   git init
   git add .
   git commit -m "CaturLab: analisis & latihan catur dengan Stockfish"
   git branch -M main
   git remote add origin https://github.com/rbrtary/caturlab.git
   git push -u origin main
   ```

3. Di GitHub buka **Settings → Pages**, lalu pada **Build and deployment** pilih Source: **GitHub Actions**.
4. Workflow *Deploy ke GitHub Pages* akan berjalan otomatis. Aplikasinya muncul di `https://rbrtary.github.io/caturlab/`.

Setiap push ke `main` memperbarui situsnya. Kalau mengubah file di `www/`, naikkan `VERSION` di `www/sw.js` supaya pengguna lama mendapat versi baru.

## Android

**Cara 1: install sebagai PWA (paling cepat).** Buka alamat GitHub Pages di Chrome Android, ketuk menu ⋮, lalu pilih *Instal aplikasi* (atau *Tambahkan ke layar utama*).

**Cara 2: APK dengan Capacitor di laptop.** Butuh Node.js 22 atau lebih baru dan Android Studio Otter (2025.2.1) atau lebih baru, yang sudah membawa JDK 21.

```bash
npm install
npm run android:add      # sekali saja, membuat folder android/
npm run android:icons    # ikon & splash dari folder assets/
npm run android:sync     # salin www/ ke proyek Android (ulangi setiap kali www/ berubah)
npm run android:open     # buka di Android Studio, lalu Run ke HP (aktifkan USB debugging)
```

Atau build APK langsung dari terminal:

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export JAVA_HOME="/lokasi/android-studio/jbr"   # folder jbr di dalam instalasi Android Studio
npm run android:apk
# hasil: android/app/build/outputs/apk/debug/app-debug.apk
```

**Cara 3: APK lewat GitHub Actions.** Buka tab **Actions → Build APK Android → Run workflow**. Setelah selesai, unduh APK dari bagian *Artifacts*.

## Ide pengembangan berikutnya

- Puzzle dari blunder sendiri: setiap kesalahan di review disimpan sebagai soal latihan.
- Pola waktu: PGN chess.com menyimpan sisa waktu (`[%clk …]`), bisa dipakai untuk melihat apakah blunder terjadi saat waktu menipis.
- Penjelajah opening dari riwayat game sendiri.
- Unit test (misalnya Vitest) untuk `evaluation.js` dan `chesscom.js`.
- Papan yang bisa dimainkan dengan keyboard.

## Teknologi

HTML, CSS, dan JavaScript murni (ES module, tanpa framework dan tanpa bundler), Stockfish 19 WebAssembly, chessground, chess.js, Web Worker, Service Worker (PWA), Capacitor 8, GitHub Actions.

## Lisensi

GPL-3.0-or-later, karena Stockfish dan chessground berlisensi GPL. Rincian komponen pihak ketiga ada di [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

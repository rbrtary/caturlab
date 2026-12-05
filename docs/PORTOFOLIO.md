# Catatan portofolio: CaturLab

## Untuk CV (English)

**CaturLab: Chess Analysis & Training App** · HTML, CSS, JavaScript, WebAssembly, PWA, Capacitor
- Built a browser-based chess analysis app that runs Stockfish 19 (WebAssembly) in a Web Worker over the UCI protocol and renders the engine's top 3 moves as ranked arrows.
- Implemented automated game review for finished chess.com games (public API): win-probability model, move classification, accuracy scoring, and a horizon-effect correction.
- Built a statistics dashboard (rating trend, openings, loss causes, time-of-day performance) with hand-written SVG charts and localStorage caching.
- Shipped as an installable offline PWA and an Android app (Capacitor), with CI/CD on GitHub Actions for GitHub Pages and APK builds.

## Untuk CV (Bahasa Indonesia)

**CaturLab: Aplikasi Analisis & Latihan Catur** · HTML, CSS, JavaScript, WebAssembly, PWA, Capacitor
- Membangun aplikasi analisis catur berbasis browser yang menjalankan Stockfish 19 (WebAssembly) di Web Worker lewat protokol UCI dan menampilkan 3 langkah terbaik sebagai panah berperingkat.
- Mengembangkan review game otomatis untuk game chess.com yang sudah selesai (API publik): model peluang menang, klasifikasi langkah, skor akurasi, dan koreksi efek horizon.
- Membuat dashboard statistik (tren rating, opening, penyebab kekalahan, performa per jam) dengan grafik SVG buatan sendiri dan cache localStorage.
- Dirilis sebagai PWA yang bisa offline dan aplikasi Android (Capacitor), dengan CI/CD GitHub Actions untuk GitHub Pages dan build APK.

## Hal yang kemungkinan ditanya saat wawancara

1. **Kenapa engine di Web Worker?** Pencarian Stockfish berat; kalau jalan di thread utama, UI membeku. Worker berkomunikasi lewat `postMessage`.
2. **Bagaimana membatalkan analisis lama?** `engine.js` menyimpan satu pekerjaan aktif dan satu antrean; pekerjaan baru mengirim `stop`, menunggu `bestmove`, lalu mulai. Ada pengaman restart worker kalau engine tidak menjawab.
3. **Dari mana angka "blunder"?** Skor centipawn diubah ke peluang menang (kurva logistik), lalu dilihat seberapa jauh peluang menang pihak yang melangkah turun: 5 / 10 / 15 poin.
4. **Masalah yang ditemukan saat testing:** engine versi ringan di kedalaman 13 tidak melihat 16. Qb8+!! di Opera Game sehingga 15. Bxd7+ dicap blunder. Solusinya koreksi efek horizon (lihat README bagian "Cara kerjanya").
5. **Kenapa tanpa framework?** Supaya tidak ada langkah build: folder `www/` bisa langsung di-deploy ke hosting statis dan dibungkus Capacitor tanpa perubahan.
6. **Kenapa lisensinya GPL?** Stockfish dan chessground berlisensi GPL, jadi karya turunannya ikut GPL dan kodenya harus terbuka.

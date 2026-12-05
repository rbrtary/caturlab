# Komponen pihak ketiga

CaturLab memakai beberapa proyek open source. Karena Stockfish dan chessground berlisensi GPL, seluruh proyek ini juga dirilis dengan **GPL-3.0-or-later** (lihat `LICENSE`).

| Komponen | Lokasi di repo | Lisensi | Sumber |
| --- | --- | --- | --- |
| Stockfish 19 (engine catur), build WebAssembly "lite single-threaded" dari stockfish.js oleh Nathan Rugg | `www/engine/` | GPL-3.0 | https://github.com/nmrugg/stockfish.js, https://stockfishchess.org |
| chessground 9 (papan catur lichess) | `www/vendor/chessground.min.js`, `www/vendor/chessground.base.css` | GPL-3.0-or-later | https://github.com/lichess-org/chessground |
| Gambar bidak "cburnett" (Colin M.L. Burnett), dibundel di chessground | `www/vendor/chessground.cburnett.css` | GPLv2+ (dipakai lichess) | https://github.com/lichess-org/lila/blob/master/COPYING.md |
| chess.js 1.4 (aturan catur, PGN, FEN) | `www/vendor/chess.js` | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| Atkinson Hyperlegible Next (huruf) | `www/fonts/` | SIL Open Font License 1.1 (`www/fonts/OFL.txt`) | https://github.com/googlefonts/atkinson-hyperlegible-next |

Data game diambil dari **Published-Data API chess.com** (publik, hanya-baca). Aplikasi ini tidak berafiliasi dengan chess.com maupun lichess.

Rumus peluang menang dan akurasi per langkah mengikuti rumus yang dipublikasikan lichess (https://lichess.org/page/accuracy).

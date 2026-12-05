// Salin library pihak ketiga dari node_modules ke www/ (tanpa bundler).
// Jalankan setelah `npm install` kalau ingin memperbarui versi library:
//   npm run vendor

import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const www = join(root, 'www');

const files = [
  ['chess.js/dist/esm/chess.js', 'vendor/chess.js'],
  ['chessground/dist/chessground.min.js', 'vendor/chessground.min.js'],
  ['chessground/assets/chessground.base.css', 'vendor/chessground.base.css'],
  ['chessground/assets/chessground.cburnett.css', 'vendor/chessground.cburnett.css'],
  ['stockfish/bin/stockfish-19-lite-single.js', 'engine/stockfish-19-lite-single.js'],
  ['stockfish/bin/stockfish-19-lite-single.wasm', 'engine/stockfish-19-lite-single.wasm'],
  [
    '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2',
    'fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2',
  ],
  [
    '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2',
    'fonts/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2',
  ],
];

let missing = 0;
for (const [from, to] of files) {
  const src = join(nm, from);
  if (!existsSync(src)) {
    console.error(`Tidak ditemukan: ${from} (sudah npm install? Nama file engine bisa berubah di versi Stockfish baru.)`);
    missing++;
    continue;
  }
  const dest = join(www, to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest);
  console.log(`✓ ${to}`);
}
if (missing) process.exit(1);
console.log('Selesai. Jangan lupa naikkan VERSION di www/sw.js supaya cache lama diganti.');

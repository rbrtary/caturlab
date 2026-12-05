// Mengubah skor engine menjadi angka yang mudah dipakai:
// evaluasi dari sudut pandang Putih, peluang menang, kualitas langkah, dan akurasi.

export const MATE = 100000;

/**
 * Stockfish melaporkan skor dari sudut pandang pihak yang jalan.
 * Fungsi ini menormalkan skor ke sudut pandang Putih.
 * @param {{type: 'cp'|'mate', value: number}} score
 * @param {'w'|'b'} turn pihak yang jalan di posisi tersebut
 * @returns {{cp: number, mate: number|null}} mate > 0 artinya Putih bisa skakmat
 */
export function normScore(score, turn) {
  const sign = turn === 'w' ? 1 : -1;
  if (score.type === 'mate') {
    if (score.value === 0) {
      // Pihak yang jalan sudah kena skakmat.
      return { cp: -sign * MATE, mate: 0 };
    }
    const mateWhite = sign * score.value;
    return { cp: Math.sign(mateWhite) * (MATE - Math.abs(mateWhite) * 10), mate: mateWhite };
  }
  return { cp: sign * score.value, mate: null };
}

const MINUS = '−';

/** Format panjang, contoh: +0.45, −1.20, M3, −M2 */
export function formatEval(ev) {
  if (!ev) return '…';
  if (ev.mate === 0) return ev.cp > 0 ? '1-0' : '0-1';
  if (ev.mate != null) return `${ev.mate > 0 ? '' : MINUS}M${Math.abs(ev.mate)}`;
  const v = ev.cp / 100;
  if (Math.abs(v) < 0.005) return '0.00';
  return `${v > 0 ? '+' : MINUS}${Math.abs(v).toFixed(2)}`;
}

/** Format ringkas untuk bilah evaluasi, contoh: 0.4, 3.2, M3 */
export function formatEvalShort(ev) {
  if (!ev) return '';
  if (ev.mate === 0) return '#';
  if (ev.mate != null) return `M${Math.abs(ev.mate)}`;
  const v = Math.abs(ev.cp / 100);
  return v >= 10 ? v.toFixed(0) : v.toFixed(1);
}

/** Peluang menang Putih (0–100) dari centipawn, rumus yang juga dipakai lichess. */
export function winPct(cp) {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** Tinggi bagian putih pada bilah evaluasi (0–100). */
export function evalBarPct(ev) {
  if (!ev) return 50;
  if (ev.mate != null) return ev.cp > 0 ? 100 : 0;
  return Math.max(3, Math.min(97, winPct(ev.cp)));
}

export function describeEval(ev) {
  if (!ev) return 'Evaluasi belum tersedia';
  if (ev.mate === 0) return ev.cp > 0 ? 'Putih menang dengan skakmat' : 'Hitam menang dengan skakmat';
  if (ev.mate != null) return `${ev.mate > 0 ? 'Putih' : 'Hitam'} bisa skakmat dalam ${Math.abs(ev.mate)} langkah`;
  const p = ev.cp / 100;
  if (Math.abs(p) < 0.3) return 'Posisi seimbang';
  const side = p > 0 ? 'Putih' : 'Hitam';
  if (Math.abs(p) < 1) return `${side} sedikit lebih baik`;
  if (Math.abs(p) < 3) return `${side} lebih unggul`;
  return `${side} unggul jauh`;
}

// ---------- Kualitas langkah ----------

export const MOVE_CLASS = {
  best: { label: 'Terbaik', symbol: '★' },
  good: { label: 'Bagus', symbol: '' },
  inaccuracy: { label: 'Kurang tepat', symbol: '?!' },
  mistake: { label: 'Kesalahan', symbol: '?' },
  blunder: { label: 'Blunder', symbol: '??' },
};

/**
 * Klasifikasi berdasarkan turunnya peluang menang pihak yang melangkah.
 * Ambang 5 / 10 / 15 poin persentase setara 0.1 / 0.2 / 0.3 "winning chances" lichess.
 */
export function classifyMove({ winBefore, winAfter, isBest }) {
  if (isBest) return 'best';
  const drop = Math.max(0, winBefore - winAfter);
  if (drop >= 15) return 'blunder';
  if (drop >= 10) return 'mistake';
  if (drop >= 5) return 'inaccuracy';
  return 'good';
}

/** Akurasi satu langkah (0–100), rumus akurasi lichess. */
export function moveAccuracy(winBefore, winAfter) {
  const drop = Math.max(0, winBefore - winAfter);
  const acc = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

/** Akurasi game: rata-rata dari mean dan harmonic mean akurasi per langkah. */
export function gameAccuracy(values) {
  if (!values.length) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const harmonic = values.length / values.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
  return (mean + harmonic) / 2;
}

/** Fase permainan dari FEN: pembukaan, tengah, atau akhir. */
export function phaseOf(fen, ply) {
  const placement = fen.split(' ')[0];
  let pieces = 0;
  for (const ch of placement) if ('nbrqNBRQ'.includes(ch)) pieces++;
  if (pieces <= 6) return 'endgame';
  if (ply < 20 && pieces > 10) return 'opening';
  return 'middlegame';
}

export const PHASE_LABEL = {
  opening: 'Pembukaan',
  middlegame: 'Permainan tengah',
  endgame: 'Permainan akhir',
};

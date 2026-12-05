// Papan catur: chessground (papan milik lichess) untuk tampilan + interaksi,
// chess.js untuk aturan. Modul ini tidak menyimpan riwayat game; tiap mode
// memegang state-nya sendiri lalu memanggil board.show(...).

import { Chessground } from '../vendor/chessground.min.js';
import { h, prefersReducedMotion } from './ui.js';

// Panah 1–2–3: satu warna, ketebalan & opasitas turun sesuai peringkat.
const BRUSHES = {
  pv1: { key: 'pv1', color: '#0e7a3b', opacity: 0.95, lineWidth: 15 },
  pv2: { key: 'pv2', color: '#0e7a3b', opacity: 0.66, lineWidth: 11 },
  pv3: { key: 'pv3', color: '#0e7a3b', opacity: 0.42, lineWidth: 8 },
};

const ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const PROMO_LABEL = { q: 'Menteri', r: 'Benteng', b: 'Gajah', n: 'Kuda' };

/** Peta langkah legal untuk chessground: Map<asal, tujuan[]> */
export function legalDests(chess) {
  const dests = new Map();
  for (const m of chess.moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    const list = dests.get(m.from);
    if (!list.includes(m.to)) list.push(m.to);
  }
  return dests;
}

/** Ubah daftar baris engine menjadi bentuk panah chessground. */
export function arrowsFromLines(lines, max = 3) {
  const shapes = [];
  for (const line of lines.slice(0, max)) {
    const uci = line.pv?.[0];
    if (!uci) continue;
    const rank = line.multipv;
    shapes.push({
      orig: uci.slice(0, 2),
      dest: uci.slice(2, 4),
      brush: `pv${rank}`,
      label: { text: String(rank), fill: BRUSHES[`pv${rank}`]?.color },
    });
  }
  return shapes;
}

export class Board {
  constructor(el, promotionEl) {
    this.el = el;
    this.promotionEl = promotionEl;
    this.chess = null;
    this.handler = null;
    this.movable = null;
    this.lastMove = null;
    this.cg = Chessground(el, {
      coordinates: true,
      animation: { enabled: !prefersReducedMotion(), duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      draggable: { enabled: true, showGhost: true },
      selectable: { enabled: true },
      movable: {
        free: false,
        color: undefined,
        showDests: true,
        events: { after: (orig, dest) => this.onBoardMove(orig, dest) },
      },
      drawable: { enabled: true, visible: true, eraseOnClick: true, brushes: BRUSHES },
    });
    // Catatan: chessground sudah memasang ResizeObserver sendiri, jadi papan ikut menyesuaikan ukuran.
  }

  /** Callback saat pengguna menggerakkan bidak: ({from, to, promotion}) => void */
  onMove(handler) {
    this.handler = handler;
  }

  /**
   * Tampilkan posisi dari instance chess.js.
   * @param {import('../vendor/chess.js').Chess} chess
   * @param {{lastMove?: string[]|null, movable?: 'w'|'b'|'both'|null}} opts
   */
  show(chess, { lastMove = null, movable = null } = {}) {
    this.chess = chess;
    this.movable = movable;
    this.lastMove = lastMove;
    this.hidePromotion();
    const turn = chess.turn() === 'w' ? 'white' : 'black';
    const turnCode = chess.turn();
    const canMove = movable === 'both' || movable === turnCode;
    this.cg.set({
      fen: chess.fen(),
      turnColor: turn,
      lastMove: lastMove || undefined,
      check: chess.inCheck() ? turn : false,
      movable: {
        color: canMove ? turn : undefined,
        dests: canMove ? legalDests(chess) : new Map(),
      },
    });
  }

  refresh() {
    if (this.chess) this.show(this.chess, { lastMove: this.lastMove, movable: this.movable });
  }

  setArrows(shapes = []) {
    this.cg.setAutoShapes(shapes);
  }

  clearArrows() {
    this.cg.setAutoShapes([]);
  }

  get orientation() {
    return this.cg.state.orientation;
  }

  setOrientation(color) {
    const want = color === 'b' || color === 'black' ? 'black' : 'white';
    if (this.cg.state.orientation !== want) this.cg.set({ orientation: want });
    this.el.dispatchEvent(new CustomEvent('orientation', { detail: want, bubbles: true }));
  }

  flip() {
    this.setOrientation(this.orientation === 'white' ? 'black' : 'white');
  }

  async onBoardMove(orig, dest) {
    const piece = this.chess?.get(orig);
    let promotion;
    if (piece?.type === 'p' && (dest[1] === '8' || dest[1] === '1')) {
      promotion = await this.askPromotion(piece.color);
      if (!promotion) {
        this.refresh();
        return;
      }
    }
    if (this.handler) this.handler({ from: orig, to: dest, promotion });
    else this.refresh();
  }

  askPromotion(color) {
    return new Promise((resolve) => {
      const box = this.promotionEl;
      const choices = box.querySelector('.promotion-choices');
      const colorName = color === 'w' ? 'white' : 'black';
      const finish = (value) => {
        box.hidden = true;
        document.removeEventListener('keydown', onKey);
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') finish(null);
      };
      choices.replaceChildren(
        ...['q', 'r', 'b', 'n'].map((p) =>
          h(
            'button',
            { type: 'button', 'aria-label': PROMO_LABEL[p], title: PROMO_LABEL[p], onclick: () => finish(p) },
            h('div', { class: 'cg-wrap' }, h('piece', { class: `${ROLE[p]} ${colorName}` })),
          ),
        ),
        h('button', { type: 'button', class: 'promotion-cancel', 'aria-label': 'Batal', title: 'Batal', onclick: () => finish(null) }, '×'),
      );
      box.hidden = false;
      document.addEventListener('keydown', onKey);
      choices.querySelector('button')?.focus();
    });
  }

  hidePromotion() {
    if (this.promotionEl) this.promotionEl.hidden = true;
  }
}

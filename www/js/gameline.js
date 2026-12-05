// Satu jalur permainan: posisi awal + daftar langkah + posisi yang sedang dilihat (ply).
// ply 0 = posisi awal, ply n = posisi setelah langkah ke-n.

import { Chess } from '../vendor/chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function toRecord(m) {
  return {
    san: m.san,
    from: m.from,
    to: m.to,
    promotion: m.promotion,
    uci: m.lan,
    before: m.before,
    after: m.after,
    color: m.color,
  };
}

export class GameLine {
  constructor(startFen = START_FEN) {
    this.reset(startFen);
  }

  reset(startFen = START_FEN) {
    this.startFen = startFen;
    this.moves = [];
    this.ply = 0;
    this.headers = {};
  }

  /** Buat jalur dari PGN. Melempar Error kalau PGN tidak valid. */
  static fromPgn(pgn) {
    const chess = new Chess();
    chess.loadPgn(pgn.trim());
    const history = chess.history({ verbose: true });
    const line = new GameLine(history.length ? history[0].before : chess.fen());
    for (const m of history) line.moves.push(toRecord(m));
    line.ply = line.moves.length;
    line.headers = chess.getHeaders();
    return line;
  }

  /** Buat jalur dari FEN. Melempar Error kalau FEN tidak valid. */
  static fromFen(fen) {
    const chess = new Chess(fen.trim());
    return new GameLine(chess.fen());
  }

  get length() {
    return this.moves.length;
  }

  get fen() {
    return this.fenAt(this.ply);
  }

  fenAt(ply) {
    return ply <= 0 ? this.startFen : this.moves[ply - 1].after;
  }

  /** Instance chess.js untuk posisi pada ply tertentu (riwayat diputar ulang,
   *  supaya deteksi pengulangan tiga kali tetap bekerja). */
  chessAt(ply = this.ply) {
    const chess = new Chess(this.startFen);
    for (let i = 0; i < ply && i < this.moves.length; i++) {
      const m = this.moves[i];
      chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    }
    return chess;
  }

  lastMoveAt(ply = this.ply) {
    const m = this.moves[ply - 1];
    return m ? [m.from, m.to] : null;
  }

  go(ply) {
    this.ply = Math.max(0, Math.min(this.moves.length, ply));
    return this.ply;
  }

  /**
   * Mainkan langkah dari posisi yang sedang dilihat. Kalau sedang melihat posisi lama,
   * langkah-langkah setelahnya dibuang (jalur baru).
   * @returns {object|null} rekaman langkah, atau null kalau ilegal
   */
  play(move) {
    const chess = this.chessAt(this.ply);
    let m;
    try {
      m = chess.move(move);
    } catch {
      return null;
    }
    const record = toRecord(m);
    const next = this.moves[this.ply];
    if (next && next.uci === record.uci) {
      this.ply++;
      return next;
    }
    this.moves.length = this.ply;
    this.moves.push(record);
    this.ply++;
    return record;
  }

  undo() {
    if (!this.moves.length) return null;
    const m = this.moves.pop();
    this.ply = Math.min(this.ply, this.moves.length);
    return m;
  }

  pgn(headers = {}) {
    const chess = this.chessAt(this.moves.length);
    const all = { ...headers };
    if (this.startFen !== START_FEN) {
      all.SetUp = '1';
      all.FEN = this.startFen;
    }
    for (const [k, v] of Object.entries(all)) chess.setHeader(k, String(v));
    return chess.pgn();
  }
}

/** Status akhir permainan untuk sebuah posisi (null kalau belum selesai). */
export function gameOverInfo(chess) {
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'b' : 'w';
    return { result: winner === 'w' ? '1-0' : '0-1', winner, reason: 'skakmat' };
  }
  if (chess.isStalemate()) return { result: '1/2-1/2', winner: null, reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', winner: null, reason: 'materi tidak cukup' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', winner: null, reason: 'pengulangan tiga kali' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', winner: null, reason: 'aturan 50 langkah' };
  return null;
}

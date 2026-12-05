// Mode Analisis: papan bebas + Stockfish MultiPV 3 → 3 panah langkah terbaik.

import { GameLine, gameOverInfo } from '../gameline.js';
import { Scoresheet } from '../scoresheet.js';
import { renderLines } from '../lines.js';
import { arrowsFromLines } from '../board.js';
import { normScore, MATE } from '../evaluation.js';
import { uciToMove } from '../engine.js';
import { $, toast, rafThrottle, debounce } from '../ui.js';
import * as store from '../storage.js';

const DEPTH = 18;
const FEN_RE = /^\s*[1-8pnbrqkPNBRQK]+(\/[1-8pnbrqkPNBRQK]+){7}\s+[wb]\s/;

export class AnalysisMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.line = new GameLine();
    this.cache = new Map();
    this.finalFen = null;
    this.engineOn = store.load('engineOn', true);
    this.els = {
      lines: $('#an-lines'),
      meta: $('#an-meta'),
      sheet: $('#an-sheet'),
      toggle: $('#an-engine'),
      dialog: $('#an-dialog'),
      form: $('#an-dialog-form'),
      input: $('#an-input'),
      inputError: $('#an-input-error'),
    };
    this.sheet = new Scoresheet(this.els.sheet, {
      onSelect: (ply) => this.goTo(ply),
      emptyText: 'Belum ada langkah. Gerakkan bidak di papan.',
    });
    this.renderInfo = rafThrottle((snap) => {
      if (snap.fen !== this.finalFen) this.showSnapshot(snap, false);
    });
    this.analyzeSoon = debounce(() => this.analyze(), 140);
    this.restore();
    this.bind();
  }

  restore() {
    const saved = store.load('analysis');
    try {
      if (saved?.pgn) {
        this.line = GameLine.fromPgn(saved.pgn);
        this.line.go(saved.ply ?? this.line.length);
      }
    } catch {
      this.line = new GameLine();
    }
  }

  persist() {
    store.save('analysis', { pgn: this.line.pgn(), ply: this.line.ply });
  }

  bind() {
    this.els.toggle.checked = this.engineOn;
    this.els.toggle.addEventListener('change', () => {
      this.engineOn = this.els.toggle.checked;
      store.save('engineOn', this.engineOn);
      if (this.engineOn) {
        this.analyze();
      } else {
        this.ctx.engine.stop();
        this.ctx.board.clearArrows();
        this.ctx.evalbar.set(null);
        this.els.meta.textContent = 'Engine dimatikan.';
        renderLines(this.els.lines, null, { emptyText: 'Nyalakan engine untuk melihat 3 langkah terbaik.' });
      }
    });
    $('#an-load').addEventListener('click', () => this.openDialog());
    $('#an-reset').addEventListener('click', () => this.load(new GameLine()));
    $('#an-copy').addEventListener('click', () => this.copyFen());
    this.els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (e.submitter?.value === 'cancel') {
        this.els.dialog.close();
        return;
      }
      this.loadText(this.els.input.value);
    });
  }

  // ---------- siklus hidup mode ----------
  activate() {
    this.active = true;
    this.render();
  }

  deactivate() {
    this.active = false;
    this.analyzeSoon.cancel();
    this.ctx.engine.stop();
    this.persist();
  }

  /** Muat jalur permainan dari luar (mis. dari mode Review). */
  load(line, ply = line.ply) {
    this.line = line;
    this.line.go(ply);
    this.persist();
    if (this.active) this.render();
  }

  // ---------- interaksi ----------
  onUserMove(move) {
    const rec = this.line.play(move);
    if (!rec) {
      this.ctx.board.refresh();
      return;
    }
    this.render();
    this.persist();
  }

  playUci(uci) {
    this.onUserMove(uciToMove(uci));
  }

  nav(action) {
    const { ply, length } = this.line;
    const target = { first: 0, prev: ply - 1, next: ply + 1, last: length }[action];
    if (target != null) this.goTo(target);
  }

  goTo(ply) {
    const target = Math.max(0, Math.min(this.line.length, ply));
    if (target === this.line.ply) return;
    this.line.go(target);
    this.showPosition();
    this.sheet.setCurrent(this.line.ply);
    this.persist();
  }

  // ---------- tampilan ----------
  render() {
    this.sheet.render({ moves: this.line.moves, startFen: this.line.startFen, current: this.line.ply });
    this.showPosition();
  }

  showPosition() {
    const { board } = this.ctx;
    const chess = this.line.chessAt(this.line.ply);
    board.show(chess, { lastMove: this.line.lastMoveAt(), movable: 'both' });
    board.clearArrows();
    this.ctx.setNav({ back: this.line.ply > 0, forward: this.line.ply < this.line.length });
    const over = gameOverInfo(chess);
    if (over) {
      this.analyzeSoon.cancel();
      this.ctx.engine.stop();
      this.showGameOver(over);
      return;
    }
    if (!this.engineOn) {
      this.ctx.evalbar.set(null);
      return;
    }
    const cached = this.cache.get(this.line.fen);
    if (cached) {
      this.finalFen = cached.fen;
      this.showSnapshot(cached, true);
      return;
    }
    this.finalFen = null;
    renderLines(this.els.lines, null, { emptyText: 'Menganalisis posisi…' });
    this.els.meta.textContent = '';
    this.analyzeSoon();
  }

  showGameOver(over) {
    const text =
      over.reason === 'skakmat'
        ? `Skakmat. ${over.winner === 'w' ? 'Putih' : 'Hitam'} menang.`
        : `Permainan selesai remis (${over.reason}).`;
    renderLines(this.els.lines, null, { emptyText: text });
    this.els.meta.textContent = '';
    this.ctx.evalbar.set(over.winner ? { cp: over.winner === 'w' ? MATE : -MATE, mate: 0 } : { cp: 0, mate: null });
  }

  async analyze() {
    if (!this.active || !this.engineOn) return;
    const fen = this.line.fen;
    if (this.cache.has(fen)) return;
    try {
      const res = await this.ctx.engine.analyze(fen, {
        multipv: 3,
        depth: DEPTH,
        onInfo: (snap) => {
          if (this.active && this.line.fen === fen) this.renderInfo(snap);
        },
      });
      if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(fen, res);
      if (this.active && this.line.fen === fen) {
        this.finalFen = fen;
        this.showSnapshot(res, true);
      }
    } catch (err) {
      if (err.cancelled) return;
      this.els.meta.textContent = err.message;
      toast(err.message, { kind: 'error' });
    }
  }

  showSnapshot(snap, done) {
    if (!this.active || snap.fen !== this.line.fen || !this.engineOn) return;
    renderLines(this.els.lines, snap, { onPick: (uci) => this.playUci(uci) });
    this.ctx.board.setArrows(arrowsFromLines(snap.lines));
    const top = snap.lines[0];
    if (top) this.ctx.evalbar.set(normScore(top.score, snap.turn));
    this.els.meta.textContent = `${this.ctx.engine.name}, kedalaman ${snap.depth}${done ? '' : '…'}`;
  }

  // ---------- muat & salin ----------
  openDialog() {
    this.els.inputError.hidden = true;
    this.els.input.value = '';
    if (typeof this.els.dialog.showModal === 'function') this.els.dialog.showModal();
    else this.els.dialog.setAttribute('open', '');
    this.els.input.focus();
  }

  loadText(text) {
    const value = text.trim();
    let line = null;
    if (value) {
      try {
        line = FEN_RE.test(value) ? GameLine.fromFen(value) : GameLine.fromPgn(value);
      } catch {
        line = null;
      }
    }
    if (!line) {
      this.els.inputError.textContent = 'Formatnya tidak dikenali. Tempel FEN lengkap (6 bagian) atau PGN yang valid.';
      this.els.inputError.hidden = false;
      return;
    }
    this.els.dialog.close();
    this.load(line, line.length);
    toast(line.length ? `PGN dimuat: ${line.length} langkah.` : 'Posisi dimuat.');
  }

  async copyFen() {
    const fen = this.line.fen;
    try {
      await navigator.clipboard.writeText(fen);
      toast('FEN disalin.');
    } catch {
      toast(`FEN: ${fen}`, { timeout: 9000 });
    }
  }
}

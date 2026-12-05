// Mode Lawan bot: main melawan Stockfish dengan kekuatan yang bisa diatur.
// Tombol "Tunjukkan 3 langkah" memberi hint berupa 3 panah langkah terbaik.

import { GameLine, gameOverInfo } from '../gameline.js';
import { Scoresheet } from '../scoresheet.js';
import { renderLines } from '../lines.js';
import { arrowsFromLines } from '../board.js';
import { uciToMove } from '../engine.js';
import { $, toast, sleep, rafThrottle } from '../ui.js';
import * as store from '../storage.js';

// Level rendah memakai "Skill Level" rendah + kedalaman dangkal supaya bot sering salah langkah.
export const LEVELS = [
  null,
  { skill: 0, depth: 1, name: 'Pemula sekali', desc: 'Sering asal melangkah. Cocok untuk belajar aturan.' },
  { skill: 2, depth: 2, name: 'Pemula', desc: 'Masih sering membiarkan bidak dimakan.' },
  { skill: 4, depth: 3, name: 'Santai', desc: 'Tahu taktik sederhana, tapi gampang lengah.' },
  { skill: 6, depth: 5, name: 'Penghobi', desc: 'Lumayan rapi, sesekali blunder.' },
  { skill: 9, depth: 7, name: 'Menengah', desc: 'Jarang memberi bidak gratis.' },
  { skill: 12, depth: 9, name: 'Kuat', desc: 'Menghukum kesalahan taktik.' },
  { skill: 16, depth: 12, name: 'Sangat kuat', desc: 'Sulit dikalahkan tanpa persiapan.' },
  { skill: 20, depth: 15, name: 'Maksimal', desc: 'Kekuatan penuh Stockfish versi ringan.' },
];

const MIN_THINK_MS = 450;

export class BotMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.line = null;
    this.playerColor = 'w';
    this.level = 3;
    this.thinking = false;
    this.over = null;
    this.hints = 0;
    this.hintFen = null;
    this.els = {
      setup: $('#bot-setup'),
      level: $('#bot-level'),
      levelOut: $('#bot-level-out'),
      levelDesc: $('#bot-level-desc'),
      game: $('#bot-game'),
      status: $('#bot-status'),
      hint: $('#bot-hint'),
      undo: $('#bot-undo'),
      resign: $('#bot-resign'),
      hintBlock: $('#bot-hint-block'),
      lines: $('#bot-lines'),
      meta: $('#bot-meta'),
      end: $('#bot-end'),
      result: $('#bot-result'),
      review: $('#bot-review'),
      again: $('#bot-again'),
      sheet: $('#bot-sheet'),
    };
    this.sheet = new Scoresheet(this.els.sheet, { onSelect: null, emptyText: 'Langkah akan tercatat di sini.' });
    this.renderHint = rafThrottle((snap) => this.showHint(snap, false));
    this.bind();
  }

  bind() {
    const { els } = this;
    const saved = store.load('botSettings', { color: 'w', level: 3 });
    els.level.value = String(saved.level);
    const radio = els.setup.querySelector(`input[name="color"][value="${saved.color}"]`);
    if (radio) radio.checked = true;
    const showLevel = () => {
      const L = LEVELS[Number(els.level.value)];
      els.levelOut.textContent = `${els.level.value}, ${L.name.toLowerCase()}`;
      els.levelDesc.textContent = L.desc;
    };
    els.level.addEventListener('input', showLevel);
    showLevel();
    els.setup.addEventListener('submit', (e) => {
      e.preventDefault();
      const color = new FormData(els.setup).get('color') || 'w';
      this.start(String(color), Number(els.level.value));
    });
    els.hint.addEventListener('click', () => this.hint());
    els.undo.addEventListener('click', () => this.undo());
    els.resign.addEventListener('click', () => this.resign());
    els.again.addEventListener('click', () => this.showSetup());
    els.review.addEventListener('click', () => this.reviewGame());
  }

  // ---------- siklus hidup ----------
  activate() {
    this.active = true;
    if (!this.line) {
      this.showSetup();
      return;
    }
    this.ctx.board.setOrientation(this.playerColor);
    this.render();
    if (!this.over && !this.thinking && this.isBotTurn()) this.botMove();
  }

  deactivate() {
    this.active = false;
    this.ctx.engine.stop();
    this.thinking = false;
  }

  nav() {
    /* Navigasi langkah dimatikan saat bermain. */
  }

  showSetup() {
    this.line = null;
    this.over = null;
    this.thinking = false;
    this.ctx.engine.stop();
    this.els.setup.hidden = false;
    this.els.game.hidden = true;
    const preview = new GameLine();
    this.ctx.board.show(preview.chessAt(0), { movable: null });
    this.ctx.board.clearArrows();
    this.ctx.evalbar.set(null);
    this.ctx.setNav({ back: false, forward: false });
  }

  start(color, level) {
    this.playerColor = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    this.level = level;
    this.line = new GameLine();
    this.over = null;
    this.hints = 0;
    this.thinking = false;
    store.save('botSettings', { color, level });
    this.els.setup.hidden = true;
    this.els.game.hidden = false;
    this.els.end.hidden = true;
    this.hideHint();
    this.ctx.evalbar.set(null);
    this.ctx.board.setOrientation(this.playerColor);
    this.render();
    if (this.isBotTurn()) this.botMove();
  }

  isBotTurn() {
    return this.line && this.line.chessAt(this.line.length).turn() !== this.playerColor;
  }

  // ---------- tampilan ----------
  render() {
    if (!this.line) return;
    const chess = this.line.chessAt(this.line.length);
    const yourTurn = !this.over && !this.thinking && chess.turn() === this.playerColor;
    this.ctx.board.show(chess, {
      lastMove: this.line.lastMoveAt(this.line.length),
      movable: yourTurn ? this.playerColor : null,
    });
    this.sheet.render({ moves: this.line.moves, startFen: this.line.startFen, current: this.line.length });
    this.ctx.setNav({ back: false, forward: false });
    const L = LEVELS[this.level];
    let status;
    if (this.over) status = 'Permainan selesai.';
    else if (this.thinking) status = `Bot level ${this.level} sedang berpikir…`;
    else status = `Giliranmu (${this.playerColor === 'w' ? 'putih' : 'hitam'}). Lawan: level ${this.level}, ${L.name.toLowerCase()}.`;
    if (!this.over && chess.inCheck() && yourTurn) status = `Skak! ${status}`;
    this.els.status.textContent = status;
    const playerMoves = this.line.moves.filter((m) => m.color === this.playerColor).length;
    this.els.hint.disabled = !yourTurn;
    this.els.undo.disabled = this.over?.reason === 'menyerah' || playerMoves === 0;
    this.els.resign.disabled = Boolean(this.over) || this.line.length < 2;
    this.els.hint.textContent = this.hints ? `Tunjukkan 3 langkah (${this.hints} kali dipakai)` : 'Tunjukkan 3 langkah';
  }

  // ---------- giliran ----------
  onUserMove(move) {
    if (!this.line || this.over || this.thinking || this.isBotTurn()) {
      this.ctx.board.refresh();
      return;
    }
    const rec = this.line.play(move);
    if (!rec) {
      this.ctx.board.refresh();
      return;
    }
    this.hideHint();
    this.afterMove();
  }

  afterMove() {
    const over = gameOverInfo(this.line.chessAt(this.line.length));
    if (over) {
      this.finish(over);
      return;
    }
    this.render();
    if (this.isBotTurn()) this.botMove();
  }

  async botMove() {
    if (!this.active || !this.line || this.over) return;
    const fen = this.line.fen;
    const L = LEVELS[this.level];
    this.thinking = true;
    this.render();
    const started = performance.now();
    let res;
    try {
      res = await this.ctx.engine.analyze(fen, { multipv: 1, skill: L.skill, depth: L.depth });
      await sleep(Math.max(0, MIN_THINK_MS - (performance.now() - started)));
    } catch (err) {
      this.thinking = false;
      if (!err.cancelled) toast(err.message, { kind: 'error' });
      if (this.active) this.render();
      return;
    }
    this.thinking = false;
    if (!this.active || !this.line || this.line.fen !== fen || this.over) {
      if (this.active) this.render();
      return;
    }
    if (res.bestmove) this.line.play(uciToMove(res.bestmove));
    this.afterMove();
  }

  // ---------- hint ----------
  async hint() {
    if (!this.line || this.over || this.thinking || this.isBotTurn()) return;
    const fen = this.line.fen;
    this.hints++;
    this.hintFen = fen;
    this.els.hintBlock.hidden = false;
    renderLines(this.els.lines, null, { emptyText: 'Mencari 3 langkah terbaik…' });
    this.els.meta.textContent = '';
    this.render();
    try {
      const res = await this.ctx.engine.analyze(fen, {
        multipv: 3,
        depth: 12,
        skill: 20,
        onInfo: (snap) => {
          if (this.hintFen === fen) this.renderHint(snap);
        },
      });
      if (this.hintFen === fen) this.showHint(res, true);
    } catch (err) {
      if (!err.cancelled) toast(err.message, { kind: 'error' });
    }
  }

  showHint(snap, done) {
    if (!this.active || !this.line || snap.fen !== this.hintFen || snap.fen !== this.line.fen) return;
    renderLines(this.els.lines, snap, { onPick: (uci) => this.onUserMove(uciToMove(uci)) });
    this.ctx.board.setArrows(arrowsFromLines(snap.lines));
    this.els.meta.textContent = `Ketuk baris untuk memainkannya. Kedalaman ${snap.depth}${done ? '' : '…'}`;
  }

  hideHint() {
    this.hintFen = null;
    this.els.hintBlock.hidden = true;
    this.ctx.board.clearArrows();
  }

  // ---------- aksi ----------
  undo() {
    if (!this.line || this.over?.reason === 'menyerah') return;
    this.ctx.engine.stop();
    this.thinking = false;
    this.over = null;
    this.els.end.hidden = true;
    this.hideHint();
    while (this.line.length) {
      const m = this.line.undo();
      if (m.color === this.playerColor) break;
    }
    this.render();
    if (this.isBotTurn()) this.botMove();
  }

  resign() {
    if (!this.line || this.over) return;
    const winner = this.playerColor === 'w' ? 'b' : 'w';
    this.finish({ result: winner === 'w' ? '1-0' : '0-1', winner, reason: 'menyerah' });
  }

  finish(over) {
    this.over = over;
    this.thinking = false;
    this.ctx.engine.stop();
    this.hideHint();
    let text;
    if (over.reason === 'menyerah') text = 'Kamu menyerah. Bot menang.';
    else if (over.winner === this.playerColor) text = 'Kamu menang dengan skakmat!';
    else if (over.winner) text = 'Bot menang dengan skakmat.';
    else text = `Remis karena ${over.reason}.`;
    this.els.result.textContent = text;
    this.els.end.hidden = false;
    this.render();
  }

  pgn() {
    const bot = `Stockfish level ${this.level}`;
    const d = new Date();
    const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    return this.line.pgn({
      Event: 'CaturLab: lawan bot',
      Site: 'CaturLab',
      Date: date,
      White: this.playerColor === 'w' ? 'Kamu' : bot,
      Black: this.playerColor === 'b' ? 'Kamu' : bot,
      Result: this.over?.result || '*',
    });
  }

  reviewGame() {
    if (!this.line) return;
    this.ctx.openInReview(this.pgn(), { playerColor: this.playerColor });
  }
}

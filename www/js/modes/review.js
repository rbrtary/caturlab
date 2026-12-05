// Mode Review: ambil game chess.com yang sudah selesai (atau tempel PGN),
// analisis setiap posisi dengan Stockfish, lalu nilai tiap langkah.

import { GameLine } from '../gameline.js';
import { Chess } from '../../vendor/chess.js';
import { Scoresheet } from '../scoresheet.js';
import { renderLines, uciToSan, moveLabel } from '../lines.js';
import { arrowsFromLines } from '../board.js';
import {
  normScore, formatEval, winPct, classifyMove, moveAccuracy, gameAccuracy, phaseOf, MOVE_CLASS, MATE,
} from '../evaluation.js';
import {
  fetchArchives, fetchMonth, summarize, normalizeUsername, isValidUsername, openingName,
  TIME_CLASS_LABEL, formatTimeControl, pgnHeader,
} from '../chesscom.js';
import { lineChart } from '../charts.js';
import { $, h, toast, fmtDate, fmtMonth, rafThrottle, debounce } from '../ui.js';
import * as store from '../storage.js';

const LIVE_DEPTH = 16;
const OUTCOME_LABEL = { win: 'Menang', draw: 'Remis', loss: 'Kalah' };
const COUNTED = ['best', 'inaccuracy', 'mistake', 'blunder'];
const STATUS_COLOR = { inaccuracy: 'var(--warning)', mistake: 'var(--serious)', blunder: 'var(--critical)' };

function hashString(str) {
  let x = 2166136261;
  for (let i = 0; i < str.length; i++) {
    x ^= str.charCodeAt(i);
    x = Math.imul(x, 16777619);
  }
  return `pgn-${(x >>> 0).toString(36)}`;
}

export class ReviewMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.line = null;
    this.meta = null;
    this.evals = [];
    this.evalDepth = 0;
    this.marks = [];
    this.summary = null;
    this.running = false;
    this.cancelRequested = false;
    this.liveCache = new Map();
    this.finalFen = null;
    this.archives = [];
    this.username = store.load('username', '');
    this.els = {
      picker: $('#rv-picker'),
      tabChesscom: $('#rv-tab-chesscom'),
      tabPgn: $('#rv-tab-pgn'),
      srcChesscom: $('#rv-src-chesscom'),
      srcPgn: $('#rv-src-pgn'),
      userForm: $('#rv-user-form'),
      username: $('#rv-username'),
      monthField: $('#rv-month-field'),
      month: $('#rv-month'),
      games: $('#rv-games'),
      pgnForm: $('#rv-pgn-form'),
      pgn: $('#rv-pgn'),
      pgnError: $('#rv-pgn-error'),
      game: $('#rv-game'),
      back: $('#rv-back'),
      matchup: $('#rv-matchup'),
      runRow: $('#rv-run-row'),
      depth: $('#rv-depth'),
      run: $('#rv-run'),
      progress: $('#rv-progress'),
      progressText: $('#rv-progress-text'),
      cancel: $('#rv-cancel'),
      summary: $('#rv-summary'),
      graph: $('#rv-graph'),
      coach: $('#rv-coach'),
      lines: $('#rv-lines'),
      meta: $('#rv-meta'),
      sheet: $('#rv-sheet'),
    };
    this.sheet = new Scoresheet(this.els.sheet, { onSelect: (ply) => this.goTo(ply) });
    this.renderInfo = rafThrottle((snap) => {
      if (snap.fen !== this.finalFen) this.showLive(snap, false);
    });
    this.liveSoon = debounce(() => this.analyzeLive(), 160);
    this.redrawGraph = debounce(() => this.renderGraph(), 60);
    this.bind();
  }

  bind() {
    const { els } = this;
    els.username.value = this.username;
    els.tabChesscom.addEventListener('click', () => this.setSource('chesscom'));
    els.tabPgn.addEventListener('click', () => this.setSource('pgn'));
    els.userForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.loadArchives(els.username.value);
    });
    els.month.addEventListener('change', () => {
      const a = this.archives[Number(els.month.value)];
      if (a) this.loadMonth(a);
    });
    els.pgnForm.addEventListener('submit', (e) => {
      e.preventDefault();
      els.pgnError.hidden = true;
      if (!this.openGame(els.pgn.value)) {
        els.pgnError.textContent = 'PGN tidak bisa dibaca. Pastikan berisi daftar langkah yang lengkap.';
        els.pgnError.hidden = false;
      }
    });
    els.back.addEventListener('click', () => this.showPicker());
    $('#rv-explore').addEventListener('click', () => {
      if (this.line) this.ctx.openInAnalysis(this.line.pgn(), this.line.ply);
    });
    els.run.addEventListener('click', () => this.runReview());
    els.cancel.addEventListener('click', () => this.cancelReview());
  }

  // ---------- siklus hidup ----------
  activate() {
    this.active = true;
    if (this.line) this.render();
    else this.showPicker();
  }

  deactivate() {
    this.active = false;
    if (this.running) this.cancelReview();
    this.liveSoon.cancel();
    this.ctx.engine.stop();
  }

  setSource(src) {
    const isPgn = src === 'pgn';
    this.els.tabChesscom.setAttribute('aria-selected', String(!isPgn));
    this.els.tabPgn.setAttribute('aria-selected', String(isPgn));
    this.els.srcChesscom.hidden = isPgn;
    this.els.srcPgn.hidden = !isPgn;
  }

  showPicker() {
    if (this.running) this.cancelReview();
    this.els.picker.hidden = false;
    this.els.game.hidden = true;
    this.line = null;
    const { board } = this.ctx;
    board.show(new Chess(), { movable: null });
    board.clearArrows();
    this.ctx.evalbar.set(null);
    this.ctx.setNav({ back: false, forward: false });
    if (this.active && !this.archives.length && this.username && isValidUsername(this.username)) {
      this.loadArchives(this.username);
    }
  }

  // ---------- chess.com ----------
  async loadArchives(raw) {
    const username = normalizeUsername(raw);
    const { els } = this;
    if (!isValidUsername(username)) {
      toast('Username chess.com terdiri dari 3–25 huruf, angka, garis bawah, atau tanda minus.', { kind: 'error' });
      return;
    }
    this.username = username;
    store.save('username', username);
    els.username.value = username;
    this.setListMessage('Mengambil daftar bulan…');
    els.monthField.hidden = true;
    try {
      const archives = await fetchArchives(username);
      this.archives = archives.reverse();
      if (!this.archives.length) {
        this.setListMessage('Belum ada game yang selesai untuk akun ini.');
        return;
      }
      els.month.replaceChildren(
        ...this.archives.map((a, i) => h('option', { value: String(i) }, fmtMonth(a.year, a.month))),
      );
      els.monthField.hidden = false;
      await this.loadMonth(this.archives[0]);
    } catch (err) {
      this.archives = [];
      this.setListMessage(err.message);
    }
  }

  setListMessage(text) {
    this.els.games.replaceChildren(h('li', { class: 'empty-inline', style: { padding: '14px 4px' } }, text));
  }

  async loadMonth(archive) {
    this.setListMessage('Memuat game…');
    let games;
    try {
      games = await fetchMonth(archive.url);
    } catch (err) {
      this.setListMessage(err.message);
      return;
    }
    const items = games
      .filter((g) => (g.rules || 'chess') === 'chess' && g.pgn)
      .sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
    if (!items.length) {
      this.setListMessage('Tidak ada game catur standar yang selesai di bulan ini.');
      return;
    }
    const rows = items.map((g) => {
      const sm = summarize(g, this.username);
      if (!sm) return null;
      const colorName = sm.color === 'w' ? 'putih' : 'hitam';
      const tc = `${TIME_CLASS_LABEL[sm.tc] || sm.tc} ${formatTimeControl(sm.tcRaw)}`;
      return h(
        'li',
        null,
        h(
          'button',
          {
            class: 'game-item',
            type: 'button',
            'aria-label': `${OUTCOME_LABEL[sm.outcome]} melawan ${sm.opp}, ${tc}, sebagai ${colorName}, ${fmtDate(sm.t)}`,
            onclick: () =>
              this.openGame(g.pgn, {
                id: sm.id,
                url: g.url,
                playerColor: sm.color,
                username: this.username,
                timeClass: sm.tc,
                endTime: sm.t,
              }),
          },
          h('span', { class: `result-pill result-pill--${sm.outcome}` }, OUTCOME_LABEL[sm.outcome]),
          h(
            'span',
            { style: { minWidth: '0' } },
            h('span', { class: 'game-opp', style: { display: 'block' } }, `${sm.opp} (${sm.oppRating ?? '?'})`),
            h('span', { class: 'game-sub', style: { display: 'block' } }, `${tc}, sebagai ${colorName}. ${sm.opening}`),
          ),
          h('span', { class: 'game-when' }, fmtDate(sm.t)),
        ),
      );
    });
    this.els.games.replaceChildren(...rows.filter(Boolean));
  }

  // ---------- membuka game ----------
  /** @returns {boolean} berhasil atau tidak */
  openGame(pgn, extra = {}) {
    let line;
    try {
      line = GameLine.fromPgn(pgn);
    } catch {
      return false;
    }
    if (!line.length) return false;
    if (this.running) this.cancelReview();
    const hd = line.headers;
    this.line = line;
    this.line.go(0);
    this.meta = {
      white: hd.White || 'Putih',
      black: hd.Black || 'Hitam',
      whiteElo: hd.WhiteElo,
      blackElo: hd.BlackElo,
      result: hd.Result || '*',
      date: hd.UTCDate || hd.Date,
      opening: openingName(hd.ECOUrl) || hd.Opening || hd.ECO || null,
      termination: hd.Termination || null,
      timeControl: hd.TimeControl || pgnHeader(pgn, 'TimeControl'),
      ...extra,
      id: extra.id || hashString(pgn),
    };
    this.evals = [];
    this.evalDepth = 0;
    this.marks = [];
    this.summary = null;
    this.liveCache.clear();
    this.els.picker.hidden = true;
    this.els.game.hidden = false;
    this.els.run.textContent = 'Analisis game';
    this.els.runRow.hidden = false;
    this.els.summary.hidden = true;
    this.els.graph.hidden = true;
    this.ctx.board.setOrientation(this.meta.playerColor || 'w');
    this.renderMatchup();
    if (this.active) this.render();
    return true;
  }

  renderMatchup() {
    const m = this.meta;
    const name = (n, elo, color) =>
      h('span', null, `${color === m.playerColor && n !== 'Kamu' ? `${n} (kamu)` : n}${elo ? ` ${elo}` : ''}`);
    const resultText = { '1-0': 'Putih menang', '0-1': 'Hitam menang', '1/2-1/2': 'Remis' }[m.result] || 'Hasil tidak tercatat';
    const bits = [resultText];
    if (m.opening) bits.push(m.opening);
    if (m.date && !m.date.startsWith('?')) bits.push(m.date.includes('?') ? m.date.slice(0, 4) : m.date.replaceAll('.', '-'));
    this.els.matchup.replaceChildren(
      h('div', { class: 'matchup-players' }, name(m.white, m.whiteElo, 'w'), h('span', { class: 'vs' }, 'melawan'), name(m.black, m.blackElo, 'b')),
      h('p', { class: 'matchup-meta' }, bits.join('. ')),
    );
  }

  // ---------- navigasi ----------
  nav(action) {
    if (!this.line) return;
    const { ply, length } = this.line;
    const target = { first: 0, prev: ply - 1, next: ply + 1, last: length }[action];
    if (target != null) this.goTo(target);
  }

  goTo(ply) {
    if (!this.line) return;
    const target = Math.max(0, Math.min(this.line.length, ply));
    if (target === this.line.ply) return;
    this.line.go(target);
    this.showPosition();
    this.sheet.setCurrent(target);
    if (this.isComplete()) this.redrawGraph();
  }

  render() {
    if (!this.line) return;
    this.sheet.render({ moves: this.line.moves, startFen: this.line.startFen, current: this.line.ply, marks: this.marks });
    this.renderSummary();
    this.renderGraph();
    this.showPosition();
  }

  showPosition() {
    const { board, evalbar } = this.ctx;
    const ply = this.line.ply;
    board.show(this.line.chessAt(ply), { lastMove: this.line.lastMoveAt(ply), movable: null });
    board.clearArrows();
    this.ctx.setNav({ back: ply > 0, forward: ply < this.line.length });
    const ev = this.evals[ply];
    evalbar.set(ev || null);
    this.renderCoach();
    if (this.running) {
      renderLines(this.els.lines, null, { emptyText: 'Panah langkah terbaik muncul setelah analisis selesai.' });
      this.els.meta.textContent = '';
      return;
    }
    const cached = this.liveCache.get(this.line.fen);
    if (cached) {
      this.finalFen = cached.fen;
      this.showLive(cached, true);
    } else {
      this.finalFen = null;
      renderLines(this.els.lines, null, { emptyText: 'Menganalisis posisi…' });
      this.els.meta.textContent = '';
      this.liveSoon();
    }
  }

  renderCoach() {
    const { coach } = this.els;
    const ply = this.line.ply;
    if (ply === 0) {
      coach.replaceChildren(
        this.isComplete()
          ? 'Posisi awal. Pilih langkah di lembar notasi atau tekan tombol maju.'
          : 'Tekan "Analisis game" untuk menilai setiap langkah dengan Stockfish.',
      );
      return;
    }
    const move = this.line.moves[ply - 1];
    const label = moveLabel(move.before, move.san);
    const mark = this.marks[ply];
    if (!mark) {
      coach.replaceChildren(h('strong', null, label));
      return;
    }
    const info = MOVE_CLASS[mark];
    const parts = [h('strong', null, label)];
    if (info.symbol) parts.push(h('span', { class: `badge badge--${mark}`, 'aria-hidden': 'true' }, info.symbol));
    parts.push(` ${info.label}.`);
    const before = this.evals[ply - 1];
    if (mark !== 'best' && before?.best) {
      parts.push(` Langkah terbaik: ${uciToSan(move.before, before.best)} (${formatEval(before)}).`);
    }
    const after = this.evals[ply];
    if (after) parts.push(` Evaluasi sekarang ${formatEval(after)}.`);
    coach.replaceChildren(...parts);
  }

  // ---------- analisis langsung (panah) ----------
  async analyzeLive() {
    if (!this.active || !this.line || this.running) return;
    const fen = this.line.fen;
    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      renderLines(this.els.lines, null, { emptyText: chess.isCheckmate() ? 'Skakmat.' : 'Permainan berakhir remis.' });
      return;
    }
    try {
      const res = await this.ctx.engine.analyze(fen, {
        multipv: 3,
        depth: LIVE_DEPTH,
        onInfo: (snap) => {
          if (this.active && this.line?.fen === fen && !this.running) this.renderInfo(snap);
        },
      });
      this.liveCache.set(fen, res);
      if (this.active && this.line?.fen === fen && !this.running) {
        this.finalFen = fen;
        this.showLive(res, true);
      }
    } catch (err) {
      if (!err.cancelled) toast(err.message, { kind: 'error' });
    }
  }

  showLive(snap, done) {
    if (!this.active || !this.line || snap.fen !== this.line.fen || this.running) return;
    renderLines(this.els.lines, snap, { onPick: null });
    this.ctx.board.setArrows(arrowsFromLines(snap.lines));
    if (!this.evals[this.line.ply] && snap.lines[0]) this.ctx.evalbar.set(normScore(snap.lines[0].score, snap.turn));
    this.els.meta.textContent = `Langkah terbaik di posisi ini. ${this.ctx.engine.name}, kedalaman ${snap.depth}${done ? '' : '…'}`;
  }

  // ---------- review penuh ----------
  isComplete() {
    if (!this.line) return false;
    for (let i = 0; i <= this.line.length; i++) if (!this.evals[i]) return false;
    return true;
  }

  async runReview() {
    if (this.running || !this.line) return;
    const depth = Number(this.els.depth.value) || 13;
    if (this.evalDepth && this.evalDepth !== depth) this.evals = [];
    this.evalDepth = depth;
    this.running = true;
    this.cancelRequested = false;
    this.liveSoon.cancel();
    this.ctx.engine.stop();
    this.ctx.board.clearArrows();
    this.els.runRow.hidden = true;
    this.els.progress.hidden = false;
    this.showPosition();
    const line = this.line;
    const total = line.length + 1;
    let failed = null;
    for (let ply = 0; ply < total; ply++) {
      if (this.cancelRequested || this.line !== line) break;
      if (this.evals[ply]) {
        this.setProgress(ply + 1, total);
        continue;
      }
      const fen = line.fenAt(ply);
      const chess = new Chess(fen);
      let ev;
      if (chess.isCheckmate()) {
        ev = { cp: chess.turn() === 'w' ? -MATE : MATE, mate: 0, best: null };
      } else if (chess.isStalemate() || chess.isInsufficientMaterial()) {
        ev = { cp: 0, mate: null, best: null };
      } else {
        try {
          const res = await this.ctx.engine.analyze(fen, { multipv: 1, depth });
          const top = res.lines[0];
          ev = top ? { ...normScore(top.score, res.turn), best: res.bestmove } : { cp: 0, mate: null, best: res.bestmove };
        } catch (err) {
          if (!err.cancelled) failed = err;
          break;
        }
      }
      if (this.line !== line) break;
      this.evals[ply] = ev;
      this.setProgress(ply + 1, total);
      if (ply === this.line.ply) this.ctx.evalbar.set(ev);
    }
    this.running = false;
    if (this.line !== line) return;
    this.els.progress.hidden = true;
    if (failed) toast(failed.message, { kind: 'error' });
    if (this.isComplete()) {
      this.computeReview();
      this.saveSummary();
      this.els.runRow.hidden = true;
      toast('Review selesai.');
    } else {
      this.els.runRow.hidden = false;
      this.els.run.textContent = 'Lanjutkan analisis';
    }
    if (this.active) this.render();
  }

  cancelReview() {
    this.cancelRequested = true;
    this.ctx.engine.stop();
  }

  setProgress(done, total) {
    const pct = Math.round((done / total) * 100);
    this.els.progress.style.setProperty('--p', `${pct}%`);
    this.els.progress.querySelector('.progress-fill').style.width = `${pct}%`;
    this.els.progressText.textContent = `Menganalisis posisi ${done} dari ${total} (${pct}%)`;
  }

  computeReview() {
    const n = this.line.length;
    // Koreksi efek horizon: kalau langkah yang dimainkan sama dengan langkah terbaik engine,
    // nilai posisi sebelum langkah = nilai posisi sesudahnya (yang dihitung satu langkah lebih dalam).
    // Contoh: engine kedalaman rendah sering belum melihat korban menteri yang berujung skakmat.
    for (let i = n - 1; i >= 0; i--) {
      const next = this.evals[i + 1];
      if (this.evals[i].best && this.evals[i].best === this.line.moves[i].uci && next && next.mate !== 0) {
        if (next.mate == null) {
          this.evals[i] = { ...this.evals[i], cp: next.cp, mate: null };
        } else {
          // Jarak skakmat bertambah satu kalau yang melangkah di posisi ini adalah pihak yang menang.
          const winner = next.mate > 0 ? 'w' : 'b';
          const dist = Math.abs(next.mate) + (this.line.moves[i].color === winner ? 1 : 0);
          const mate = winner === 'w' ? dist : -dist;
          this.evals[i] = { ...this.evals[i], cp: Math.sign(mate) * (MATE - dist * 10), mate };
        }
      }
    }
    const marks = [];
    const acc = { w: [], b: [] };
    const counts = { w: {}, b: {} };
    const phases = { w: {}, b: {} };
    for (const side of ['w', 'b']) {
      for (const c of COUNTED) counts[side][c] = 0;
      for (const p of ['opening', 'middlegame', 'endgame']) phases[side][p] = { moves: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    }
    for (let i = 1; i <= n; i++) {
      const move = this.line.moves[i - 1];
      const side = move.color;
      const sign = side === 'w' ? 1 : -1;
      const before = this.evals[i - 1];
      const after = this.evals[i];
      const winBefore = winPct(sign * before.cp);
      const winAfter = winPct(sign * after.cp);
      const cls = classifyMove({ winBefore, winAfter, isBest: before.best === move.uci });
      marks[i] = cls;
      acc[side].push(moveAccuracy(winBefore, winAfter));
      if (cls in counts[side]) counts[side][cls]++;
      const phase = phases[side][phaseOf(move.before, i - 1)];
      phase.moves++;
      if (cls in phase) phase[cls]++;
    }
    this.marks = marks;
    this.summary = {
      accuracy: { w: gameAccuracy(acc.w), b: gameAccuracy(acc.b) },
      counts,
      phases,
      moves: { w: acc.w.length, b: acc.b.length },
    };
  }

  saveSummary() {
    const m = this.meta;
    if (!m.username || !m.playerColor || !this.summary) return;
    const color = m.playerColor;
    const reviews = store.load('reviews', []).filter((r) => r.id !== m.id);
    reviews.push({
      id: m.id,
      username: m.username,
      t: m.endTime || Date.now(),
      color,
      timeClass: m.timeClass || null,
      accuracy: this.summary.accuracy[color],
      counts: this.summary.counts[color],
      phases: this.summary.phases[color],
      moves: this.summary.moves[color],
    });
    reviews.sort((a, b) => a.t - b.t);
    store.save('reviews', reviews.slice(-300));
  }

  renderSummary() {
    const sm = this.summary;
    if (!sm) {
      this.els.summary.hidden = true;
      return;
    }
    const side = (color) => {
      const name = color === 'w' ? this.meta.white : this.meta.black;
      const acc = sm.accuracy[color];
      const value = acc == null ? '–' : acc.toFixed(1).replace('.', ',');
      return h(
        'div',
        { class: 'acc-side' },
        h('span', { class: 'acc-name' }, `${color === 'w' ? 'Putih' : 'Hitam'}: ${name}${color === this.meta.playerColor ? ' (kamu)' : ''}`),
        h('span', { class: 'acc-value', 'aria-label': `Akurasi ${value} persen` }, value, h('span', { class: 'acc-unit' }, '%')),
        h(
          'span',
          { class: 'acc-counts' },
          COUNTED.map((c) =>
            h(
              'span',
              { 'aria-label': `${MOVE_CLASS[c].label}: ${sm.counts[color][c]}`, title: MOVE_CLASS[c].label },
              h('span', { class: `badge badge--${c}`, 'aria-hidden': 'true' }, MOVE_CLASS[c].symbol),
              String(sm.counts[color][c]),
            ),
          ),
        ),
      );
    };
    this.els.summary.replaceChildren(
      side('w'),
      side('b'),
      h('p', { class: 'acc-note' }, `Akurasi dihitung dari turunnya peluang menang di setiap langkah (kedalaman ${this.evalDepth}). ★ terbaik, ?! kurang tepat, ? kesalahan, ?? blunder.`),
    );
    this.els.summary.hidden = false;
  }

  renderGraph() {
    const fig = this.els.graph;
    if (!this.isComplete()) {
      fig.hidden = true;
      return;
    }
    fig.hidden = false;
    const n = this.line.length;
    const points = this.evals.slice(0, n + 1).map((ev, i) => ({ x: i, y: ev.mate != null ? (ev.cp > 0 ? 100 : 0) : winPct(ev.cp) }));
    const markers = [];
    for (let i = 1; i <= n; i++) {
      const c = this.marks[i];
      if (STATUS_COLOR[c]) markers.push({ x: i, y: points[i].y, color: STATUS_COLOR[c] });
    }
    this.chart?.destroy();
    this.chart = lineChart(fig, {
      ariaLabel: 'Peluang menang Putih sepanjang game. Titik berwarna menandai kesalahan.',
      height: 150,
      yAxisWidth: 40,
      series: [{ name: 'Peluang Putih', color: 'var(--s-1)', points }],
      x: { min: 0, max: n, format: (v) => (v === 0 ? 'Awal' : `${Math.ceil(v / 2)}`), tickCount: 5, ticks: (min, max, count) => Array.from({ length: count }, (_, i) => Math.round(min + ((max - min) * i) / (count - 1))) },
      y: { min: 0, max: 100, ticks: [0, 50, 100], format: (v) => (v === 50 ? '50%' : v === 100 ? 'Putih' : 'Hitam'), formatValue: (v) => `${Math.round(v)}%` },
      area: true,
      areaBase: 50,
      baseline: 50,
      endDot: false,
      markers,
      current: this.line.ply,
      onSelect: (x) => this.goTo(x),
      tooltip: (x) => {
        const ev = this.evals[x];
        const move = this.line.moves[x - 1];
        const mark = this.marks[x];
        return {
          title: x === 0 ? 'Posisi awal' : moveLabel(move.before, move.san),
          rows: [
            { color: 'var(--s-1)', value: formatEval(ev), label: 'evaluasi' },
            ...(mark && mark !== 'good' ? [{ color: STATUS_COLOR[mark] || 'var(--good)', value: MOVE_CLASS[mark].label, label: '' }] : []),
          ],
        };
      },
    });
  }

  /** Dipakai mode Lawan bot: buka PGN lalu langsung analisis. */
  openAndRun(pgn, extra) {
    if (this.openGame(pgn, extra)) this.runReview();
  }
}

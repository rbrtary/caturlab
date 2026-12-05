// Titik masuk aplikasi: membuat engine, papan, dan keempat mode, lalu mengatur navigasi.

import { Engine } from './engine.js';
import { Board } from './board.js';
import { EvalBar } from './evalbar.js';
import { GameLine } from './gameline.js';
import { AnalysisMode } from './modes/analysis.js';
import { ReviewMode } from './modes/review.js';
import { BotMode } from './modes/bot.js';
import { StatsMode } from './modes/stats.js';
import { $, $$, toast } from './ui.js';
import * as store from './storage.js';

const MODES = ['analisis', 'review', 'bot', 'statistik'];

const layout = $('#main');
const stage = $('#stage');
const engine = new Engine();
const board = new Board($('#board'), $('#promotion'));
const evalbar = new EvalBar($('#evalbar'));
const navButtons = Object.fromEntries($$('[data-nav]').map((b) => [b.dataset.nav, b]));

const ctx = {
  engine,
  board,
  evalbar,
  setNav({ back, forward }) {
    navButtons.first.disabled = !back;
    navButtons.prev.disabled = !back;
    navButtons.next.disabled = !forward;
    navButtons.last.disabled = !forward;
  },
  openInReview(pgn, extra) {
    location.hash = '#review';
    switchMode('review');
    modes.review.openAndRun(pgn, extra);
  },
  openInAnalysis(pgn, ply) {
    location.hash = '#analisis';
    switchMode('analisis');
    modes.analisis.load(GameLine.fromPgn(pgn), ply);
  },
};

const modes = {
  analisis: new AnalysisMode(ctx),
  review: new ReviewMode(ctx),
  bot: new BotMode(ctx),
  statistik: new StatsMode(ctx),
};
let current = null;

board.onMove((move) => current?.onUserMove?.(move));

// Tandai orientasi papan pada stage supaya bilah evaluasi ikut terbalik.
$('#board').addEventListener('orientation', (e) => {
  stage.dataset.orientation = e.detail;
});

function switchMode(name) {
  if (!MODES.includes(name)) name = 'analisis';
  const next = modes[name];
  if (current === next) return;
  current?.deactivate();
  board.clearArrows();
  for (const panel of $$('[data-panel]')) panel.hidden = panel.dataset.panel !== name;
  for (const link of $$('.mode-link')) {
    if (link.dataset.mode === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  layout.dataset.mode = name;
  current = next;
  next.activate();
  store.save('mode', name);
}

function modeFromHash() {
  const name = location.hash.replace('#', '');
  return MODES.includes(name) ? name : null;
}

window.addEventListener('hashchange', () => switchMode(modeFromHash() || 'analisis'));

for (const [action, btn] of Object.entries(navButtons)) {
  btn.addEventListener('click', () => {
    if (action === 'flip') board.flip();
    else current?.nav?.(action);
  });
}

document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const map = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last' };
  if (map[e.key] && layout.dataset.mode !== 'statistik') {
    e.preventDefault();
    current?.nav?.(map[e.key]);
  } else if (e.key === 'f' && layout.dataset.mode !== 'statistik') {
    board.flip();
  }
});

// ---------- Tema terang / gelap ----------
$('#theme-btn').addEventListener('click', () => {
  const root = document.documentElement;
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = root.dataset.theme ? root.dataset.theme === 'dark' : systemDark;
  const next = isDark ? 'light' : 'dark';
  root.dataset.theme = next;
  store.save('theme', next);
});

// ---------- Mulai ----------
switchMode(modeFromHash() || store.load('mode', 'analisis'));
if (!modeFromHash()) history.replaceState(null, '', `#${layout.dataset.mode}`);

engine.init().catch((err) => toast(err.message, { kind: 'error', timeout: 8000 }));

// ---------- PWA: service worker (tidak dipakai di dalam aplikasi Android) ----------
const isNativeApp = Boolean(window.Capacitor?.isNativePlatform?.());
if ('serviceWorker' in navigator && !isNativeApp && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* tanpa offline pun aplikasi tetap jalan */
    });
  });
}

// Untuk debugging dari konsol browser.
window.caturlab = { engine, board, modes };

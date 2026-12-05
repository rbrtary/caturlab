// Mode Statistik: kumpulkan game yang sudah selesai dari beberapa bulan,
// lalu tampilkan pola: hasil, tren rating, opening, cara menang/kalah, jam bermain,
// akurasi, dan kesalahan per fase (dari game yang sudah di-review di aplikasi ini).

import {
  fetchArchives, fetchMonth, summarize, normalizeUsername, isValidUsername,
  WIN_HOW, LOSS_HOW, TIME_CLASS_LABEL,
} from '../chesscom.js';
import { lineChart, columnChart, hbarList, segmentedBar, legend, tableView } from '../charts.js';
import { PHASE_LABEL } from '../evaluation.js';
import { $, h, toast, fmtDate, fmtShortDate, fmtMonth, fmtInt, fmtPct } from '../ui.js';
import * as store from '../storage.js';

const CLASS_ORDER = ['rapid', 'blitz', 'bullet', 'daily'];
// Warna mengikuti entitas (jenis waktu), bukan urutan tampil.
const CLASS_COLOR = { rapid: 'var(--s-1)', blitz: 'var(--s-2)', bullet: 'var(--s-3)', daily: 'var(--s-4)' };
const OUTCOME_COLOR = { win: 'var(--win)', draw: 'var(--draw)', loss: 'var(--loss)' };
const BUCKETS = [
  [0, 4, '00–04'],
  [4, 8, '04–08'],
  [8, 12, '08–12'],
  [12, 16, '12–16'],
  [16, 20, '16–20'],
  [20, 24, '20–24'],
];

// Bentuk ringkas untuk cache localStorage.
const pack = (g) => [g.t, g.tc, g.color, g.rating, g.oppRating, g.outcome[0], g.how, g.opening, g.family, g.acc, g.opp];
const unpack = (p) => ({
  t: p[0], tc: p[1], color: p[2], rating: p[3], oppRating: p[4],
  outcome: { w: 'win', d: 'draw', l: 'loss' }[p[5]], how: p[6], opening: p[7], family: p[8], acc: p[9], opp: p[10],
});

function wdl(list) {
  const r = { games: list.length, win: 0, draw: 0, loss: 0 };
  for (const g of list) r[g.outcome]++;
  r.winRate = r.games ? r.win / r.games : 0;
  return r;
}

function countBy(list, key) {
  const map = new Map();
  for (const g of list) map.set(g[key], (map.get(g[key]) || 0) + 1);
  return map;
}

export class StatsMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.games = [];
    this.username = null;
    this.months = 0;
    this.loading = false;
    this.charts = [];
    this.els = {
      form: $('#st-form'),
      username: $('#st-username'),
      period: $('#st-period'),
      cls: $('#st-class'),
      progress: $('#st-progress'),
      progressText: $('#st-progress-text'),
      empty: $('#st-empty'),
      content: $('#st-content'),
    };
    this.bind();
  }

  bind() {
    const { els } = this;
    els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.load();
    });
    els.cls.addEventListener('change', () => {
      if (this.games.length) this.render();
    });
    els.period.addEventListener('change', () => {
      if (this.username && normalizeUsername(els.username.value) === this.username) this.load();
    });
  }

  activate() {
    this.active = true;
    const saved = store.load('username', '');
    if (!this.els.username.value && saved) this.els.username.value = saved;
    if (!this.games.length && !this.loading && isValidUsername(saved) && store.load('statsLoaded', false)) this.load();
  }

  deactivate() {
    this.active = false;
  }

  nav() {}

  setProgress(done, total, text) {
    const pct = total ? Math.round((done / total) * 100) : 0;
    this.els.progress.querySelector('.progress-fill').style.width = `${pct}%`;
    this.els.progressText.textContent = text;
  }

  async load() {
    if (this.loading) return;
    const { els } = this;
    const username = normalizeUsername(els.username.value);
    if (!isValidUsername(username)) {
      toast('Username chess.com terdiri dari 3–25 huruf, angka, garis bawah, atau tanda minus.', { kind: 'error' });
      return;
    }
    store.save('username', username);
    const months = Number(els.period.value) || 3;
    this.loading = true;
    els.progress.hidden = false;
    els.content.style.opacity = '0.45';
    this.setProgress(0, 1, 'Mengambil daftar bulan…');
    try {
      const archives = (await fetchArchives(username)).slice(-months);
      if (!archives.length) {
        this.games = [];
        els.content.hidden = true;
        els.empty.hidden = false;
        els.empty.replaceChildren(h('p', null, 'Belum ada game yang selesai untuk akun ini.'));
        return;
      }
      const now = new Date();
      const games = [];
      for (let i = 0; i < archives.length; i++) {
        const a = archives[i];
        this.setProgress(i, archives.length, `Mengambil ${fmtMonth(a.year, a.month)} (${i + 1} dari ${archives.length})…`);
        const key = `archive:${username}:${a.year}-${String(a.month).padStart(2, '0')}`;
        const isCurrent = a.year === now.getFullYear() && a.month === now.getMonth() + 1;
        const cached = isCurrent ? null : store.load(key);
        let list;
        if (cached) {
          list = cached.map(unpack);
        } else {
          const raw = await fetchMonth(a.url);
          list = raw
            .filter((g) => (g.rules || 'chess') === 'chess')
            .map((g) => summarize(g, username))
            .filter(Boolean);
          if (!isCurrent) {
            const packed = list.map(pack);
            if (!store.save(key, packed)) {
              store.pruneArchiveCache(12);
              store.save(key, packed);
            }
          }
        }
        games.push(...list);
      }
      this.setProgress(1, 1, 'Menghitung statistik…');
      this.games = games.sort((x, y) => x.t - y.t);
      this.username = username;
      this.months = months;
      store.save('statsLoaded', true);
      this.render();
    } catch (err) {
      toast(err.message, { kind: 'error' });
      if (!this.games.length) {
        els.empty.hidden = false;
        els.empty.replaceChildren(h('p', null, err.message));
      }
    } finally {
      this.loading = false;
      els.progress.hidden = true;
      els.content.style.opacity = '';
    }
  }

  // ---------- perhitungan ----------
  compute(games) {
    const all = wdl(games);
    const byColor = { w: wdl(games.filter((g) => g.color === 'w')), b: wdl(games.filter((g) => g.color === 'b')) };
    const classes = CLASS_ORDER.filter((c) => games.some((g) => g.tc === c));
    const ratingSeries = classes.map((c) => ({
      cls: c,
      points: games.filter((g) => g.tc === c && Number.isFinite(g.rating)).map((g) => ({ x: g.t, y: g.rating, g })),
    }));
    const openings = {};
    for (const color of ['w', 'b']) {
      const map = new Map();
      for (const g of games.filter((x) => x.color === color)) {
        const key = g.family || g.opening;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(g);
      }
      openings[color] = [...map.entries()]
        .map(([name, list]) => ({ name, ...wdl(list) }))
        .sort((a, b) => b.games - a.games || b.winRate - a.winRate);
    }
    const wins = games.filter((g) => g.outcome === 'win');
    const losses = games.filter((g) => g.outcome === 'loss');
    const howWin = [...countBy(wins, 'how')].map(([k, v]) => ({ key: k, label: WIN_HOW[k] || 'Lainnya', value: v })).sort((a, b) => b.value - a.value);
    const howLoss = [...countBy(losses, 'how')].map(([k, v]) => ({ key: k, label: LOSS_HOW[k] || 'Lainnya', value: v })).sort((a, b) => b.value - a.value);
    const buckets = BUCKETS.map(([from, to, label]) => {
      const list = games.filter((g) => {
        const hr = new Date(g.t).getHours();
        return hr >= from && hr < to;
      });
      return { label, ...wdl(list) };
    });
    const accGames = games.filter((g) => Number.isFinite(g.acc));
    const bestWin = wins.filter((g) => Number.isFinite(g.oppRating)).sort((a, b) => b.oppRating - a.oppRating)[0] || null;
    const rated = games.filter((g) => Number.isFinite(g.oppRating));
    const avgOpp = rated.length ? rated.reduce((a, g) => a + g.oppRating, 0) / rated.length : null;
    let streak = 0;
    let best = 0;
    for (const g of games) {
      streak = g.outcome === 'win' ? streak + 1 : 0;
      best = Math.max(best, streak);
    }
    const current = {};
    for (const s of ratingSeries) if (s.points.length) current[s.cls] = s.points[s.points.length - 1].y;
    return { all, byColor, classes, ratingSeries, openings, howWin, howLoss, buckets, accGames, bestWin, avgOpp, bestStreak: best, current, wins, losses };
  }

  insights(st) {
    const out = [];
    for (const color of ['w', 'b']) {
      const label = color === 'w' ? 'putih' : 'hitam';
      const pool = st.openings[color].filter((o) => o.games >= 5);
      if (pool.length >= 2) {
        const top = [...pool].sort((a, b) => b.winRate - a.winRate)[0];
        const low = [...pool].sort((a, b) => a.winRate - b.winRate)[0];
        out.push(`Sebagai ${label}, opening paling sukses: ${top.name} (menang ${fmtPct(top.winRate)} dari ${fmtInt(top.games)} game).`);
        if (low.name !== top.name && low.winRate < 0.45) {
          out.push(`Sebagai ${label}, ${low.name} paling sering merepotkan: hanya menang ${fmtPct(low.winRate)} dari ${fmtInt(low.games)} game.`);
        }
      }
    }
    const topLoss = st.howLoss[0];
    if (topLoss && st.losses.length >= 5) {
      const share = topLoss.value / st.losses.length;
      out.push(`Penyebab kekalahan terbanyak: ${topLoss.label.toLowerCase()} (${fmtPct(share)} dari semua kekalahan).`);
    }
    const goodBuckets = st.buckets.filter((b) => b.games >= 10);
    if (goodBuckets.length >= 2) {
      const bestB = [...goodBuckets].sort((a, b) => b.winRate - a.winRate)[0];
      const worstB = [...goodBuckets].sort((a, b) => a.winRate - b.winRate)[0];
      if (bestB.winRate - worstB.winRate >= 0.08) {
        out.push(`Kamu paling sering menang pukul ${bestB.label} (${fmtPct(bestB.winRate)}), dan paling jarang pukul ${worstB.label} (${fmtPct(worstB.winRate)}).`);
      }
    }
    const { w, b } = st.byColor;
    if (w.games >= 10 && b.games >= 10 && Math.abs(w.winRate - b.winRate) >= 0.05) {
      const stronger = w.winRate > b.winRate ? 'putih' : 'hitam';
      out.push(`Kamu lebih kuat sebagai ${stronger}: menang ${fmtPct(Math.max(w.winRate, b.winRate))} berbanding ${fmtPct(Math.min(w.winRate, b.winRate))}.`);
    }
    if (st.bestStreak >= 4) out.push(`Rekor menang beruntun terpanjangmu di periode ini: ${st.bestStreak} game.`);
    return out.slice(0, 5);
  }

  // ---------- tampilan ----------
  render() {
    const { els } = this;
    this.charts.forEach((c) => c.destroy?.());
    this.charts = [];
    const cls = els.cls.value;
    const games = this.games.filter((g) => cls === 'all' || g.tc === cls);
    els.empty.hidden = true;
    els.content.hidden = false;
    if (!games.length) {
      els.content.replaceChildren(h('p', { class: 'empty' }, `Tidak ada game ${cls === 'all' ? '' : TIME_CLASS_LABEL[cls] + ' '}dalam ${this.months} bulan terakhir.`));
      return;
    }
    const st = this.compute(games);
    const insights = this.insights(st);
    const first = games[0].t;
    const last = games[games.length - 1].t;
    els.content.replaceChildren(
      h('p', { class: 'hint' }, `${fmtInt(games.length)} game ${this.username} yang selesai antara ${fmtDate(first)} dan ${fmtDate(last)}.`),
      this.renderTiles(st),
      insights.length ? h('ul', { class: 'insights', 'aria-label': 'Temuan utama' }, insights.map((t) => h('li', null, t))) : null,
      h(
        'div',
        { class: 'st-grid' },
        this.blockRating(st),
        this.blockResults(st),
        this.blockHours(st),
        this.blockOpenings(st, 'w'),
        this.blockOpenings(st, 'b'),
        this.blockHow('Cara kamu menang', st.howWin, st.wins.length, 'var(--win)', 'Belum ada kemenangan pada filter ini.'),
        this.blockHow('Cara kamu kalah', st.howLoss, st.losses.length, 'var(--loss)', 'Belum ada kekalahan pada filter ini.'),
        this.blockAccuracy(st),
        this.blockPhases(cls),
      ),
    );
  }

  renderTiles(st) {
    const classes = Object.keys(st.current);
    const mainCls = classes.sort((a, b) => st.ratingSeries.find((s) => s.cls === b).points.length - st.ratingSeries.find((s) => s.cls === a).points.length)[0];
    const others = classes.filter((c) => c !== mainCls).map((c) => `${TIME_CLASS_LABEL[c]} ${fmtInt(st.current[c])}`);
    const tile = (label, value, sub, hero = false) =>
      h('div', { class: `tile${hero ? ' tile--hero' : ''}` }, h('span', { class: 'tile-label' }, label), h('span', { class: 'tile-value' }, value), sub ? h('span', { class: 'tile-sub' }, sub) : null);
    return h(
      'div',
      { class: 'tiles' },
      tile('Persentase menang', fmtPct(st.all.winRate), `dari ${fmtInt(st.all.games)} game`, true),
      tile('Hasil', `${fmtInt(st.all.win)} menang`, `${fmtInt(st.all.draw)} remis, ${fmtInt(st.all.loss)} kalah`),
      mainCls ? tile(`Rating ${TIME_CLASS_LABEL[mainCls]} terakhir`, fmtInt(st.current[mainCls]), others.join(', ') || null) : null,
      st.bestWin ? tile('Kemenangan terbaik', `vs ${fmtInt(st.bestWin.oppRating)}`, `${st.bestWin.opp}, ${fmtDate(st.bestWin.t)}`) : null,
      st.avgOpp ? tile('Rata-rata rating lawan', fmtInt(st.avgOpp), 'saat game selesai') : null,
    );
  }

  block(title, sub, ...content) {
    return h('figure', { class: 'chart-block' }, h('h2', { class: 'chart-title' }, title), sub ? h('p', { class: 'chart-sub' }, sub) : null, ...content);
  }

  outcomeParts(r) {
    return [
      { label: 'Menang', value: r.win, color: OUTCOME_COLOR.win, ink: '#fff' },
      { label: 'Remis', value: r.draw, color: OUTCOME_COLOR.draw, ink: 'var(--ink)' },
      { label: 'Kalah', value: r.loss, color: OUTCOME_COLOR.loss, ink: '#fff' },
    ];
  }

  blockResults(st) {
    const row = (label, r) =>
      h(
        'div',
        { class: 'seg-row' },
        h('div', { class: 'seg-row-head' }, h('b', null, label), h('span', null, `${fmtInt(r.games)} game, menang ${fmtPct(r.winRate)}`)),
        segmentedBar(this.outcomeParts(r), { tall: false, ariaLabel: `${label}: ${r.win} menang, ${r.draw} remis, ${r.loss} kalah` }),
      );
    return this.block(
      'Hasil game',
      null,
      segmentedBar(this.outcomeParts(st.all), { tall: true, ariaLabel: `Semua game: ${st.all.win} menang, ${st.all.draw} remis, ${st.all.loss} kalah` }),
      legend(this.outcomeParts(st.all).map((p) => ({ label: p.label, color: p.color }))),
      h('div', { class: 'seg-rows' }, row('Sebagai putih', st.byColor.w), row('Sebagai hitam', st.byColor.b)),
      tableView(
        [{ label: 'Kelompok' }, { label: 'Game', num: true }, { label: 'Menang', num: true }, { label: 'Remis', num: true }, { label: 'Kalah', num: true }],
        [['Semua', st.all], ['Sebagai putih', st.byColor.w], ['Sebagai hitam', st.byColor.b]].map(([n, r]) => [n, fmtInt(r.games), fmtInt(r.win), fmtInt(r.draw), fmtInt(r.loss)]),
      ),
    );
  }

  blockRating(st) {
    const series = st.ratingSeries.filter((s) => s.points.length).map((s) => ({ name: TIME_CLASS_LABEL[s.cls], color: CLASS_COLOR[s.cls], points: s.points }));
    const fig = h('figure', { class: 'chart-block chart-block--wide' }, h('h2', { class: 'chart-title' }, 'Tren rating'));
    if (!series.length) {
      fig.append(h('p', { class: 'empty-inline' }, 'Tidak ada data rating.'));
      return fig;
    }
    if (series.length > 1) fig.append(legend(series.map((s) => ({ label: s.name, color: s.color })), 'line'));
    const values = series.flatMap((s) => s.points.map((p) => p.y));
    const lo = Math.floor((Math.min(...values) - 25) / 50) * 50;
    const hi = Math.ceil((Math.max(...values) + 25) / 50) * 50;
    const step = Math.max(50, Math.ceil((hi - lo) / 4 / 50) * 50);
    const ticks = [];
    for (let v = lo; v <= hi; v += step) ticks.push(v);
    const holder = h('div', { class: 'chart' });
    fig.append(holder);
    requestAnimationFrame(() => {
      this.charts.push(
        lineChart(holder, {
          ariaLabel: `Tren rating ${series.map((s) => s.name).join(', ')}`,
          height: 230,
          series,
          x: { format: (v) => fmtShortDate(v) },
          y: { min: lo, max: ticks[ticks.length - 1], ticks, format: (v) => fmtInt(v), formatValue: (v) => fmtInt(v) },
          tooltip: (x, rows) => ({ title: fmtDate(x), rows }),
        }),
      );
    });
    // Tabel: rating terakhir tiap bulan.
    const byMonth = new Map();
    for (const s of st.ratingSeries) {
      for (const p of s.points) {
        const d = new Date(p.x);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (!byMonth.has(key)) byMonth.set(key, {});
        byMonth.get(key)[s.cls] = p.y;
      }
    }
    const classes = st.ratingSeries.filter((s) => s.points.length).map((s) => s.cls);
    fig.append(
      tableView(
        [{ label: 'Bulan' }, ...classes.map((c) => ({ label: TIME_CLASS_LABEL[c], num: true }))],
        [...byMonth.entries()].map(([k, v]) => {
          const [y, m] = k.split('-').map(Number);
          return [fmtMonth(y, m), ...classes.map((c) => (v[c] != null ? fmtInt(v[c]) : '–'))];
        }),
        'Lihat rating akhir tiap bulan',
      ),
    );
    return fig;
  }

  blockOpenings(st, color) {
    const label = color === 'w' ? 'putih' : 'hitam';
    const list = st.openings[color].slice(0, 6);
    if (!list.length) return this.block(`Opening sebagai ${label}`, null, h('p', { class: 'empty-inline' }, 'Belum ada game.'));
    const table = h(
      'table',
      { class: 'data-table' },
      h('thead', null, h('tr', null, h('th', null, 'Opening'), h('th', { class: 'num' }, 'Game'), h('th', { class: 'num' }, 'Menang'), h('th', { class: 'bar-cell' }, h('span', { class: 'sr-only' }, 'Komposisi')))),
      h(
        'tbody',
        null,
        list.map((o) =>
          h(
            'tr',
            null,
            h('td', { class: 'name' }, o.name),
            h('td', { class: 'num' }, fmtInt(o.games)),
            h('td', { class: 'num' }, fmtPct(o.winRate)),
            h('td', { class: 'bar-cell' }, segmentedBar(this.outcomeParts(o), { tall: false, ariaLabel: `${o.name}: ${o.win} menang, ${o.draw} remis, ${o.loss} kalah` })),
          ),
        ),
      ),
    );
    return this.block(`Opening sebagai ${label}`, 'Enam keluarga opening yang paling sering kamu mainkan.', h('div', { class: 'table-scroll' }, table));
  }

  blockHow(title, items, total, color, emptyText) {
    if (!items.length) return this.block(title, null, h('p', { class: 'empty-inline' }, emptyText));
    const rows = items.map((i) => ({ label: i.label, value: i.value, display: `${fmtInt(i.value)} (${fmtPct(i.value / total)})` }));
    return this.block(title, `${fmtInt(total)} game`, hbarList(rows, { color }));
  }

  blockHours(st) {
    const holder = h('div', { class: 'chart' });
    const bars = st.buckets.map((b) => ({
      label: b.label,
      sub: `${fmtInt(b.games)} game`,
      value: b.games ? b.winRate * 100 : 0,
      display: b.games ? fmtPct(b.winRate) : '',
      aria: `Pukul ${b.label}: ${b.games} game, menang ${fmtPct(b.winRate)}`,
      tooltip: b.games
        ? { title: `Pukul ${b.label}`, rows: [{ color: 'var(--s-1)', value: fmtPct(b.winRate), label: 'menang' }, { value: `${fmtInt(b.games)}`, label: 'game' }] }
        : null,
    }));
    requestAnimationFrame(() => {
      this.charts.push(columnChart(holder, { bars, max: 100, color: 'var(--s-1)', ariaLabel: 'Persentase menang menurut jam bermain' }));
    });
    return this.block(
      'Performa menurut jam',
      'Persentase menang berdasarkan jam selesainya game (waktu perangkatmu).',
      holder,
      tableView(
        [{ label: 'Jam' }, { label: 'Game', num: true }, { label: 'Menang', num: true }, { label: 'Persentase', num: true }],
        st.buckets.map((b) => [b.label, fmtInt(b.games), fmtInt(b.win), b.games ? fmtPct(b.winRate) : '–']),
      ),
    );
  }

  blockAccuracy(st) {
    const list = st.accGames;
    if (list.length < 3) {
      return this.block('Akurasi dari chess.com', null, h('p', { class: 'empty-inline' }, 'chess.com hanya menyertakan akurasi untuk game yang pernah di-review di sana. Belum cukup data pada filter ini.'));
    }
    const avg = list.reduce((a, g) => a + g.acc, 0) / list.length;
    const holder = h('div', { class: 'chart' });
    const points = list.map((g) => ({ x: g.t, y: g.acc, g }));
    requestAnimationFrame(() => {
      this.charts.push(
        lineChart(holder, {
          ariaLabel: 'Akurasi per game dari chess.com',
          height: 180,
          series: [{ name: 'Akurasi', color: 'var(--s-1)', points }],
          x: { format: (v) => fmtShortDate(v) },
          y: { min: 0, max: 100, ticks: [0, 50, 100], format: (v) => `${v}%`, formatValue: (v) => `${v.toFixed(1).replace('.', ',')}%` },
          tooltip: (x, rows) => ({ title: fmtDate(x), rows: rows.map((r) => ({ ...r, label: `vs ${r.point.g.opp}` })) }),
        }),
      );
    });
    return this.block(
      'Akurasi dari chess.com',
      `Rata-rata ${avg.toFixed(1).replace('.', ',')}% dari ${fmtInt(list.length)} game yang punya data akurasi.`,
      holder,
      tableView(
        [{ label: 'Tanggal' }, { label: 'Lawan' }, { label: 'Akurasi', num: true }],
        [...list].reverse().slice(0, 30).map((g) => [fmtDate(g.t), g.opp, `${g.acc.toFixed(1).replace('.', ',')}%`]),
        'Lihat 30 game terakhir',
      ),
    );
  }

  blockPhases(cls) {
    const reviews = store.load('reviews', []).filter((r) => r.username === this.username && (cls === 'all' || r.timeClass === cls));
    const title = 'Kesalahan per fase';
    if (!reviews.length) {
      return this.block(title, null, h('p', { class: 'empty-inline' }, 'Belum ada review. Analisis beberapa game di tab Review, hasilnya akan terkumpul di sini.'));
    }
    const phases = ['opening', 'middlegame', 'endgame'];
    const sum = Object.fromEntries(phases.map((p) => [p, { moves: 0, inaccuracy: 0, mistake: 0, blunder: 0 }]));
    for (const r of reviews) {
      for (const p of phases) {
        const src = r.phases?.[p];
        if (!src) continue;
        for (const k of Object.keys(sum[p])) sum[p][k] += src[k] || 0;
      }
    }
    const perGame = (n) => (n / reviews.length).toFixed(1).replace('.', ',');
    const table = h(
      'table',
      { class: 'data-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, 'Fase'),
          h('th', { class: 'num' }, h('span', { class: 'badge badge--inaccuracy', title: 'Kurang tepat' }, '?!')),
          h('th', { class: 'num' }, h('span', { class: 'badge badge--mistake', title: 'Kesalahan' }, '?')),
          h('th', { class: 'num' }, h('span', { class: 'badge badge--blunder', title: 'Blunder' }, '??')),
          h('th', { class: 'bar-cell' }, h('span', { class: 'sr-only' }, 'Komposisi')),
        ),
      ),
      h(
        'tbody',
        null,
        phases.map((p) =>
          h(
            'tr',
            null,
            h('td', { class: 'name' }, PHASE_LABEL[p]),
            h('td', { class: 'num' }, perGame(sum[p].inaccuracy)),
            h('td', { class: 'num' }, perGame(sum[p].mistake)),
            h('td', { class: 'num' }, perGame(sum[p].blunder)),
            h(
              'td',
              { class: 'bar-cell' },
              segmentedBar(
                [
                  { label: 'Kurang tepat', value: sum[p].inaccuracy, color: 'var(--warning)' },
                  { label: 'Kesalahan', value: sum[p].mistake, color: 'var(--serious)' },
                  { label: 'Blunder', value: sum[p].blunder, color: 'var(--critical)' },
                ],
                { tall: false, ariaLabel: `${PHASE_LABEL[p]}: ${sum[p].inaccuracy} kurang tepat, ${sum[p].mistake} kesalahan, ${sum[p].blunder} blunder` },
              ),
            ),
          ),
        ),
      ),
    );
    const worst = [...phases].sort((a, b) => sum[b].blunder + sum[b].mistake - (sum[a].blunder + sum[a].mistake))[0];
    return this.block(
      title,
      `Rata-rata per game dari ${fmtInt(reviews.length)} game yang sudah kamu review. Paling rawan: ${PHASE_LABEL[worst].toLowerCase()}.`,
      h('div', { class: 'table-scroll' }, table),
    );
  }
}

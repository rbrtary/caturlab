// Klien API publik chess.com (Published-Data API).
// - Hanya membaca arsip bulanan, yang isinya game yang SUDAH SELESAI.
//   Endpoint game yang sedang berjalan sengaja tidak dipakai.
// - Permintaan dikirim satu per satu (serial) sesuai anjuran chess.com supaya tidak kena 429.
// - Kalau fetch gagal karena CORS, dicoba lagi lewat JSONP (didukung resmi oleh chess.com).
// - Di aplikasi Android (Capacitor), permintaan dikirim lewat HTTP native.

const API = 'https://api.chess.com/pub/';
const NETWORK_MSG = 'Tidak bisa terhubung ke chess.com. Periksa koneksi internet lalu coba lagi.';

export class ChessComError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

let queue = Promise.resolve();
function serial(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function assertApiUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(API)) throw new ChessComError('Alamat API tidak dikenal.', 'bad-url');
}

function checkPayload(data) {
  if (data && typeof data === 'object' && data.code === 0 && data.message) {
    throw new ChessComError('chess.com sedang bermasalah untuk data ini. Coba bulan lain atau ulangi nanti.', 'api');
  }
  return data;
}

let jsonpSeq = 0;
function jsonp(url, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const name = `caturlabcb${Date.now().toString(36)}${(jsonpSeq++).toString(36)}`;
    const script = document.createElement('script');
    const timer = setTimeout(() => done(new ChessComError(NETWORK_MSG, 'timeout')), timeout);
    function done(err, data) {
      clearTimeout(timer);
      delete window[name];
      script.remove();
      if (err) reject(err);
      else resolve(data);
    }
    window[name] = (data) => done(null, data);
    script.onerror = () => done(new ChessComError('Data tidak ditemukan. Periksa username, lalu coba lagi.', 'jsonp'));
    script.src = `${url}${url.includes('?') ? '&' : '?'}callback=${name}`;
    document.head.append(script);
  });
}

async function getJSON(url) {
  assertApiUrl(url);
  return serial(async () => {
    const cap = window.Capacitor;
    if (cap?.isNativePlatform?.() && cap.Plugins?.CapacitorHttp) {
      let res;
      try {
        res = await cap.Plugins.CapacitorHttp.get({ url, headers: { Accept: 'application/json' } });
      } catch {
        throw new ChessComError(NETWORK_MSG, 'network');
      }
      handleStatus(res.status);
      return checkPayload(typeof res.data === 'string' ? JSON.parse(res.data) : res.data);
    }
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch {
      // Biasanya CORS atau jaringan putus. Coba JSONP sekali.
      return checkPayload(await jsonp(url));
    }
    handleStatus(res.status);
    return checkPayload(await res.json());
  });
}

function handleStatus(status) {
  if (status === 404) throw new ChessComError('Username tidak ditemukan di chess.com.', 404);
  if (status === 410) throw new ChessComError('Data ini sudah tidak tersedia di chess.com.', 410);
  if (status === 429) throw new ChessComError('chess.com sedang membatasi permintaan. Tunggu sebentar lalu coba lagi.', 429);
  if (status >= 400) throw new ChessComError(`chess.com membalas dengan kode ${status}. Coba lagi nanti.`, status);
}

export function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

export function isValidUsername(value) {
  return /^[a-z0-9_-]{3,25}$/.test(value);
}

/** Daftar arsip bulanan, urut dari yang terlama. */
export async function fetchArchives(username) {
  const data = await getJSON(`${API}player/${encodeURIComponent(username)}/games/archives`);
  return (data.archives || [])
    .map((url) => {
      const m = /\/games\/(\d{4})\/(\d{2})$/.exec(url);
      return m ? { url, year: Number(m[1]), month: Number(m[2]) } : null;
    })
    .filter(Boolean);
}

/** Semua game yang sudah selesai pada satu bulan. */
export async function fetchMonth(archiveUrl) {
  const data = await getJSON(archiveUrl);
  return Array.isArray(data.games) ? data.games : [];
}

// ---------- Membaca isi game ----------

const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

export const WIN_HOW = {
  checkmated: 'Skakmat',
  resigned: 'Lawan menyerah',
  timeout: 'Waktu lawan habis',
  abandoned: 'Lawan meninggalkan game',
};
export const LOSS_HOW = {
  checkmated: 'Kena skakmat',
  resigned: 'Menyerah',
  timeout: 'Waktu habis',
  abandoned: 'Meninggalkan game',
};
export const DRAW_HOW = {
  agreed: 'Sepakat remis',
  repetition: 'Pengulangan langkah',
  stalemate: 'Stalemate',
  insufficient: 'Materi tidak cukup',
  '50move': 'Aturan 50 langkah',
  timevsinsufficient: 'Waktu habis, materi tidak cukup',
};

export const TIME_CLASS_LABEL = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily' };

export function pgnHeader(pgn, key) {
  const m = new RegExp(`\\[${key} "([^"]*)"\\]`).exec(pgn || '');
  return m ? m[1] : null;
}

/** Nama opening dari URL chess.com, mis. ".../openings/Italian-Game-Two-Knights-Defense-4.d3" */
export function openingName(url) {
  if (!url || !url.includes('/openings/')) return null;
  let slug = url.split('/openings/')[1] || '';
  try {
    slug = decodeURIComponent(slug);
  } catch {
    /* biarkan */
  }
  const words = [];
  for (const w of slug.split('-')) {
    if (/\d/.test(w) || w.includes('...')) break;
    words.push(w);
  }
  return words.join(' ') || null;
}

const FAMILY_END = new Set(['Defense', 'Defence', 'Game', 'Opening', 'Gambit', 'Attack', 'System', 'Countergambit']);
/** Keluarga opening (lebih umum), mis. "Sicilian Defense Alapin Variation" -> "Sicilian Defense". */
export function openingFamily(name) {
  if (!name) return 'Tidak diketahui';
  const words = name.split(' ');
  for (let i = 0; i < Math.min(words.length, 4); i++) {
    if (FAMILY_END.has(words[i])) return words.slice(0, i + 1).join(' ');
  }
  return words.slice(0, 2).join(' ');
}

export function timeClassOf(game) {
  if (game.time_class) return game.time_class;
  const tc = String(game.time_control || '');
  if (tc.includes('/')) return 'daily';
  const [base, inc] = tc.split('+').map(Number);
  const est = (base || 0) + 40 * (inc || 0);
  if (est < 180) return 'bullet';
  if (est < 600) return 'blitz';
  return 'rapid';
}

export function formatTimeControl(tc) {
  if (!tc) return '';
  if (tc.includes('/')) {
    const days = Math.round(Number(tc.split('/')[1]) / 86400);
    return `${days} hari/langkah`;
  }
  const [base, inc] = tc.split('+').map(Number);
  if (!Number.isFinite(base)) return tc;
  const minutes = Number((base / 60).toFixed(1)).toString().replace('.', ',');
  if (inc) return base >= 60 ? `${minutes}+${inc}` : `${base} dtk+${inc}`;
  return base >= 60 ? `${minutes} menit` : `${base} detik`;
}

/** Ringkasan kecil satu game dari sudut pandang `username`. */
export function summarize(game, username) {
  const u = normalizeUsername(username);
  const isWhite = normalizeUsername(game.white?.username) === u;
  const me = isWhite ? game.white : game.black;
  const opp = isWhite ? game.black : game.white;
  if (!me || !opp) return null;
  const outcome = me.result === 'win' ? 'win' : DRAW_CODES.has(me.result) ? 'draw' : 'loss';
  const how = outcome === 'win' ? opp.result : me.result;
  const ecoUrl = game.eco || pgnHeader(game.pgn, 'ECOUrl');
  const opening = openingName(ecoUrl) || pgnHeader(game.pgn, 'ECO') || 'Tidak diketahui';
  return {
    id: game.uuid || game.url,
    url: game.url,
    t: (game.end_time || 0) * 1000,
    tc: timeClassOf(game),
    tcRaw: game.time_control,
    rules: game.rules || 'chess',
    rated: game.rated !== false,
    color: isWhite ? 'w' : 'b',
    rating: me.rating,
    oppRating: opp.rating,
    opp: opp.username,
    outcome,
    how,
    opening,
    family: openingFamily(opening),
    acc: game.accuracies ? game.accuracies[isWhite ? 'white' : 'black'] ?? null : null,
  };
}

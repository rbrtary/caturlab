// Pembungkus Stockfish (WebAssembly) yang berjalan di Web Worker.
// Engine berbicara lewat protokol UCI: kita kirim teks perintah, engine membalas baris teks.
//
// Pola pemakaian:
//   const result = await engine.analyze(fen, { multipv: 3, depth: 16, onInfo });
// Kalau analyze() dipanggil lagi sebelum selesai, pekerjaan lama dibatalkan
// (promise-nya ditolak dengan EngineCancelled) dan pekerjaan baru langsung jalan.

const ENGINE_URL = new URL('../engine/stockfish-19-lite-single.js', import.meta.url).href;

export class EngineCancelled extends Error {
  constructor() {
    super('Analisis dibatalkan');
    this.cancelled = true;
  }
}

/** Parse satu baris "info ..." dari UCI. Mengembalikan null jika bukan baris skor. */
export function parseInfo(line) {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) return null;
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null;
  const t = line.trim().split(/\s+/);
  const info = { multipv: 1, depth: 0 };
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth': info.depth = Number(t[++i]); break;
      case 'seldepth': info.seldepth = Number(t[++i]); break;
      case 'multipv': info.multipv = Number(t[++i]); break;
      case 'score': info.score = { type: t[++i], value: Number(t[++i]) }; break;
      case 'nodes': info.nodes = Number(t[++i]); break;
      case 'nps': info.nps = Number(t[++i]); break;
      case 'time': info.time = Number(t[++i]); break;
      case 'pv': info.pv = t.slice(i + 1); i = t.length; break;
      default: break;
    }
  }
  return info.score && info.pv?.length ? info : null;
}

function createJob(fen, opts, resolve, reject) {
  const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const job = {
    fen,
    turn,
    opts,
    lines: new Map(),
    depth: 0,
    stopping: false,
    settled: false,
    resolve: (v) => { if (!job.settled) { job.settled = true; resolve(v); } },
    reject: (e) => { if (!job.settled) { job.settled = true; reject(e); } },
    snapshot() {
      return {
        fen,
        turn,
        depth: job.depth,
        lines: [...job.lines.values()].sort((a, b) => a.multipv - b.multipv),
      };
    },
  };
  return job;
}

export class Engine {
  constructor(url = ENGINE_URL) {
    this.url = url;
    this.worker = null;
    this.readyPromise = null;
    this.waiters = [];
    this.current = null;
    this.pending = null;
    this.options = {};
    this.pumping = false;
    this.stopTimer = null;
    this.name = 'Stockfish';
  }

  /** Muat worker dan tunggu sampai engine siap. Aman dipanggil berkali-kali. */
  init() {
    if (!this.readyPromise) {
      this.readyPromise = new Promise((resolve, reject) => {
        let worker;
        try {
          worker = new Worker(this.url);
        } catch (err) {
          reject(err);
          return;
        }
        this.worker = worker;
        this.waiters = [];
        this.options = {};
        worker.onmessage = (e) => this.onLine(String(e.data));
        worker.onerror = (e) => {
          e.preventDefault?.();
          reject(new Error('Stockfish gagal dimuat. Pastikan file engine ada di folder engine/.'));
        };
        this.send('uci');
        this.waitFor('uciok')
          .then(() => {
            this.send('setoption name Hash value 32');
            return this.sync();
          })
          .then(resolve, reject);
      });
      this.readyPromise.catch(() => {
        this.readyPromise = null;
      });
    }
    return this.readyPromise;
  }

  send(cmd) {
    this.worker?.postMessage(cmd);
  }

  waitFor(prefix) {
    return new Promise((resolve) => this.waiters.push({ prefix, resolve }));
  }

  sync() {
    this.send('isready');
    return this.waitFor('readyok');
  }

  onLine(line) {
    if (line.startsWith('id name ')) this.name = line.slice(8).replace(' WASM', '');
    for (let i = 0; i < this.waiters.length; i++) {
      if (line.startsWith(this.waiters[i].prefix)) {
        const [w] = this.waiters.splice(i, 1);
        w.resolve(line);
        i--;
      }
    }
    const job = this.current;
    if (!job) return;
    if (line.startsWith('info ')) {
      if (job.stopping) return;
      const info = parseInfo(line);
      if (!info) return;
      job.lines.set(info.multipv, info);
      job.depth = Math.max(job.depth, info.depth);
      job.opts.onInfo?.(job.snapshot());
    } else if (line.startsWith('bestmove')) {
      clearTimeout(this.stopTimer);
      this.current = null;
      const best = line.split(/\s+/)[1];
      if (job.stopping) job.reject(new EngineCancelled());
      else job.resolve({ ...job.snapshot(), bestmove: best && best !== '(none)' ? best : null });
      this.pump();
    }
  }

  /**
   * Analisis satu posisi.
   * @param {string} fen
   * @param {{multipv?: number, depth?: number, movetime?: number, skill?: number, onInfo?: Function}} opts
   */
  analyze(fen, opts = {}) {
    return new Promise((resolve, reject) => {
      const job = createJob(fen, opts, resolve, reject);
      if (this.pending) this.pending.reject(new EngineCancelled());
      this.pending = job;
      this.pump();
    });
  }

  /** Hentikan semua pekerjaan (yang sedang jalan maupun yang antre). */
  stop() {
    if (this.pending) {
      this.pending.reject(new EngineCancelled());
      this.pending = null;
    }
    if (this.current) this.requestStop();
  }

  get busy() {
    return Boolean(this.current || this.pending);
  }

  requestStop() {
    const job = this.current;
    if (!job || job.stopping) return;
    job.stopping = true;
    this.send('stop');
    // Pengaman: kalau engine tidak membalas "bestmove", mulai ulang worker.
    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => {
      if (this.current === job) this.restart();
    }, 2500);
  }

  restart() {
    const job = this.current;
    this.current = null;
    job?.reject(new EngineCancelled());
    try {
      this.worker?.terminate();
    } catch {
      /* abaikan */
    }
    this.worker = null;
    this.readyPromise = null;
    this.pump();
  }

  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.pending && !this.current) {
        await this.init();
        const job = this.pending;
        if (!job) break;
        this.pending = null;
        await this.applyOptions(job.opts);
        if (this.pending) {
          job.reject(new EngineCancelled());
          continue;
        }
        if (job.settled) continue;
        this.start(job);
      }
      if (this.pending && this.current) this.requestStop();
    } catch (err) {
      const job = this.pending;
      this.pending = null;
      job?.reject(err);
    } finally {
      this.pumping = false;
    }
  }

  async applyOptions(opts) {
    const want = {
      MultiPV: opts.multipv ?? 1,
      'Skill Level': opts.skill ?? 20,
    };
    let changed = false;
    for (const [name, value] of Object.entries(want)) {
      if (this.options[name] !== value) {
        this.send(`setoption name ${name} value ${value}`);
        this.options[name] = value;
        changed = true;
      }
    }
    if (changed) await this.sync();
  }

  start(job) {
    this.current = job;
    this.send(`position fen ${job.fen}`);
    const parts = ['go'];
    if (job.opts.depth) parts.push('depth', job.opts.depth);
    if (job.opts.movetime) parts.push('movetime', job.opts.movetime);
    if (parts.length === 1) parts.push('depth', 18);
    this.send(parts.join(' '));
  }
}

/** Ubah notasi UCI (mis. "e7e8q") ke objek langkah chess.js. */
export function uciToMove(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined };
}

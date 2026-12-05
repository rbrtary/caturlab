// Penyimpanan lokal sederhana (localStorage) dengan namespace "caturlab:".
// Semua akses dibungkus try/catch karena localStorage bisa penuh atau diblokir.

const NS = 'caturlab:';

export function load(key, fallback = null) {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(NS + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try {
    localStorage.removeItem(NS + key);
  } catch {
    /* abaikan */
  }
}

// Hapus cache arsip lama kalau penyimpanan penuh.
export function pruneArchiveCache(keep = 24) {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(NS + 'archive:')) keys.push(k);
    }
    keys.sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - keep))) localStorage.removeItem(k);
  } catch {
    /* abaikan */
  }
}

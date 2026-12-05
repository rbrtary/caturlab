// Menampilkan baris engine (langkah terbaik 1, 2, 3) dalam notasi SAN.

import { Chess } from '../vendor/chess.js';
import { h } from './ui.js';
import { normScore, formatEval } from './evaluation.js';
import { uciToMove } from './engine.js';

/** Ubah variasi UCI menjadi daftar token SAN lengkap dengan nomor langkah. */
export function pvToSan(fen, pv, maxPlies = 10) {
  const chess = new Chess(fen);
  const parts = fen.split(' ');
  let num = Number(parts[5]) || 1;
  let turn = parts[1] === 'b' ? 'b' : 'w';
  const tokens = [];
  for (const uci of pv.slice(0, maxPlies)) {
    let move;
    try {
      move = chess.move(uciToMove(uci));
    } catch {
      break;
    }
    if (turn === 'w') tokens.push({ prefix: `${num}.`, san: move.san });
    else tokens.push({ prefix: tokens.length === 0 ? `${num}…` : '', san: move.san });
    if (turn === 'b') num++;
    turn = turn === 'w' ? 'b' : 'w';
  }
  return tokens;
}

/** SAN untuk satu langkah UCI di posisi tertentu. */
export function uciToSan(fen, uci) {
  try {
    return new Chess(fen).move(uciToMove(uci)).san;
  } catch {
    return uci;
  }
}

/** Label nomor langkah sebelum SAN, mis. "12." atau "12…" */
export function moveLabel(fenBefore, san) {
  const parts = fenBefore.split(' ');
  const num = Number(parts[5]) || 1;
  return parts[1] === 'b' ? `${num}… ${san}` : `${num}. ${san}`;
}

/**
 * Render daftar baris engine.
 * @param {HTMLElement} container
 * @param {{fen: string, turn: 'w'|'b', lines: any[]}|null} snapshot
 * @param {{onPick?: (uci: string) => void, max?: number, emptyText?: string}} opts
 */
export function renderLines(container, snapshot, { onPick, max = 3, emptyText = 'Menunggu engine…' } = {}) {
  if (!snapshot || !snapshot.lines?.length) {
    container.replaceChildren(h('p', { class: 'line--empty' }, emptyText));
    return;
  }
  const rows = snapshot.lines.slice(0, max).map((line) => {
    const ev = normScore(line.score, snapshot.turn);
    const tokens = pvToSan(snapshot.fen, line.pv, 9);
    const pv = h('span', { class: 'line-pv' });
    tokens.forEach((t, i) => {
      if (i > 0) pv.append(' ');
      if (t.prefix) pv.append(`${t.prefix} `);
      pv.append(i === 0 ? h('b', null, t.san) : t.san);
    });
    const first = tokens[0];
    const label = first ? `Langkah ${line.multipv}: ${first.prefix} ${first.san}, evaluasi ${formatEval(ev)}` : '';
    return h(
      'button',
      {
        class: 'line',
        type: 'button',
        dataset: { rank: String(line.multipv) },
        disabled: !onPick,
        'aria-label': onPick ? `Mainkan ${label}` : label,
        onclick: onPick ? () => onPick(line.pv[0]) : null,
      },
      h('span', { class: 'line-rank', 'aria-hidden': 'true' }, String(line.multipv)),
      h('span', { class: 'line-score' }, formatEval(ev)),
      pv,
    );
  });
  container.replaceChildren(...rows);
}

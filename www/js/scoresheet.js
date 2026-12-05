// Daftar langkah bergaya lembar notasi turnamen: nomor | putih | hitam.

import { h } from './ui.js';
import { MOVE_CLASS } from './evaluation.js';

export class Scoresheet {
  /**
   * @param {HTMLElement} el
   * @param {{onSelect?: (ply: number) => void, emptyText?: string}} opts
   */
  constructor(el, { onSelect, emptyText = 'Belum ada langkah.' } = {}) {
    this.el = el;
    this.onSelect = onSelect;
    this.emptyText = emptyText;
    this.buttons = [];
    this.current = 0;
    el.setAttribute('role', 'list');
    el.setAttribute('aria-label', 'Daftar langkah');
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ply]');
      if (btn && this.onSelect) this.onSelect(Number(btn.dataset.ply));
    });
  }

  /**
   * @param {{moves: {san: string}[], startFen: string, current: number, marks?: (string|null)[]}} data
   * marks[ply] = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' untuk langkah ke-ply (mulai 1)
   */
  render({ moves, startFen, current = moves.length, marks = [] }) {
    this.buttons = [];
    if (!moves.length) {
      this.el.replaceChildren(h('p', { class: 'sheet-empty' }, this.emptyText));
      this.current = current;
      return;
    }
    const parts = startFen.split(' ');
    let num = Number(parts[5]) || 1;
    let turn = parts[1] === 'b' ? 'b' : 'w';
    const rows = [];
    moves.forEach((move, i) => {
      const ply = i + 1;
      const btn = this.moveButton(move.san, ply, marks[ply], turn);
      this.buttons[ply] = btn;
      if (turn === 'w') {
        rows.push({ num, white: btn, black: null });
      } else {
        if (!rows.length) rows.push({ num, white: null, black: null });
        rows[rows.length - 1].black = btn;
        num++;
      }
      turn = turn === 'w' ? 'b' : 'w';
    });
    this.el.replaceChildren(
      ...rows.map((r) =>
        h(
          'div',
          { class: 'sheet-row', role: 'listitem' },
          h('span', { class: 'sheet-num' }, `${r.num}.`),
          r.white || h('span', { class: 'sheet-move', 'aria-hidden': 'true' }, '…'),
          r.black || h('span', { class: 'sheet-move' }),
        ),
      ),
    );
    this.setCurrent(current);
  }

  moveButton(san, ply, mark, color) {
    const info = mark ? MOVE_CLASS[mark] : null;
    const badge = info && info.symbol ? h('span', { class: `badge badge--${mark}`, 'aria-hidden': 'true' }, info.symbol) : null;
    const colorName = color === 'w' ? 'putih' : 'hitam';
    const label = `${san}, langkah ${colorName}${info && mark !== 'good' ? `, ${info.label.toLowerCase()}` : ''}`;
    return h('button', { class: 'sheet-move', type: 'button', dataset: { ply: String(ply) }, 'aria-label': label }, san, badge);
  }

  setCurrent(ply) {
    const prev = this.buttons[this.current];
    if (prev) prev.removeAttribute('aria-current');
    this.current = ply;
    const btn = this.buttons[ply];
    if (btn) {
      btn.setAttribute('aria-current', 'true');
      this.scrollIntoView(btn);
    } else if (ply === 0) {
      this.el.scrollTop = 0;
    }
  }

  scrollIntoView(btn) {
    const box = this.el;
    const row = btn.parentElement;
    const top = row.offsetTop; // .sheet memakai position: relative
    const bottom = top + row.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }
}

// Bilah evaluasi di samping papan: bagian terang = Putih, gelap = Hitam.

import { evalBarPct, formatEvalShort, describeEval } from './evaluation.js';

export class EvalBar {
  constructor(el) {
    this.el = el;
    this.valueEl = el.querySelector('.evalbar-value');
    this.set(null);
  }

  /** @param {{cp: number, mate: number|null}|null} ev evaluasi dari sudut pandang Putih */
  set(ev) {
    const pct = evalBarPct(ev);
    this.el.style.setProperty('--white', `${pct}%`);
    this.el.dataset.lead = !ev || ev.cp >= 0 ? 'w' : 'b';
    this.valueEl.textContent = ev ? formatEvalShort(ev) : '';
    this.el.setAttribute('aria-label', describeEval(ev));
  }
}

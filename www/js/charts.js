// Grafik SVG buatan sendiri (tanpa library): garis, kolom, bar horizontal, bar tersegmentasi.
// Aturan tampilan: garis 2px, bar maks 24px dengan ujung membulat 4px, grid tipis,
// tooltip saat hover/fokus, dan setiap grafik punya padanan tabel.

import { h, s } from './ui.js';

function observeWidth(container, draw) {
  let last = 0;
  const run = () => {
    const w = Math.floor(container.clientWidth);
    if (w > 0 && Math.abs(w - last) > 1) {
      last = w;
      draw(w);
    }
  };
  const ro = 'ResizeObserver' in window ? new ResizeObserver(run) : null;
  ro?.observe(container);
  run();
  return () => ro?.disconnect();
}

function lowerBound(sorted, value) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function nearestIndex(sortedXs, value) {
  if (!sortedXs.length) return -1;
  const i = lowerBound(sortedXs, value);
  if (i <= 0) return 0;
  if (i >= sortedXs.length) return sortedXs.length - 1;
  return value - sortedXs[i - 1] <= sortedXs[i] - value ? i - 1 : i;
}

function evenTicks(min, max, count) {
  if (max === min) return [min];
  const n = Math.max(2, count);
  return Array.from({ length: n }, (_, i) => min + ((max - min) * i) / (n - 1));
}

function renderTooltip(el, { title, rows }) {
  el.replaceChildren(
    title ? h('div', { class: 'tooltip-title' }, title) : null,
    ...rows.map((r) =>
      h(
        'div',
        { class: 'tooltip-row' },
        h('span', { class: 'tooltip-key', style: { background: r.color || 'transparent' } }),
        h('span', { class: 'tooltip-value' }, r.value),
        h('span', { class: 'tooltip-label' }, r.label || ''),
      ),
    ),
  );
}

function placeTooltip(tip, container, x, y) {
  tip.hidden = false;
  const cw = container.clientWidth;
  const tw = tip.offsetWidth;
  let left = x + 14;
  if (left + tw > cw) left = Math.max(0, x - tw - 14);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(0, y)}px`;
}

/**
 * Grafik garis dengan crosshair.
 * cfg: {
 *   series: [{ name, color, points: [{x, y}] }],
 *   x: { min?, max?, format(v), tickCount? },
 *   y: { min, max, ticks: number[], format(v) },
 *   height?, area?, areaBase?, baseline?, markers?: [{x, y, color}],
 *   current?: number, tooltip?: (x, rows) => ({title, rows}), onSelect?: (x) => void, ariaLabel
 * }
 */
export function lineChart(container, cfg) {
  container.classList.add('chart');
  const tip = h('div', { class: 'tooltip', hidden: true });
  const draw = (width) => {
    const height = cfg.height ?? 200;
    const m = { top: 10, right: 14, bottom: 28, left: cfg.yAxisWidth ?? 46 };
    const iw = Math.max(20, width - m.left - m.right);
    const ih = height - m.top - m.bottom;
    const all = cfg.series.flatMap((se) => se.points);
    if (!all.length) {
      container.replaceChildren(h('p', { class: 'empty-inline' }, cfg.emptyText || 'Belum ada data.'));
      return;
    }
    const xMin = cfg.x.min ?? Math.min(...all.map((p) => p.x));
    const xMax = cfg.x.max ?? Math.max(...all.map((p) => p.x));
    const { min: yMin, max: yMax } = cfg.y;
    const X = (v) => m.left + (xMax === xMin ? iw / 2 : ((v - xMin) / (xMax - xMin)) * iw);
    const Y = (v) => m.top + ih - ((Math.max(yMin, Math.min(yMax, v)) - yMin) / (yMax - yMin)) * ih;

    const svg = s('svg', {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-label': cfg.ariaLabel || 'Grafik garis',
      tabindex: 0,
      style: { 'touch-action': 'pan-y' },
    });

    const grid = s('g', { class: 'grid' });
    for (const t of cfg.y.ticks) {
      grid.append(s('line', { x1: m.left, x2: m.left + iw, y1: Y(t), y2: Y(t) }));
    }
    svg.append(grid);
    for (const t of cfg.y.ticks) {
      svg.append(s('text', { x: m.left - 8, y: Y(t) + 4, 'text-anchor': 'end' }, cfg.y.format ? cfg.y.format(t) : String(t)));
    }
    const tickCount = cfg.x.tickCount ?? Math.max(2, Math.min(6, Math.floor(iw / 96)));
    const xticks = cfg.x.ticks ? cfg.x.ticks(xMin, xMax, tickCount) : evenTicks(xMin, xMax, tickCount);
    xticks.forEach((t, i) => {
      const anchor = i === 0 ? 'start' : i === xticks.length - 1 ? 'end' : 'middle';
      svg.append(s('text', { x: X(t), y: height - 8, 'text-anchor': anchor }, cfg.x.format(t)));
    });
    if (cfg.baseline != null) {
      svg.append(s('g', { class: 'axis' }, s('line', { x1: m.left, x2: m.left + iw, y1: Y(cfg.baseline), y2: Y(cfg.baseline) })));
    }

    for (const se of cfg.series) {
      const pts = se.points;
      if (!pts.length) continue;
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
      if (cfg.area) {
        const base = Y(cfg.areaBase ?? yMin);
        svg.append(
          s('path', {
            d: `${d}L${X(pts[pts.length - 1].x).toFixed(1)},${base}L${X(pts[0].x).toFixed(1)},${base}Z`,
            style: { fill: se.color, 'fill-opacity': '0.1', stroke: 'none' },
          }),
        );
      }
      svg.append(s('path', { d, style: { fill: 'none', stroke: se.color, 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } }));
      const last = pts[pts.length - 1];
      if (cfg.endDot !== false) {
        svg.append(s('circle', { cx: X(last.x), cy: Y(last.y), r: 4, style: { fill: se.color, stroke: 'var(--surface)', 'stroke-width': '2' } }));
      }
    }

    for (const mk of cfg.markers || []) {
      svg.append(s('circle', { cx: X(mk.x), cy: Y(mk.y), r: 4.5, style: { fill: mk.color, stroke: 'var(--surface)', 'stroke-width': '2' } }));
    }

    if (cfg.current != null && cfg.current >= xMin && cfg.current <= xMax) {
      svg.append(s('line', { x1: X(cfg.current), x2: X(cfg.current), y1: m.top, y2: m.top + ih, style: { stroke: 'var(--ink)', 'stroke-width': '1.5' } }));
    }

    const cross = s('line', { class: 'crosshair', y1: m.top, y2: m.top + ih, visibility: 'hidden' });
    const dots = s('g');
    svg.append(cross, dots);
    const overlay = s('rect', {
      x: m.left - 6,
      y: 0,
      width: iw + 12,
      height: m.top + ih + 6,
      fill: 'transparent',
      style: { cursor: cfg.onSelect ? 'pointer' : 'crosshair' },
    });
    svg.append(overlay);

    const xs = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);
    const seriesXs = cfg.series.map((se) => se.points.map((p) => p.x));
    let focusIdx = -1;

    const show = (idx) => {
      if (idx < 0) return;
      const xv = xs[idx];
      const px = X(xv);
      cross.setAttribute('x1', px);
      cross.setAttribute('x2', px);
      cross.setAttribute('visibility', 'visible');
      dots.replaceChildren();
      const rows = [];
      cfg.series.forEach((se, si) => {
        const i = nearestIndex(seriesXs[si], xv);
        const p = se.points[i];
        if (!p) return;
        dots.append(s('circle', { cx: X(p.x), cy: Y(p.y), r: 4, style: { fill: se.color, stroke: 'var(--surface)', 'stroke-width': '2' } }));
        rows.push({ color: se.color, value: cfg.y.formatValue ? cfg.y.formatValue(p.y) : String(p.y), label: se.name, point: p });
      });
      renderTooltip(tip, cfg.tooltip ? cfg.tooltip(xv, rows) : { title: cfg.x.format(xv), rows });
      placeTooltip(tip, container, px, m.top);
    };
    const hide = () => {
      cross.setAttribute('visibility', 'hidden');
      dots.replaceChildren();
      tip.hidden = true;
    };
    const idxAt = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const px = clientX - rect.left;
      const xv = xMin + ((px - m.left) / iw) * (xMax - xMin);
      return nearestIndex(xs, xv);
    };

    overlay.addEventListener('pointermove', (e) => show(idxAt(e.clientX)));
    overlay.addEventListener('pointerleave', hide);
    overlay.addEventListener('click', (e) => {
      const idx = idxAt(e.clientX);
      if (cfg.onSelect && idx >= 0) cfg.onSelect(xs[idx]);
    });
    svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        if (focusIdx < 0) focusIdx = cfg.current != null ? nearestIndex(xs, cfg.current) : 0;
        else focusIdx = Math.max(0, Math.min(xs.length - 1, focusIdx + (e.key === 'ArrowRight' ? 1 : -1)));
        show(focusIdx);
      } else if (e.key === 'Enter' && cfg.onSelect && focusIdx >= 0) {
        cfg.onSelect(xs[focusIdx]);
      } else if (e.key === 'Escape') {
        hide();
      }
    });
    svg.addEventListener('blur', () => {
      focusIdx = -1;
      hide();
    });

    container.replaceChildren(svg, tip);
  };
  const stop = observeWidth(container, draw);
  return { destroy: stop };
}

function roundedTopBar(x, y0, w, hgt) {
  const r = Math.min(4, hgt, w / 2);
  const y1 = y0 - hgt;
  if (hgt <= 0) return '';
  return `M${x},${y0}L${x},${y1 + r}Q${x},${y1} ${x + r},${y1}L${x + w - r},${y1}Q${x + w},${y1} ${x + w},${y1 + r}L${x + w},${y0}Z`;
}

/**
 * Grafik kolom (satu seri).
 * cfg: { bars: [{label, sub, value, display, tooltip: {title, rows}}], max, color, height?, ariaLabel }
 */
export function columnChart(container, cfg) {
  container.classList.add('chart');
  const tip = h('div', { class: 'tooltip', hidden: true });
  const draw = (width) => {
    const height = cfg.height ?? 190;
    const m = { top: 24, right: 6, bottom: 44, left: 6 };
    const iw = Math.max(20, width - m.left - m.right);
    const ih = height - m.top - m.bottom;
    const n = cfg.bars.length;
    const band = iw / n;
    const bw = Math.min(24, band * 0.55);
    const y0 = m.top + ih;
    const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': cfg.ariaLabel || 'Grafik kolom' });
    svg.append(s('g', { class: 'axis' }, s('line', { x1: m.left, x2: m.left + iw, y1: y0, y2: y0 })));
    cfg.bars.forEach((bar, i) => {
      const cx = m.left + band * i + band / 2;
      const hgt = cfg.max > 0 ? (bar.value / cfg.max) * ih : 0;
      if (bar.value > 0) {
        svg.append(s('path', { d: roundedTopBar(cx - bw / 2, y0, bw, Math.max(hgt, 1)), style: { fill: cfg.color } }));
      }
      if (bar.display) svg.append(s('text', { x: cx, y: y0 - hgt - 7, 'text-anchor': 'middle', style: { fill: 'var(--ink)', 'font-weight': '700' } }, bar.display));
      svg.append(s('text', { x: cx, y: height - 24, 'text-anchor': 'middle' }, bar.label));
      if (bar.sub) svg.append(s('text', { x: cx, y: height - 8, 'text-anchor': 'middle', style: { fill: 'var(--ink-3)' } }, bar.sub));
      const hit = s('rect', {
        x: cx - band / 2,
        y: m.top - 16,
        width: band,
        height: ih + 16,
        fill: 'transparent',
        tabindex: 0,
        role: 'img',
        'aria-label': bar.aria || `${bar.label}: ${bar.display || bar.value}`,
      });
      const showTip = () => {
        if (!bar.tooltip) return;
        renderTooltip(tip, bar.tooltip);
        placeTooltip(tip, container, cx, Math.max(0, y0 - hgt - 40));
      };
      hit.addEventListener('pointerenter', showTip);
      hit.addEventListener('focus', showTip);
      hit.addEventListener('pointerleave', () => { tip.hidden = true; });
      hit.addEventListener('blur', () => { tip.hidden = true; });
      svg.append(hit);
    });
    container.replaceChildren(svg, tip);
  };
  const stop = observeWidth(container, draw);
  return { destroy: stop };
}

/**
 * Daftar bar horizontal (HTML), nilai di ujung bar.
 * items: [{label, value, display}]
 */
export function hbarList(items, { color, max } = {}) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return h(
    'div',
    { class: 'hbars' },
    items.map((item) =>
      h(
        'div',
        { class: 'hbar' },
        h('span', { class: 'hbar-label', title: item.label }, item.label),
        h(
          'span',
          { class: 'hbar-track' },
          h('span', { class: 'hbar-fill', style: { width: `${(item.value / top) * 82}%`, background: color } }),
          h('span', { class: 'hbar-value' }, item.display ?? String(item.value)),
        ),
      ),
    ),
  );
}

/**
 * Bar tersegmentasi (satu keseluruhan dibagi beberapa bagian).
 * parts: [{label, value, color, ink, display}]  — ink = warna teks di dalam blok
 */
export function segmentedBar(parts, { tall = true, ariaLabel } = {}) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const bar = h('div', { class: `segbar ${tall ? 'segbar--tall' : 'segbar--thin'}`, role: 'group', 'aria-label': ariaLabel || 'Komposisi' });
  for (const p of parts) {
    if (p.value <= 0) continue;
    const share = p.value / total;
    const name = `${p.label}: ${p.display ?? p.value} (${Math.round(share * 100)}%)`;
    const seg = h(
      'div',
      {
        class: 'seg',
        style: { flex: `${p.value} 1 0`, background: p.color, color: p.ink || '#fff' },
        title: name,
        'aria-label': name,
        tabindex: tall ? 0 : null,
        role: 'img',
      },
      tall ? h('span', { class: 'seg-label' }, `${Math.round(share * 100)}%`) : null,
    );
    bar.append(seg);
  }
  if (tall && 'ResizeObserver' in window) {
    // Label persentase hanya tampil kalau muat di dalam bloknya (diukur ulang saat ukuran berubah).
    const check = () => {
      for (const seg of bar.children) {
        const label = seg.firstElementChild;
        if (!label || !seg.clientWidth) continue;
        label.classList.toggle('seg-label--hidden', label.scrollWidth > seg.clientWidth - 16);
      }
    };
    new ResizeObserver(check).observe(bar);
  }
  return bar;
}

export function legend(items, kind = 'rect') {
  return h(
    'div',
    { class: 'legend' },
    items.map((it) => h('span', { class: 'legend-item' }, h('span', { class: kind === 'line' ? 'legend-line' : 'legend-rect', style: { background: it.color } }), it.label)),
  );
}

/** Padanan tabel untuk sebuah grafik (bisa dibuka/tutup). */
export function tableView(columns, rows, summaryText = 'Lihat sebagai tabel') {
  return h(
    'details',
    { class: 'table-view' },
    h('summary', null, summaryText),
    h(
      'div',
      { class: 'table-scroll' },
      h(
        'table',
        { class: 'data-table' },
        h('thead', null, h('tr', null, columns.map((c) => h('th', { class: c.num ? 'num' : null }, c.label)))),
        h('tbody', null, rows.map((r) => h('tr', null, columns.map((c, i) => h('td', { class: c.num ? 'num' : null }, r[i]))))),
      ),
    ),
  );
}

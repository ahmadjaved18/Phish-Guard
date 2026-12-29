// 14-day stacked area (delivered / warned / quarantined) with crosshair + snap dot + tooltip.
import { esc } from '../core/dom.js';
import { fmtDayMonth } from '../core/format.js';
import { areaPath, chartShell, linePath, miniTable, niceAxis, positionTip, uid } from './svg.js';

const W = 720;
const H = 236;
const M = { l: 34, r: 14, t: 14, b: 28 };

const SERIES = [
  { key: 'delivered', label: 'Delivered' },
  { key: 'warned', label: 'Warned' },
  { key: 'quarantined', label: 'Quarantined' },
];

export function streamChart(timeline) {
  const n = timeline.length;
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const totals = timeline.map((d) => SERIES.reduce((s, k) => s + (Number(d[k.key]) || 0), 0));
  const yMax = niceAxis(Math.max(1, ...totals), 4, 1);
  const x = (i) => (n <= 1 ? M.l + iw / 2 : M.l + (i / (n - 1)) * iw);
  const y = (v) => M.t + ih - (v / yMax) * ih;

  const base = new Array(n).fill(0);
  const layers = SERIES.map((s) => {
    const lower = base.slice();
    const upper = timeline.map((d, i) => lower[i] + (Number(d[s.key]) || 0));
    for (let i = 0; i < n; i++) base[i] = upper[i];
    return { ...s, lower, upper };
  });

  const grid = [];
  for (let k = 0; k <= 4; k++) {
    const val = (yMax / 4) * k;
    const yy = y(val);
    grid.push(`<line class="chart-grid-line" x1="${M.l}" y1="${yy.toFixed(1)}" x2="${W - M.r}" y2="${yy.toFixed(1)}"/>`);
    grid.push(`<text class="chart-axis-label" x="${M.l - 8}" y="${(yy + 3).toFixed(1)}" text-anchor="end">${Math.round(val)}</text>`);
  }

  const step = Math.max(1, Math.ceil(n / 7));
  const labelIdx = new Set();
  for (let i = 0; i < n; i += step) labelIdx.add(i);
  const maxLabeled = Math.max(...labelIdx);
  if (n - 1 - maxLabeled >= Math.ceil(step / 2)) labelIdx.add(n - 1);
  const xLabels = timeline
    .map((d, i) => (labelIdx.has(i) ? `<text class="chart-axis-label" x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(fmtDayMonth(d.date))}</text>` : ''))
    .join('');

  const areas = layers
    .map((l) => `<path class="stream-area ${l.key}" d="${areaPath(l.upper.map((v, i) => [x(i), y(v)]), l.lower.map((v, i) => [x(i), y(v)]))}"/>`)
    .join('');
  const lines = layers.map((l) => `<path class="stream-line ${l.key}" d="${linePath(l.upper.map((v, i) => [x(i), y(v)]))}"/>`).join('');
  const clipId = uid('stream');
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily events over the last ${n} days, stacked by delivered, warned and quarantined">
    <defs><clipPath id="${clipId}"><rect class="stream-reveal" x="${M.l}" y="0" width="${iw}" height="${H}"/></clipPath></defs>
    ${grid.join('')}
    <g clip-path="url(#${clipId})">${areas}${lines}</g>
    ${xLabels}
    <line class="chart-crosshair" data-cross x1="0" y1="${M.t}" x2="0" y2="${M.t + ih}" visibility="hidden"/>
    <circle class="chart-snap-dot" data-dot r="3.6" cx="0" cy="0" visibility="hidden"/>
    <rect data-hit x="${M.l}" y="${M.t}" width="${iw}" height="${ih}" fill="transparent"/>
  </svg>`;

  const table = miniTable(
    [{ label: 'Day' }, { label: 'Delivered', align: 'right' }, { label: 'Warned', align: 'right' }, { label: 'Quarantined', align: 'right' }, { label: 'Total', align: 'right' }, { label: 'Flagged', align: 'right' }],
    timeline.map((d) => [fmtDayMonth(d.date), d.delivered, d.warned, d.quarantined, d.total, d.flagged])
  );

  const { root, box, tip } = chartShell({
    legend: SERIES.map((s) => ({ name: s.label, cls: s.key })),
    svg,
    table,
  });
  const svgEl = box.querySelector('svg');
  const cross = svgEl.querySelector('[data-cross]');
  const dot = svgEl.querySelector('[data-dot]');
  const hit = svgEl.querySelector('[data-hit]');

  const show = (ev) => {
    if (ev.clientX === undefined) return;
    const rect = svgEl.getBoundingClientRect();
    const vx = ((ev.clientX - rect.left) / rect.width) * W;
    const idx = n <= 1 ? 0 : Math.round(Math.max(0, Math.min(1, (vx - M.l) / iw)) * (n - 1));
    const d = timeline[idx];
    if (!d) return;
    cross.setAttribute('x1', x(idx));
    cross.setAttribute('x2', x(idx));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(idx));
    dot.setAttribute('cy', y(totals[idx]));
    dot.setAttribute('visibility', 'visible');
    tip.innerHTML =
      `<div class="tip-date">${esc(fmtDayMonth(d.date))} · ${esc(d.date)}</div>` +
      SERIES.map((s) => `<div class="tip-row"><span class="tip-key"><span class="legend-swatch ${s.key}"></span>${s.label}</span><b>${d[s.key] || 0}</b></div>`).join('') +
      `<div class="tip-row"><span class="tip-key">Flagged · total</span><b>${d.flagged || 0} · ${d.total || 0}</b></div>`;
    tip.classList.add('is-visible');
    positionTip(tip, box, x(idx), y(totals[idx]), W, H, ev.clientX);
  };
  const hide = () => {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tip.classList.remove('is-visible');
  };
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', hide);
  return root;
}

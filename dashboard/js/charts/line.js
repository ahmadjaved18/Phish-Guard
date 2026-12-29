// Multi-series line chart with crosshair tooltip, optional marker and data-table toggle.
import { esc } from '../core/dom.js';
import { chartShell, linePath, miniTable, niceAxis, positionTip } from './svg.js';

const W = 720;
const H = 236;
const M = { l: 44, r: 16, t: 16, b: 28 };

export function lineChart({
  labels,
  series,
  yMin = 0,
  yMax = null,
  yFormat = (v) => String(v),
  valueFormat = (v) => String(v),
  markerIndex = -1,
  markerLabel = '',
  firstColLabel = 'Day',
  tableValues = null,
  tooltipTitle = null,
  ariaLabel = 'Line chart',
}) {
  const n = labels.length;
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const all = series.flatMap((s) => s.values);
  const hi = yMax !== null ? yMax : niceAxis(Math.max(0.0001, ...all) * 1.05, 4, 1);
  const lo = yMin;
  const x = (i) => (n <= 1 ? M.l + iw / 2 : M.l + (i / (n - 1)) * iw);
  const y = (v) => M.t + ih - ((v - lo) / (hi - lo)) * ih;

  const grid = [];
  for (let k = 0; k <= 4; k++) {
    const val = lo + ((hi - lo) / 4) * k;
    const yy = y(val);
    grid.push(`<line class="chart-grid-line" x1="${M.l}" y1="${yy.toFixed(1)}" x2="${W - M.r}" y2="${yy.toFixed(1)}"/>`);
    grid.push(`<text class="chart-axis-label" x="${M.l - 8}" y="${(yy + 3).toFixed(1)}" text-anchor="end">${esc(yFormat(val))}</text>`);
  }

  const step = Math.max(1, Math.ceil(n / 8));
  const labelIdx = new Set();
  for (let i = 0; i < n; i += step) labelIdx.add(i);
  if (n > 0 && n - 1 - Math.max(...labelIdx) >= Math.ceil(step / 2)) labelIdx.add(n - 1);
  const xLabels = labels
    .map((lab, i) => (labelIdx.has(i) ? `<text class="chart-axis-label" x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(lab)}</text>` : ''))
    .join('');

  const marker =
    markerIndex >= 0 && markerIndex < n
      ? `<line class="chart-marker-line" x1="${x(markerIndex).toFixed(1)}" y1="${M.t}" x2="${x(markerIndex).toFixed(1)}" y2="${M.t + ih}"/>
         <text class="chart-marker-label" x="${(x(markerIndex) + 5).toFixed(1)}" y="${M.t + 10}">${esc(markerLabel)}</text>`
      : '';
  const paths = series
    .map((s) => `<path class="line-path ${s.cls || ''}" d="${linePath(s.values.map((v, i) => [x(i), y(v)]))}"/>`)
    .join('');
  const dots = series
    .map((s) =>
      s.values
        .map((v, i) => `<circle class="line-dot ${s.cls || ''}" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n > 12 ? 2 : 2.8}"/>`)
        .join('')
    )
    .join('');

  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
    ${grid.join('')}
    ${marker}
    ${paths}
    ${dots}
    ${xLabels}
    <line class="chart-crosshair" data-cross x1="0" y1="${M.t}" x2="0" y2="${M.t + ih}" visibility="hidden"/>
    <circle class="chart-snap-dot" data-dot r="3.6" cx="0" cy="0" visibility="hidden"/>
    <rect data-hit x="${M.l}" y="${M.t}" width="${iw}" height="${ih}" fill="transparent"/>
  </svg>`;

  const table = miniTable(
    [{ label: firstColLabel }, ...series.map((s) => ({ label: s.name, align: 'right' }))],
    labels.map((lab, i) => [lab, ...series.map((s) => (tableValues ? tableValues(s.values[i], i) : valueFormat(s.values[i])))])
  );

  const { root, box, tip } = chartShell({
    legend: series.map((s) => ({ name: s.name, cls: s.cls || '' })),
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
    const topVal = Math.max(...series.map((s) => s.values[idx]));
    cross.setAttribute('x1', x(idx));
    cross.setAttribute('x2', x(idx));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(idx));
    dot.setAttribute('cy', y(topVal));
    dot.setAttribute('visibility', 'visible');
    tip.innerHTML =
      `<div class="tip-date">${esc(tooltipTitle ? tooltipTitle(idx) : labels[idx])}</div>` +
      series
        .map((s) => `<div class="tip-row"><span class="tip-key"><span class="legend-swatch ${s.cls || ''}"></span>${esc(s.name)}</span><b>${esc(valueFormat(s.values[idx]))}</b></div>`)
        .join('');
    tip.classList.add('is-visible');
    positionTip(tip, box, x(idx), y(topVal), W, H, ev.clientX);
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

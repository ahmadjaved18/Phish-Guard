// Risk-distribution histogram (10 bins) coloured by threshold bands, with threshold markers.
import { esc } from '../core/dom.js';
import { chartShell, miniTable, niceAxis, positionTip } from './svg.js';

const W = 520;
const H = 214;
const M = { l: 30, r: 10, t: 18, b: 32 };

function bandFor(mid, threshold, q) {
  if (mid >= q) return 'danger';
  if (mid >= threshold) return 'warn';
  return 'safe';
}

export function riskHistogram(bins, { threshold = 0.5, q = 0.75 } = {}) {
  const n = bins.length;
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const yMax = niceAxis(maxCount, 4, 1);
  const y = (v) => M.t + ih - (v / yMax) * ih;
  const bandW = iw / n;
  const barW = Math.max(6, bandW - 8);

  const grid = [];
  for (let k = 0; k <= 4; k++) {
    const val = (yMax / 4) * k;
    const yy = y(val);
    grid.push(`<line class="chart-grid-line" x1="${M.l}" y1="${yy.toFixed(1)}" x2="${W - M.r}" y2="${yy.toFixed(1)}"/>`);
    grid.push(`<text class="chart-axis-label" x="${M.l - 7}" y="${(yy + 3).toFixed(1)}" text-anchor="end">${Math.round(val)}</text>`);
  }

  const bars = bins
    .map((b, i) => {
      const mid = (i + 0.5) / n;
      const bx = M.l + i * bandW + (bandW - barW) / 2;
      const top = y(b.count);
      const h = Math.max(0, M.t + ih - top);
      const label = (Number(b.hi) * 100).toFixed(0);
      return `<g data-bin="${i}">
        <rect class="hist-bar ${'band-' + bandFor(mid, threshold, q)}" x="${bx.toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1"/>
        ${b.count > 0 ? `<text class="hist-count" x="${(bx + barW / 2).toFixed(1)}" y="${(top - 5).toFixed(1)}" text-anchor="middle">${b.count}</text>` : ''}
        ${i % 2 === 1 || n <= 5 ? `<text class="chart-axis-label" x="${(bx + barW / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle">${label}%</text>` : ''}
      </g>`;
    })
    .join('');

  // threshold markers mapped onto the 0..1 risk axis
  const marker = (val, text) => {
    const mx = M.l + Math.max(0, Math.min(1, val)) * iw;
    const anchor = val > 0.86 ? 'end' : 'start';
    const dx = anchor === 'end' ? -3 : 3;
    return `<line class="chart-marker-line" x1="${mx.toFixed(1)}" y1="${M.t}" x2="${mx.toFixed(1)}" y2="${M.t + ih}"/>
      <text class="chart-marker-label" x="${(mx + dx).toFixed(1)}" y="${M.t - 5}" text-anchor="${anchor}">${esc(text)}</text>`;
  };

  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Risk score distribution histogram in 10 percent bins">
    ${grid.join('')}
    ${bars}
    ${marker(threshold, `t ${threshold.toFixed(2)}`)}
    ${marker(q, `q ${q.toFixed(2)}`)}
    <text class="chart-axis-title" x="${W - M.r}" y="${H - 1}" text-anchor="end">Risk score</text>
  </svg>`;

  const table = miniTable(
    [{ label: 'Risk bin' }, { label: 'Events', align: 'right' }],
    bins.map((b) => [b.label, b.count])
  );

  const { root, box, tip } = chartShell({
    legend: [
      { name: 'Below threshold', cls: 'safe' },
      { name: 'Warn band', cls: 'accent' },
      { name: 'Quarantine band', cls: 'danger' },
    ],
    svg,
    table,
  });
  const svgEl = box.querySelector('svg');

  svgEl.querySelectorAll('[data-bin]').forEach((g) => {
    const idx = Number(g.dataset.bin);
    const b = bins[idx];
    const show = (ev) => {
      tip.innerHTML = `<div class="tip-date">Risk ${esc(b.label)}</div><div class="tip-row"><span class="tip-key">Events</span><b>${b.count}</b></div>`;
      tip.classList.add('is-visible');
      const cx = M.l + (idx + 0.5) * bandW;
      positionTip(tip, box, cx, y(b.count), W, H, ev.clientX);
    };
    g.addEventListener('pointermove', show);
    g.addEventListener('pointerdown', show);
    g.addEventListener('pointerleave', () => tip.classList.remove('is-visible'));
  });
  return root;
}

// Small SVG chart helpers shared by stream / histogram / line charts.
import { esc } from '../core/dom.js';

export const NS = 'http://www.w3.org/2000/svg';

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Axis max = a clean step (1, 2, 2.5, 5, 10 x 10^n) times the tick count, so grid labels are tidy.
export function niceAxis(max, ticks = 4, minStep = 1) {
  const raw = Math.max(Number(max) || 0, 0) / ticks;
  if (raw <= 0) return ticks * minStep;
  const exp = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return Math.max(minStep, nf * exp) * ticks;
}

export function linePath(points) {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
}

export function areaPath(top, bottom) {
  const back = [...bottom].reverse();
  return `${linePath(top)} ${back.map((p, i) => `${i === 0 ? 'L' : 'L'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')} Z`;
}

export function miniTable(columns, rows) {
  const head = columns.map((c) => `<th${c.align === 'right' ? ' class="right"' : ''}>${esc(c.label)}</th>`).join('');
  const body = rows
    .map((r) => `<tr>${r.map((cell, i) => `<td${columns[i]?.align === 'right' ? ' class="right"' : ''}>${esc(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<table class="data compact"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

// Builds the chart frame: legend, optional data-table toggle, chart box + floating tooltip.
export function chartShell({ legend = [], svg = '', table = '', tableLabel = 'Show data table' }) {
  const root = document.createElement('div');
  root.className = 'chart';
  root.innerHTML = `
    <div class="chart-toolbar">
      <div class="chart-legend">${legend
        .map((l) => `<span class="legend-item"><span class="legend-swatch ${esc(l.cls || '')}"></span>${esc(l.name)}</span>`)
        .join('')}</div>
      ${table ? `<button type="button" class="btn btn-ghost btn-xs" data-table-toggle aria-pressed="false">${esc(tableLabel)}</button>` : ''}
    </div>
    <div class="chart-box">${svg}<div class="chart-tip" role="status" aria-live="off"></div></div>
    ${table ? `<div class="chart-table-wrap" hidden>${table}</div>` : ''}`;
  const btn = root.querySelector('[data-table-toggle]');
  const wrap = root.querySelector('.chart-table-wrap');
  if (btn && wrap) {
    btn.addEventListener('click', () => {
      const show = wrap.hidden;
      wrap.hidden = !show;
      btn.setAttribute('aria-pressed', String(show));
      btn.textContent = show ? 'Hide data table' : tableLabel;
    });
  }
  return { root, box: root.querySelector('.chart-box'), tip: root.querySelector('.chart-tip') };
}

// Position the floating tooltip near a viewBox point.
export function positionTip(tip, box, vbX, vbY, vbW, vbH, pointerX = null) {
  const boxRect = box.getBoundingClientRect();
  const px = pointerX !== null ? pointerX - boxRect.left : (vbX / vbW) * boxRect.width;
  const py = (vbY / vbH) * boxRect.height;
  const x = clamp(px, 88, Math.max(88, boxRect.width - 88));
  tip.style.left = `${x}px`;
  tip.style.top = `${py}px`;
  tip.style.transform = `translate(-50%, ${py < 120 ? '12px' : 'calc(-100% - 12px)'})`;
}

export function uid(prefix = 'c') {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

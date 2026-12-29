// Horizontal bar list rendered as HTML (brands, departments, feature importance, TF-IDF words).
import { esc } from '../core/dom.js';

export function barListHTML(items, { color = 'muted', format = (v) => String(v), empty = 'No data yet.' } = {}) {
  if (!items || !items.length) return `<div class="contrib-empty">${esc(empty)}</div>`;
  const max = Math.max(...items.map((it) => Number(it.value) || 0), 1e-12);
  return `<div class="bar-list">${items
    .map((it) => {
      const v = Number(it.value) || 0;
      const w = Math.max(v > 0 ? 1.2 : 0, (v / max) * 100);
      return `<div class="bar-row"${it.title ? ` title="${esc(it.title)}"` : ''}>
        <div class="bar-label-wrap"><span class="bar-label">${esc(it.label)}</span>${it.sub ? `<span class="bar-label-hint">${esc(it.sub)}</span>` : ''}</div>
        <div class="bar-track"><span class="bar-fill ${esc(it.color || color)}" style="width:${w.toFixed(2)}%"></span></div>
        <div class="bar-val">${esc(format(v))}</div>
      </div>`;
    })
    .join('')}</div>`;
}

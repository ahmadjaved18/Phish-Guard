// KPI strip markup + count-up activation (runs once per rendered element).
import { esc, prefersReducedMotion } from '../core/dom.js';

export function kpiStripHTML(items) {
  return `<div class="kpi-strip">${items
    .map(
      (it) => `<div class="kpi">
        <div class="kpi-label">${esc(it.label)}</div>
        <div class="kpi-value ${it.tone ? `tone-${it.tone}` : ''}" data-count="${Number(it.count ?? 0)}" data-decimals="${it.decimals ?? 0}" data-suffix="${esc(it.suffix || '')}"${it.prefix ? ` data-prefix="${esc(it.prefix)}"` : ''}>${esc(it.display ?? '0')}</div>
        <div class="kpi-sub">${esc(it.sub || '')}</div>
      </div>`
    )
    .join('')}</div>`;
}

export function activateCountUps(root) {
  const nodes = root.querySelectorAll('[data-count]');
  const reduced = prefersReducedMotion();
  nodes.forEach((node) => {
    const end = Number(node.dataset.count) || 0;
    const decimals = Number(node.dataset.decimals) || 0;
    const suffix = node.dataset.suffix || '';
    const prefix = node.dataset.prefix || '';
    const format = (v) =>
      `${prefix}${v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
    node.textContent = format(end);
    if (reduced || end === 0) return;
    const dur = 620;
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      node.textContent = format(end * eased);
      if (p < 1 && node.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

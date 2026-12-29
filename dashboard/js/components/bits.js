// Small shared HTML snippets used across views.
import { esc } from '../core/dom.js';
import { actionLabel, chipClassForAction, riskBand, sourceLabel } from '../core/format.js';
import { icon, kindIcon, sourceIcon } from '../core/icons.js';

export function riskbarHTML(risk, threshold = 0.5, q = 0.75) {
  const r = Number(risk) || 0;
  const p = Math.max(0, Math.min(100, Math.round(r * 100)));
  const band = riskBand(r, threshold, q);
  const cls = band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe';
  return `<span class="riskbar" title="risk ${r.toFixed(4)}"><span class="riskbar-track"><span class="riskbar-fill band-${band}" style="width:${p}%"></span></span><span class="riskbar-num ${cls}">${p}%</span></span>`;
}

export function actionChip(action, hint = '') {
  return `<span class="chip ${chipClassForAction(action)}"${hint ? ` title="${esc(hint)}"` : ''}>${esc(actionLabel(action))}</span>`;
}

export function sourceCell(source) {
  return `<span class="row gap-2 nowrap"><span class="source-glyph">${sourceIcon(source)}</span><span class="small">${esc(sourceLabel(source))}</span></span>`;
}

export function kindGlyph(kind) {
  return `<span class="source-glyph" title="${kind === 'email' ? 'Email' : 'URL'}">${kindIcon(kind)}</span>`;
}

export function demoBadge(demo) {
  return demo ? '<span class="chip chip-demo" title="Synthetic envelope, real model score — seeded demo row">Demo</span>' : '';
}

export function emptyState({ icon: iconName = 'inbox', title, text = '', actions = '' }) {
  return `<div class="empty">
    <div class="empty-mark">${icon(iconName, 38)}</div>
    <div class="empty-title">${esc(title)}</div>
    ${text ? `<div class="empty-text">${text}</div>` : ''}
    ${actions ? `<div class="empty-actions">${actions}</div>` : ''}
  </div>`;
}

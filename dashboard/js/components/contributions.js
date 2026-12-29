// "Why flagged" diverging horizontal bars: phishing right (danger), legitimate left (safe).
import { esc } from '../core/dom.js';
import { signed } from '../core/format.js';

export function contribGroup({ title, note = '', items = [], axis = true, empty = 'No contributions with non-zero weight.' }) {
  if (!items || !items.length) {
    return `<div class="contrib-group">
      <div class="contrib-head"><span class="contrib-title">${esc(title)}</span>${note ? `<span class="contrib-note">${esc(note)}</span>` : ''}</div>
      <div class="contrib-empty">${esc(empty)}</div>
    </div>`;
  }
  const maxAbs = Math.max(...items.map((it) => Math.abs(Number(it.value) || 0)), 1e-9);
  const rows = items
    .map((it) => {
      const v = Number(it.value) || 0;
      const frac = Math.min(1, Math.abs(v) / maxAbs) * 50;
      const pos = v >= 0;
      return `<div class="contrib-row">
        <div class="contrib-label"><span class="contrib-token">${esc(it.label)}</span><span class="contrib-raw">${esc(it.raw || '')}</span></div>
        <div class="contrib-track"><span class="contrib-bar ${pos ? 'pos' : 'neg'}" style="width:${frac.toFixed(2)}%"></span></div>
        <div class="contrib-val ${pos ? 'c-danger' : 'c-safe'}">${signed(v, 3)}</div>
      </div>`;
    })
    .join('');
  return `<div class="contrib-group">
    <div class="contrib-head"><span class="contrib-title">${esc(title)}</span>${note ? `<span class="contrib-note">${esc(note)}</span>` : ''}</div>
    ${axis ? '<div class="contrib-axis-labels"><span></span><span><span>← legitimate</span><span>phishing →</span></span><span></span></div>' : ''}
    ${rows}
  </div>`;
}

function fmtRawValue(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(3);
}

// LR coef x tfidf tokens: positives (phishing) then negatives (legitimate).
export function textSignalItems(signals) {
  const pos = (signals?.phishing || []).map((t) => ({
    label: t.token,
    raw: `tfidf ${Number(t.tfidf).toFixed(3)}`,
    value: t.contribution,
  }));
  const neg = (signals?.legitimate || []).map((t) => ({
    label: t.token,
    raw: `tfidf ${Number(t.tfidf).toFixed(3)}`,
    value: t.contribution,
  }));
  return [...pos, ...neg];
}

// XGBoost pred_contribs features with raw feature value.
export function featureItems(explanation) {
  return (explanation || []).map((e) => ({
    label: e.feature,
    raw: `value ${fmtRawValue(e.value)}`,
    value: e.contribution,
  }));
}

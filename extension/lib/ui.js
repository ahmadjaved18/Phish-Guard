// Shared rendering helpers for the popup and warning pages (plain ES module, no DOM framework).
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function riskBand(risk, threshold = 0.5, q = 0.75) {
  const r = Number(risk) || 0;
  if (r >= q) return 'danger';
  if (r >= threshold) return 'warn';
  return 'safe';
}

export function fx(v, digits = 2) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

export function pct(v, digits = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? `${(n * 100).toFixed(digits)}%` : '—';
}

export function signed(v, digits = 3) {
  const n = Number(v) || 0;
  const sign = n > 0 ? '+' : n < 0 ? '\u2212' : '';
  return `${sign}${Math.abs(n).toFixed(digits)}`;
}

export function truncate(str, max = 60) {
  const s = String(str ?? '');
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

export function truncateMiddle(str, max = 48) {
  const s = String(str ?? '');
  if (s.length <= max) return s;
  const head = Math.ceil((max - 1) * 0.62);
  return `${s.slice(0, head)}…${s.slice(s.length - (max - 1 - head))}`;
}

export const ACTION_LABELS = { deliver: 'Delivered', logged: 'Logged', warn: 'Warned', quarantine: 'Quarantined' };
export const SUGGESTED_LABELS = { deliver: 'Deliver', warn: 'Warn', quarantine: 'Quarantine' };
export const MODE_LABELS = { monitor: 'Monitor', warn: 'Warn', quarantine: 'Quarantine' };

export function actionLabel(action) {
  return ACTION_LABELS[action] || action || '—';
}

export function chipClassForAction(action) {
  if (action === 'quarantine') return 'chip-danger';
  if (action === 'warn') return 'chip-warn';
  if (action === 'deliver') return 'chip-safe';
  return '';
}

export function bandChipClass(band) {
  return band === 'danger' ? 'chip-danger' : band === 'warn' ? 'chip-warn' : 'chip-safe';
}

export function bandColorClass(band) {
  return band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe';
}

const CX = 120;
const CY = 104;
const R = 84;
const VB_H = 168;

function polar(t, radius) {
  const a = Math.PI * (1 - t);
  return [CX + radius * Math.cos(a), CY - radius * Math.sin(a)];
}

function arcPath(t0, t1, radius) {
  const [x0, y0] = polar(t0, radius);
  const [x1, y1] = polar(t1, radius);
  const large = t1 - t0 > 0.5 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${radius} ${radius} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function tickMark(val) {
  const [x1, y1] = polar(val, R - 8);
  const [x2, y2] = polar(val, R + 7);
  const [lx, ly] = polar(val, R + 17);
  const anchor = val < 0.12 ? 'start' : val > 0.88 ? 'end' : 'middle';
  return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--text)" stroke-width="1.2"/>` +
    `<text class="gauge-tick-label" x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${anchor}">${val.toFixed(2)}</text>`;
}

// Static calibrated risk dial (same geometry as the dashboard gauge).
export function gaugeHTML({ risk = 0, threshold = 0.5, q = 0.75, size = 'md', caption = '' }) {
  const r = Math.max(0, Math.min(1, Number(risk) || 0));
  const t = Math.max(0.02, Math.min(0.97, Number(threshold) || 0.5));
  const qq = Math.max(t + 0.01, Math.min(0.99, Number(q) || 0.75));
  const band = riskBand(r, Number(threshold) || 0.5, Number(q) || 0.75);
  const baseTicks = [0, 0.25, 0.5, 0.75, 1]
    .map((v) => {
      const [x1, y1] = polar(v, R + 3);
      const [x2, y2] = polar(v, R + 8);
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--line-strong)" stroke-width="1"/>`;
    })
    .join('');
  const needle = `<g transform="rotate(${(r * 180).toFixed(2)} ${CX} ${CY})"><line class="gauge-needle" x1="${CX}" y1="${CY}" x2="${CX - (R - 16)}" y2="${CY}"/></g>`;
  return `<div class="gauge gauge-${size} band-${band}">
    <svg viewBox="0 0 240 ${VB_H}" role="img" aria-label="Risk score ${Math.round(r * 100)} percent, ${band} band">
      <path d="${arcPath(0, t, R)}" fill="none" stroke="var(--safe)" stroke-width="9"/>
      <path d="${arcPath(t, qq, R)}" fill="none" stroke="var(--accent)" stroke-width="9"/>
      <path d="${arcPath(qq, 1, R)}" fill="none" stroke="var(--danger)" stroke-width="9"/>
      ${baseTicks}${tickMark(t)}${tickMark(qq)}${needle}
      <circle class="gauge-hub" cx="${CX}" cy="${CY}" r="3.2"/>
    </svg>
    <div class="gauge-center"><span class="gauge-val">${Math.round(r * 100)}</span><span class="gauge-unit">%</span></div>
    ${caption ? `<div class="gauge-caption">${esc(caption)}</div>` : ''}
  </div>`;
}

export function contribHTML({ title, note = '', items = [], empty = 'No contributions with non-zero weight.' }) {
  if (!items.length) {
    return `<div class="contrib-group"><div class="contrib-head"><span class="contrib-title">${esc(title)}</span></div><div class="contrib-empty">${esc(empty)}</div></div>`;
  }
  const maxAbs = Math.max(...items.map((it) => Math.abs(Number(it.value) || 0)), 1e-9);
  const rows = items
    .map((it) => {
      const v = Number(it.value) || 0;
      const frac = Math.min(1, Math.abs(v) / maxAbs) * 50;
      return `<div class="contrib-row">
        <div class="contrib-label"><span class="contrib-token">${esc(it.label)}</span><span class="contrib-raw">${esc(it.raw || '')}</span></div>
        <div class="contrib-track"><span class="contrib-bar ${v >= 0 ? 'pos' : 'neg'}" style="width:${frac.toFixed(2)}%"></span></div>
        <div class="contrib-val ${v >= 0 ? 'c-danger' : 'c-safe'}">${signed(v, 3)}</div>
      </div>`;
    })
    .join('');
  return `<div class="contrib-group">
    <div class="contrib-head"><span class="contrib-title">${esc(title)}</span>${note ? `<span class="contrib-note">${esc(note)}</span>` : ''}</div>
    <div class="contrib-axis-labels"><span></span><span><span>← legitimate</span><span>phishing →</span></span><span></span></div>
    ${rows}
  </div>`;
}

export function textSignalItems(signals, limitEach = 3) {
  const pos = (signals?.phishing || []).slice(0, limitEach).map((t) => ({ label: t.token, raw: `tfidf ${fx(t.tfidf, 3)}`, value: t.contribution }));
  const neg = (signals?.legitimate || []).slice(0, limitEach).map((t) => ({ label: t.token, raw: `tfidf ${fx(t.tfidf, 3)}`, value: t.contribution }));
  return [...pos, ...neg];
}

export function featureItems(explanation, limit = 4) {
  return (explanation || []).slice(0, limit).map((e) => {
    const n = Number(e.value);
    const raw = Number.isInteger(n) ? String(n) : Number.isFinite(n) ? n.toFixed(3) : String(e.value);
    return { label: e.feature, raw: `value ${raw}`, value: e.contribution };
  });
}

export function reasonsListHTML(reasons) {
  if (!reasons || !reasons.length) return '';
  return `<ul class="reasons">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
}

export function relativeTime(ts) {
  const d = new Date(ts);
  const diff = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  return `${Math.round(diff / 86400)}d ago`;
}

export function errorNoteHTML(err) {
  const msg = err && err.offline ? 'PhishGuard service is offline — start it with <span class="mono">uvicorn service.main:app</span> on <span class="mono">127.0.0.1:8000</span>.' : esc((err && err.message) || 'Request failed');
  return `<div class="offline-note"><span class="dot dot-danger"></span><span>${msg}</span></div>`;
}

// How the risk was reached, including the case where a rule (brand imitation, well-known site) overrode the model.
export function riskFormula(r, kind, digits = 4) {
  const n = (v) => fx(v, digits);
  const w = Number(r.w ?? 0.8);
  const link = r.p_url !== null && r.p_url !== undefined;
  let model = Number(r.p_url ?? r.risk);
  let text = `link model = ${n(model)}`;
  if (kind === 'email') {
    model = link ? w * r.p_text + (1 - w) * r.p_url : Number(r.p_text);
    text = link ? `${fx(w, 2)} × text ${n(r.p_text)} + ${fx(1 - w, 2)} × link ${n(r.p_url)} = ${n(model)}` : `no link, text model = ${n(model)}`;
  }
  return Math.abs(model - r.risk) > 0.0005 ? `${text}, then a rule set the risk to ${n(r.risk)}` : `risk: ${text}`;
}

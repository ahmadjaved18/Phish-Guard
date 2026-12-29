// Formatting + labels. All user-facing strings for enums live here.

export const ACTION_LABELS = { deliver: 'Delivered', logged: 'Logged', warn: 'Warned', quarantine: 'Quarantined' };
export const ACTION_HINTS = {
  deliver: 'Below threshold — delivered',
  logged: 'Monitor phase — would be:',
  warn: 'Warning interstitial shown',
  quarantine: 'Blocked / enters review queue',
};
export const SOURCE_LABELS = {
  extension: 'Link guard',
  'extension-popup': 'Popup',
  'dashboard-scan': 'Dashboard',
  seed: 'Demo seed',
  api: 'API',
};
export const KIND_LABELS = { url: 'URL', email: 'Email' };
export const STATUS_LABELS = {
  new: 'New',
  quarantined: 'Pending review',
  confirmed_phishing: 'Confirmed phishing',
  released_safe: 'Released safe',
};
export const MODE_LABELS = { monitor: 'Monitor', warn: 'Warn', quarantine: 'Quarantine' };
export const MODE_DESCRIPTIONS = {
  monitor: 'Every scan is logged with its suggested action. The extension never interrupts browsing.',
  warn: 'Anything at or above the detection threshold opens a warning page with “Continue anyway”. Nothing is blocked.',
  quarantine: 'Blocked interstitials for links at or above the quarantine threshold; emails at or above it enter the review queue.',
};
export const VERDICT_LABELS = { report_phishing: 'Reported phishing', not_phishing: 'Reported safe' };
export const FEEDBACK_STATUS_LABELS = {
  pending: 'Pending review',
  verified_phishing: 'Verified phishing',
  verified_safe: 'Verified safe',
  rejected: 'Rejected',
};
export const SUGGESTED_LABELS = { deliver: 'Deliver', warn: 'Warn', quarantine: 'Quarantine' };

export function riskBand(risk, threshold = 0.5, qThreshold = 0.75) {
  const r = Number(risk) || 0;
  if (r >= qThreshold) return 'danger';
  if (r >= threshold) return 'warn';
  return 'safe';
}

export function bandColorClass(band) {
  return band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe';
}

export function chipClassForAction(action) {
  if (action === 'quarantine') return 'chip-danger';
  if (action === 'warn') return 'chip-warn';
  if (action === 'deliver') return 'chip-safe';
  return '';
}

export function chipClassForStatus(status) {
  if (status === 'quarantined') return 'chip-danger';
  if (status === 'confirmed_phishing') return 'chip-danger';
  if (status === 'released_safe') return 'chip-safe';
  return '';
}

export function chipClassForSuggested(sug) {
  if (sug === 'quarantine') return 'chip-danger';
  if (sug === 'warn') return 'chip-warn';
  return 'chip-safe';
}

export function chipClassForFeedback(status) {
  if (status === 'verified_phishing') return 'chip-danger';
  if (status === 'verified_safe') return 'chip-safe';
  if (status === 'rejected') return '';
  return 'chip-warn';
}

export function pct(x, digits = 0) {
  const v = Number(x);
  if (!Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

export function scorePct(risk) {
  return Math.round((Number(risk) || 0) * 100);
}

export function fmtNum(n, digits = 0) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function signed(x, digits = 3) {
  const v = Number(x) || 0;
  const sign = v > 0 ? '+' : v < 0 ? '\u2212' : '';
  return `${sign}${Math.abs(v).toFixed(digits)}`;
}

export function fx(x, digits = 2) {
  const v = Number(x);
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function fmtDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function fmtShortTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function fmtDayMonth(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

export function relTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  const diff = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  if (diff < 7 * 86400) return `${Math.round(diff / 86400)}d ago`;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || source || 'Unknown';
}

export function actionLabel(action) {
  return ACTION_LABELS[action] || action || '—';
}

export function statusLabel(status) {
  return STATUS_LABELS[status] || status || '—';
}

export function modeLabel(mode) {
  return MODE_LABELS[mode] || mode || '—';
}

export function hostOf(url) {
  try {
    return new URL(url).hostname || url;
  } catch {
    return String(url || '');
  }
}

export function truncate(str, max = 64) {
  const s = String(str ?? '');
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

export function truncateMiddle(str, max = 56) {
  const s = String(str ?? '');
  if (s.length <= max) return s;
  const head = Math.ceil((max - 1) * 0.62);
  const tail = max - 1 - head;
  return `${s.slice(0, head)}…${s.slice(s.length - tail)}`;
}

export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / (1024 * 1024)).toFixed(2)} MB`;
}

export function featureLabel(feature) {
  return String(feature || '').replace(/_/g, ' ');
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

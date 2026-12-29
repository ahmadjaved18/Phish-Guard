// Popup: scan the current link or pasted email text, show the verdict, send "Report phishing" / "Not phishing".
import {
  esc, gaugeHTML, riskBand, bandChipClass, bandColorClass, fx, pct, riskFormula, actionLabel, chipClassForAction, SUGGESTED_LABELS, MODE_LABELS,
  contribHTML, textSignalItems, featureItems, reasonsListHTML, relativeTime, errorNoteHTML, truncate, truncateMiddle,
} from '../lib/ui.js';

const $ = (id) => document.getElementById(id);
const RECENT_KEY = 'pgRecent';
const DASHBOARD = 'http://127.0.0.1:8000';

let status = null;
let lastResult = null;

function send(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(resp || { ok: false, error: 'No response from service worker' });
      });
    } catch (err) {
      resolve({ ok: false, error: (err && err.message) || String(err) });
    }
  });
}

function applyStatus(st) {
  status = st || {};
  const online = !!status.online;
  $('conn-dot').className = `dot ${online ? 'dot-safe' : 'dot-danger'}`;
  $('conn-text').textContent = online ? 'Online' : 'Service offline';
  const mode = status.mode || (status.settings && status.settings.mode) || 'monitor';
  const chip = $('mode-chip');
  chip.textContent = `Phase · ${MODE_LABELS[mode] || mode}`;
  chip.className = `chip mode-chip ${mode === 'quarantine' ? 'chip-danger' : mode === 'warn' ? 'chip-warn' : 'chip-info'}`;
  const banner = $('offline-banner');
  banner.hidden = online;
  if (!online) banner.innerHTML = errorNoteHTML({ offline: status.offline !== false, message: status.error });
  const base = (status.settings && status.settings.apiBase) || DASHBOARD;
  $('open-dashboard').href = `${base.replace(/\/+$/, '')}/`;
}

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  btn.textContent = label;
}

function fieldError(el, input, message) {
  input.classList.add('is-invalid');
  el.textContent = message;
  el.hidden = false;
  input.focus();
}

function clearError(el, input) {
  input.classList.remove('is-invalid');
  el.hidden = true;
  el.textContent = '';
}

// ---------- tabs ----------
document.querySelectorAll('[data-tab]').forEach((btn) =>
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach((b) => {
      const on = b === btn;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== btn.dataset.tab));
    $('result').innerHTML = ''; // a verdict belongs to the tab it was asked on
  })
);

// ---------- result rendering ----------
function renderResult(kind, url, res) {
  const th = Number(res.threshold ?? 0.5);
  const q = Number(res.quarantine_threshold ?? 0.75);
  const band = riskBand(res.risk, th, q);
  const dashboardBase = ((status && status.settings && status.settings.apiBase) || DASHBOARD).replace(/\/+$/, '');
  const flagged = res.risk >= th;
  const headline = kind === 'url' ? (flagged ? 'This link looks unsafe' : 'No strong signals') : flagged ? 'This email looks like phishing' : 'No strong phishing signals';
  const formula = riskFormula(res, kind, 3);

  let contributions = '';
  if (kind === 'email') {
    contributions = contribHTML({ title: 'Text signals · coef × tf-idf', note: 'top 3 each way', items: textSignalItems(res.text_signals, 3), empty: 'No tokens with non-zero weight.' });
    const links = res.links || [];
    if (links.length) {
      const worst = links.reduce((a, b) => (b.p > a.p ? b : a), links[0]);
      contributions += contribHTML({ title: 'URL features · worst link', note: truncateMiddle(worst.url, 34), items: featureItems(worst.explanation, 3), empty: 'No feature contributions for this link.' });
    }
  } else {
    contributions = contribHTML({ title: 'URL features · XGBoost contributions', note: 'top 4 by |contribution|', items: featureItems(res.explanation, 4), empty: 'No feature contributions returned.' });
  }

  const links = kind === 'email' ? res.links || [] : [];
  const linksHTML = links.length
    ? `<div><div class="eyebrow mb-2">Extracted links · ${links.length} · p_url = max</div><div class="result-links">${links
        .slice(0, 5)
        .map((l) => `<div class="link-row"><span class="u" title="${esc(l.url)}">${esc(truncateMiddle(l.url, 38))}</span><span class="${l.p >= th ? 'c-danger' : 'c-warn'}">${pct(l.p, 1)}</span></div>`)
        .join('')}${links.length > 5 ? `<div class="small muted">+ ${links.length - 5} more links</div>` : ''}</div></div>`
    : '';

  const host = $('result');
  host.innerHTML = `<div class="result-card">
    <div class="result-top">
      ${gaugeHTML({ risk: res.risk, threshold: th, q, size: 'sm' })}
      <div class="result-info">
        <div class="row row-wrap">
          <span class="chip ${bandChipClass(band)}">${band === 'safe' ? 'Below threshold' : band === 'warn' ? 'Warn band' : 'Quarantine band'}</span>
          <span class="chip ${chipClassForAction(res.action)}">${esc(actionLabel(res.action))}</span>
          ${res.action === 'logged' && res.suggested_action !== 'deliver' ? `<span class="chip">Would · ${esc(SUGGESTED_LABELS[res.suggested_action] || res.suggested_action)}</span>` : ''}
        </div>
        <div class="result-headline serif ${bandColorClass(band)}">${esc(headline)}</div>
        <div class="formula">${esc(formula)}</div>
      </div>
    </div>
    ${reasonsListHTML(res.reasons)}
    ${linksHTML}
    ${contributions}
    <div class="feedback-row" data-feedback>
      <button type="button" class="btn btn-danger btn-sm" data-report="report_phishing">Report phishing</button>
      <button type="button" class="btn btn-safe btn-sm" data-report="not_phishing">Not phishing</button>
      <a class="link-btn" href="${esc(dashboardBase)}/#/quarantine?event=${res.event_id}" target="_blank" rel="noopener">Event #${res.event_id} ↗</a>
    </div>
    <div class="small" data-feedback-note hidden></div>
  </div>`;

  host.querySelectorAll('[data-report]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const verdict = btn.dataset.report;
      const row = host.querySelector('[data-feedback]');
      row.querySelectorAll('button').forEach((b) => (b.disabled = true));
      const payload = { event_id: res.event_id, verdict, source: 'extension-popup' };
      if (kind === 'url' && url) payload.url = url;
      const r = await send({ type: 'REPORT', payload });
      const note = host.querySelector('[data-feedback-note]');
      note.hidden = false;
      if (r.ok) {
        note.className = 'small c-safe';
        note.textContent = verdict === 'report_phishing' ? `Reported as phishing — pending admin review (feedback #${r.id}).` : `Marked as not phishing — pending admin review (feedback #${r.id}).`;
      } else {
        note.className = 'small c-danger';
        note.textContent = r.offline ? 'Service offline — report not sent.' : r.error || 'Report failed';
        row.querySelectorAll('button').forEach((b) => (b.disabled = false));
      }
    })
  );
}

// ---------- recent checks (local storage, max 5) ----------
function renderRecent(items) {
  const wrap = $('recent-wrap');
  wrap.hidden = !items || !items.length;
  $('recent-list').innerHTML = (items || [])
    .map(
      (it) => `<li title="${esc(it.label)}">
        <span class="dot ${it.verdict === 'phishing' ? 'dot-danger' : 'dot-safe'}"></span>
        <span class="r-label">${esc(truncate(it.label, 44))}</span>
        <span class="mono ${it.verdict === 'phishing' ? 'c-danger' : 'c-safe'}">${Number(it.score_pct)}%</span>
        <span class="r-meta">${esc(actionLabel(it.action))}</span>
        <span class="r-meta">${esc(relativeTime(it.ts))}</span>
      </li>`
    )
    .join('');
}

function loadRecent() {
  chrome.storage.local.get({ pgRecent: [] }, (data) => renderRecent(Array.isArray(data.pgRecent) ? data.pgRecent : []));
}

function pushRecent(entry) {
  chrome.storage.local.get({ pgRecent: [] }, (data) => {
    const items = [entry, ...(data.pgRecent || [])].slice(0, 5);
    chrome.storage.local.set({ pgRecent: items }, () => renderRecent(items));
  });
}

// ---------- scans ----------
function markOffline(resp) {
  if (resp && resp.offline) applyStatus({ ...(status || {}), online: false, offline: true, error: resp.error });
}

async function scanLink() {
  const input = $('link-url');
  const errEl = $('link-error');
  const btn = $('link-submit');
  clearError(errEl, input);
  const url = input.value.trim();
  if (!url) return fieldError(errEl, input, 'Enter a link to scan.');
  if (!/^https?:\/\/\S+$/i.test(url)) return fieldError(errEl, input, 'Link must start with http:// or https://');
  setBusy(btn, true, 'Scanning…');
  $('result').innerHTML = '<div class="result-card"><span class="skel" style="height:128px"></span></div>';
  const resp = await send({ type: 'SCAN_URL', url, source: 'extension-popup' });
  setBusy(btn, false, 'Scan link');
  if (!resp.ok) {
    $('result').innerHTML = '';
    markOffline(resp);
    fieldError(errEl, input, resp.offline ? 'Service offline — start uvicorn on 127.0.0.1:8000 and try again.' : resp.error || 'Scan failed.');
    return;
  }
  applyStatus({ ...(status || {}), online: true, mode: resp.res.mode, threshold: resp.res.threshold, quarantine_threshold: resp.res.quarantine_threshold });
  lastResult = { kind: 'url', url, res: resp.res };
  renderResult('url', url, resp.res);
  pushRecent({ kind: 'url', label: url, risk: resp.res.risk, score_pct: resp.res.score_pct, verdict: resp.res.verdict, action: resp.res.action, event_id: resp.res.event_id, ts: Date.now() });
}

async function scanEmail() {
  const subjectEl = $('email-subject');
  const textEl = $('email-text');
  const errEl = $('email-error');
  const btn = $('email-submit');
  clearError(errEl, textEl);
  const text = textEl.value.trim();
  const subject = subjectEl.value.trim();
  if (!text) return fieldError(errEl, textEl, 'Paste the email text to scan.');
  setBusy(btn, true, 'Scanning…');
  $('result').innerHTML = '<div class="result-card"><span class="skel" style="height:128px"></span></div>';
  const resp = await send({ type: 'SCAN_EMAIL', text, subject: subject || undefined, source: 'extension-popup' });
  setBusy(btn, false, 'Scan email');
  if (!resp.ok) {
    $('result').innerHTML = '';
    markOffline(resp);
    fieldError(errEl, textEl, resp.offline ? 'Service offline — start uvicorn on 127.0.0.1:8000 and try again.' : resp.error || 'Scan failed.');
    return;
  }
  applyStatus({ ...(status || {}), online: true, mode: resp.res.mode, threshold: resp.res.threshold, quarantine_threshold: resp.res.quarantine_threshold });
  lastResult = { kind: 'email', text, subject, res: resp.res };
  renderResult('email', null, resp.res);
  pushRecent({ kind: 'email', label: subject || truncate(text, 60), risk: resp.res.risk, score_pct: resp.res.score_pct, verdict: resp.res.verdict, action: resp.res.action, event_id: resp.res.event_id, ts: Date.now() });
}

async function checkPage() {
  const btn = $('page-submit');
  const errEl = $('page-error');
  const fail = (message) => {
    errEl.textContent = message;
    errEl.hidden = false;
  };
  errEl.hidden = true;
  $('result').innerHTML = '';
  setBusy(btn, true, 'Checking…');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let urls;
    try {
      ({ urls } = await chrome.tabs.sendMessage(tab.id, { type: 'COLLECT_LINKS' }));
    } catch {
      return fail('This page cannot be checked. If it is a normal website, reload it and try again.');
    }
    if (!urls.length) return fail('This page has no links to other websites.');
    const resp = await send({ type: 'CHECK_PAGE', urls });
    if (!resp.ok) {
      markOffline(resp);
      return fail(resp.offline ? 'The service is offline or too slow. Start it and try again.' : resp.error || 'The check failed.');
    }
    const items = resp.res.items;
    const flagged = items.filter((i) => i.flagged).sort((a, b) => b.risk - a.risk);
    if (flagged.length) await chrome.tabs.sendMessage(tab.id, { type: 'MARK_LINKS', flagged }).catch(() => {});
    $('result').innerHTML = `<div class="result-card">
      <div class="result-headline serif ${flagged.length ? 'c-danger' : 'c-safe'}">${flagged.length ? `${flagged.length} suspicious link${flagged.length > 1 ? 's' : ''}` : 'No suspicious links found'}</div>
      <div class="small muted">${items.length} of ${urls.length} links checked${urls.length > items.length ? ' (60 at most)' : ''}.${flagged.length ? ` ${flagged.length > 1 ? 'They are' : 'It is'} outlined in red on the page.` : ''}</div>
      ${flagged.map((i) => `<div class="page-link"><div class="mono">${esc(truncateMiddle(i.url, 60))}</div><div class="small"><strong class="c-danger">${pct(i.risk)}</strong> ${esc(i.reason)}</div></div>`).join('')}
    </div>`;
  } finally {
    setBusy(btn, false, 'Check links on this page');
  }
}

// ---------- wiring + init ----------
$('page-submit').addEventListener('click', checkPage);
$('link-form').addEventListener('submit', (e) => {
  e.preventDefault();
  scanLink();
});
$('email-form').addEventListener('submit', (e) => {
  e.preventDefault();
  scanEmail();
});
$('open-options').addEventListener('click', () => send({ type: 'OPEN_OPTIONS' }));
$('mode-chip').addEventListener('click', () => {
  const base = (status && status.settings && status.settings.apiBase) || DASHBOARD;
  chrome.tabs.create({ url: `${base.replace(/\/+$/, '')}/#/settings` });
});
$('open-dashboard').addEventListener('click', () => {
  const base = (status && status.settings && status.settings.apiBase) || DASHBOARD;
  $('open-dashboard').href = `${base.replace(/\/+$/, '')}/`;
});

(async function init() {
  loadRecent();
  const st = await send({ type: 'GET_STATUS' });
  applyStatus(st);
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && /^https?:\/\//i.test(tab.url || '')) $('link-url').value = tab.url;
  } catch {
    /* no active tab access on chrome:// pages */
  }
  $('link-url').focus();
})();

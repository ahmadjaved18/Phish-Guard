// Full-page interstitial for warn / blocked variants + on-demand result pages from the context menu.
import {
  esc, gaugeHTML, riskBand, bandChipClass, fx, pct, actionLabel, chipClassForAction, SUGGESTED_LABELS, MODE_LABELS,
  contribHTML, textSignalItems, featureItems, reasonsListHTML, errorNoteHTML, truncateMiddle,
} from '../lib/ui.js';

const $ = (id) => document.getElementById(id);
const mainEl = $('main');
const topMeta = $('top-meta');

function send(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resp) => resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp || { ok: false, error: 'No response' }));
    } catch (err) {
      resolve({ ok: false, error: (err && err.message) || String(err) });
    }
  });
}

async function getTabId() {
  try {
    const tab = await chrome.tabs.getCurrent();
    return tab ? tab.id : null;
  } catch {
    return null;
  }
}

async function goBack() {
  const tabId = await getTabId();
  if (tabId !== null) {
    try {
      await chrome.tabs.remove(tabId);
      return;
    } catch {
      /* fall through */
    }
  }
  if (history.length > 1) history.back();
  else window.close();
}

async function navigateTo(url) {
  const tabId = await getTabId();
  if (tabId !== null) {
    try {
      await chrome.tabs.update(tabId, { url });
      return;
    } catch {
      /* fall through */
    }
  }
  window.location.href = url;
}

function chipsHTML(res, th, q) {
  const band = riskBand(res.risk, th, q);
  const parts = [
    `<span class="chip ${bandChipClass(band)}">${band === 'safe' ? 'Below threshold' : band === 'warn' ? 'Warn band' : 'Quarantine band'}</span>`,
    `<span class="chip ${chipClassForAction(res.action)}">Action · ${esc(actionLabel(res.action))}</span>`,
  ];
  if (res.action === 'logged' && res.suggested_action !== 'deliver') {
    parts.push(`<span class="chip">Would · ${esc(SUGGESTED_LABELS[res.suggested_action] || res.suggested_action)}</span>`);
  }
  parts.push(`<span class="chip">threshold ${fx(th, 2)}</span>`);
  return parts.join('');
}

function urlContribCard(explanation, title = 'Why it looks suspicious') {
  return `<section class="card">
    <div class="card-title">${esc(title)} · XGBoost contributions</div>
    ${contribHTML({ title: 'URL features · log-odds, top 6 by |contribution|', note: 'value = raw feature value', items: featureItems(explanation, 6), empty: 'No feature contributions returned for this link.' })}
  </section>`;
}

// Shared feedback buttons: "Report phishing" / "This looks safe" -> pending feedback in the dashboard.
function wireFeedback(root, payload) {
  const buttons = [...root.querySelectorAll('[data-report]')];
  const note = root.querySelector('[data-feedback-note]');
  if (!buttons.length) return;
  buttons.forEach((btn) =>
    btn.addEventListener('click', async () => {
      const verdict = btn.dataset.report;
      buttons.forEach((b) => (b.disabled = true));
      const body = { event_id: payload.eventId, verdict, source: 'extension' };
      if (payload.url) body.url = payload.url;
      if (payload.subject) body.note = `From warning page: ${payload.subject}`.slice(0, 200);
      const r = await send({ type: 'REPORT', payload: body });
      note.hidden = false;
      if (r.ok) {
        note.className = 'status-note c-safe';
        note.textContent = verdict === 'report_phishing' ? `Reported as phishing — pending admin review in the dashboard (feedback #${r.id}).` : `Marked as not phishing — pending admin review in the dashboard (feedback #${r.id}).`;
      } else {
        note.className = 'status-note c-danger';
        note.textContent = r.offline ? 'Service offline — feedback was not saved.' : r.error || 'Could not save feedback.';
        buttons.forEach((b) => (b.disabled = false));
      }
    })
  );
}

function feedbackRowHTML(question) {
  return `<div class="feedback-row">
    <span class="feedback-q">${esc(question)}</span>
    <button type="button" class="btn btn-danger btn-sm" data-report="report_phishing">Report phishing</button>
    <button type="button" class="btn btn-safe btn-sm" data-report="not_phishing">This looks safe</button>
    <span class="status-note" data-feedback-note hidden></span>
  </div>`;
}

function setTitle(text) {
  document.title = `${text} — PhishGuard`;
}

// ---------- variants ----------
function renderWarn(payload) {
  const res = payload.res;
  const th = Number(res.threshold ?? 0.5);
  const q = Number(res.quarantine_threshold ?? 0.75);
  const band = riskBand(res.risk, th, q);
  const tone = 'tone-warn';
  setTitle('Warning — link looks unsafe');
  topMeta.textContent = `PHASE ${(MODE_LABELS[res.mode] || res.mode || '').toUpperCase()} · EVENT #${res.event_id} · RISK ${res.score_pct}%`;
  mainEl.innerHTML = `
    <section class="hero">
      <div class="hero-kicker"><span class="chip chip-warn">Warning</span>${chipsHTML(res, th, q)}${payload.cached ? '<span class="chip">cached verdict</span>' : ''}</div>
      <h1 class="${tone}">This link looks <em>unsafe</em>.</h1>
      <p class="hero-sub">PhishGuard scored this link <strong>before</strong> opening it, and the score is at or above your detection threshold. The page was not loaded. Go back unless you know exactly where this link leads.</p>
    </section>
    <div class="verdict-grid">
      ${gaugeHTML({ risk: res.risk, threshold: th, q, size: 'lg', caption: `risk ${fx(res.risk, 3)} · ${esc(band)} band` })}
      <div class="verdict-side">
        <div class="eyebrow">Link that was not opened</div>
        <div class="url-box" tabindex="0">${esc(payload.url)}</div>
        ${reasonsListHTML(res.reasons)}
        <div class="actions">
          <button type="button" class="btn btn-primary btn-lg" id="btn-back" autofocus>← Go back (safe)</button>
          <button type="button" class="btn btn-lg" id="btn-continue">Continue anyway →</button>
        </div>
      </div>
    </div>
    ${urlContribCard(res.explanation)}
    <section class="card">
      ${feedbackRowHTML('Think this verdict is wrong?')}
    </section>`;
  $('btn-back').addEventListener('click', goBack);
  $('btn-continue').addEventListener('click', () => navigateTo(payload.url));
  $('btn-back').focus();
  wireFeedback(mainEl, { eventId: res.event_id, url: payload.url });
}

function renderBlocked(payload) {
  const res = payload.res;
  const th = Number(res.threshold ?? 0.5);
  const q = Number(res.quarantine_threshold ?? 0.75);
  const band = riskBand(res.risk, th, q);
  setTitle('Blocked — link quarantined');
  topMeta.textContent = `PHASE ${(MODE_LABELS[res.mode] || res.mode || '').toUpperCase()} · EVENT #${res.event_id} · RISK ${res.score_pct}%`;
  let host = '';
  try {
    host = new URL(payload.url).hostname;
  } catch {
    host = 'unknown host';
  }
  mainEl.innerHTML = `
    <section class="hero">
      <div class="hero-kicker"><span class="chip chip-danger">Blocked · quarantine</span>${chipsHTML(res, th, q)}${payload.cached ? '<span class="chip">cached verdict</span>' : ''}</div>
      <h1 class="tone-danger">This link was <em>blocked</em>.</h1>
      <p class="hero-sub">The link you clicked scored <strong>${esc(pct(res.risk, 1))}</strong> — inside the quarantine band (≥ ${fx(q, 2)}) — so it was never opened. The address is hidden until you deliberately reveal it.</p>
    </section>
    <div class="verdict-grid">
      ${gaugeHTML({ risk: res.risk, threshold: th, q, size: 'lg', caption: `risk ${fx(res.risk, 3)} · ${esc(band)} band` })}
      <div class="verdict-side">
        <div class="eyebrow">Blocked destination</div>
        <div class="url-box is-danger" tabindex="0">Host hidden · ${esc(host.length > 0 ? 'quarantined link' : 'unknown')} · event #${res.event_id}</div>
        ${reasonsListHTML(res.reasons)}
        <div class="actions">
          <button type="button" class="btn btn-primary btn-lg" id="btn-back" autofocus>← Go back (safe)</button>
          <button type="button" class="btn btn-danger btn-lg" id="btn-reveal">Ignore warning and continue (unsafe)</button>
        </div>
      </div>
    </div>
    <section class="reveal-box" id="reveal-box" hidden>
      <div class="reveal-label">Revealed link — only open this if you are certain</div>
      <div class="url-box is-danger" tabindex="0">${esc(payload.url)}</div>
      <p>Quarantine blocks links scoring at or above ${fx(q, 2)}. Continuing bypasses the block for this tab only; the event stays logged in your dashboard.</p>
      <div class="row row-wrap">
        <button type="button" class="btn btn-danger-solid btn-sm" id="btn-open-anyway">Open ${esc(host || 'link')} anyway (unsafe)</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-keep-blocked">Keep it blocked</button>
      </div>
    </section>
    ${urlContribCard(res.explanation)}
    <section class="card">
      ${feedbackRowHTML('Was this a false positive?')}
    </section>`;
  $('btn-back').addEventListener('click', goBack);
  $('btn-back').focus();
  $('btn-reveal').addEventListener('click', () => {
    const box = $('reveal-box');
    box.hidden = false;
    $('btn-reveal').disabled = true;
    $('btn-keep-blocked').focus();
  });
  $('btn-keep-blocked').addEventListener('click', () => {
    $('reveal-box').hidden = true;
    $('btn-reveal').disabled = false;
    $('btn-reveal').focus();
  });
  $('btn-open-anyway').addEventListener('click', () => navigateTo(payload.url));
  wireFeedback(mainEl, { eventId: res.event_id, url: payload.url });
}

function renderResult(payload) {
  const res = payload.res;
  const th = Number(res.threshold ?? 0.5);
  const q = Number(res.quarantine_threshold ?? 0.75);
  setTitle('Scan result');
  topMeta.textContent = `PHASE ${(MODE_LABELS[res.mode] || res.mode || '').toUpperCase()} · EVENT #${res.event_id} · RISK ${res.score_pct}%`;

  if (payload.kind === 'url') {
    mainEl.innerHTML = `
      <section class="hero">
        <div class="hero-kicker"><span class="chip">Context-menu scan</span>${chipsHTML(res, th, q)}</div>
        <h1 class="tone-info">Link <em>result</em>.</h1>
        <p class="hero-sub">Scored on demand by your local PhishGuard service. The link was not opened.</p>
      </section>
      <div class="verdict-grid">
        ${gaugeHTML({ risk: res.risk, threshold: th, q, size: 'lg', caption: `risk ${fx(res.risk, 3)} · ${esc(riskBand(res.risk, th, q))} band` })}
        <div class="verdict-side">
          <div class="eyebrow">Checked link</div>
          <div class="url-box" tabindex="0">${esc(payload.url)}</div>
          ${reasonsListHTML(res.reasons)}
          <div class="actions">
            <button type="button" class="btn btn-primary btn-lg" id="btn-close" autofocus>Close tab</button>
            <button type="button" class="btn btn-lg" id="btn-open">Open link →</button>
          </div>
        </div>
      </div>
      ${urlContribCard(res.explanation, 'Why it scored this way')}
      <section class="card">${feedbackRowHTML('Do you agree with this verdict?')}</section>`;
    $('btn-close').addEventListener('click', goBack);
    $('btn-open').addEventListener('click', () => navigateTo(payload.url));
    $('btn-close').focus();
    wireFeedback(mainEl, { eventId: res.event_id, url: payload.url });
    return;
  }

  // email result (selected text)
  const links = res.links || [];
  const worst = links.length ? links.reduce((a, b) => (b.p > a.p ? b : a), links[0]) : null;
  const linksHTML = links.length
    ? `<section class="card">
        <div class="card-title">Extracted links · ${links.length} · p_url = max</div>
        <table class="link-table">
          <thead><tr><th>Link</th><th class="right">p_url</th><th>Top positive features</th></tr></thead>
          <tbody>${links
            .map((l) => {
              const top = (l.explanation || []).filter((e) => e.contribution > 0).slice(0, 2).map((e) => `${e.feature} ${e.contribution > 0 ? '+' : ''}${e.contribution.toFixed(2)}`).join(' · ') || '—';
              return `<tr><td class="u">${esc(truncateMiddle(l.url, 70))}</td><td class="right ${l.p >= th ? 'c-danger' : 'c-warn'}">${pct(l.p, 1)}</td><td class="mono faint">${esc(top)}</td></tr>`;
            })
            .join('')}</tbody>
        </table>
      </section>`
    : '';
  const formula = res.has_link
    ? `risk = ${fx(res.w, 2)} × p_text ${fx(res.p_text, 4)} + ${fx(1 - res.w, 2)} × p_url ${fx(res.p_url, 4)} = ${fx(res.risk, 4)}`
    : `no link → risk = p_text = ${fx(res.p_text, 4)}`;
  mainEl.innerHTML = `
    <section class="hero">
      <div class="hero-kicker"><span class="chip">Context-menu scan · email text</span>${chipsHTML(res, th, q)}</div>
      <h1 class="tone-info">Email <em>result</em>.</h1>
      <p class="hero-sub">Scored on demand by your local PhishGuard service: text model fused with the link model (w = ${fx(res.w, 2)}).</p>
    </section>
    <div class="verdict-grid">
      ${gaugeHTML({ risk: res.risk, threshold: th, q, size: 'lg', caption: `risk ${fx(res.risk, 3)} · ${esc(riskBand(res.risk, th, q))} band` })}
      <div class="verdict-side">
        <div class="formula">${esc(formula)}</div>
        ${reasonsListHTML(res.reasons)}
        <div class="actions">
          <button type="button" class="btn btn-primary btn-lg" id="btn-close" autofocus>Close tab</button>
        </div>
      </div>
    </div>
    <div class="two-col">
      <section class="card">
        <div class="card-title">Text signals · coefficient × TF-IDF</div>
        ${contribHTML({ title: 'Top 6 each way · log-odds', items: textSignalItems(res.text_signals, 6), empty: 'No tokens with non-zero weight.' })}
      </section>
      <section class="card">
        <div class="card-title">Scanned text${payload.subject ? ' · subject' : ''}</div>
        ${payload.subject ? `<div class="eyebrow mb-2" style="text-transform:none;letter-spacing:.02em;color:var(--text)">${esc(payload.subject)}</div>` : ''}
        <div class="email-quote" tabindex="0">${esc(payload.text || '')}</div>
      </section>
    </div>
    ${linksHTML}
    ${worst ? urlContribCard(worst.explanation, 'URL features · worst link') : ''}
    <section class="card">${feedbackRowHTML('Do you agree with this verdict?')}</section>`;
  $('btn-close').addEventListener('click', goBack);
  $('btn-close').focus();
  wireFeedback(mainEl, { eventId: res.event_id, subject: payload.subject });
}

function renderError(payload) {
  setTitle('Check failed');
  topMeta.textContent = 'SERVICE UNAVAILABLE';
  mainEl.innerHTML = `
    <section class="hero">
      <div class="hero-kicker"><span class="chip chip-danger">Not checked</span></div>
      <h1 class="tone-danger">PhishGuard could not <em>check</em> this.</h1>
      <p class="hero-sub">The local service did not answer, so nothing was scored. Link guard fails open: normal browsing continues while the service is offline.</p>
    </section>
    ${errorNoteHTML({ offline: payload.offline !== false, message: payload.error })}
    <div class="actions">
      <button type="button" class="btn btn-primary btn-lg" id="btn-close" autofocus>Close tab</button>
    </div>`;
  $('btn-close').addEventListener('click', goBack);
  $('btn-close').focus();
}

function renderExpired() {
  setTitle('Warning expired');
  topMeta.textContent = 'NO PENDING CHECK';
  mainEl.innerHTML = `
    <section class="hero">
      <div class="hero-kicker"><span class="chip">Expired</span></div>
      <h1 class="tone-info">This warning has <em>expired</em>.</h1>
      <p class="hero-sub">Warning pages are one-time. Click the link again (or rescan it from the popup) to run a fresh check.</p>
    </section>
    <div class="actions"><button type="button" class="btn btn-primary btn-lg" id="btn-close" autofocus>Close tab</button></div>`;
  $('btn-close').addEventListener('click', goBack);
  $('btn-close').focus();
}

// ---------- boot ----------
(async function boot() {
  const token = new URLSearchParams(location.search).get('token');
  let payload = null;
  if (token) {
    try {
      const key = `pgw_${token}`;
      const data = await chrome.storage.session.get(key);
      payload = data[key] || null;
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    renderExpired();
    return;
  }
  const createdAt = Number(payload.createdAt) || Date.now();
  if (Date.now() - createdAt > 30 * 60 * 1000) {
    renderExpired();
    return;
  }
  switch (payload.variant) {
    case 'warn':
      renderWarn(payload);
      break;
    case 'blocked':
      renderBlocked(payload);
      break;
    case 'result':
      renderResult(payload);
      break;
    default:
      renderError(payload);
  }
})();

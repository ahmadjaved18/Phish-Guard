// 06 Scan — Playground: URL + email live scoring panels with example chips and verdict cards.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import {
  ACTION_HINTS, actionLabel, chipClassForAction, featureLabel, fx, pct, riskBand, signed, truncateMiddle, SUGGESTED_LABELS,
} from '../core/format.js';
import { riskGauge } from '../components/riskGauge.js';
import { contribGroup, featureItems, textSignalItems } from '../components/contributions.js';

const URL_EXAMPLES = [
  { label: 'safe · https', url: 'https://www.google.com/' },
  { label: 'plain http', url: 'http://neverssl.com/' },
  { label: 'IP host + @', url: 'http://192.168.1.5/login/verify-account@paypal.com?user=admin' },
];

const EMAIL_EXAMPLES = [
  {
    label: 'classic phishing',
    subject: 'Account suspended — verify now',
    text: 'URGENT: Your account has been suspended. Click the link below to verify your password and billing information immediately or lose access. Free offer: claim your money now! http://paypal-secure-login.account-verify.example.tk/verify?id=99',
  },
  {
    label: 'legitimate email',
    subject: 'Meeting notes',
    text: 'Hi team, please find the meeting notes attached. We reviewed the quarterly budget and agreed on the timeline for the next release. Let me know if you have any questions. Thanks, Sarah',
  },
];

export async function scanView(root, ctx) {
  root.innerHTML = `
    <div class="grid-main-even">
      <section class="card" aria-label="Scan a URL">
        <div class="card-head">
          <span class="card-title">URL scan</span>
          <span class="card-note">Standalone URL model · 27 string features</span>
        </div>
        <form class="scan-form" data-url-form novalidate>
          <label class="field">
            <span class="field-label">URL</span>
            <input class="input mono" data-url-input type="url" inputmode="url" placeholder="https://example.com/login" autocomplete="off" spellcheck="false"/>
          </label>
          <div class="row row-wrap">
            <button class="btn btn-primary" type="submit" data-url-submit>${icon('zap', 14)} Scan URL</button>
            <span class="field-error" data-url-error hidden></span>
          </div>
        </form>
        <div class="example-chips mt-3">
          <span class="eyebrow">Try</span>
          ${URL_EXAMPLES.map((ex, i) => `<button type="button" class="example-chip" data-url-example="${i}">${esc(ex.label)}</button>`).join('')}
        </div>
      </section>

      <section class="card" aria-label="Scan an email">
        <div class="card-head">
          <span class="card-title">Email scan</span>
          <span class="card-note">TF-IDF + LR text model fused with link model (w = 0.80)</span>
        </div>
        <form class="scan-form" data-email-form novalidate>
          <label class="field">
            <span class="field-label">Subject <span class="faint">· optional, scored with the text</span></span>
            <input class="input" data-email-subject type="text" placeholder="e.g. Invoice overdue" maxlength="200" autocomplete="off"/>
          </label>
          <label class="field">
            <span class="field-label">Email text</span>
            <textarea class="textarea" data-email-text rows="5" placeholder="Paste the email body — links inside are extracted and scored too…"></textarea>
          </label>
          <div class="row row-wrap">
            <button class="btn btn-primary" type="submit" data-email-submit>${icon('zap', 14)} Scan email</button>
            <span class="field-error" data-email-error hidden></span>
          </div>
        </form>
        <div class="example-chips mt-3">
          <span class="eyebrow">Try</span>
          ${EMAIL_EXAMPLES.map((ex, i) => `<button type="button" class="example-chip" data-email-example="${i}">${esc(ex.label)}</button>`).join('')}
        </div>
      </section>
    </div>
    <div data-scan-result></div>`;

  const resultHost = root.querySelector('[data-scan-result]');
  const settings = store.get('settings') || (await api.get('/api/settings'));
  paintPlaceholder(resultHost);

  // ---------- URL ----------
  const urlForm = root.querySelector('[data-url-form]');
  const urlInput = root.querySelector('[data-url-input]');
  const urlError = root.querySelector('[data-url-error]');
  const urlSubmit = root.querySelector('[data-url-submit]');

  function resetError(errEl, input) {
    errEl.hidden = true;
    errEl.textContent = '';
    input?.classList.remove('is-invalid');
  }
  function showError(errEl, input, message) {
    errEl.textContent = message;
    errEl.hidden = false;
    input?.classList.add('is-invalid');
    input?.focus();
  }

  async function scanUrl(rawUrl) {
    const url = String(rawUrl || '').trim();
    resetError(urlError, urlInput);
    if (!url) return showError(urlError, urlInput, 'Enter a URL to scan.');
    if (!/^https?:\/\/\S+$/i.test(url)) return showError(urlError, urlInput, 'URL must start with http:// or https://');
    urlSubmit.disabled = true;
    urlSubmit.textContent = 'Scoring…';
    resultHost.innerHTML = '<section class="card"><span class="skel skel-card" style="height:220px"></span></section>';
    try {
      const res = await api.post('/api/score/url', { url, source: 'dashboard-scan' });
      renderUrlResult(resultHost, res, settings);
    } catch (err) {
      paintFailure(resultHost, err, () => scanUrl(url));
      showError(urlError, urlInput, err.message || 'Scan failed.');
    } finally {
      urlSubmit.disabled = false;
      urlSubmit.innerHTML = `${icon('zap', 14)} Scan URL`;
    }
  }

  urlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    scanUrl(urlInput.value);
  });
  root.querySelectorAll('[data-url-example]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const ex = URL_EXAMPLES[Number(btn.dataset.urlExample)];
      urlInput.value = ex.url;
      scanUrl(ex.url);
    })
  );

  // ---------- Email ----------
  const emailForm = root.querySelector('[data-email-form]');
  const emailSubject = root.querySelector('[data-email-subject]');
  const emailText = root.querySelector('[data-email-text]');
  const emailError = root.querySelector('[data-email-error]');
  const emailSubmit = root.querySelector('[data-email-submit]');

  async function scanEmail(text, subject) {
    const body = String(text || '').trim();
    resetError(emailError, emailText);
    if (!body) return showError(emailError, emailText, 'Paste the email text to scan.');
    emailSubmit.disabled = true;
    emailSubmit.textContent = 'Scoring…';
    resultHost.innerHTML = '<section class="card"><span class="skel skel-card" style="height:220px"></span></section>';
    try {
      const payload = { text: body, source: 'dashboard-scan' };
      const subj = String(subject || '').trim();
      if (subj) payload.subject = subj;
      const res = await api.post('/api/score/email', payload);
      renderEmailResult(resultHost, res, settings);
    } catch (err) {
      paintFailure(resultHost, err, () => scanEmail(body, subject));
      showError(emailError, emailText, err.message || 'Scan failed.');
    } finally {
      emailSubmit.disabled = false;
      emailSubmit.innerHTML = `${icon('zap', 14)} Scan email`;
    }
  }

  emailForm.addEventListener('submit', (e) => {
    e.preventDefault();
    scanEmail(emailText.value, emailSubject.value);
  });
  root.querySelectorAll('[data-email-example]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const ex = EMAIL_EXAMPLES[Number(btn.dataset.emailExample)];
      emailSubject.value = ex.subject;
      emailText.value = ex.text;
      scanEmail(ex.text, ex.subject);
    })
  );

  // ---------- deep links (#/scan?url=... or #/scan?text=...) ----------
  const qUrl = ctx.query.get('url');
  const qText = ctx.query.get('text');
  if (qUrl) {
    urlInput.value = qUrl;
    scanUrl(qUrl);
  } else if (qText) {
    const qSubject = ctx.query.get('subject') || '';
    emailSubject.value = qSubject;
    emailText.value = qText;
    scanEmail(qText, qSubject);
  }
}

function paintPlaceholder(host) {
  host.innerHTML = `<div class="scan-placeholder">
    <div class="serif">Run a scan to see the verdict</div>
    <div class="small">Every score is logged as an event and explained with real model contributions — nothing here is decorative.</div>
  </div>`;
}

function paintFailure(host, err, retry) {
  host.innerHTML = `<div class="error-box" role="alert">
    <div class="eyebrow">Scan failed</div>
    <div class="title">${esc(err.message || 'Request failed')}</div>
    <div class="card-note">Check that the local service is running on <span class="mono">127.0.0.1:8000</span>, then try again.</div>
    <div class="mt-2"><button type="button" class="btn btn-sm" data-retry>${icon('refresh', 12)} Retry</button></div>
  </div>`;
  host.querySelector('[data-retry]')?.addEventListener('click', retry);
}

function headerHTML(res, type, settings) {
  const threshold = Number(res.threshold ?? settings.threshold);
  const q = Number(store.get('settings')?.quarantine_threshold ?? settings.quarantine_threshold);
  const band = riskBand(res.risk, threshold, q);
  const flagged = res.risk >= threshold;
  const formula =
    type === 'email'
      ? res.has_link
        ? `risk = ${fx(res.w, 2)} × p_text ${fx(res.p_text, 4)} + ${fx(1 - res.w, 2)} × p_url ${fx(res.p_url, 4)} = ${fx(res.risk, 4)}`
        : `no link → risk = p_text = ${fx(res.p_text, 4)}`
      : `p_url = risk = ${fx(res.risk, 4)}`;
  const headline = type === 'url' ? (flagged ? 'This link looks unsafe' : 'No strong signals on this link') : flagged ? 'This email looks like phishing' : 'No strong phishing signals';
  const bandLabel = band === 'safe' ? 'Below threshold' : band === 'warn' ? 'Warn band' : 'Quarantine band';
  const chips = `
    <span class="chip ${band === 'danger' ? 'chip-danger' : band === 'warn' ? 'chip-warn' : 'chip-safe'}">${bandLabel}</span>
    <span class="chip ${chipClassForAction(res.action)}" title="${esc(ACTION_HINTS[res.action] || '')}">Action · ${esc(actionLabel(res.action))}</span>
    ${res.action === 'logged' && res.suggested_action !== 'deliver' ? `<span class="chip">Would · ${esc(SUGGESTED_LABELS[res.suggested_action] || res.suggested_action)}</span>` : ''}
    <span class="chip">threshold ${fx(threshold, 2)}</span>`;
  const reasons = (res.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('');
  return {
    threshold,
    q,
    band,
    infoHTML: `
      <div class="row row-wrap">${chips}</div>
      <div class="verdict-headline ${band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe'}">${esc(headline)}</div>
      <div class="formula">${esc(formula)}</div>
      ${reasons ? `<ul class="reasons">${reasons}</ul>` : ''}
      <div class="row row-wrap">
        <a class="link-btn" href="#/quarantine?event=${res.event_id}">Logged as event #${res.event_id} — open full report ${icon('chevron-right', 13)}</a>
      </div>`,
  };
}

function verdictCard(infoHTML, gauge) {
  const card = document.createElement('section');
  card.className = 'card';
  card.setAttribute('aria-label', 'Scan verdict');
  card.innerHTML = `<div class="detail-top"><div data-gauge-slot></div><div class="verdict-info">${infoHTML}</div></div><div data-scan-contribs class="mt-5"></div>`;
  card.querySelector('[data-gauge-slot]').replaceChildren(gauge);
  return card;
}

function linksBreakdown(links) {
  if (!links.length) return '';
  const worst = links.reduce((a, b) => (b.p > a.p ? b : a), links[0]);
  const rows = links
    .map((l) => {
      const top = (l.explanation || []).filter((e) => e.contribution > 0).slice(0, 2).map((e) => `${featureLabel(e.feature)} ${signed(e.contribution, 2)}`).join(' · ') || '—';
      return `<tr><td><span class="cell-url" title="${esc(l.url)}">${esc(truncateMiddle(l.url, 48))}</span></td><td class="right mono xs">${pct(l.p, 1)}</td><td><span class="mono xs muted">${esc(top)}</span></td></tr>`;
    })
    .join('');
  return `<div class="contrib-group">
      <div class="contrib-head"><span class="contrib-title">Extracted links · scored by fusion link model</span><span class="contrib-note">${links.length} link(s) · p_url = max = ${fx(worst.p, 4)}</span></div>
      <div class="table-wrap"><table class="data compact"><thead><tr><th>Link</th><th class="right">p_url</th><th>Top positive features</th></tr></thead><tbody>${rows}</tbody></table></div>
    </div>
    ${contribGroup({ title: 'URL features · worst link', note: truncateMiddle(worst.url, 46), items: featureItems(worst.explanation), empty: 'No feature contributions returned for this link.' })}`;
}

function renderUrlResult(host, res, settings) {
  const h = headerHTML(res, 'url', settings);
  const gauge = riskGauge({ risk: res.risk, threshold: h.threshold, q: h.q, size: 'lg', caption: `risk ${fx(res.risk, 3)}` });
  const card = verdictCard(h.infoHTML, gauge);
  const contribs = card.querySelector('[data-scan-contribs]');
  contribs.innerHTML = contribGroup({ title: 'URL features · XGBoost pred_contribs', note: 'log-odds space · top 6 by |contribution|', items: featureItems(res.explanation), empty: 'No feature contributions returned for this URL.' });
  host.replaceChildren(card);
}

function renderEmailResult(host, res, settings) {
  const h = headerHTML(res, 'email', settings);
  const gauge = riskGauge({ risk: res.risk, threshold: h.threshold, q: h.q, size: 'lg', caption: `risk ${fx(res.risk, 3)}` });
  const card = verdictCard(h.infoHTML, gauge);
  const contribs = card.querySelector('[data-scan-contribs]');
  contribs.innerHTML = `
    ${contribGroup({ title: 'Text signals · LR coefficient × TF-IDF', note: 'log-odds, top 6 each way', items: textSignalItems(res.text_signals), empty: 'No tokens with non-zero weight in this text.' })}
    ${linksBreakdown(res.links || [])}`;
  host.replaceChildren(card);
}

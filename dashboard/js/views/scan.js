// Scan: a link, pasted email text, a saved email file, or a QR code. The verdict sits beside the form.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { esc } from '../core/dom.js';
import { replaceQuery } from '../core/router.js';
import { icon } from '../core/icons.js';
import {
  ACTION_HINTS, actionLabel, chipClassForAction, featureLabel, fx, pct, riskBand, riskFormula, signed, truncateMiddle, SUGGESTED_LABELS,
} from '../core/format.js';
import { riskGauge } from '../components/riskGauge.js';
import { dropzoneHTML, mountDropzone } from '../components/dropzone.js';
import { linkFromQr, readQrCamera, readQrImage } from '../core/qr.js';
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

const FILE_EXAMPLES = [
  { label: 'fake PayPal email', path: 'assets/samples/fake-paypal.eml' },
  { label: 'library notice', path: 'assets/samples/library-notice.eml' },
];
const QR_EXAMPLE = 'assets/samples/fake-parking-qr.png';

const TABS = [
  { id: 'link', label: 'Link', icon: 'link' },
  { id: 'email', label: 'Email text', icon: 'mail' },
  { id: 'file', label: 'Email file', icon: 'file' },
  { id: 'qr', label: 'QR code', icon: 'qr' },
];

const chips = (list, attr) => list.map((ex, i) => `<button type="button" class="example-chip" ${attr}="${i}">${esc(ex.label)}</button>`).join('');

export async function scanView(root, ctx) {
  root.innerHTML = `
    <div class="tabbar" role="tablist" aria-label="What to scan">
      ${TABS.map((x) => `<button type="button" role="tab" id="tab-${x.id}" aria-controls="pane-${x.id}" data-tab="${x.id}">${icon(x.icon, 17)}<span>${x.label}</span></button>`).join('')}
    </div>
    <div class="grid-main-even">
      <div>
        <section class="card" role="tabpanel" id="pane-link" aria-labelledby="tab-link" data-tabpane="link">
          <form class="scan-form" data-url-form novalidate>
            <label class="field">
              <span class="field-label">Link to check</span>
              <input class="input mono lab-input" data-url-input type="url" inputmode="url" placeholder="https://example.com/login" autocomplete="off" spellcheck="false"/>
            </label>
            <div class="row row-wrap">
              <button class="btn btn-primary" type="submit" data-url-submit>${icon('zap', 14)} Scan link</button>
              <span class="field-error" data-url-error role="alert" hidden></span>
            </div>
          </form>
          <div class="example-chips mt-4"><span class="eyebrow">Try</span>${chips(URL_EXAMPLES, 'data-url-example')}</div>
          <p class="card-hint mt-3">The link is judged by its address alone. PhishGuard does not open it.</p>
        </section>

        <section class="card" role="tabpanel" id="pane-email" aria-labelledby="tab-email" data-tabpane="email" hidden>
          <form class="scan-form" data-email-form novalidate>
            <label class="field">
              <span class="field-label">Subject <span class="faint">(optional)</span></span>
              <input class="input" data-email-subject type="text" placeholder="e.g. Invoice overdue" maxlength="200" autocomplete="off"/>
            </label>
            <label class="field">
              <span class="field-label">Email text</span>
              <textarea class="textarea" data-email-text rows="9" placeholder="Paste the email here. Links in it are checked too."></textarea>
            </label>
            <div class="row row-wrap">
              <button class="btn btn-primary" type="submit" data-email-submit>${icon('zap', 14)} Scan email</button>
              <span class="field-error" data-email-error role="alert" hidden></span>
            </div>
          </form>
          <div class="example-chips mt-4"><span class="eyebrow">Try</span>${chips(EMAIL_EXAMPLES, 'data-email-example')}</div>
        </section>

        <section class="card" role="tabpanel" id="pane-file" aria-labelledby="tab-file" data-tabpane="file" hidden>
          ${dropzoneHTML({ name: 'eml', iconName: 'mail', title: 'Drop an email file here, or click to choose', note: '.eml, up to 10 MB', accept: '.eml,message/rfc822' })}
          <span class="field-error mt-2" data-eml-error role="alert" hidden></span>
          <div class="example-chips mt-4"><span class="eyebrow">Try</span>${chips(FILE_EXAMPLES, 'data-eml-example')}</div>
          <p class="card-hint mt-3">Checks the sender, reply address, hidden links and attachments as well as the wording. In Gmail, open the email, choose the three dots, then <strong>Download message</strong>. The file is not saved.</p>
        </section>

        <section class="card" role="tabpanel" id="pane-qr" aria-labelledby="tab-qr" data-tabpane="qr" hidden>
          ${dropzoneHTML({ name: 'qr', iconName: 'qr', title: 'Drop a picture of a QR code, or click to choose', note: 'You can also paste a screenshot with Ctrl+V', accept: 'image/*' })}
          <video class="qr-video mt-3" data-video muted playsinline hidden></video>
          <div class="row row-wrap mt-3">
            <button type="button" class="btn" data-camera>${icon('camera', 15)} <span>Use the camera</span></button>
            <button type="button" class="example-chip" data-qr-example>try a fake parking code</button>
          </div>
          <span class="field-error mt-2" data-qr-error role="alert" hidden></span>
          <div class="qr-found mt-3" data-qr-found hidden></div>
          <p class="card-hint mt-3">The picture stays in this browser. Only the link inside the code is scored.</p>
        </section>
      </div>
      <div data-scan-result aria-live="polite"></div>
    </div>`;

  const resultHost = root.querySelector('[data-scan-result]');
  const settings = store.get('settings') || (await api.get('/api/settings'));
  paintPlaceholder(resultHost);

  // All tabs share one result panel. Only the newest scan may write to it.
  let scanRun = 0;
  function beginScan() {
    const run = ++scanRun;
    return () => run === scanRun;
  }
  async function loadExample(path, use, errEl) {
    const isCurrent = beginScan();
    resetError(errEl);
    try {
      const res = await fetch(path);
      if (!res.ok) throw new Error(`status ${res.status}`);
      const blob = await res.blob();
      if (isCurrent()) use(blob);
    } catch {
      if (!isCurrent()) return;
      paintPlaceholder(resultHost);
      showError(errEl, null, 'The example could not be loaded. Check that PhishGuard is running, then try again.');
    }
  }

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
    if (!url) return showError(urlError, urlInput, 'Enter a link to scan.');
    if (!/^https?:\/\/\S+$/i.test(url)) return showError(urlError, urlInput, 'Start the link with http:// or https://');
    const isCurrent = beginScan();
    urlSubmit.disabled = true;
    urlSubmit.textContent = 'Scoring…';
    resultHost.innerHTML = '<section class="card"><span class="skel skel-card" style="height:220px"></span></section>';
    try {
      const res = await api.post('/api/score/url', { url, source: 'dashboard-scan' });
      if (isCurrent()) renderUrlResult(resultHost, res, settings);
    } catch (err) {
      if (!isCurrent()) return;
      paintFailure(resultHost, err, () => scanUrl(url));
      showError(urlError, urlInput, err.message || 'Scan failed.');
    } finally {
      urlSubmit.disabled = false;
      urlSubmit.innerHTML = `${icon('zap', 14)} Scan link`;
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
    const isCurrent = beginScan();
    emailSubmit.disabled = true;
    emailSubmit.textContent = 'Scoring…';
    resultHost.innerHTML = '<section class="card"><span class="skel skel-card" style="height:220px"></span></section>';
    try {
      const payload = { text: body, source: 'dashboard-scan' };
      const subj = String(subject || '').trim();
      if (subj) payload.subject = subj;
      const res = await api.post('/api/score/email', payload);
      if (isCurrent()) renderEmailResult(resultHost, res, settings);
    } catch (err) {
      if (!isCurrent()) return;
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

  // ---------- email file ----------
  const emlError = root.querySelector('[data-eml-error]');
  async function scanFile(file) {
    const isCurrent = beginScan();
    resetError(emlError);
    resultHost.innerHTML = '<section class="card"><span class="skel skel-card" style="height:220px"></span></section>';
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('The file is larger than 10 MB.');
      const res = await api.upload('/api/lab/email-file', file, 'message/rfc822');
      if (isCurrent()) renderFileResult(resultHost, res, settings);
    } catch (err) {
      if (!isCurrent()) return;
      paintPlaceholder(resultHost);
      showError(emlError, null, err.message || 'The file could not be read.');
    }
  }
  mountDropzone(root, 'eml', scanFile);
  root.querySelectorAll('[data-eml-example]').forEach((btn) =>
    btn.addEventListener('click', () => loadExample(FILE_EXAMPLES[btn.dataset.emlExample].path, scanFile, emlError))
  );

  // ---------- QR code ----------
  const qrError = root.querySelector('[data-qr-error]');
  const qrFound = root.querySelector('[data-qr-found]');
  const video = root.querySelector('[data-video]');
  const cameraBtn = root.querySelector('[data-camera]');
  let stopCamera = null;
  let cameraRun = 0;

  function endCamera() {
    cameraRun += 1; // a camera that is still starting must not switch on later
    stopCamera?.();
    stopCamera = null;
    video.hidden = true;
    cameraBtn.querySelector('span').textContent = 'Use the camera';
  }
  function useQrText(text) {
    endCamera();
    const link = linkFromQr(text);
    qrFound.hidden = false;
    qrFound.innerHTML = `<div class="eyebrow">This code ${link ? 'opens' : 'contains'}</div><div class="mono wrap-any">${esc(text.slice(0, 600))}</div>`;
    if (link) scanUrl(link);
    else {
      paintPlaceholder(resultHost);
      showError(qrError, null, 'This code holds text, not a web link, so there is nothing to score.');
    }
  }
  async function scanPicture(blob) {
    const isCurrent = beginScan();
    paintPlaceholder(resultHost); // an earlier verdict must not look like the answer for this picture
    endCamera();
    resetError(qrError);
    qrFound.hidden = true;
    try {
      const text = await readQrImage(blob);
      if (!isCurrent()) return;
      if (text) useQrText(text);
      else showError(qrError, null, 'No QR code found. Try a sharper picture with the whole code in view.');
    } catch {
      if (isCurrent()) showError(qrError, null, 'That file could not be opened as a picture.');
    }
  }
  mountDropzone(root, 'qr', scanPicture);
  root.querySelector('[data-qr-example]').addEventListener('click', () => loadExample(QR_EXAMPLE, scanPicture, qrError));
  cameraBtn.addEventListener('click', async () => {
    if (!video.hidden) return endCamera();
    beginScan();
    paintPlaceholder(resultHost);
    resetError(qrError);
    qrFound.hidden = true;
    video.hidden = false;
    cameraBtn.querySelector('span').textContent = 'Stop the camera';
    const run = ++cameraRun;
    try {
      const stop = await readQrCamera(video, useQrText);
      if (run === cameraRun) stopCamera = stop;
      else stop();
    } catch {
      if (run !== cameraRun) return;
      endCamera();
      showError(qrError, null, 'The camera is not available. Allow camera access, or use a picture instead.');
    }
  });
  const onPaste = (e) => {
    if (root.querySelector('[data-tabpane="qr"]').hidden) return;
    const picture = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (picture) scanPicture(picture);
  };
  document.addEventListener('paste', onPaste);

  // ---------- tabs ----------
  function showTab(id) {
    root.querySelectorAll('[data-tab]').forEach((b) => {
      const on = b.dataset.tab === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    root.querySelectorAll('[data-tabpane]').forEach((p) => (p.hidden = p.dataset.tabpane !== id));
    if (id !== 'qr') endCamera();
  }
  const tabbar = root.querySelector('.tabbar');
  tabbar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    beginScan(); // drops a scan that is still running on the other tab
    showTab(btn.dataset.tab);
    paintPlaceholder(resultHost);
    replaceQuery({ tab: btn.dataset.tab });
  });
  tabbar.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const all = [...tabbar.children];
    const to = all[(all.indexOf(document.activeElement) + step + all.length) % all.length];
    to.focus();
    to.click();
  });

  // ---------- deep links (#/scan?url=..., ?text=... or ?tab=...) ----------
  const qUrl = ctx.query.get('url');
  const qText = ctx.query.get('text');
  const qTab = ctx.query.get('tab');
  showTab(qText ? 'email' : !qUrl && TABS.some((x) => x.id === qTab) ? qTab : 'link');
  if (qUrl) {
    urlInput.value = qUrl;
    scanUrl(qUrl);
  } else if (qText) {
    const qSubject = ctx.query.get('subject') || '';
    emailSubject.value = qSubject;
    emailText.value = qText;
    scanEmail(qText, qSubject);
  }
  return () => {
    beginScan();
    endCamera();
    document.removeEventListener('paste', onPaste);
  };
}

function paintPlaceholder(host) {
  host.innerHTML = `<div class="scan-placeholder">
    <div class="serif">The verdict appears here</div>
    <div class="small">You will see a risk score, the reasons behind it, and what to do next.</div>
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

const ADVICE = {
  url: ['Do not open it. If it claims to be from a company you use, type that company’s address yourself or open its app.', 'A low score is not proof. Do not enter a password on a page you reached from an unexpected message.'],
  email: ['Do not click its links, open its attachments or reply. Contact the sender another way if you need to check.', 'A low score is not proof. If the email asks for money or a password, check with the sender another way.'],
};
const adviceHTML = (type, flagged) => `<div class="advice ${flagged ? 'is-danger' : ''}">${icon(flagged ? 'alert' : 'info', 17)}<span><strong>What to do.</strong> ${ADVICE[type][flagged ? 0 : 1]}</span></div>`;

const FINDING_ICONS = { danger: ['alert', 'c-danger'], warn: ['alert', 'c-warn'], info: ['info', 'c-muted'], ok: ['check', 'c-safe'] };

function renderFileResult(host, res, settings) {
  const threshold = Number(res.threshold ?? settings.threshold);
  const q = Number(res.quarantine_threshold ?? settings.quarantine_threshold);
  const worst = res.findings[0]?.level;
  const [headline, tone] = res.model_flagged
    ? ['This email looks like phishing', 'c-danger']
    : worst === 'danger'
      ? ['Ordinary wording, but clear warning signs', 'c-danger']
      : worst === 'warn'
        ? ['Probably fine, but check the points below', 'c-warn']
        : ['No strong phishing signals', 'c-safe'];
  const card = verdictCard(
    `<div class="verdict-headline ${tone}">${headline}</div>
     <dl class="mail-meta"><dt>From</dt><dd>${esc([res.from_name, res.from_address && `<${res.from_address}>`].filter(Boolean).join(' ') || 'not given')}</dd>
       ${res.reply_to ? `<dt>Reply to</dt><dd>${esc(res.reply_to)}</dd>` : ''}<dt>Subject</dt><dd>${esc(res.subject || 'none')}</dd></dl>`,
    riskGauge({ risk: res.risk, threshold, q, size: 'lg', caption: 'wording and links' })
  );
  card.querySelector('[data-scan-contribs]').innerHTML = `
    ${adviceHTML('email', res.flagged)}
    <ul class="findings">${res.findings
      .map((f) => {
        const [name, cls] = FINDING_ICONS[f.level];
        return `<li><span class="${cls}">${icon(name, 18)}</span><div><strong>${esc(f.title)}</strong><p>${esc(f.detail)}</p></div></li>`;
      })
      .join('')}</ul>
    <details class="more"><summary>How the wording and links were scored</summary>
      <div class="formula mt-3">${esc(riskFormula(res, 'email'))}</div>
      ${contribGroup({ title: 'Words that pushed the score', items: textSignalItems(res.text_signals), empty: 'No known words in this email.' })}
      ${linksBreakdown(res.links || [])}</details>`;
  host.replaceChildren(card);
}

function headerHTML(res, type, settings) {
  const threshold = Number(res.threshold ?? settings.threshold);
  const q = Number(store.get('settings')?.quarantine_threshold ?? settings.quarantine_threshold);
  const band = riskBand(res.risk, threshold, q);
  const flagged = res.risk >= threshold;
  const formula = riskFormula(res, type);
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
      ${type === 'email' ? `<div class="formula">${esc(formula)}</div>` : ''}
      ${reasons ? `<ul class="reasons">${reasons}</ul>` : ''}
      ${adviceHTML(type, flagged)}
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
  contribs.innerHTML = contribGroup({ title: 'What pushed the score', note: 'XGBoost contributions, log-odds', items: featureItems(res.explanation), empty: 'No feature contributions returned for this URL.' });
  host.replaceChildren(card);
}

function renderEmailResult(host, res, settings) {
  const h = headerHTML(res, 'email', settings);
  const gauge = riskGauge({ risk: res.risk, threshold: h.threshold, q: h.q, size: 'lg', caption: `risk ${fx(res.risk, 3)}` });
  const card = verdictCard(h.infoHTML, gauge);
  const contribs = card.querySelector('[data-scan-contribs]');
  contribs.innerHTML = `
    ${contribGroup({ title: 'Words that pushed the score', note: 'coefficient × TF-IDF', items: textSignalItems(res.text_signals), empty: 'No tokens with non-zero weight in this text.' })}
    ${linksBreakdown(res.links || [])}`;
  host.replaceChildren(card);
}

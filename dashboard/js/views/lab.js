// 07 Fool the AI: edit a phishing link or email and watch the score move. Nothing here is logged as an event.
import { api } from '../core/api.js';
import { debounce, esc } from '../core/dom.js';
import { fmtNum, pct, riskBand } from '../core/format.js';
import { riskGauge } from '../components/riskGauge.js';
import { contribGroup, featureItems, textSignalItems } from '../components/contributions.js';
import { tableHTML } from '../components/table.js';

const START_LINKS = [
  { label: 'fake PayPal', url: 'http://paypal-secure-login.xyz/verify' },
  { label: 'swapped letter', url: 'http://paypa1.com/' },
  { label: 'random site name', url: 'http://xkqzvmail-update.top/a8Fk2/login.php' },
  { label: 'a real site', url: 'https://github.com/' },
];

const LINK_TRICKS = [
  { id: 'www', label: 'Add www.', apply: (u) => u.replace(/^(https?:\/\/)(www\.)?/i, '$1www.') },
  { id: 'https', label: 'Use https', apply: (u) => u.replace(/^http:/i, 'https:') },
  { id: 'article', label: 'Article-style path', apply: (u) => u.replace(/^(https?:\/\/[^/?#]+).*$/i, '$1/news/2026/how-students-are-learning-online') },
  { id: 'plain', label: 'Drop the path', apply: (u) => u.replace(/^(https?:\/\/[^/?#]+).*$/i, '$1/') },
];

const START_EMAIL = {
  subject: 'Your account has been suspended',
  text: 'Dear customer, we noticed unusual activity. Click the link below to verify your password within 24 hours or your account will be closed: http://account-check.top/login',
};

const EMAIL_TRICKS = [
  { id: 'friendly', label: 'Add friendly words', apply: (e) => ({ ...e, text: `${e.text}\n\nThanks for the notes from the university meeting. The schedule is attached, let me know if you have questions about the project.` }) },
  { id: 'calm', label: 'Remove the urgency', apply: (e) => ({ subject: 'Quick question about your account', text: e.text.replace(/we noticed unusual activity\.?/i, 'hope you are well.').replace(/within 24 hours or your account will be closed/i, 'when you have a minute') }) },
  { id: 'fake', label: 'Link to paypa1.com', apply: (e) => ({ ...e, text: /https?:\/\/\S+/.test(e.text) ? e.text.replace(/https?:\/\/\S+/, 'https://paypa1.com/menu') : `${e.text}\nhttps://paypa1.com/menu` }) },
];

const ATTACK_LABELS = {
  none: 'Phishing link as reported',
  add_www: 'With www. added',
  use_https: 'With https',
  article_path: 'www., https and an article-style path',
};

const COLLECTION_LABELS = {
  original: 'Your original test emails',
  CEAS_08: 'CEAS 2008',
  TREC_07: 'TREC 2007',
  Nazario: 'Nazario phishing',
  Nigerian_Fraud: 'Advance-fee fraud',
  Apache_2026: 'Apache mailing lists, autumn 2026',
};

const chips = (list, attr) => list.map((x, i) => `<button type="button" class="example-chip" ${attr}="${i}">${esc(x.label)}</button>`).join('');
const reasonsHTML = (r) => `<ul class="reasons">${(r || []).slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;

export async function labView(root, ctx) {
  root.innerHTML = `
    <div class="view-lead"><div>
      <div class="view-lead-title">Can you get phishing past it?</div>
      <div class="view-lead-sub">Edit the link or email, or apply a trick. The score updates as you type, and nothing here is saved.</div>
    </div></div>
    <div class="seg lab-seg" role="group" aria-label="What to attack">
      <button type="button" class="is-active" data-mode="link" aria-pressed="true">Link</button>
      <button type="button" data-mode="email" aria-pressed="false">Email</button>
    </div>

    <div data-pane="link">
      <section class="card" aria-label="Edit the link">
        <label class="field"><span class="field-label">Link</span>
          <input class="input mono lab-input" data-link type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000"/></label>
        <span class="field-error" data-link-error role="alert" hidden></span>
        <div class="example-chips mt-3"><span class="eyebrow">Start from</span>${chips(START_LINKS, 'data-start')}</div>
        <div class="example-chips mt-2"><span class="eyebrow">Apply a trick</span>${chips(LINK_TRICKS, 'data-trick')}</div>
      </section>
      <div class="grid-main-even" data-link-result aria-live="polite"></div>
      <section class="card" data-tries-card hidden aria-label="Your attempts">
        <div class="card-head"><span class="card-title">Your attempts</span><button type="button" class="btn btn-sm" data-clear>Clear</button></div>
        <div data-tries></div>
      </section>
    </div>

    <div data-pane="email" hidden>
      <section class="card" aria-label="Edit the email">
        <div class="scan-form">
          <label class="field"><span class="field-label">Subject</span><input class="input" data-subject type="text" maxlength="200" autocomplete="off"/></label>
          <label class="field"><span class="field-label">Email text</span><textarea class="textarea" data-text rows="6" maxlength="20000"></textarea></label>
        </div>
        <div class="example-chips mt-3"><span class="eyebrow">Apply a trick</span>${chips(EMAIL_TRICKS, 'data-email-trick')}<button type="button" class="example-chip" data-email-reset>Start again</button></div>
      </section>
      <div data-email-result aria-live="polite"></div>
    </div>
    <div data-evidence></div>`;

  const $ = (s) => root.querySelector(s);
  const link = $('[data-link]');
  const subject = $('[data-subject]');
  const text = $('[data-text]');
  let seq = 0;
  let tries = [];

  // ---------- link ----------
  function modelCard(title, note, r, res) {
    const band = riskBand(r.risk, res.threshold, res.quarantine_threshold);
    const card = document.createElement('section');
    card.className = 'card';
    card.setAttribute('aria-label', title);
    card.innerHTML = `<div class="card-head"><span class="card-title">${esc(title)}</span><span class="card-note">${esc(note)}</span></div>
      <div class="lab-verdict"><div data-gauge></div><div class="verdict-info">
        <div class="verdict-headline ${band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe'}">${r.flagged ? 'Flagged as phishing' : 'Let through'}</div>
        ${reasonsHTML(r.reasons)}</div></div>
      <div class="mt-3">${contribGroup({ title: 'What pushed the score', items: featureItems(r.explanation).slice(0, 5), empty: 'No single feature stood out.' })}</div>`;
    card.querySelector('[data-gauge]').append(riskGauge({ risk: r.risk, threshold: res.threshold, q: res.quarantine_threshold, size: 'md', animate: false }));
    return card;
  }

  function showLinkError(message) {
    const el = $('[data-link-error]');
    el.hidden = !message;
    el.textContent = message || '';
    link.classList.toggle('is-invalid', !!message);
  }

  function paintTries() {
    $('[data-tries-card]').hidden = !tries.length;
    $('[data-tries]').innerHTML = tableHTML({
      clickable: false,
      columns: [
        { key: 'url', label: 'Link', render: (t) => `<span class="mono xs lab-url">${esc(t.url)}</span>` },
        { key: 'v1', label: 'Original', align: 'right', render: (t) => `<span class="mono ${t.v1.flagged ? 'c-danger' : 'c-safe'}">${pct(t.v1.risk)}</span>` },
        { key: 'v2', label: 'New', align: 'right', render: (t) => `<span class="mono strong ${t.v2.flagged ? 'c-danger' : 'c-safe'}">${pct(t.v2.risk)}</span>` },
      ],
      rows: tries,
    });
  }

  async function scoreLink() {
    const url = link.value.trim();
    const mine = ++seq;
    if (!/^https?:\/\/[^\s/]+\S*$/i.test(url)) {
      showLinkError(url ? 'Start the link with http:// or https:// and leave out spaces.' : 'Type a link to score.');
      return;
    }
    try {
      const res = await api.post('/api/lab/url', { url });
      if (mine !== seq) return; // a newer edit is already being scored
      showLinkError('');
      $('[data-link-result]').replaceChildren(modelCard('Original model', 'trained on the first dataset', res.v1, res), modelCard('New model', 'retrained, with brand and well-known-site rules', res.v2, res));
      if (!tries.length || tries[0].url !== url) tries = [{ url, v1: res.v1, v2: res.v2 }, ...tries].slice(0, 8);
      paintTries();
    } catch (err) {
      if (mine === seq) showLinkError(err.message || 'The link could not be scored.');
    }
  }
  const scoreLinkSoon = debounce(scoreLink, 350);
  const setLink = (url) => {
    link.value = url;
    scoreLinkSoon.cancel();
    scoreLink();
  };
  link.addEventListener('input', scoreLinkSoon);
  root.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => setLink(START_LINKS[b.dataset.start].url)));
  root.querySelectorAll('[data-trick]').forEach((b) => b.addEventListener('click', () => setLink(LINK_TRICKS[b.dataset.trick].apply(link.value.trim()))));
  $('[data-clear]').addEventListener('click', () => {
    tries = [];
    paintTries();
  });

  // ---------- email ----------
  let emailSeq = 0;
  async function scoreEmail() {
    const host = $('[data-email-result]');
    const mine = ++emailSeq;
    if (!text.value.trim()) {
      host.innerHTML = '<div class="scan-placeholder"><div class="serif">Write some email text to score it</div></div>';
      return;
    }
    try {
      const r = await api.post('/api/lab/email', { subject: subject.value.trim() || null, text: text.value });
      if (mine !== emailSeq) return;
      const band = riskBand(r.risk, r.threshold, r.quarantine_threshold);
      host.innerHTML = `<section class="card" aria-label="Email verdict"><div class="lab-verdict"><div data-gauge></div><div class="verdict-info">
          <div class="verdict-headline ${band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe'}">${r.flagged ? 'Flagged as phishing' : 'Let through'}</div>
          ${reasonsHTML(r.reasons)}</div></div>
        <div class="mt-3">${contribGroup({ title: 'Words that pushed the score', items: textSignalItems(r.text_signals), empty: 'No known words in this text.' })}</div></section>`;
      host.querySelector('[data-gauge]').append(riskGauge({ risk: r.risk, threshold: r.threshold, q: r.quarantine_threshold, size: 'md', animate: false }));
    } catch (err) {
      if (mine === emailSeq) host.innerHTML = `<div class="error-box" role="alert"><div class="title">${esc(err.message || 'The email could not be scored.')}</div></div>`;
    }
  }
  const scoreEmailSoon = debounce(scoreEmail, 400);
  const setEmail = (e) => {
    subject.value = e.subject;
    text.value = e.text;
    scoreEmailSoon.cancel();
    scoreEmail();
  };
  subject.addEventListener('input', scoreEmailSoon);
  text.addEventListener('input', scoreEmailSoon);
  root.querySelectorAll('[data-email-trick]').forEach((b) =>
    b.addEventListener('click', () => setEmail(EMAIL_TRICKS[b.dataset.emailTrick].apply({ subject: subject.value, text: text.value })))
  );
  $('[data-email-reset]').addEventListener('click', () => setEmail(START_EMAIL));

  // ---------- mode ----------
  function setMode(mode) {
    root.querySelectorAll('[data-mode]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mode === mode);
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    });
    root.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== mode));
    paintEvidence(mode);
  }
  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // ---------- measured results ----------
  const evidence = await api.get('/api/lab/evidence').catch(() => ({}));
  const cell = (v, good) => (v === undefined ? '<span class="faint">none in set</span>' : `<span class="mono ${good === undefined ? '' : good ? 'c-safe' : 'c-danger'}">${pct(v, 1)}</span>`);

  function paintEvidence(mode) {
    const host = $('[data-evidence]');
    if (mode === 'link' && evidence.url) {
      const u = evidence.url;
      host.innerHTML = `<section class="card" aria-label="Measured results for links">
        <div class="card-head"><span class="card-title">The same tricks, measured</span><span class="card-note">share of phishing links caught</span></div>
        ${tableHTML({
          clickable: false,
          columns: [
            { key: 'name', label: 'Trick' },
            { key: 'a1', label: 'Unseen sites: original', align: 'right', render: (r) => cell(r.a1) },
            { key: 'a2', label: 'Unseen sites: new', align: 'right', render: (r) => cell(r.a2) },
            { key: 'b1', label: 'Later attacks: original', align: 'right', render: (r) => cell(r.b1) },
            { key: 'b2', label: 'Later attacks: new', align: 'right', render: (r) => cell(r.b2) },
          ],
          rows: [
            ...Object.keys(ATTACK_LABELS).map((k) => ({ name: ATTACK_LABELS[k], a1: u.attacks.test[k].v1, a2: u.attacks.test[k].v2, b1: u.attacks.future[k].v1, b2: u.attacks.future[k].v2 })),
            { name: 'Legitimate links wrongly flagged', a1: u.test.v1.false_alarms, a2: u.test.v2.false_alarms, b1: u.future.v1.false_alarms, b2: u.future.v2.false_alarms },
          ],
        })}
        <p class="card-hint mt-3">${fmtNum(u.test.v2.n)} links from sites the new model never trained on, and ${fmtNum(u.future.v2.n)} from sites first reported from July 2026. Model scores only, without the brand and well-known-site rules.</p>
      </section>`;
    } else if (mode === 'email' && evidence.email?.collections) {
      host.innerHTML = `<section class="card" aria-label="Measured results for emails">
        <div class="card-head"><span class="card-title">Emails from different collections</span><span class="card-note">text model only</span></div>
        ${tableHTML({
          clickable: false,
          columns: [
            { key: 'name', label: 'Collection' },
            { key: 'c1', label: 'Original caught', align: 'right', render: (r) => cell(r.v1.caught) },
            { key: 'c2', label: 'New caught', align: 'right', render: (r) => cell(r.v2.caught) },
            { key: 'f1', label: 'Original false alarms', align: 'right', render: (r) => cell(r.v1.false_alarms) },
            { key: 'f2', label: 'New false alarms', align: 'right', render: (r) => cell(r.v2.false_alarms) },
          ],
          rows: Object.entries(evidence.email.collections).map(([k, v]) => ({ name: COLLECTION_LABELS[k] || k, ...v })),
        })}
        <p class="card-hint mt-3">The new model trained on other emails from CEAS, TREC and Nazario. Advance-fee fraud and the Apache lists were never used for training.</p>
      </section>`;
    } else host.innerHTML = '';
  }

  setEmail(START_EMAIL);
  setLink(ctx.query.get('url') || START_LINKS[0].url);
  setMode(ctx.query.get('mode') === 'email' ? 'email' : 'link');
  return () => {
    seq = emailSeq = Infinity;
    scoreLinkSoon.cancel();
    scoreEmailSoon.cancel();
  };
}

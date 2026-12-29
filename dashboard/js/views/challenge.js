// You vs the AI: guess whether real links are phishing, then see how the model did on the same ones.
import { api } from '../core/api.js';
import { esc, isTypingTarget } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { pct } from '../core/format.js';
import { tableHTML } from '../components/table.js';

const ROUNDS = 10;
const word = (phishing) => (phishing ? 'Phishing' : 'Safe');
const mark = (right) => (right ? `<span class="c-safe">${icon('check', 16)} right</span>` : `<span class="c-danger">${icon('x', 16)} wrong</span>`);

export async function challengeView(root) {
  root.innerHTML = `
    <div class="view-lead"><div>
      <div class="view-lead-title">Can you spot phishing better than the AI?</div>
      <div class="view-lead-sub">${ROUNDS} real links, one at a time. Some are phishing, some are ordinary websites, and the AI never trained on any of them. Do not visit them.</div>
    </div></div>
    <section class="card quiz" data-quiz aria-live="polite"><span class="skel skel-card" style="height:260px"></span></section>`;
  const host = root.querySelector('[data-quiz]');
  let items = [];
  let at = 0;
  let guesses = [];

  const score = (who) => guesses.filter((g, i) => (who === 'you' ? g : items[i].ai_says_phishing) === items[i].phishing).length;

  function paintQuestion() {
    const it = items[at];
    const answered = guesses.length > at;
    host.innerHTML = `
      <div class="quiz-bar"><span>Link ${at + 1} of ${items.length}</span>
        <span class="quiz-score">You <strong>${score('you')}</strong></span><span class="quiz-score">AI <strong>${score('ai')}</strong></span></div>
      <div class="quiz-track" aria-hidden="true"><span style="width:${((at + (answered ? 1 : 0)) / items.length) * 100}%"></span></div>
      <div class="quiz-url mono">${esc(it.url)}</div>
      ${
        answered
          ? `<div class="quiz-answer ${it.phishing ? 'c-danger' : 'c-safe'}">${it.phishing ? 'This was phishing' : 'This was an ordinary website'}</div>
             <div class="quiz-compare">
               <div><span class="muted">You said ${word(guesses[at]).toLowerCase()}</span>${mark(guesses[at] === it.phishing)}</div>
               <div><span class="muted">The AI said ${word(it.ai_says_phishing).toLowerCase()} (${pct(it.risk)} risk)</span>${mark(it.ai_says_phishing === it.phishing)}</div>
             </div>
             <div><div class="eyebrow mb-2">What the AI noticed</div><ul class="reasons">${it.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
             <button type="button" class="btn btn-primary btn-lg" data-next>${at + 1 < items.length ? 'Next link' : 'See the result'} ${icon('arrow-right', 16)}</button>`
          : `<div class="quiz-buttons">
               <button type="button" class="btn btn-danger btn-lg" data-guess="1">${icon('alert', 18)} Phishing <kbd>P</kbd></button>
               <button type="button" class="btn btn-safe btn-lg" data-guess="0">${icon('check', 18)} Safe <kbd>S</kbd></button>
             </div>`
      }`;
    if (answered) host.querySelector('[data-next]').focus({ preventScroll: true });
  }

  function paintResult() {
    const you = score('you');
    const ai = score('ai');
    host.innerHTML = `
      <div class="quiz-final ${you > ai ? 'c-safe' : ''}">${you > ai ? 'You beat the AI' : you === ai ? 'It is a draw' : 'The AI wins this time'}</div>
      <div class="quiz-totals"><div><strong>${you}</strong><span>You</span></div><div><strong>${ai}</strong><span>AI</span></div></div>
      ${tableHTML({
        clickable: false,
        columns: [
          { key: 'url', label: 'Link', render: (r) => `<span class="mono xs lab-url">${esc(r.url)}</span>` },
          { key: 'phishing', label: 'Answer', render: (r) => `<span class="${r.phishing ? 'c-danger' : 'c-safe'}">${word(r.phishing)}</span>` },
          { key: 'you', label: 'You', render: (r) => mark(guesses[items.indexOf(r)] === r.phishing) },
          { key: 'ai', label: 'AI', render: (r) => mark(r.ai_says_phishing === r.phishing) },
        ],
        rows: items,
      })}
      <button type="button" class="btn btn-primary btn-lg" data-again>${icon('refresh', 16)} Play again</button>`;
  }

  function guess(phishing) {
    if (!items.length || guesses.length > at) return;
    guesses.push(phishing);
    paintQuestion();
  }
  function next() {
    if (guesses.length <= at) return;
    at += 1;
    if (at < items.length) paintQuestion();
    else paintResult();
  }
  async function start() {
    items = (await api.get(`/api/lab/quiz?n=${ROUNDS}`)).items;
    at = 0;
    guesses = [];
    paintQuestion();
  }

  host.addEventListener('click', (e) => {
    const g = e.target.closest('[data-guess]');
    if (g) guess(g.dataset.guess === '1');
    else if (e.target.closest('[data-next]')) next();
    else if (e.target.closest('[data-again]')) start().catch((err) => (host.innerHTML = `<div class="error-box" role="alert">${esc(err.message)}</div>`));
  });
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || at >= items.length) return;
    const k = e.key.toLowerCase();
    if (k === 'p') guess(true);
    else if (k === 's') guess(false);
  };
  document.addEventListener('keydown', onKey);
  try {
    await start();
  } catch (err) {
    document.removeEventListener('keydown', onKey);
    throw err;
  }
  return () => document.removeEventListener('keydown', onKey);
}

// 01 Overview — Command Center: posture rail, KPI tickers, threat stream, histogram, model health, quick scan, recent events.
import { api, qs } from '../core/api.js';
import { store } from '../core/store.js';
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { ACTION_HINTS, actionLabel, chipClassForAction, chipClassForStatus, fmtDateTime, fmtNum, fx, modeLabel, pct, relTime, riskBand, statusLabel } from '../core/format.js';
import { activateCountUps, kpiStripHTML } from '../components/stat.js';
import { mountPhaseRail } from '../components/phaseRail.js';
import { streamChart } from '../charts/stream.js';
import { riskHistogram } from '../charts/histogram.js';
import { riskGauge } from '../components/riskGauge.js';
import { actionChip, demoBadge, emptyState, riskbarHTML, sourceCell } from '../components/bits.js';
import { tableHTML } from '../components/table.js';

function skeletonHTML() {
  const kpi = '<div class="kpi"><span class="skel" style="width:55%"></span><span class="skel" style="width:38%;height:26px;margin:4px 0"></span><span class="skel" style="width:72%;height:9px"></span></div>';
  return `<div class="card"><span class="skel" style="height:74px;border-radius:4px"></span></div>
    <div class="kpi-strip">${kpi.repeat(5)}</div>
    <div class="grid-main">
      <div class="card"><span class="skel skel-card" style="height:250px"></span></div>
      <div class="card"><span class="skel skel-card" style="height:250px"></span></div>
    </div>
    <div class="grid-main">
      <div class="card"><span class="skel skel-card" style="height:200px"></span></div>
      <div class="card"><span class="skel skel-card" style="height:200px"></span></div>
    </div>`;
}

function leader(label, valueHTML) {
  return `<div class="leader"><span class="leader-label">${esc(label)}</span><span class="leader-dots"></span><span class="leader-val">${valueHTML}</span></div>`;
}

const SEED_HINT = 'Run <span class="mono">.venv\\Scripts\\python.exe scripts\\seed_demo.py</span> to load demo emails scored by the real models, or scan something with the extension or the Scan page.';

export async function overviewView(root, ctx) {
  root.innerHTML = skeletonHTML();
  const [stats, settings, recent, report] = await Promise.all([
    api.get(`/api/stats/overview${qs({ days: 14 })}`),
    api.get('/api/settings'),
    api.get(`/api/events${qs({ limit: 8, sort: 'ts_desc' })}`),
    api.get('/api/model/report'),
  ]);
  store.set('settings', settings);

  const threshold = settings.threshold;
  const q = settings.quarantine_threshold;
  const k = stats.kpis;
  const m = report.metrics || {};
  const fusedTest = m.fusion?.test || {};
  const op = m.fusion?.fpr_le_1pct_operating_point || {};
  const urlTest = m.url_external_model?.test || {};
  const textTest = m.email_test || {};
  const targets = m.targets || {};
  const met = '<span class="c-safe" title="target met">✓</span>';
  const missed = '<span class="c-danger" title="target not met">✗</span>';
  const hasEvents = k.window_events > 0;

  root.innerHTML = `
    <section class="card" aria-label="Deployment posture">
      <div class="card-head">
        <span class="card-title">Deployment posture</span>
        <span class="card-note">Monitor → Warn → Quarantine · select a step to switch phase (confirmation required)</span>
      </div>
      <div data-phase-rail></div>
    </section>

    ${kpiStripHTML([
      { label: 'Scanned · 24h', count: k.scanned_24h, sub: `${fmtNum(k.scanned_total)} events logged all-time` },
      { label: 'Quarantined · pending', count: k.quarantined_pending, tone: k.quarantined_pending > 0 ? 'danger' : '', sub: 'emails awaiting admin review' },
      { label: 'Warned · 24h', count: k.warned_24h, tone: k.warned_24h > 0 ? 'warn' : '', sub: 'interstitials shown (warn phase)' },
      { label: 'Flagged rate · 24h', count: k.flagged_rate * 100, decimals: 1, suffix: '%', tone: k.flagged_rate > 0 ? 'warn' : '', sub: `risk ≥ ${fx(threshold, 2)} · ${k.flagged_24h} of ${k.scanned_24h} scans` },
      { label: 'Pending reports', count: k.pending_reports, tone: k.pending_reports > 0 ? 'info' : '', sub: 'from extension / warning page' },
    ])}

    <div class="grid-main">
      <section class="card" aria-label="Threat stream">
        <div class="card-head">
          <span class="card-title">Threat stream · last 14 days</span>
          <span class="card-note">${hasEvents ? 'Daily events by action taken' : 'No data in window'}</span>
        </div>
        <div data-stream></div>
      </section>
      <section class="card" aria-label="Model health">
        <div class="card-head">
          <span class="card-title">Model health</span>
          <a class="link-btn" href="#/model">Full evaluation ${icon('chevron-right', 13)}</a>
        </div>
        <div class="leaders">
          ${leader('Fused recall · test', `${pct(fusedTest.recall, 2)} ${targets.recall_gt_95pct ? met : missed}`)}
          ${leader('Fused FPR · test', `${pct(fusedTest.fpr, 2)} ${targets.fpr_lt_1pct ? met : missed}`)}
          ${leader(`Low-FPR point @ ${fx(op.threshold ?? 0.62, 2)} (recall / FPR)`, `${pct(op.test?.recall, 2)} / ${pct(op.test?.fpr, 2)}`)}
          ${leader('URL model recall / FPR · test', `${pct(urlTest.recall, 2)} / ${pct(urlTest.fpr, 2)}`)}
          ${leader('Text model recall / FPR · test', `${pct(textTest.recall, 2)} / ${pct(textTest.fpr, 2)}`)}
          ${leader('Fusion weight w', `w = ${fx(m.fusion?.w_text ?? 0.8, 2)}`)}
          ${leader('Active threshold', `${fx(threshold, 2)} · quarantine ${fx(q, 2)}`)}
          ${leader('Active phase', esc(modeLabel(settings.mode)))}
        </div>
        <p class="card-hint mt-3">Read-only numbers from <span class="mono">outputs/metrics.json</span> (test split, n = ${fmtNum(fusedTest.n)} emails). Targets: recall &gt; 95%, FPR &lt; 1%.</p>
      </section>
    </div>

    <div class="grid-main">
      <section class="card" aria-label="Risk distribution">
        <div class="card-head">
          <span class="card-title">Risk distribution · last 14 days</span>
          <span class="card-note">All scored events, 10% bins · thresholds ${fx(threshold, 2)} / ${fx(q, 2)}</span>
        </div>
        <div data-hist></div>
      </section>
      <section class="card" aria-label="Quick scan">
        <div class="card-head">
          <span class="card-title">Quick scan</span>
          <div class="seg" role="group" aria-label="Scan type">
            <button type="button" data-qs-type="url" class="is-active">URL</button>
            <button type="button" data-qs-type="email">Email</button>
          </div>
        </div>
        <form class="scan-form" data-qs-form novalidate>
          <div data-qs-input></div>
          <div class="row row-wrap">
            <button class="btn btn-primary" type="submit" data-qs-submit>${icon('zap', 14)} Score</button>
            <span class="field-error" data-qs-error hidden></span>
          </div>
        </form>
        <div class="mt-3" data-qs-result></div>
      </section>
    </div>

    <section class="card card-flush" aria-label="Recent events">
      <div class="card-head">
        <span class="card-title">Recent events</span>
        <a class="link-btn" href="#/quarantine">Open review queue ${icon('chevron-right', 13)}</a>
      </div>
      <div data-recent></div>
    </section>`;

  // posture rail
  mountPhaseRail(root.querySelector('[data-phase-rail]'), settings, {
    onChanged: () => {
      // phase changes do not alter stored KPIs; refresh the view so the decision context is current
      ctx.reload();
    },
  });
  activateCountUps(root);

  // charts
  const streamHost = root.querySelector('[data-stream]');
  if (hasEvents) streamHost.append(streamChart(stats.timeline));
  else streamHost.innerHTML = emptyState({ icon: 'pulse', title: 'No events in the last 14 days', text: SEED_HINT });

  const histHost = root.querySelector('[data-hist]');
  if (hasEvents) histHost.append(riskHistogram(stats.risk_histogram, { threshold, q }));
  else histHost.innerHTML = emptyState({ icon: 'radar', title: 'Nothing to plot yet', text: 'Score a few links or emails and the distribution appears here.' });

  // recent events table
  const recentHost = root.querySelector('[data-recent]');
  if (!recent.items.length) {
    recentHost.innerHTML = emptyState({
      icon: 'inbox',
      title: 'No events yet',
      text: SEED_HINT,
      actions: `<a class="btn btn-primary btn-sm" href="#/scan">Open Scan</a><a class="btn btn-sm" href="#/settings">Open Controls</a>`,
    });
  } else {
    const columns = [
      { key: 'ts', label: 'Time', render: (e) => `<span class="mono xs" title="${esc(fmtDateTime(e.ts))}">${esc(relTime(e.ts))}</span>` },
      { key: 'source', label: 'Source', render: (e) => sourceCell(e.source) },
      {
        key: 'subject',
        label: 'Event',
        render: (e) => {
          const main = e.subject || e.url || e.snippet || '(empty)';
          const sub = e.kind === 'email' ? `${e.sender || 'unknown sender'}${e.department ? ` · ${e.department}` : ''}` : 'URL scan';
          return `<span class="row gap-2"><span class="cell-main" title="${esc(main)}">${esc(main)}</span>${demoBadge(e.demo)}</span><span class="cell-sub">${esc(sub)}</span>`;
        },
      },
      { key: 'risk', label: 'Score', align: 'right', render: (e) => riskbarHTML(e.risk, e.threshold, e.threshold_q) },
      { key: 'action', label: 'Action', render: (e) => actionChip(e.action, ACTION_HINTS[e.action] || '') },
      { key: 'status', label: 'Status', render: (e) => `<span class="chip ${chipClassForStatus(e.status)}">${esc(statusLabel(e.status))}</span>` },
    ];
    recentHost.innerHTML = tableHTML({
      columns,
      rows: recent.items,
      rowAttrs: (e) => `data-event="${e.id}" tabindex="0"`,
    });
    const open = (id) => {
      location.hash = `#/quarantine?event=${id}`;
    };
    recentHost.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-event]');
      if (tr) open(tr.dataset.event);
    });
    recentHost.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tr = e.target.closest('[data-event]');
        if (tr) {
          e.preventDefault();
          open(tr.dataset.event);
        }
      }
    });
  }

  // quick scan
  const inputHost = root.querySelector('[data-qs-input]');
  const resultHost = root.querySelector('[data-qs-result]');
  const form = root.querySelector('[data-qs-form]');
  const errEl = root.querySelector('[data-qs-error]');
  const submitBtn = root.querySelector('[data-qs-submit]');
  let scanType = 'url';

  const paintInput = () => {
    inputHost.innerHTML =
      scanType === 'url'
        ? `<label class="field"><span class="field-label">URL to score</span><input class="input mono" data-qs-field type="url" inputmode="url" placeholder="https://example.com/login" autocomplete="off" spellcheck="false"/></label>`
        : `<label class="field"><span class="field-label">Email text to score</span><textarea class="textarea" data-qs-field rows="3" placeholder="Paste the email text — links inside are extracted and scored too…"></textarea></label>`;
    errEl.hidden = true;
    resultHost.innerHTML = '';
  };
  paintInput();

  root.querySelectorAll('[data-qs-type]').forEach((btn) =>
    btn.addEventListener('click', () => {
      scanType = btn.dataset.qsType;
      root.querySelectorAll('[data-qs-type]').forEach((b) => b.classList.toggle('is-active', b === btn));
      paintInput();
    })
  );

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const field = root.querySelector('[data-qs-field]');
    const value = field.value.trim();
    errEl.hidden = true;
    field.classList.remove('is-invalid');
    if (!value) {
      errEl.textContent = scanType === 'url' ? 'Enter a URL.' : 'Paste some email text.';
      errEl.hidden = false;
      field.classList.add('is-invalid');
      field.focus();
      return;
    }
    if (scanType === 'url' && !/^https?:\/\/\S+$/i.test(value)) {
      errEl.textContent = 'URL must start with http:// or https://';
      errEl.hidden = false;
      field.classList.add('is-invalid');
      field.focus();
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Scoring…';
    try {
      const res =
        scanType === 'url'
          ? await api.post('/api/score/url', { url: value, source: 'dashboard-scan' })
          : await api.post('/api/score/email', { text: value, source: 'dashboard-scan' });
      paintScanResult(resultHost, scanType, res, settings);
    } catch (err) {
      errEl.textContent = err.message || 'Scan failed';
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `${icon('zap', 14)} Score`;
    }
  });
}

function paintScanResult(host, type, res, settings) {
  const threshold = Number(res.threshold ?? settings.threshold);
  const q = Number(store.get('settings')?.quarantine_threshold ?? settings.quarantine_threshold);
  const band = riskBand(res.risk, threshold, q);
  const gauge = riskGauge({ risk: res.risk, threshold, q, size: 'sm' });
  const info = document.createElement('div');
  info.className = 'verdict-info';
  const headline = res.verdict === 'phishing' ? 'Flagged as phishing' : 'Below threshold — looks legitimate';
  const formula =
    type === 'email'
      ? res.has_link
        ? `risk = ${fx(res.w, 2)} × p_text ${fx(res.p_text, 3)} + ${fx(1 - res.w, 2)} × p_url ${fx(res.p_url, 3)} = ${fx(res.risk, 3)}`
        : `no link → risk = p_text = ${fx(res.p_text, 3)}`
      : `p_url = risk = ${fx(res.risk, 3)}`;
  info.innerHTML = `
    <div class="row row-wrap">
      <span class="chip ${band === 'danger' ? 'chip-danger' : band === 'warn' ? 'chip-warn' : 'chip-safe'}">${band === 'safe' ? 'Below threshold' : band === 'warn' ? 'Warn band' : 'Quarantine band'}</span>
      <span class="chip ${chipClassForAction(res.action)}">Action · ${esc(actionLabel(res.action))}</span>
      ${res.action === 'logged' && res.suggested_action !== 'deliver' ? `<span class="chip">Would · ${esc(res.suggested_action)}</span>` : ''}
    </div>
    <div class="verdict-headline ${band === 'danger' ? 'c-danger' : band === 'warn' ? 'c-warn' : 'c-safe'}">${esc(headline)}</div>
    <div class="formula">${esc(formula)}</div>
    ${(res.reasons || []).length ? `<ul class="reasons">${res.reasons.slice(0, 2).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    <a class="link-btn" href="#/quarantine?event=${res.event_id}">Open full report · event #${res.event_id} ${icon('chevron-right', 13)}</a>`;
  const box = document.createElement('div');
  box.className = 'verdict-layout';
  box.append(gauge, info);
  host.replaceChildren(box);
}

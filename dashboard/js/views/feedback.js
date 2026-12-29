// 04 Reports: feedback queue from extension / warning page; admin verify / reject; verified CSV export.
import { api, qs } from '../core/api.js';
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { FEEDBACK_STATUS_LABELS, VERDICT_LABELS, chipClassForFeedback, fmtDateTime, relTime, sourceLabel } from '../core/format.js';
import { emptyState } from '../components/bits.js';
import { toast } from '../components/toast.js';

const TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'verified', label: 'Verified' },
  { key: 'rejected', label: 'Rejected' },
];

export async function feedbackView(root) {
  root.innerHTML = `
    <div class="view-lead">
      <div>
        <div class="view-lead-title">Feedback loop</div>
        <div class="view-lead-sub">“Report phishing” / “Not phishing” claims arrive from the extension, popup and warning page. Only admin-verified labels are exported for future manual retraining — the model is never retrained automatically.</div>
      </div>
      <a class="btn btn-primary" href="${api.exportCsvUrl}" download="feedback_verified.csv">${icon('download', 14)} Export verified CSV</a>
    </div>
    <div class="tabs" data-tabs role="tablist" aria-label="Report status"></div>
    <div data-reports></div>
    <p class="card-hint">Verified labels (admin quarantine reviews + verified reports) are exported as <span class="mono">/api/feedback/export.csv</span> with url, snippet, note and a 1/0 label for a future offline retraining run. Rejected reports are excluded.</p>`;

  const tabsHost = root.querySelector('[data-tabs]');
  const listHost = root.querySelector('[data-reports]');
  let tab = 'pending';
  let counts = { pending: 0, verified: 0, rejected: 0 };
  let seq = 0;

  function paintTabs() {
    tabsHost.innerHTML = TABS.map(
      (t) =>
        `<button type="button" class="tab${tab === t.key ? ' is-active' : ''}" role="tab" aria-selected="${tab === t.key}" data-tab="${t.key}">${esc(t.label)} <span class="n">${counts[t.key] ?? 0}</span></button>`
    ).join('');
  }

  function skeletonHTML() {
    return `<div class="report-list">${Array.from(
      { length: 3 },
      () => `<div class="report-card"><span class="skel" style="width:38%;height:14px"></span><span class="skel" style="width:72%"></span><span class="skel" style="width:54%"></span><span class="skel" style="width:26%;height:24px"></span></div>`
    ).join('')}</div>`;
  }

  function emptyHTML() {
    if (tab === 'pending') {
      return emptyState({
        icon: 'flag',
        title: 'No pending reports',
        text: 'Use “Report phishing” or “This looks safe” in the extension popup or warning page — reports land here for admin review.',
        actions: '<a class="btn btn-sm" href="#/quarantine">Open Quarantine</a><a class="btn btn-sm" href="#/scan">Open Scan</a>',
      });
    }
    if (tab === 'verified') {
      return emptyState({
        icon: 'check',
        title: 'No verified labels yet',
        text: 'Verify a pending report here, or confirm / release a quarantined email — both write verified labels that appear in the CSV export.',
        actions: '<a class="btn btn-sm" href="#/quarantine">Open Quarantine</a>',
      });
    }
    return emptyState({ icon: 'inbox', title: 'Nothing rejected', text: 'Reports you reject stay here for reference and are excluded from the CSV export.' });
  }

  function reportCard(r) {
    const verdictCls = r.verdict === 'report_phishing' ? 'chip-danger' : 'chip-safe';
    const statusCls = r.status === 'pending' ? `chip ${chipClassForFeedback(r.status)}` : `chip ${chipClassForFeedback(r.status)}`;
    const isPending = r.status === 'pending';
    const cardCls = r.status === 'pending' ? '' : r.status === 'rejected' ? ' is-rejected' : ' is-verified';
    const actions = isPending
      ? `<button type="button" class="btn btn-danger btn-sm" data-decide="verify_phishing" data-id="${r.id}">${icon('shield', 12)} Verify as phishing</button>
         <button type="button" class="btn btn-safe btn-sm" data-decide="verify_safe" data-id="${r.id}">${icon('check', 12)} Verify as safe</button>
         <button type="button" class="btn btn-ghost btn-sm" data-decide="reject" data-id="${r.id}">Reject</button>
         <span class="kbd-hint">verified labels are added to export.csv</span>`
      : `<span class="card-hint">${r.status === 'rejected' ? 'Rejected' : 'Verified'}${r.reviewed_at ? ` ${esc(fmtDateTime(r.reviewed_at))}` : ''} — ${r.status === 'rejected' ? 'excluded from export.csv' : 'included in export.csv'}.</span>`;
    return `<article class="report-card${cardCls}" aria-label="Report ${r.id}">
      <div class="report-top">
        <span class="chip ${verdictCls}">${esc(VERDICT_LABELS[r.verdict] || r.verdict || 'Feedback')}</span>
        <span class="chip">${esc(sourceLabel(r.source || 'api'))}</span>
        <span class="${r.status === 'pending' ? statusCls : `chip ${chipClassForFeedback(r.status)}`}">${esc(FEEDBACK_STATUS_LABELS[r.status] || r.status)}</span>
        ${r.event_id ? `<button type="button" class="link-btn" data-open-event="${r.event_id}">Event #${r.event_id} ${icon('chevron-right', 12)}</button>` : ''}
        <span class="report-time" title="${esc(fmtDateTime(r.ts))}">#${r.id} · ${esc(relTime(r.ts))}</span>
      </div>
      ${r.url ? `<div class="report-url">${esc(r.url)}</div>` : ''}
      ${r.snippet ? `<div class="report-snippet">${esc(r.snippet)}</div>` : ''}
      ${r.note ? `<div class="report-note">“${esc(r.note)}”</div>` : ''}
      <div class="report-actions">${actions}</div>
    </article>`;
  }

  async function loadList({ showSkeleton = true } = {}) {
    const mySeq = ++seq;
    if (showSkeleton) listHost.innerHTML = skeletonHTML();
    try {
      const data = await api.get(`/api/feedback${qs({ status: tab })}`);
      if (mySeq !== seq) return;
      counts = data.counts || counts;
      paintTabs();
      listHost.innerHTML = data.items.length ? `<div class="report-list">${data.items.map(reportCard).join('')}</div>` : emptyHTML();
    } catch (err) {
      if (mySeq !== seq) return;
      listHost.innerHTML = `<div class="error-box" role="alert"><div class="eyebrow">Request failed</div><div class="title">Could not load reports</div><div class="card-note">${esc(err.message || 'Unknown error')}</div><div class="mt-2"><button type="button" class="btn btn-sm" data-retry-reports>${icon('refresh', 12)} Retry</button></div></div>`;
    }
  }

  tabsHost.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn || btn.dataset.tab === tab) return;
    tab = btn.dataset.tab;
    paintTabs();
    loadList();
  });

  listHost.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-open-event]');
    if (openBtn) {
      location.hash = `#/quarantine?event=${openBtn.dataset.openEvent}`;
      return;
    }
    const retry = e.target.closest('[data-retry-reports]');
    if (retry) {
      loadList();
      return;
    }
    const btn = e.target.closest('[data-decide]');
    if (!btn) return;
    const id = btn.dataset.id;
    const decision = btn.dataset.decide;
    const card = btn.closest('.report-card');
    card?.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      const res = await api.patch(`/api/feedback/${id}`, { decision });
      const msg =
        res.status === 'verified_phishing'
          ? `Report #${id} verified as phishing — added to export.csv`
          : res.status === 'verified_safe'
            ? `Report #${id} verified as safe — added to export.csv`
            : `Report #${id} rejected — excluded from export.csv`;
      toast(msg, res.status === 'rejected' ? 'ok' : 'safe');
      await loadList({ showSkeleton: false });
    } catch (err) {
      toast(err.message || 'Update failed', 'danger', 4500);
      card?.querySelectorAll('button').forEach((b) => (b.disabled = false));
    }
  });

  paintTabs();
  await loadList();
}

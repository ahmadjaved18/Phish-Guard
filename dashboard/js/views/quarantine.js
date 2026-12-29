// 02 Quarantine — Review Queue: status chips, filters, sortable table, detail drawer with review actions, J/K/Enter/Esc keys.
import { api, qs } from '../core/api.js';
import { store } from '../core/store.js';
import { debounce, esc, isTypingTarget } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { replaceQuery } from '../core/router.js';
import {
  ACTION_HINTS, chipClassForSuggested, chipClassForStatus, featureLabel, fmtDateTime, fmtShortTime, fx, pct, relTime,
  signed, sourceLabel, statusLabel, truncate, truncateMiddle, SUGGESTED_LABELS, KIND_LABELS,
} from '../core/format.js';
import { actionChip, demoBadge, emptyState, kindGlyph, riskbarHTML, sourceCell } from '../components/bits.js';
import { pagerHTML, skeletonTable, tableHTML } from '../components/table.js';
import { closeDrawer, isDrawerOpen, openDrawer, setDrawerContent } from '../components/drawer.js';
import { riskGauge } from '../components/riskGauge.js';
import { contribGroup, featureItems, textSignalItems } from '../components/contributions.js';
import { toast } from '../components/toast.js';

const STATUS_KEYS = ['', 'quarantined', 'confirmed_phishing', 'released_safe'];
const W_TEXT = 0.8;

function parseInitial(query) {
  const q = (query.get('q') || '').trim();
  let status = query.get('status');
  const eventId = query.get('event');
  if (status === 'all') status = '';
  else if (!['quarantined', 'confirmed_phishing', 'released_safe'].includes(status)) status = q || eventId ? '' : 'quarantined';
  return { status, q, eventId };
}

export async function quarantineView(root, ctx) {
  const init = parseInitial(ctx.query);
  const state = {
    status: init.status,
    source: '',
    kind: '',
    min_risk: '',
    from: '',
    to: '',
    q: init.q,
    sort: 'ts_desc',
    limit: 40,
    offset: 0,
    items: [],
    total: 0,
    selectedId: null,
    counts: null,
    settings: null,
  };
  let listSeq = 0;
  let latestEvent = null;

  root.innerHTML = `
    <section class="card" aria-label="Queue filters">
      <div class="between row-wrap gap-3 mb-3">
        <div class="row row-wrap gap-2" data-status-chips role="group" aria-label="Filter by status"></div>
        <span class="card-note">Click a row for the full report · <span class="mono">J</span>/<span class="mono">K</span> move · <span class="mono">Enter</span> open · <span class="mono">Esc</span> close</span>
      </div>
      <div class="filters">
        <label class="field grow-field"><span class="field-label">Search</span><input class="input" data-f="q" type="search" placeholder="Subject, sender, URL, snippet…" value="${esc(state.q)}" autocomplete="off"/></label>
        <label class="field"><span class="field-label">Source</span>
          <select class="select" data-f="source">
            <option value="">All sources</option>
            <option value="extension">Link guard</option>
            <option value="extension-popup">Popup</option>
            <option value="dashboard-scan">Dashboard</option>
            <option value="seed">Demo seed</option>
            <option value="api">API</option>
          </select>
        </label>
        <label class="field"><span class="field-label">Kind</span>
          <select class="select" data-f="kind">
            <option value="">Email + URL</option>
            <option value="email">Email</option>
            <option value="url">URL</option>
          </select>
        </label>
        <label class="field"><span class="field-label">Min score</span>
          <select class="select" data-f="min_risk">
            <option value="">Any score</option>
            <option value="0.5">≥ 50%</option>
            <option value="0.75">≥ 75%</option>
            <option value="0.9">≥ 90%</option>
          </select>
        </label>
        <label class="field"><span class="field-label">From</span><input class="input mono" type="date" data-f="from"/></label>
        <label class="field"><span class="field-label">To</span><input class="input mono" type="date" data-f="to"/></label>
        <button type="button" class="btn btn-ghost btn-sm" data-clear-filters>Reset filters</button>
      </div>
    </section>
    <section class="card card-flush" aria-label="Events">
      <div data-table></div>
    </section>`;

  const chipsHost = root.querySelector('[data-status-chips]');
  const tableHost = root.querySelector('[data-table]');

  function chipsHTML() {
    const c = state.counts || {};
    const defs = [
      { key: 'quarantined', label: 'Pending', n: c.quarantined },
      { key: 'confirmed_phishing', label: 'Confirmed', n: c.confirmed_phishing },
      { key: 'released_safe', label: 'Released', n: c.released_safe },
      { key: '', label: 'All', n: c.events },
    ];
    return defs
      .map(
        (d) =>
          `<button type="button" class="filter-chip${state.status === d.key ? ' is-active' : ''}" data-status-chip="${d.key}" aria-pressed="${state.status === d.key}">${esc(d.label)}${d.n !== undefined ? ` <span class="n">${d.n}</span>` : ''}</button>`
      )
      .join('');
  }
  const paintChips = () => {
    chipsHost.innerHTML = chipsHTML();
  };

  function emptyListHTML() {
    const filtered = state.q || state.source || state.kind || state.min_risk || state.from || state.to;
    if (filtered) {
      return emptyState({
        icon: 'search',
        title: 'No events match these filters',
        text: 'Try widening the score range, clearing the search, or switching the status chip.',
        actions: '<button type="button" class="btn btn-sm" data-clear-filters>Clear filters</button>',
      });
    }
    if (state.status === 'quarantined') {
      return emptyState({
        icon: 'shield',
        title: 'Queue is clear',
        text: 'No emails are waiting for review. Emails reach this queue when the active phase is <strong>Quarantine</strong> and the score is at or above the quarantine threshold — switch phase in Controls, or run <span class="mono">scripts/seed_demo.py</span>.',
        actions: '<a class="btn btn-sm" href="#/scan">Open Scan</a><a class="btn btn-sm" href="#/settings">Open Controls</a>',
      });
    }
    if (state.status === '') {
      return emptyState({
        icon: 'inbox',
        title: 'No events yet',
        text: 'Events appear here as soon as links or emails are scored by the extension, the dashboard or <span class="mono">scripts/seed_demo.py</span>.',
        actions: '<a class="btn btn-primary btn-sm" href="#/scan">Open Scan</a>',
      });
    }
    if (state.status === 'confirmed_phishing') {
      return emptyState({ icon: 'shield', title: 'No confirmed phishing events yet', text: 'Open a pending email and choose “Confirm phishing” — it moves here and writes a verified label.' });
    }
    return emptyState({ icon: 'inbox', title: 'No released events yet', text: 'Open a pending email and choose “Release · false positive” — it moves here and writes a verified label.' });
  }

  function columns() {
    return [
      { key: 'id', label: '#', render: (e) => `<span class="row gap-2"><span class="cell-id">${e.id}</span>${kindGlyph(e.kind)}</span>` },
      { key: 'ts', label: 'Time', sortable: true, sortKey: 'ts', render: (e) => `<span class="mono xs" title="${esc(fmtDateTime(e.ts))}">${esc(relTime(e.ts))}</span>` },
      { key: 'source', label: 'Source', render: (e) => sourceCell(e.source) },
      {
        key: 'subject',
        label: 'Event',
        render: (e) => {
          const main = e.kind === 'email' ? e.subject || '(no subject)' : e.url || '(url)';
          const sub = e.kind === 'email' ? `${e.sender || 'unknown sender'}${e.department ? ` · ${e.department}` : ''}` : truncate(e.snippet || '', 70);
          return `<span class="row gap-2"><span class="cell-main" title="${esc(main)}">${esc(main)}</span>${demoBadge(e.demo)}</span><span class="cell-sub" title="${esc(sub)}">${esc(sub)}</span>`;
        },
      },
      { key: 'risk', label: 'Score', align: 'right', sortable: true, sortKey: 'risk', render: (e) => riskbarHTML(e.risk, e.threshold, e.threshold_q) },
      { key: 'suggested_action', label: 'Suggested', render: (e) => `<span class="chip ${chipClassForSuggested(e.suggested_action)}">${esc(SUGGESTED_LABELS[e.suggested_action] || e.suggested_action)}</span>` },
      { key: 'action', label: 'Action', render: (e) => actionChip(e.action, ACTION_HINTS[e.action] || '') },
      { key: 'status', label: 'Status', render: (e) => `<span class="chip ${chipClassForStatus(e.status)}">${esc(statusLabel(e.status))}</span>` },
    ];
  }

  function paintSelectedRow() {
    tableHost.querySelectorAll('tr[data-id]').forEach((tr) => {
      const on = state.selectedId !== null && Number(tr.dataset.id) === Number(state.selectedId);
      tr.classList.toggle('is-selected', on);
      tr.setAttribute('aria-selected', String(on));
    });
  }

  function paintTable() {
    if (!state.items.length) {
      tableHost.innerHTML = emptyListHTML();
      return;
    }
    const sortKey = state.sort.startsWith('ts') ? 'ts' : 'risk';
    const sortDir = state.sort.endsWith('desc') ? 'desc' : 'asc';
    tableHost.innerHTML =
      tableHTML({
        columns: columns(),
        rows: state.items,
        rowAttrs: (e) => `data-id="${e.id}" tabindex="0" aria-selected="${Number(state.selectedId) === e.id}"`,
        sortKey,
        sortDir,
        selectedId: state.selectedId,
      }) +
      `<div class="pager-wrap">${pagerHTML(state.total, state.limit, state.offset)}</div>`;
  }

  async function loadList({ showSkeleton = true } = {}) {
    const seq = ++listSeq;
    if (showSkeleton) tableHost.innerHTML = skeletonTable(8, 8);
    try {
      const data = await api.get(
        `/api/events${qs({
          status: state.status, source: state.source, kind: state.kind, min_risk: state.min_risk,
          q: state.q, from: state.from, to: state.to, sort: state.sort, limit: state.limit, offset: state.offset,
        })}`
      );
      if (seq !== listSeq) return;
      if (data.items.length === 0 && state.offset > 0 && data.total > 0) {
        state.offset = Math.max(0, Math.floor((data.total - 1) / state.limit) * state.limit);
        return loadList({ showSkeleton });
      }
      state.items = data.items;
      state.total = data.total;
      paintTable();
    } catch (err) {
      if (seq !== listSeq) return;
      tableHost.innerHTML = `<div class="card-body"><div class="error-box" role="alert">
        <div class="eyebrow">Request failed</div><div class="title">Could not load events</div>
        <div class="card-note">${esc(err.message || 'Unknown error')}</div>
        <div class="mt-2"><button type="button" class="btn btn-sm" data-retry-list>${icon('refresh', 12)} Retry</button></div>
      </div></div>`;
    }
  }

  async function refreshCounts() {
    try {
      const sys = await api.get('/api/system');
      state.counts = sys.counts;
      store.set('system', sys);
      const keepFocus = document.activeElement?.getAttribute('data-status-chip');
      paintChips();
      if (keepFocus !== null && keepFocus !== undefined) chipsHost.querySelector(`[data-status-chip="${keepFocus}"]`)?.focus();
    } catch {
      /* non-critical: counts refresh silently */
    }
  }

  // ---------- drawer ----------
  function drawerKicker(ev) {
    return `<span class="chip">Event #${ev.id}</span><span class="chip">${esc(KIND_LABELS[ev.kind] || ev.kind)}</span>${demoBadge(ev.demo)}<span class="chip ${chipClassForStatus(ev.status)}">${esc(statusLabel(ev.status))}</span>`;
  }
  function drawerTitle(ev) {
    return ev.kind === 'url' ? ev.url || 'URL scan' : ev.subject || '(no subject)';
  }

  function buildDrawerBody(ev) {
    const th = Number(ev.threshold ?? 0.5);
    const q = Number(ev.threshold_q ?? 0.75);
    const flagged = ev.risk >= th;
    const formula =
      ev.kind === 'email'
        ? ev.p_url === null || ev.p_url === undefined
          ? `no link → risk = p_text = ${fx(ev.p_text, 4)}`
          : `risk = ${fx(W_TEXT, 2)} × p_text ${fx(ev.p_text, 4)} + ${fx(1 - W_TEXT, 2)} × p_url ${fx(ev.p_url, 4)} = ${fx(ev.risk, 4)}`
        : `risk = p_url = ${fx(ev.p_url ?? ev.risk, 4)}`;
    const reasons = ev.reasons?.reasons || [];
    const signals = ev.reasons?.text_signals;
    const urlExplanation = ev.reasons?.explanation || [];
    const links = ev.links || [];
    const kv = (k, v, mono = false) => `<div class="detail-kv"><span class="k">${esc(k)}</span><span class="v${mono ? ' mono' : ''}">${v}</span></div>`;
    const gridParts = [
      kv('Verdict', `<span class="chip ${flagged ? 'chip-danger' : 'chip-safe'}">${flagged ? 'Phishing' : 'Legitimate'}</span>`),
      kv('Action taken', actionChip(ev.action, ACTION_HINTS[ev.action] || '')),
      kv('Suggested', `<span class="chip ${chipClassForSuggested(ev.suggested_action)}">${esc(SUGGESTED_LABELS[ev.suggested_action] || ev.suggested_action)}</span>`),
      kv('Mode at scoring', esc(ev.mode)),
      kv('Source', esc(sourceLabel(ev.source))),
      kv('Time', `<span title="${esc(fmtDateTime(ev.ts))}">${esc(fmtDateTime(ev.ts))}</span>`),
      ...(ev.kind === 'email' ? [kv('Sender', esc(ev.sender || '—')), kv('Department', ev.department ? `${esc(ev.department)} <span class="chip chip-demo">demo</span>` : '—')] : []),
      kv('p_text', ev.p_text === null || ev.p_text === undefined ? '—' : fx(ev.p_text, 4), true),
      kv('p_url', ev.p_url === null || ev.p_url === undefined ? '—' : fx(ev.p_url, 4), true),
      kv('Thresholds', `t ${fx(th, 2)} · q ${fx(q, 2)}`),
    ].join('');

    const reasonBlock = `<div><div class="block-title">Decision reasons</div>${
      reasons.length ? `<ul class="reasons">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '<div class="contrib-empty">No reasons stored for this event.</div>'
    }</div>`;

    let contribBlock = '';
    if (ev.kind === 'email') {
      const textItems = textSignalItems(signals);
      const worst = links.length ? links.reduce((a, b) => (b.p > a.p ? b : a), links[0]) : null;
      contribBlock = `<div>
        <div class="block-title">Why flagged · contributions</div>
        ${contribGroup({ title: 'Text signals · LR coefficient × TF-IDF', note: 'log-odds, top 6 each way', items: textItems, empty: 'No tokens with non-zero weight in this text.' })}
        ${
          links.length
            ? `<div class="contrib-group">
                <div class="contrib-head"><span class="contrib-title">Extracted links · scored by fusion link model</span><span class="contrib-note">${links.length} link(s) · p_url = max</span></div>
                <div class="table-wrap"><table class="data compact"><thead><tr><th>Link</th><th class="right">p_url</th><th>Top positive features</th></tr></thead><tbody>
                  ${links
                    .map((l) => {
                      const top = (l.explanation || []).filter((e) => e.contribution > 0).slice(0, 2).map((e) => `${featureLabel(e.feature)} ${signed(e.contribution, 2)}`).join(' · ') || '—';
                      return `<tr><td><span class="cell-url" title="${esc(l.url)}">${esc(truncateMiddle(l.url, 44))}</span></td><td class="right mono xs">${pct(l.p, 1)}</td><td><span class="mono xs muted">${esc(top)}</span></td></tr>`;
                    })
                    .join('')}
                </tbody></table></div>
              </div>
              ${contribGroup({ title: 'URL features · worst link', note: truncateMiddle(worst.url, 46), items: featureItems(worst.explanation), empty: 'No feature contributions returned for this link.' })}`
            : ''
        }
      </div>`;
    } else {
      contribBlock = `<div>
        <div class="block-title">Why flagged · contributions</div>
        ${contribGroup({ title: 'URL features · XGBoost pred_contribs', note: 'log-odds, top 6 by |contribution|', items: featureItems(urlExplanation), empty: 'No feature contributions stored for this event.' })}
      </div>`;
    }

    let textBlock = '';
    if (ev.kind === 'email') {
      if (ev.body) {
        textBlock = `<div><div class="block-title">Full email text <span class="muted">· stored because quarantined</span></div><div class="text-box" tabindex="0">${esc(ev.body)}</div></div>`;
      } else {
        textBlock = `<div><div class="block-title">Snippet</div><div class="text-box">${esc(ev.snippet || '(empty)')}</div>
          <p class="card-hint mt-2">Full body was not stored — the minimum-data rule keeps full text only for quarantined emails.</p></div>`;
      }
    }

    const html = `
      <div class="detail-top"><div data-gauge-slot></div><div class="detail-grid">${gridParts}</div></div>
      <div class="formula">${esc(formula)}</div>
      ${reasonBlock}
      ${contribBlock}
      ${textBlock}`;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelector('[data-gauge-slot]').replaceWith(riskGauge({ risk: ev.risk, threshold: th, q, size: 'md', caption: `risk ${fx(ev.risk, 3)} · event #${ev.id}` }));
    return tpl.content;
  }

  function buildDrawerFooter(ev) {
    if (ev.kind !== 'email') {
      return '<div class="review-state"><span class="dot dot-info"></span> URL scans are logged for analytics. Only email events enter the quarantine review queue; report bad links from the extension.</div>';
    }
    const reviewed = ev.review;
    const stateLine = reviewed
      ? `<span class="dot ${ev.status === 'confirmed_phishing' ? 'dot-danger' : ev.status === 'released_safe' ? 'dot-safe' : 'dot-warn'}"></span>
         Reviewed: <span class="chip ${chipClassForStatus(ev.status)}">${esc(statusLabel(ev.status))}</span>
         <span class="muted xs">feedback #${reviewed.id}${reviewed.reviewed_at ? ` · ${esc(fmtShortTime(reviewed.reviewed_at))}` : ''}${ev.feedback_count ? ` · ${ev.feedback_count} report(s) linked` : ''}</span>`
      : `<span class="dot dot-warn"></span> Awaiting review${ev.feedback_count ? ` · ${ev.feedback_count} user report(s) linked` : ''}`;
    return `
      <div class="review-state">${stateLine}</div>
      <input class="input input-sm" data-review-note maxlength="500" placeholder="Reviewer note (optional) — saved with the verified label" value="${esc(reviewed?.note || '')}" aria-label="Reviewer note"/>
      <div class="row row-wrap">
        <button type="button" class="btn btn-danger-solid btn-sm" data-review="confirm_phishing">${icon('shield', 12)} Confirm phishing</button>
        <button type="button" class="btn btn-safe btn-sm" data-review="release_safe">${icon('check', 12)} Release · false positive</button>
        <span class="kbd-hint">writes a verified label for export.csv</span>
      </div>`;
  }

  function wireDrawer(ev) {
    const panel = document.querySelector('.drawer');
    if (!panel || ev.kind !== 'email') return;
    panel.querySelectorAll('[data-review]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const decision = btn.dataset.review;
        const note = panel.querySelector('[data-review-note]')?.value.trim() || null;
        panel.querySelectorAll('[data-review]').forEach((b) => (b.disabled = true));
        const original = btn.innerHTML;
        btn.textContent = 'Saving…';
        try {
          const res = await api.post(`/api/events/${ev.id}/review`, { decision, note });
          latestEvent = res.event;
          toast(decision === 'confirm_phishing' ? `Event #${ev.id} confirmed phishing — verified label saved` : `Event #${ev.id} released as false positive — verified label saved`, 'safe');
          renderDrawer(res.event, { updateOnly: true });
          refreshCounts();
          loadList({ showSkeleton: false });
        } catch (err) {
          toast(err.message || 'Review failed', 'danger', 4500);
          btn.innerHTML = original;
          panel.querySelectorAll('[data-review]').forEach((b) => (b.disabled = false));
        }
      })
    );
  }

  function renderDrawer(ev, { updateOnly = false } = {}) {
    const parts = { kicker: drawerKicker(ev), title: drawerTitle(ev), body: buildDrawerBody(ev), footer: buildDrawerFooter(ev) };
    if (updateOnly) setDrawerContent(parts);
    else {
      openDrawer({
        ...parts,
        onClose: () => {
          state.selectedId = null;
          paintSelectedRow();
          replaceQuery(state.q ? { q: state.q } : {});
        },
      });
    }
    wireDrawer(ev);
  }

  async function openEvent(id, { viaKeys = false } = {}) {
    state.selectedId = Number(id);
    paintSelectedRow();
    if (!viaKeys) replaceQuery({ ...(state.q ? { q: state.q } : {}), event: id });
    const panel = openDrawer({
      kicker: `<span class="chip">Event #${esc(id)}</span>`,
      title: 'Loading event…',
      body: '<span class="skel skel-card" style="height:170px"></span><span class="skel skel-card mt-3" style="height:130px"></span>',
      footer: '',
      onClose: () => {
        state.selectedId = null;
        paintSelectedRow();
        replaceQuery(state.q ? { q: state.q } : {});
      },
    });
    panel.querySelector('[data-drawer-close]')?.focus({ preventScroll: true });
    try {
      const ev = await api.get(`/api/events/${id}`);
      latestEvent = ev;
      if (!isDrawerOpen() || document.querySelector('.drawer') !== panel) return; // closed or replaced before load finished
      setDrawerContent({ kicker: drawerKicker(ev), title: drawerTitle(ev), body: buildDrawerBody(ev), footer: buildDrawerFooter(ev) });
      wireDrawer(ev);
    } catch (err) {
      if (document.querySelector('.drawer') !== panel) return;
      setDrawerContent({
        title: `Event #${id} could not be loaded`,
        body: `<div class="error-box" role="alert"><div class="eyebrow">Request failed</div><div class="title">${esc(err.message || 'Unknown error')}</div><div class="card-note">The event may have been purged from the database.</div></div>`,
      });
    }
  }

  // ---------- filters + events ----------
  function clearFilters() {
    Object.assign(state, { source: '', kind: '', min_risk: '', from: '', to: '', q: '', offset: 0 });
    root.querySelectorAll('[data-f]').forEach((el) => {
      el.value = '';
    });
    loadList({ showSkeleton: false });
  }

  function toggleSort(key) {
    if (key === 'ts') state.sort = state.sort === 'ts_desc' ? 'ts_asc' : 'ts_desc';
    else if (key === 'risk') state.sort = state.sort === 'risk_desc' ? 'risk_asc' : 'risk_desc';
    state.offset = 0;
    loadList({ showSkeleton: false });
  }

  const debouncedSearch = debounce(() => {
    state.q = root.querySelector('[data-f="q"]').value.trim();
    state.offset = 0;
    loadList({ showSkeleton: false });
  }, 260);

  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-f="q"]')) debouncedSearch();
  });
  root.addEventListener('change', (e) => {
    const f = e.target.dataset?.f;
    if (f && f !== 'q') {
      state[f] = e.target.value;
      state.offset = 0;
      loadList({ showSkeleton: false });
    }
  });
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-status-chip]');
    if (chip) {
      if (state.status === chip.dataset.statusChip) return;
      state.status = chip.dataset.statusChip;
      state.offset = 0;
      paintChips();
      loadList();
      return;
    }
    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      toggleSort(sortBtn.dataset.sort);
      return;
    }
    const page = e.target.closest('[data-page]');
    if (page) {
      state.offset = page.dataset.page === 'next' ? state.offset + state.limit : Math.max(0, state.offset - state.limit);
      loadList();
      return;
    }
    if (e.target.closest('[data-clear-filters]')) {
      clearFilters();
      return;
    }
    if (e.target.closest('[data-retry-list]')) {
      loadList();
      return;
    }
    const tr = e.target.closest('tr[data-id]');
    if (tr) openEvent(tr.dataset.id);
  });

  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target)) return;
    const key = e.key.toLowerCase();
    if (key === 'j' || key === 'k') {
      if (!state.items.length) return;
      e.preventDefault();
      const dir = key === 'j' ? 1 : -1;
      let idx = state.items.findIndex((it) => it.id === state.selectedId);
      idx = idx === -1 ? (dir === 1 ? 0 : state.items.length - 1) : Math.max(0, Math.min(state.items.length - 1, idx + dir));
      const nextId = state.items[idx].id;
      if (isDrawerOpen()) {
        openEvent(nextId, { viaKeys: true });
      } else {
        state.selectedId = nextId;
        paintSelectedRow();
        tableHost.querySelector(`tr[data-id="${nextId}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter' && !isDrawerOpen()) {
      const tr = e.target.closest?.('tr[data-id]');
      const id = tr ? tr.dataset.id : state.selectedId;
      if (id) {
        e.preventDefault();
        openEvent(id);
      }
    }
  };
  document.addEventListener('keydown', onKey);

  // ---------- boot ----------
  const [sys, settings] = await Promise.all([api.get('/api/system'), api.get('/api/settings')]);
  state.counts = sys.counts;
  state.settings = settings;
  store.set('settings', settings);
  store.set('system', sys);
  paintChips();
  await loadList();
  if (init.eventId) await openEvent(init.eventId, { viaKeys: true });

  return () => {
    document.removeEventListener('keydown', onKey);
    debouncedSearch.cancel();
    if (isDrawerOpen()) closeDrawer(true);
  };
}

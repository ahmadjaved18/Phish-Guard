// Settings: posture rail (phase switch), thresholds + presets, data retention/purge, system info.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtBytes, fmtNum, fx, modeLabel, pct } from '../core/format.js';
import { mountPhaseRail } from '../components/phaseRail.js';
import { modal } from '../components/modal.js';
import { toast } from '../components/toast.js';

function kvRows(pairs) {
  return pairs.map(([k, v]) => `<div class="kv-row"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`).join('');
}

function countsRows(c) {
  return kvRows([
    ['Events · total', `${fmtNum(c.events)} <span class="muted">(${fmtNum(c.demo_events)} demo)</span>`],
    ['Events · email / URL', `${fmtNum(c.events_email)} / ${fmtNum(c.events_url)}`],
    ['Quarantined · pending review', `<span class="${c.quarantined > 0 ? 'c-danger' : ''}">${fmtNum(c.quarantined)}</span>`],
    ['Confirmed phishing', fmtNum(c.confirmed_phishing)],
    ['Released safe', fmtNum(c.released_safe)],
    ['Feedback rows · pending', `${fmtNum(c.feedback)} <span class="muted">(${fmtNum(c.feedback_pending)} pending)</span>`],
  ]);
}

export async function settingsView(root, ctx) {
  root.innerHTML = '<span class="skel skel-card" style="height:360px"></span>';
  const [settings, system, report] = await Promise.all([api.get('/api/settings'), api.get('/api/system'), api.get('/api/model/report')]);
  store.set('settings', settings);
  store.set('system', system);

  const m = report.metrics || {};
  const fused = m.fusion?.test || {};
  const op = m.fusion?.fpr_le_1pct_operating_point || {};
  const refText = `Same models, different cut-off. Measured on the first version: at 0.50 it scores test recall ${pct(fused.recall, 2)} with FPR ${pct(fused.fpr, 2)}; at ${fx(op.threshold ?? 0.62, 2)} (validation-selected) test recall is ${pct(op.test?.recall, 2)} with FPR ${pct(op.test?.fpr, 2)}. No retraining happens.`;
  const artifacts = (system.artifacts || [])
    .map((a) => `<div class="kv-row"><span class="k">${esc(a.name)}</span><span class="v">${esc(fmtBytes(a.bytes))} · ${fmtNum(a.bytes)} B</span></div>`)
    .join('');
  const versions = Object.entries(system.versions || {})
    .map(([k, v]) => `<div class="kv-row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`)
    .join('');

  root.innerHTML = `
    <div class="settings-grid">
      <div class="col gap-4">
        <section class="card" aria-label="Deployment phase">
          <div class="card-head">
            <span class="card-title">Deployment phase</span>
            <span class="card-note">Monitor → Warn → Quarantine · persisted in SQLite</span>
          </div>
          <div data-phase-rail></div>
          <p class="card-hint mt-3">Switching phase asks for confirmation and applies to every new scan immediately. Monitor logs and suggests; Warn adds an interstitial with “Continue anyway”; Quarantine blocks links and sends high-risk emails to the review queue.</p>
        </section>

        <section class="card" aria-label="Thresholds">
          <div class="card-head">
            <span class="card-title">Detection thresholds</span>
            <span class="card-note" data-dirty-note></span>
          </div>
          <div class="field">
            <div class="between">
              <label class="field-label" for="th-range">Detection threshold · deliver / warn cut-off</label>
            </div>
            <div class="slider-row">
              <input class="range" id="th-range" data-th type="range" min="0.05" max="0.94" step="0.01" value="${settings.threshold.toFixed(2)}" />
              <span class="slider-val" data-th-val>${fx(settings.threshold, 2)}</span>
            </div>
          </div>
          <div class="preset-row">
            <button type="button" class="btn btn-sm" data-preset="0.50">Default · 0.50</button>
            <button type="button" class="btn btn-sm" data-preset="0.62">0.62 — FPR ≤ 1% operating point</button>
          </div>
          <p class="card-hint mt-3">${esc(refText)}</p>
          <hr class="rule" />
          <div class="field">
            <div class="between">
              <label class="field-label" for="q-range">Quarantine threshold · warn / quarantine cut-off</label>
            </div>
            <div class="slider-row">
              <input class="range" id="q-range" data-q type="range" min="0.06" max="0.99" step="0.01" value="${settings.quarantine_threshold.toFixed(2)}" />
              <span class="slider-val" data-q-val>${fx(settings.quarantine_threshold, 2)}</span>
            </div>
          </div>
          <p class="card-hint mt-3">risk &lt; detection threshold → <span class="mono">deliver</span> · detection ≤ risk &lt; quarantine → <span class="mono">warn</span> · risk ≥ quarantine → <span class="mono">quarantine</span>. Detection must stay below quarantine.</p>
          <div class="row row-wrap mt-4">
            <button type="button" class="btn btn-primary" data-save disabled>${icon('check', 14)} Save thresholds</button>
            <span class="field-error" data-th-error hidden></span>
            <span class="card-hint" data-th-saved></span>
          </div>
        </section>
      </div>

      <div class="col gap-4">
        <section class="card danger-zone" aria-label="Data and retention">
          <div class="card-head">
            <span class="card-title">Data &amp; retention</span>
            <span class="card-note">one local SQLite file · no cloud</span>
          </div>
          <p class="card-note mb-3">Events keep metadata, score, reasons and a 200-character snippet. Full email text is stored <strong>only for quarantined items</strong> (admin review need). Feedback keeps the claim, note, URL and snippet. Nothing leaves this machine.</p>
          <div class="kv-table mb-3" data-counts>${countsRows(system.counts)}</div>
          <div class="row row-wrap">
            <button type="button" class="btn btn-sm btn-danger" data-purge="events">${icon('trash', 12)} Purge events</button>
            <button type="button" class="btn btn-sm btn-danger" data-purge="feedback">${icon('trash', 12)} Purge feedback</button>
            <button type="button" class="btn btn-sm btn-danger-solid" data-purge="all">${icon('trash', 12)} Purge everything</button>
          </div>
        </section>

        <section class="card" aria-label="System information">
          <div class="card-head">
            <span class="card-title">System</span>
            <span class="chip ${system.models_loaded ? 'chip-safe' : 'chip-danger'}"><span class="dot ${system.models_loaded ? 'dot-safe' : 'dot-danger'}"></span>${system.models_loaded ? 'Models loaded' : 'Model load failed'}</span>
          </div>
          ${system.load_error ? `<div class="error-box mb-3"><div class="card-note">${esc(system.load_error)}</div></div>` : ''}
          <div class="kv-table">
            ${kvRows([
              ['Model version', esc(system.model_version)],
              ['Fusion weight w', fx(system.w_text, 2)],
              ['Active phase', esc(modeLabel(settings.mode))],
              ['Thresholds', `t ${fx(settings.threshold, 2)} · q ${fx(settings.quarantine_threshold, 2)}`],
              ['Database', `<span class="wrap-any">${esc(system.db_path)}</span> · ${esc(fmtBytes(system.db_bytes))}`],
            ])}
          </div>
          <div class="eyebrow mt-4 mb-2">Row counts</div>
          <div class="kv-table" data-counts>${countsRows(system.counts)}</div>
          <div class="eyebrow mt-4 mb-2">Model artifacts · read-only</div>
          <div class="kv-table">${artifacts}</div>
          <div class="eyebrow mt-4 mb-2">Library versions</div>
          <div class="kv-table">${versions}</div>
        </section>
      </div>
    </div>`;

  // phase rail
  mountPhaseRail(root.querySelector('[data-phase-rail]'), settings, {
    onChanged: () => ctx.reload(),
  });

  // thresholds
  const thInput = root.querySelector('[data-th]');
  const qInput = root.querySelector('[data-q]');
  const thVal = root.querySelector('[data-th-val]');
  const qVal = root.querySelector('[data-q-val]');
  const saveBtn = root.querySelector('[data-save]');
  const errEl = root.querySelector('[data-th-error]');
  const savedEl = root.querySelector('[data-th-saved]');
  const dirtyNote = root.querySelector('[data-dirty-note]');
  let baseline = { threshold: settings.threshold, quarantine_threshold: settings.quarantine_threshold };

  function readValues() {
    return { threshold: Math.round(Number(thInput.value) * 100) / 100, quarantine_threshold: Math.round(Number(qInput.value) * 100) / 100 };
  }
  function refreshState() {
    const v = readValues();
    thVal.textContent = fx(v.threshold, 2);
    qVal.textContent = fx(v.quarantine_threshold, 2);
    const invalid = v.threshold >= v.quarantine_threshold;
    const dirty = Math.abs(v.threshold - baseline.threshold) > 1e-9 || Math.abs(v.quarantine_threshold - baseline.quarantine_threshold) > 1e-9;
    errEl.hidden = !invalid;
    if (invalid) errEl.textContent = 'Detection threshold must be lower than the quarantine threshold.';
    saveBtn.disabled = invalid || !dirty;
    dirtyNote.textContent = invalid ? 'invalid range' : dirty ? 'unsaved changes' : 'saved';
    dirtyNote.className = `card-note${dirty && !invalid ? ' c-warn' : ''}`;
    if (dirty || invalid) savedEl.textContent = '';
  }
  thInput.addEventListener('input', refreshState);
  qInput.addEventListener('input', refreshState);
  root.querySelectorAll('[data-preset]').forEach((btn) =>
    btn.addEventListener('click', () => {
      thInput.value = Number(btn.dataset.preset).toFixed(2);
      refreshState();
      thInput.focus();
    })
  );
  saveBtn.addEventListener('click', async () => {
    const v = readValues();
    saveBtn.disabled = true;
    try {
      const next = await api.put('/api/settings', v);
      baseline = { threshold: next.threshold, quarantine_threshold: next.quarantine_threshold };
      settings.threshold = next.threshold;
      settings.quarantine_threshold = next.quarantine_threshold;
      store.set('settings', next);
      savedEl.textContent = '';
      refreshState();
      savedEl.textContent = `Saved — new scans use ${fx(next.threshold, 2)} / ${fx(next.quarantine_threshold, 2)}.`;
      toast(`Thresholds saved: ${fx(next.threshold, 2)} / ${fx(next.quarantine_threshold, 2)}`, 'safe');
    } catch (err) {
      errEl.textContent = err.message || 'Could not save thresholds';
      errEl.hidden = false;
      saveBtn.disabled = false;
    }
  });
  refreshState();

  // purge
  const purgeLabels = { events: 'all events', feedback: 'all feedback rows', all: 'all events and feedback' };
  root.querySelectorAll('[data-purge]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const scope = btn.dataset.purge;
      const confirmed = await modal({
        title: 'Purge local data?',
        body: `<p>This permanently deletes <strong>${esc(purgeLabels[scope])}</strong> from <span class="mono wrap-any">${esc(system.db_path)}</span>. It cannot be undone.</p>
          <p class="mt-2">${scope === 'all' ? 'Events, reports and verified labels will be gone — the quarantine queue and CSV export become empty.' : scope === 'events' ? 'Feedback rows are kept, but their linked events will no longer exist.' : 'Events are kept; the CSV export and Reports page become empty.'}</p>`,
        confirmLabel: 'Purge',
        danger: true,
      });
      if (!confirmed) return;
      try {
        const res = await api.post('/api/admin/purge', { scope });
        toast(`Purged ${res.deleted.events} events and ${res.deleted.feedback} feedback rows`, 'safe');
        const sys = await api.get('/api/system');
        store.set('system', sys);
        root.querySelectorAll('[data-counts]').forEach((el) => {
          el.innerHTML = countsRows(sys.counts);
        });
      } catch (err) {
        toast(err.message || 'Purge failed', 'danger', 4500);
      }
    })
  );
}

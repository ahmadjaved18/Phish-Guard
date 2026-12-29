// 03 Threat Intel: 7/14/30-day trends, heuristic brands + departments, suspicious domains, model signal importance.
import { api, qs } from '../core/api.js';
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtDayMonth, fmtNum, fx, pct } from '../core/format.js';
import { lineChart } from '../charts/line.js';
import { barListHTML } from '../charts/bars.js';
import { emptyState } from '../components/bits.js';
import { tableHTML } from '../components/table.js';

const RANGES = [7, 14, 30];

export async function threatsView(root) {
  root.innerHTML = `
    <div class="view-lead">
      <div>
        <div class="view-lead-title">Attack trends</div>
        <div class="view-lead-sub">Brand mentions and departments are heuristics: a brand is a keyword mention in flagged mail (not verified impersonation), and departments exist only on demo-seed envelope metadata. Scores and features are real model output.</div>
      </div>
      <div class="seg" data-range role="group" aria-label="Time range">
        ${RANGES.map((d) => `<button type="button" data-days="${d}" class="${d === 14 ? 'is-active' : ''}">${d} days</button>`).join('')}
      </div>
    </div>

    <section class="card" aria-label="Flagged versus safe timeline">
      <div class="card-head">
        <span class="card-title">Flagged vs safe · daily</span>
        <span class="card-note" data-range-note>Last 14 days</span>
      </div>
      <div data-timeline><span class="skel skel-card" style="height:230px"></span></div>
    </section>

    <div class="grid-main-even">
      <section class="card" aria-label="Top impersonated brands">
        <div class="card-head">
          <span class="card-title">Top impersonated brands</span>
          <span class="card-note">heuristic · keyword mentions in flagged mail</span>
        </div>
        <div data-brands><span class="skel skel-card" style="height:160px"></span></div>
        <p class="card-hint mt-3">Counted once per flagged event whose subject, sender or snippet mentions the brand name. Not proof of real impersonation.</p>
      </section>
      <section class="card" aria-label="Targeted departments">
        <div class="card-head">
          <span class="card-title">Targeted departments</span>
          <span class="card-note">demo-seed metadata only</span>
        </div>
        <div data-depts><span class="skel skel-card" style="height:160px"></span></div>
        <p class="card-hint mt-3">Departments exist only on seeded demo rows (synthetic envelope). Live scans carry no department metadata.</p>
      </section>
    </div>

    <section class="card card-flush" aria-label="Top suspicious links and domains">
      <div class="card-head">
        <span class="card-title">Top suspicious links &amp; domains</span>
        <span class="card-note">Domain mentions in flagged events · link score / risk ≥ threshold</span>
      </div>
      <div data-links><span class="skel skel-card" style="height:140px;margin:16px 18px"></span></div>
    </section>

    <div class="grid-main-even">
      <section class="card" aria-label="URL feature importance">
        <div class="card-head">
          <span class="card-title">URL signals · XGBoost importance</span>
          <span class="card-note">standalone URL model · 27 features</span>
        </div>
        <div data-url-imp><span class="skel skel-card" style="height:260px"></span></div>
      </section>
      <section class="card" aria-label="Top phishing words">
        <div class="card-head">
          <span class="card-title">Text signals · top phishing words</span>
          <span class="card-note">logistic-regression coefficients · TF-IDF</span>
        </div>
        <div data-text-imp><span class="skel skel-card" style="height:260px"></span></div>
      </section>
    </div>`;

  const hosts = {
    timeline: root.querySelector('[data-timeline]'),
    brands: root.querySelector('[data-brands]'),
    depts: root.querySelector('[data-depts]'),
    links: root.querySelector('[data-links]'),
    note: root.querySelector('[data-range-note]'),
  };
  let days = 14;
  let seq = 0;

  async function loadRange(nextDays) {
    days = nextDays;
    const mySeq = ++seq;
    root.querySelectorAll('[data-range] button').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.days) === days));
    hosts.timeline.innerHTML = '<span class="skel skel-card" style="height:230px"></span>';
    hosts.note.textContent = `Last ${days} days`;
    try {
      const stats = await api.get(`/api/stats/overview${qs({ days })}`);
      if (mySeq !== seq) return;
      paintStats(stats);
    } catch (err) {
      if (mySeq !== seq) return;
      hosts.timeline.innerHTML = `<div class="error-box" role="alert"><div class="eyebrow">Request failed</div><div class="title">Could not load threat stats</div><div class="card-note">${esc(err.message || 'Unknown error')}</div><div class="mt-2"><button type="button" class="btn btn-sm" data-retry-stats>${icon('refresh', 12)} Retry</button></div></div>`;
      hosts.timeline.querySelector('[data-retry-stats]')?.addEventListener('click', () => loadRange(days));
    }
  }

  function paintStats(stats) {
    const tl = stats.timeline || [];
    hosts.note.textContent = `Last ${days} days · ${fmtNum(stats.kpis.window_events)} events · ${fmtNum(tl.reduce((s, d) => s + d.flagged, 0))} flagged`;
    if (!stats.kpis.window_events) {
      hosts.timeline.innerHTML = emptyState({
        icon: 'radar',
        title: `No events in the last ${days} days`,
        text: 'Run <span class="mono">scripts/seed_demo.py</span> or scan with the extension to populate the trends.',
      });
    } else {
      hosts.timeline.replaceChildren(
        lineChart({
          labels: tl.map((d) => fmtDayMonth(d.date)),
          series: [
            { name: 'Flagged (risk ≥ threshold)', cls: 'danger', values: tl.map((d) => d.flagged) },
            { name: 'Safe (below threshold)', cls: 'safe', values: tl.map((d) => d.safe) },
          ],
          yMin: 0,
          yFormat: (v) => String(Math.round(v)),
          valueFormat: (v) => String(v),
          tableValues: (v) => String(v),
          firstColLabel: 'Day',
          tooltipTitle: (i) => `${fmtDayMonth(tl[i].date)} · ${tl[i].date} (${tl[i].total} events)`,
          ariaLabel: `Flagged versus safe events per day over the last ${days} days`,
        })
      );
    }

    hosts.brands.innerHTML = barListHTML(
      (stats.top_brands || []).map((b) => ({ label: b.brand, value: b.count, color: 'danger' })),
      { format: (v) => `${v} ${v === 1 ? 'mail' : 'mails'}`, empty: 'No brand keywords found in flagged mail for this window.' }
    );
    hosts.depts.innerHTML = barListHTML(
      (stats.top_departments || []).map((d) => ({ label: d.department, value: d.count, color: 'accent' })),
      { format: (v) => `${v} ${v === 1 ? 'mail' : 'mails'}`, empty: 'No department metadata in this window — departments exist only on demo-seed rows.' }
    );

    const topLinks = stats.top_links || [];
    if (!topLinks.length) {
      hosts.links.innerHTML = emptyState({
        icon: 'link',
        title: 'No suspicious domains in this window',
        text: 'Domains appear here when flagged emails contain links scored at or above the threshold, or when flagged URL scans hit the domain.',
      });
    } else {
      hosts.links.innerHTML = tableHTML({
        clickable: false,
        columns: [
          { key: 'domain', label: 'Domain', render: (r) => `<span class="mono strong">${esc(r.domain)}</span>` },
          { key: 'count', label: 'Mentions', align: 'right', render: (r) => `<span class="mono">${r.count}</span>` },
          { key: 'max_p', label: 'Max p', align: 'right', render: (r) => `<span class="mono ${r.max_p >= stats.quarantine_threshold ? 'c-danger' : 'c-warn'}">${pct(r.max_p, 1)}</span>` },
          { key: 'avg_p', label: 'Avg p', align: 'right', render: (r) => `<span class="mono muted">${pct(r.avg_p, 1)}</span>` },
          { key: 'sample_url', label: 'Sample URL', render: (r) => `<span class="cell-url" title="${esc(r.sample_url)}">${esc(r.sample_url)}</span>` },
        ],
        rows: topLinks,
      });
    }
  }

  root.querySelectorAll('[data-range] button').forEach((btn) => btn.addEventListener('click', () => loadRange(Number(btn.dataset.days))));

  // model signal importance (static, read-only outputs/)
  const report = await api.get('/api/model/report');
  const urlImp = (report.url_feature_importance || []).slice().sort((a, b) => b.importance - a.importance);
  root.querySelector('[data-url-imp]').innerHTML = barListHTML(
    urlImp.map((r) => ({ label: r.feature, value: r.importance, color: 'accent', title: `${r.feature}: ${r.importance}` })),
    { format: (v) => v.toFixed(4), empty: 'url_feature_importance.csv not found.' }
  );
  const words = (report.top_tfidf_words || []).slice(0, 15).map((r) => ({ label: r.phishing_word, value: r.phishing_coef, color: 'danger', title: `${r.phishing_word}: coef ${fx(r.phishing_coef, 4)}` }));
  root.querySelector('[data-text-imp]').innerHTML =
    barListHTML(words, { format: (v) => `+${v.toFixed(2)}`, empty: 'top_tfidf_words.csv not found.' }) +
    `<p class="card-hint mt-3">Coefficient of each token in the TF-IDF + logistic-regression text model (higher = pushes toward phishing). Legitimate-leaning tokens are shown on the Model page.</p>`;

  await loadRange(14);
}

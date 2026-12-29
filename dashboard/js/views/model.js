// 05 Model & Evaluation: read-only scorecard, comparison table, weight sweep, native confusion matrices, signals, figures.
import { api } from '../core/api.js';
import { esc } from '../core/dom.js';
import { fmtNum, fx, pct } from '../core/format.js';
import { lineChart } from '../charts/line.js';
import { barListHTML } from '../charts/bars.js';
import { tableHTML } from '../components/table.js';

function cmHTML(title, sub, e) {
  if (!e) return '';
  return `<div class="cm">
    <div class="cm-title">${esc(title)}</div>
    <div class="cm-sub">${esc(sub)}</div>
    <div class="cm-grid">
      <div class="cm-axis corner">actual ↓ / pred →</div>
      <div class="cm-axis">legit</div>
      <div class="cm-axis">phish</div>
      <div class="cm-axis">legit</div>
      <div class="cm-cell good"><span class="n">${fmtNum(e.tn)}</span><span class="l">TN</span></div>
      <div class="cm-cell bad"><span class="n">${fmtNum(e.fp)}</span><span class="l">FP · false alarm</span></div>
      <div class="cm-axis">phish</div>
      <div class="cm-cell miss"><span class="n">${fmtNum(e.fn)}</span><span class="l">FN · missed</span></div>
      <div class="cm-cell good"><span class="n">${fmtNum(e.tp)}</span><span class="l">TP</span></div>
    </div>
  </div>`;
}

// Headline card: the first models against the ones in use, on data neither was tuned on.
function currentModelsHTML({ url, email }) {
  const mono = (v) => (v === undefined ? '—' : `<span class="mono">${pct(v, 1)}</span>`);
  const rows = [];
  if (url) {
    rows.push({ name: 'Links · sites never seen in training', v1: url.test.v1, v2: url.test.v2 });
    rows.push({ name: 'Links · sites first reported from July 2026', v1: url.future.v1, v2: url.future.v2 });
    rows.push({ name: 'Links · disguised with www., https and an article path', v1: { caught: url.attacks.test.article_path.v1 }, v2: { caught: url.attacks.test.article_path.v2 } });
  }
  if (email?.collections) {
    rows.push({ name: 'Emails · original test set, text and links combined', v1: email.fused_original_test.v1, v2: email.fused_original_test.v2 });
    rows.push({ name: 'Emails · TREC 2007', ...email.collections.TREC_07 });
    rows.push({ name: 'Emails · Nazario phishing', ...email.collections.Nazario });
  }
  if (!rows.length) return '';
  const db = email?.distilbert;
  const names = { original: 'original test', CEAS_08: 'CEAS 2008', TREC_07: 'TREC 2007', Nazario: 'Nazario' };
  return `<section class="card" aria-label="First version against current version">
      <div class="card-head"><span class="card-title">First version against current version</span><span class="card-note">caught = phishing flagged · false alarms = legitimate flagged</span></div>
      ${tableHTML({
        clickable: false,
        columns: [
          { key: 'name', label: 'Test' },
          { key: 'a', label: 'First: caught', align: 'right', render: (r) => mono(r.v1.caught) },
          { key: 'b', label: 'Now: caught', align: 'right', render: (r) => mono(r.v2.caught) },
          { key: 'c', label: 'First: false alarms', align: 'right', render: (r) => mono(r.v1.false_alarms) },
          { key: 'd', label: 'Now: false alarms', align: 'right', render: (r) => mono(r.v2.false_alarms) },
        ],
        rows,
      })}
      <p class="card-hint mt-3">Try to break them yourself in <a class="link-btn" href="#/lab">Fool the AI</a>.</p>
    </section>
    ${
      db
        ? `<section class="card mt-4" aria-label="DistilBERT comparison">
      <div class="card-head"><span class="card-title">TF-IDF against DistilBERT</span><span class="card-note">same ${fmtNum(db.setup.train_emails)} training emails for both · benchmark only</span></div>
      ${tableHTML({
        clickable: false,
        columns: [
          { key: 'name', label: 'Tested on' },
          { key: 'a', label: 'TF-IDF: caught', align: 'right', render: (r) => mono(r.t.recall) },
          { key: 'b', label: 'DistilBERT: caught', align: 'right', render: (r) => mono(r.d.recall) },
          { key: 'c', label: 'TF-IDF: false alarms', align: 'right', render: (r) => mono(r.t.fpr) },
          { key: 'd', label: 'DistilBERT: false alarms', align: 'right', render: (r) => mono(r.d.fpr) },
        ],
        rows: Object.keys(names).map((k) => ({ name: names[k], t: db.tfidf[k], d: db.distilbert[k] })),
      })}
    </section>`
        : ''
    }`;
}

export async function modelView(root) {
  root.innerHTML = `
    <div class="view-lead">
      <div>
        <div class="view-lead-title">Read-only scorecard</div>
        <div class="view-lead-sub">Every figure on this page is read from <span class="mono">outputs/</span> (metrics.json, results_table.csv, top_tfidf_words.csv, url_feature_importance.csv, figures/). The service never writes to outputs/ and nothing is retrained here.</div>
      </div>
    </div>
    <div data-body><span class="skel skel-card" style="height:300px"></span></div>`;

  const [report, evidence] = await Promise.all([api.get('/api/model/report'), api.get('/api/lab/evidence').catch(() => ({}))]);
  const m = report.metrics || {};
  const fusedTest = m.fusion?.test || {};
  const fusedVal = m.fusion?.validation || {};
  const op = m.fusion?.fpr_le_1pct_operating_point || {};
  const urlTest = m.url_external_model?.test || {};
  const textTest = m.email_test || {};
  const uciTest = m.uci?.test || {};
  const targets = m.targets || {};
  const ws = m.fusion?.weight_sweep_validation || [];
  const okMark = '<span class="c-safe">✓</span>';
  const noMark = '<span class="c-danger">✗</span>';

  const tiles = `
    <div class="score-tiles" aria-label="Target scorecard">
      <div class="score-tile">
        <span class="k">Recall · target &gt; 95%</span>
        <span class="v c-safe">${pct(fusedTest.recall, 2)}</span>
        <span class="target ${targets.recall_gt_95pct ? 'c-safe' : 'c-danger'}">${targets.recall_gt_95pct ? `${okMark} target met` : `${noMark} target missed`}</span>
        <span class="sub">Fused model · test split · n = ${fmtNum(fusedTest.n)} emails · accuracy ${pct(fusedTest.accuracy, 2)}</span>
      </div>
      <div class="score-tile">
        <span class="k">False positive rate · target &lt; 1%</span>
        <span class="v c-danger">${pct(fusedTest.fpr, 2)}</span>
        <span class="target ${targets.fpr_lt_1pct ? 'c-safe' : 'c-danger'}">${targets.fpr_lt_1pct ? `${okMark} target met` : `${noMark} target missed`}</span>
        <span class="sub">Reported honestly: ${fmtNum(fusedTest.fp)} false alarms in ${fmtNum(fusedTest.tn + fusedTest.fp)} legitimate test emails.</span>
      </div>
      <div class="score-tile">
        <span class="k">Low-FPR operating point @ ${fx(op.threshold ?? report.preset_threshold, 2)}</span>
        <span class="v c-warn">${pct(op.test?.recall, 2)}</span>
        <span class="target c-safe">${okMark} FPR ${pct(op.test?.fpr, 2)} ≤ 1%</span>
        <span class="sub">Recall shown · threshold selected on validation (FPR ${pct(op.validation?.fpr, 2)}), evaluated once on test. Same models, no retraining.</span>
      </div>
      <div class="score-tile">
        <span class="k">URL-string model · test</span>
        <span class="v">${pct(urlTest.recall, 2)}</span>
        <span class="target c-safe">${okMark} recall · FPR ${pct(urlTest.fpr, 2)}</span>
        <span class="sub">Standalone XGBoost, 27 URL features · n = ${fmtNum(urlTest.n)} URLs · accuracy ${pct(urlTest.accuracy, 2)}</span>
      </div>
    </div>`;

  const comparison = tableHTML({
    clickable: false,
    columns: [
      { key: 'model', label: 'Model' },
      { key: 'n', label: 'n', align: 'right', render: (r) => `<span class="mono">${fmtNum(r.n)}</span>` },
      { key: 'threshold', label: 'Threshold', align: 'right', render: (r) => `<span class="mono">${fx(r.threshold, 2)}</span>` },
      { key: 'accuracy', label: 'Accuracy', align: 'right', render: (r) => `<span class="mono">${pct(r.accuracy, 2)}</span>` },
      { key: 'precision', label: 'Precision', align: 'right', render: (r) => `<span class="mono">${pct(r.precision, 2)}</span>` },
      { key: 'recall', label: 'Recall', align: 'right', render: (r) => `<span class="mono strong">${pct(r.recall, 2)}</span>` },
      { key: 'f1', label: 'F1', align: 'right', render: (r) => `<span class="mono">${pct(r.f1, 2)}</span>` },
      { key: 'roc_auc', label: 'ROC-AUC', align: 'right', render: (r) => `<span class="mono">${fx(r.roc_auc, 4)}</span>` },
      { key: 'fpr', label: 'FPR', align: 'right', render: (r) => `<span class="mono ${r.fpr >= 0.01 ? 'c-danger' : 'c-safe'}">${pct(r.fpr, 2)}</span>` },
    ],
    rows: report.results_table || [],
    rowAttrs: (r) => (String(r.model).startsWith('Fused') ? 'data-highlight="1"' : ''),
  });

  const figures = (report.figures || [])
    .map(
      (f) => `<button type="button" class="figure-btn" data-figure="${esc(f.url)}" data-caption="${esc(f.title)}" aria-label="Open figure: ${esc(f.title)}">
        <img src="${esc(f.url)}" alt="${esc(f.title)}" loading="lazy"/>
        <span class="figure-cap">${esc(f.title)}</span>
      </button>`
    )
    .join('');

  root.querySelector('[data-body]').innerHTML = `
    ${currentModelsHTML(evidence)}
    <div class="block-title mt-3">First version, as submitted</div>
    ${tiles}

    <section class="card" aria-label="Model comparison">
      <div class="card-head">
        <span class="card-title">Comparison · test split</span>
        <span class="card-note">Keyword baseline vs text-only vs link-only (linked subset) vs fused · threshold 0.50</span>
      </div>
      ${comparison}
      <p class="card-hint mt-3">Source: <span class="mono">outputs/results_table.csv</span>. The URL link model is evaluated only on the ${fmtNum(m.fusion?.test_emails_with_link)} test emails that contain a link; fusion uses that link model for email links (w = ${fx(m.fusion?.w_text, 2)}).</p>
    </section>

    <div class="grid-main-even">
      <section class="card" aria-label="Fusion weight sweep">
        <div class="card-head">
          <span class="card-title">Fusion weight sweep · validation F1</span>
          <span class="card-note">w = weight on p_text · selected w = ${fx(m.fusion?.w_text, 2)}</span>
        </div>
        <div data-sweep></div>
        <hr class="rule" />
        <div class="leaders">
          <div class="leader"><span class="leader-label">Fused · validation F1 / recall / FPR</span><span class="leader-dots"></span><span class="leader-val">${pct(fusedVal.f1, 2)} / ${pct(fusedVal.recall, 2)} / ${pct(fusedVal.fpr, 2)}</span></div>
          <div class="leader"><span class="leader-label">Fused · test F1 / recall / FPR</span><span class="leader-dots"></span><span class="leader-val">${pct(fusedTest.f1, 2)} / ${pct(fusedTest.recall, 2)} / ${pct(fusedTest.fpr, 2)}</span></div>
          <div class="leader"><span class="leader-label">Test emails with ≥ 1 link</span><span class="leader-dots"></span><span class="leader-val">${fmtNum(m.fusion?.test_emails_with_link)} of ${fmtNum(fusedTest.n)}</span></div>
          <div class="leader"><span class="leader-label">Link model AUC on validation email links</span><span class="leader-dots"></span><span class="leader-val">${fx(m.fusion?.external_url_model_on_email_links_val_auc, 4)} <span class="muted">(modern-URL model, not used)</span></span></div>
        </div>
        <p class="card-hint mt-3">Validation F1 (threshold fixed at 0.50) for w from 0.00 to 1.00. Test is evaluated once at the selected w.</p>
      </section>
      <section class="card" aria-label="Confusion matrices">
        <div class="card-head">
          <span class="card-title">Confusion matrices · drawn from tn/fp/fn/tp</span>
          <span class="card-note">real counts from metrics.json</span>
        </div>
        <div class="grid-main-even gap-3">
          ${cmHTML('Text model', `email test · n = ${fmtNum(textTest.n)} · threshold ${fx(textTest.threshold, 2)}`, textTest)}
          ${cmHTML('Fused model', `email test · n = ${fmtNum(fusedTest.n)} · threshold ${fx(fusedTest.threshold, 2)}`, fusedTest)}
          ${cmHTML('URL-string model', `URL test · n = ${fmtNum(urlTest.n)} · threshold ${fx(urlTest.threshold, 2)}`, urlTest)}
          ${cmHTML('UCI RandomForest', `UCI test · n = ${fmtNum(uciTest.n)} · threshold ${fx(uciTest.threshold, 2)}`, uciTest)}
        </div>
        <p class="card-hint mt-3">Green = correct (TN/TP), red = false alarms (FP), amber = missed phishing (FN). Fused validation F1 ${fx(fusedVal.f1, 4)}.</p>
      </section>
    </div>

    <div class="grid-main-even">
      <section class="card" aria-label="Top TF-IDF words">
        <div class="card-head">
          <span class="card-title">Top TF-IDF words · logistic-regression coefficients</span>
          <span class="card-note">top 12 each way · model now in use</span>
        </div>
        <div class="eyebrow mb-2">Toward phishing (+)</div>
        <div data-words-phish></div>
        <div class="eyebrow mb-2 mt-5">Toward legitimate (−)</div>
        <div data-words-legit></div>
      </section>
      <section class="card" aria-label="URL feature importance">
        <div class="card-head">
          <span class="card-title">URL feature importance · model now in use</span>
          <span class="card-note">gain importance</span>
        </div>
        <div data-url-imp></div>
      </section>
    </div>

    <section class="card" aria-label="Figures">
      <div class="card-head">
        <span class="card-title">Figures · outputs/figures</span>
        <span class="card-note">select a figure to enlarge · Esc closes</span>
      </div>
      <div class="figure-grid">${figures}</div>
    </section>`;

  // highlight fused row in comparison table (static, not clickable)
  root.querySelectorAll('tr[data-highlight]').forEach((tr) => tr.classList.add('is-highlight'));

  // weight sweep
  const sweepHost = root.querySelector('[data-sweep]');
  if (ws.length) {
    const f1s = ws.map((p) => p.f1);
    const minF = Math.min(...f1s);
    const maxF = Math.max(...f1s);
    const yMin = Math.floor((minF - 0.002) * 1000) / 1000;
    const yMax = Math.ceil((maxF + 0.0015) * 1000) / 1000;
    const markerIndex = ws.findIndex((p) => Math.abs(p.w - (m.fusion?.w_text ?? 0.8)) < 1e-9);
    sweepHost.append(
      lineChart({
        labels: ws.map((p) => fx(p.w, 2)),
        series: [{ name: 'Validation F1', cls: 'accent', values: f1s }],
        yMin,
        yMax,
        yFormat: (v) => v.toFixed(3),
        valueFormat: (v) => v.toFixed(4),
        markerIndex,
        markerLabel: markerIndex >= 0 ? `selected w = ${fx(ws[markerIndex].w, 2)} → F1 ${ws[markerIndex].f1.toFixed(4)}` : '',
        firstColLabel: 'w (text weight)',
        tooltipTitle: (i) => `w = ${fx(ws[i].w, 2)} (text) / ${fx(1 - ws[i].w, 2)} (link)`,
        ariaLabel: 'Validation F1 as a function of the fusion text weight w',
      })
    );
  } else {
    sweepHost.innerHTML = '<div class="contrib-empty">Weight sweep not found in metrics.json.</div>';
  }

  // signals
  const words = report.top_tfidf_words || [];
  root.querySelector('[data-words-phish]').innerHTML = barListHTML(
    words.slice(0, 12).map((r) => ({ label: r.phishing_word, value: r.phishing_coef, color: 'danger' })),
    { format: (v) => `+${v.toFixed(2)}`, empty: 'top_tfidf_words.csv not found.' }
  );
  root.querySelector('[data-words-legit]').innerHTML = barListHTML(
    words.slice(0, 12).map((r) => ({ label: r.legit_word, value: Math.abs(r.legit_coef), color: 'safe' })),
    { format: (v) => `\u2212${v.toFixed(2)}`, empty: 'top_tfidf_words.csv not found.' }
  );
  const urlImp = (report.url_feature_importance || []).slice().sort((a, b) => b.importance - a.importance);
  root.querySelector('[data-url-imp]').innerHTML = barListHTML(
    urlImp.map((r) => ({ label: r.feature, value: r.importance, color: 'accent' })),
    { format: (v) => v.toFixed(4), empty: 'url_feature_importance.csv not found.' }
  );

  // lightbox
  const lightbox = document.createElement('div');
  lightbox.className = 'lightbox';
  lightbox.hidden = true;
  lightbox.setAttribute('role', 'dialog');
  lightbox.setAttribute('aria-modal', 'true');
  lightbox.setAttribute('aria-label', 'Figure viewer');
  lightbox.innerHTML = '<img alt="" src=""/><div class="lightbox-cap"></div>';
  document.body.append(lightbox);
  const lbImg = lightbox.querySelector('img');
  const lbCap = lightbox.querySelector('.lightbox-cap');
  const closeLb = () => {
    lightbox.hidden = true;
    lbImg.removeAttribute('src');
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !lightbox.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeLb();
    }
  };
  document.addEventListener('keydown', onKey);
  lightbox.addEventListener('click', closeLb);
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-figure]');
    if (!btn) return;
    lbImg.src = btn.dataset.figure;
    lbImg.alt = btn.dataset.caption || 'Figure';
    lbCap.textContent = btn.dataset.caption || '';
    lightbox.hidden = false;
  });

  return () => {
    document.removeEventListener('keydown', onKey);
    lightbox.remove();
  };
}

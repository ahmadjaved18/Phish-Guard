# PhishGuard: AI-Based Phishing Detection System

**Final Project Report — Group 3**
**Course:** Artificial Intelligence · **6th Semester (3M)** · **December 2026**

| # | Name | Roll No |
|---|---|---|
| 1 | Mashhood Khan | S24BSEEN1M01145 |
| 2 | Ahmad Javed | S24BSEEN1M01140 |
| 3 | Abdul Moeez Mughal | S24BSEEN1M01152 |
| 4 | Muhammad Irfan | S24BSEEN1M01128 |
| 5 | Muhammad Arsalan Khalid | S24BSEEN1M01147 |

---

## Abstract

PhishGuard is an AI-based phishing detection system that scores both email text and URLs and combines the two signals into a single phishing risk score (0–100%) with an explanation of the decision. The system uses a two-branch machine-learning design: a TF-IDF + Logistic Regression model for email text and an XGBoost model over 27 URL-string features for links, combined by weighted late fusion (`w = 0.80`). On the untouched test split, the fused model reaches **97.53% accuracy, 97.32% recall, 2.26% false-positive rate and ROC-AUC 0.9967** at threshold 0.50. A validation-selected operating point for ≤ 1% FPR (threshold 0.62) gives 93.72% recall and 0.82% FPR; both operating points are reported honestly. Beyond the models, a full working prototype was built: a local FastAPI service with SQLite logging, a 9-view administrator dashboard, a Chrome/Edge Manifest V3 browser extension (link guard, warning/blocked pages, popup scanner), deployment phases (monitor → warn → quarantine), and a feedback loop that exports only administrator-verified labels for future retraining. Testing on data from other sources then showed that these figures were too optimistic: the URL model had largely learned to look for `www.`, and the text model caught fewer phishing emails from collections it had not seen. Section 6 describes how we found this and the second version that replaces both models. On 26,830 links from websites absent from its training data, the second URL model catches 90.6% of phishing links with 4.6% false alarms, against 81.7% and 71.3% for the first. Deviations from the proposal are documented in Section 9.

---

## 1. Problem Analysis

Phishing is one of the most common entry points for account takeover, data breaches and ransomware. Attackers imitate trusted parties through email, messages and websites and trick users into revealing passwords, paying money or installing malware. Blacklists only catch already-known sites, rule-based filters rely on fixed keywords that are easy to bypass, and modern phishing uses HTTPS, copied brand designs and fluent AI-generated text that is hard to distinguish by eye.

Organisations receive thousands of emails per day, so manual review cannot scale. An effective defence needs to learn patterns from labelled examples, generalise to unseen attacks, produce a risk score in real time, and explain why a message or link looks suspicious.

## 2. Proposed Solution and System Overview

PhishGuard analyses every scanned email and every clicked link and produces a phishing risk score from 0 to 100%. Based on the score and the active deployment phase it recommends or takes one of three actions: **deliver**, **warn**, or **quarantine**. The prototype consists of four parts:

| Component | Purpose |
|---|---|
| ML pipeline (`notebooks/PhishGuard_Colab.ipynb`, artifacts in `outputs/`) | Trains and evaluates the text model, URL model, fusion and benchmarks |
| FastAPI service (`service/`) | Loads the saved models, scores URLs/emails, explains decisions, logs events and feedback in SQLite |
| Administrator dashboard (`dashboard/`) | Overview, Quarantine review queue, Threat Intel, Reports, Model & Evaluation, Scan, Fool the AI, You vs the AI, Settings |
| Browser extension (`extension/`) | Link guard before opening links, warning/blocked interstitials, popup scanner, context menus, feedback |

The service is local-first (`127.0.0.1:8000`), uses the existing `.venv` that matches the pickled models, and never writes to `outputs/` or `data/`.

## 3. Data Sources and Preprocessing

### 3.1 Datasets used

| Use | Dataset | Rows / details |
|---|---|---|
| Email text branch + fusion link model (links from its training emails) | `zefang-liu/phishing-email-dataset` (`Phishing_Email.csv`, Hugging Face) | 18,634 usable rows: 11,322 safe / 7,312 phishing |
| URL-string branch | `raw_data.csv` from `dattatejaofficial/url-phishing-detection` | 253,098 raw `url,label` rows → 219,828 after exact-duplicate removal (112,836 legitimate / 106,992 phishing) |
| UCI benchmark | `uci_phishing.csv` from `zhang-systems/phishing-detection` | 5,849 deduplicated rows (2,830 phishing / 3,019 legitimate), 30 features |

### 3.2 Cleaning, balancing and splits

- **Email text:** 18,634 raw rows → 17,159 after removing missing values and duplicate cleaned texts (10,683 legitimate / 6,476 phishing) → larger class undersampled to 6,476 → **12,952 balanced rows** (6,476 each) → stratified 70/15/15 split: **train 9,066 / validation 1,943 / test 1,943**. Emails containing at least one link: train 1,845, validation 411, test 420.
- **URL-string:** 253,098 raw URLs → **219,828** rows after removing exact duplicate feature rows → stratified split **153,879 / 32,974 / 32,975**.
- **UCI:** 5,849 rows → split **4,094 / 877 / 878**.
- **Preprocessing (email):** strip HTML, unescape entities, lower-case, replace URLs with `urltoken`, replace digits with `num`, drop empty texts, remove duplicates. Links are extracted with a URL regex; the service caps scoring at 25 links per email.
- **URL features (27):** 25 features from the `URLFeaturesExtraction` helper (length, dots, subdomains, HTTPS, domain/path/query lengths, entropies, digit/special-character counts, token counts, etc.) plus `at_symbol_count` (`@` count) and `url_has_ipv4` (IP address as host), matching the proposal's URL-level requirements.

**Deviation:** the proposal named Nazario + Enron + SpamAssassin for email and UCI extended with fresh PhishTank/OpenPhish + Tranco for URLs. This project used the public datasets above instead (see Section 9 for reasons and consequences).

## 4. Methodology

The workflow follows the standard supervised-learning plan: preprocessing → training → fusion → evaluation on untouched test data → comparison against a keyword baseline → explainability.

### 4.1 Email text branch (NLP)

TF-IDF vectorizer with word 1–2 grams, `max_features=50,000`, `sublinear_tf=True`, fit on the training split only, followed by `LogisticRegression(max_iter=1000)`.

### 4.2 URL branch (ML)

- **Standalone URL model:** XGBoost (`n_estimators=300`, `max_depth=6`, learning rate 0.1, `tree_method="hist"`) on the 27 URL-string features from 219,828 URLs. Used by the service for link scoring (`/api/score/url`, browser link guard).
- **UCI benchmark:** Random Forest (200 trees) on the 30-feature UCI dataset, evaluated separately to cover the dataset named in the proposal.

### 4.3 Fusion and the email-link model

The external 220k-URL model is trained on modern URLs, where most legitimate links use HTTPS, while links in the old email corpus rarely use HTTPS. On validation email links, the external model got only **AUC 0.562**. A separate URL model with the same 27 features was therefore trained on the **4,132 links extracted from the email training split only** (3,029 from legitimate emails, 1,103 from phishing emails; link label = email label). This link model reached AUC 0.9195 (validation) and 0.8936 (test) on linked emails.

For each email:

1. `p_text` = text model probability.
2. Extract links; score each with the fusion link model; `p_url = max` link probability; if there is no link, `p_url = None`.
3. Fuse: `risk = w · p_text + (1 − w) · p_url`; with no link, `risk = p_text`.
4. `w` was tuned on the validation set over a 0.00–1.00 grid (step 0.05) by F1 at threshold 0.5; chosen **`w = 0.80`**. The test set was evaluated once.

### 4.4 Decision logic and deployment phases

| risk | suggested action |
|---|---|
| `risk < threshold` (default 0.50) | `deliver` |
| `threshold ≤ risk < quarantine_threshold` (default 0.75) | `warn` |
| `risk ≥ quarantine_threshold` | `quarantine` |

| active phase | returned action |
|---|---|
| `monitor` (default) | `logged` always — extension opens normally, event recorded with `suggested_action` |
| `warn` | `warn` if suggested is warn or quarantine, otherwise `deliver` — interstitial with "Continue anyway" |
| `quarantine` | `suggested_action` — quarantine shows blocked page and queues email for review |

A one-click **0.62 threshold preset** in the dashboard represents the validation-selected FPR ≤ 1% operating point; no retraining or model changes are involved.

### 4.5 Evaluation and explainability

Metrics: accuracy, precision, recall, F1, ROC-AUC, false-positive rate (FPR), confusion matrix — all on the untouched test split. A keyword-rule baseline is included for comparison. Explanations use only real model math: Logistic Regression coefficient × TF-IDF value per token, XGBoost feature contributions (`pred_contribs`) per URL feature, and the built-in feature importance for global analysis.

## 5. Results and Evaluation

### 5.1 Main comparison (test set, threshold 0.50)

| Model | n | Accuracy | Precision | Recall | F1 | ROC-AUC | FPR |
|---|---|---|---|---|---|---|---|
| Keyword rule baseline (all test emails) | 1,943 | 0.5939 | 0.6757 | 0.3605 | 0.4701 | 0.5938 | 0.1728 |
| Text model only (all test emails) | 1,943 | 0.9727 | 0.9742 | 0.9712 | 0.9727 | 0.9966 | 0.0257 |
| URL link model only (420 test emails with links) | 420 | 0.8881 | 0.7857 | 0.7476 | 0.7662 | 0.8936 | 0.0662 |
| **Fused model (all test emails)** | 1,943 | **0.9753** | **0.9772** | **0.9732** | **0.9752** | **0.9967** | **0.0226** |
| URL-string model (standalone, 219,828 URLs) | 32,975 | 0.9818 | 0.9941 | 0.9685 | 0.9811 | 0.9971 | 0.0055 |
| UCI Random Forest (UCI benchmark) | 878 | 0.9396 | 0.9366 | 0.9388 | 0.9377 | 0.9857 | 0.0596 |

Fused test confusion matrix: **TN 950, FP 22, FN 26, TP 945**. Fusion only changes emails that contain links (420 / 1,943 test emails), so its gain over the text-only model is modest but consistent in accuracy and F1.

### 5.2 Target check and FPR ≤ 1% operating point

- At threshold **0.50**: recall **97.32%** ✅ (> 95% target), FPR **2.26%** ❌ (< 1% target).
- At the validation-selected threshold **0.62** (best validation threshold with FPR ≤ 1%): validation recall 95.06%, FPR 0.93%; test **recall 93.72% ❌, FPR 0.82% ✅** (test confusion: TN 964, FP 8, FN 61, TP 910).

The two targets (recall > 95% and FPR < 1%) are **not met simultaneously**; both operating points are reported and the test set was not tuned on.

### 5.3 Figures

![Confusion matrices](outputs/figures/confusion_matrices.png)
*Confusion matrices for the text, URL and fused models.*

![ROC curves](outputs/figures/roc_curves.png)
*ROC curves on the test set.*

![Top TF-IDF words](outputs/figures/top_tfidf_words.png)
*Top TF-IDF words by Logistic Regression coefficient for each class.*

![URL feature importance](outputs/figures/url_feature_importance.png)
*XGBoost feature importance for the standalone URL model.*

### 5.4 Explainability

**Top TF-IDF words** (`outputs/top_tfidf_words.csv`): phishing — `click`, `http`, `free`, `money`, `remove`, `online`, `email`, `com`; legitimate — `enron`, `urltoken`, `wrote`, `language`, `thanks`, `university`, `linguistics`, `attached`.

**Top URL features** (`outputs/url_feature_importance.csv`): `has_https` 0.549, `subdomain_count` 0.103, `avg_token_length` 0.044, `spl_char_count` 0.032, `sld_has_hyphen` 0.031, `path_token_count` 0.029, `path_len` 0.026. The added proposal features have low global importance: `at_symbol_count` 0.009, `url_has_ipv4` 0.000 (rare in the dataset).

**Worked examples** (`outputs/explanation_examples.md`):

1. Phishing email with link — caught: `p_text = 0.973`, `p_url = 0.047`, fused risk `0.788`; top phishing words `click (+0.277)`, `mortgage (+0.220)`, `loan (+0.171)`, `offer (+0.157)`, `free (+0.108)`.
2. Phishing email without link — caught: `p_text = 0.937`, no link → risk `0.937`; top phishing words `money (+0.236)`, `free (+0.211)`, `receive (+0.142)`.
3. Legitimate email — correctly cleared: `p_text = 0.019`, no link → risk `0.019`; strongest legitimate words `enron (−0.726)`, `vince (−0.228)`, `ect (−0.186)`.

### 5.5 Runtime

The full notebook runs in **~45 seconds locally** (and ~1–2 minutes on free Colab CPU): email TF-IDF + LR ~11 s, URL featurization of 253k rows + XGBoost ~20 s, UCI Random Forest ~1 s, link model + fusion + figures ~5 s.

## 6. Second Version: Finding and Fixing Shortcut Learning

Sections 3 to 5 describe the first version as it was built and evaluated. This section describes what we found when we tested it on data from other sources, and what we changed.

### 6.1 The URL model had learned the dataset, not phishing

In `raw_data.csv`, 93% of legitimate URLs start with `www.`, against 13% of phishing URLs. A single rule, "no `www.` means phishing", scores 90% accuracy on that file. The model learned the same shortcut, and the test split could not reveal it because it came from the same file.

| Test on the first URL model | Result |
|---|---|
| Own test split (Section 5.1) | 98.2% accuracy, 0.55% false alarms |
| Legitimate URLs with `www.` removed | 81% wrongly flagged |
| 20 well-known sites without `www.` (GitHub, YouTube, Wikipedia, ...) | 18 wrongly flagged |

### 6.2 New URL data and stricter tests

We built `data/modern_urls.csv.gz` from sources that do not share one collection method:

- **Phishing:** JPCERT/CC phishurl-list (2024 to September 2026), TweetFeed (December 2025 to December 2026) and OpenPhish (December 2026).
- **Legitimate:** links posted to Hacker News (2024 to 2026), a random sample of the Common Crawl December 2026 index, and home pages from the Tranco ranking.

The copy of this file in the repository leaves out the 262 OpenPhish links (0.1% of the data), because OpenPhish does not allow its feed to be redistributed. The results below were measured with them included.

At most five links are kept per website. The splits are by website, so no website appears in two of them. A separate **later attacks** set holds websites first reported from July 2026 onward, with legitimate websites kept apart in the same way. This gives the date-based test that the first version could not have.

### 6.3 The second URL model

- `www.`, the scheme, a trailing slash and any `#fragment` are removed before anything is measured, so they cannot change a score.
- 33 features describe the website name, subdomain, domain ending, path and query. One of them, `name_score`, comes from a character n-gram model of website names, trained out-of-fold.
- A quarter of the phishing websites are repeated in training with paths taken from legitimate links, so the model learns that a harmless-looking path proves nothing.
- Two rules sit on top and are always named in the explanation. A **lookalike rule** recognises imitations of 41 brands, including Pakistani services such as JazzCash, Easypaisa and Meezan Bank, through swapped letters (`paypa1.com`), Cyrillic letters, one-letter typos and brand names combined with account wording. A **well-known-site rule** stops the 5,000 most popular websites from being flagged on spelling alone. Services where anyone can publish, such as Google Docs, get a caution instead.

Results of the models alone, without the two rules, at threshold 0.50:

| Test | Links | First: caught | Second: caught | First: false alarms | Second: false alarms |
|---|---|---|---|---|---|
| Unseen websites | 26,830 | 81.7% | **90.6%** | 71.3% | **4.6%** |
| Later attacks | 28,419 | 85.6% | 69.6% | 76.1% | **5.0%** |

ROC-AUC rises from 0.617 to 0.980 on unseen websites and from 0.649 to 0.926 on later attacks. The first model catches more of the later attacks only because it flags most links of any kind.

Share of phishing links still caught when the attacker disguises them:

| Disguise | Unseen: first | Unseen: second | Later: first | Later: second |
|---|---|---|---|---|
| None | 81.7% | 90.6% | 85.6% | 69.6% |
| `www.` added | 34.6% | 90.6% | 62.5% | 69.6% |
| `https` used | 81.6% | 90.6% | 93.6% | 69.6% |
| `www.`, `https` and an article-style path | **8.2%** | **88.0%** | **7.2%** | **68.3%** |

Of the 20 well-known sites, the second model alone flags 3, and none with the rules.

### 6.4 The text model on other email collections

`Phishing_Email.csv` overlaps heavily with the SpamAssassin, Enron and Ling collections, so its test split measures performance on familiar material. We tested on the CEAS 2008, TREC 2007 and Nazario collections, which it does not contain, and then trained a second TF-IDF and Logistic Regression model on the original training split plus part of all three. Its scores below are on the emails it did not train on. CEAS validation emails were also used to choose its settings, so that row is slightly optimistic.

| Collection | Emails | First: caught | Second: caught | First: false alarms | Second: false alarms |
|---|---|---|---|---|---|
| Original test split, text only | 1,902 | 97.0% | 97.9% | 2.4% | 3.2% |
| CEAS 2008 | 1,372 | 79.9% | 99.2% | 8.0% | 2.0% |
| TREC 2007 | 2,805 | 86.7% | 94.0% | 9.0% | 0.6% |
| Nazario phishing | 716 | 84.1% | 98.5% | none in set | none in set |
| Advance-fee fraud, never trained on | 1,453 | 99.1% | 99.2% | none in set | none in set |
| Apache mailing lists, autumn 2026, never trained on | 1,678 | none in set | none in set | 0.8% | 0.7% |

With links included, the original test split moves from 97.2% caught and 2.1% false alarms to 97.9% and 3.1%. The original split has 1,902 emails here instead of 1,943 because near-duplicates across collections were removed.

More data did not help automatically. Adding CEAS alone lowered detection on Nazario from 84% to 47%, because CEAS contains many legitimate commercial emails that resemble PayPal notices. The gains above are for collections represented in training. We have no evidence that the second model is better on a kind of email it has never seen.

### 6.5 DistilBERT comparison

The proposal listed DistilBERT as optional. We compared it with TF-IDF + Logistic Regression on equal terms: both trained on the same 4,000 emails from the original training split, and both were tested on 500 emails each from four collections. Only the original split was represented in their training data.

| Tested on | TF-IDF: caught | DistilBERT: caught | TF-IDF: false alarms | DistilBERT: false alarms | TF-IDF: ROC-AUC | DistilBERT: ROC-AUC |
|---|---|---|---|---|---|---|
| Original test split | 96.7% | 97.9% | 2.7% | 2.3% | 0.996 | 0.998 |
| CEAS 2008 | 80.0% | 92.5% | 9.2% | 11.5% | 0.912 | 0.968 |
| TREC 2007 | 85.2% | 94.5% | 7.2% | 10.2% | 0.956 | 0.982 |
| Nazario phishing | 82.2% | 95.0% | none in set | none in set | n/a | n/a |

On familiar emails the two are nearly equal. On the three unfamiliar collections DistilBERT catches 9 to 13 percentage points more phishing and has a higher ROC-AUC, but it also raises more false alarms at threshold 0.50. To run on a laptop without a GPU, it read only the first 128 tokens of each email and its lower four layers were not trained, so a full training run may do better. With 500 emails per collection, differences of two or three points are within chance.

The application keeps TF-IDF. Trained on more collections (Section 6.4), it detects about as much or more on them with far fewer false alarms, and its explanation is exact for every word.

### 6.6 Trying it live

The dashboard page **Fool the AI** scores a link with both models, or an email, as it is edited. It offers the disguises above as buttons and stores nothing.

## 7. System Implementation

The trained models are packaged into a complete local-first application.

### 7.1 FastAPI service and database (`service/`)

- Hard port of notebook preprocessing and the 27-feature extractor (`service/ml/`), artifact loader that loads the saved joblib models once, feature order read from `outputs/models/url_features.json`. No retraining; `outputs/` and `data/` are read-only at runtime.
- `PHISHGUARD_URL_MODEL` and `PHISHGUARD_TEXT_MODEL` select the first (`v1`) or second (`v2`, default) models.
- Endpoints: `/api/lab/*` (scoring without logging), `/api/score/url`, `/api/score/email`, `/api/events` (search, kind/status/source/action/risk filters, sorting, paging), `/api/events/{id}`, `/api/events/{id}/review`, `/api/feedback`, `/api/feedback/export.csv`, `/api/stats/overview`, `/api/settings`, `/api/system`, `/api/model/report`, `/api/model/figures/{name}`, `/api/admin/purge`. Swagger UI at `/docs`.
- **SQLite** (`var/local.db`, first copied from the demo database `var/phishguard.db`; stdlib `sqlite3`) stores events, feedback and settings. Every score is logged as an event with its source (`extension`, `extension-popup`, `dashboard-scan`, `seed`, `api`). Minimum-data rule: full email body is stored only when an email is actually quarantined; list endpoints omit bodies.
- Explanations returned by the API use real model math: top TF-IDF tokens with coefficient × TF-IDF (phishing and legitimate sides), per-link XGBoost contribution lists, and plain-language reasons generated from those numbers.
- The service binds `127.0.0.1:8000` only and has no login (single-admin local prototype). It sends no cross-origin permission and rejects unknown host names, so other websites cannot read or change its data through the browser. The dashboard is served from the same origin.
- Models load in the background at startup, so the first link check does not exceed the extension's 1.5 s limit. Email subjects are scored together with the body.

### 7.2 Administrator dashboard (`dashboard/`)

A bespoke "Signal Room" interface with no build step, no npm and no CDN — vanilla ES modules, hand-written CSS, inline SVG charts and self-hosted fonts (Instrument Serif/Sans, JetBrains Mono). Dark "Obsidian" theme is default, with a light "Paper" toggle. Nine views:

- **Overview** — KPIs, 14-day stream, risk histogram, threat breakdown, quick scan, recent events.
- **Quarantine** — review queue with an event drawer (risk gauge, tokens/feature contributions, link table), review decisions (`confirm_phishing` / `release_safe`), keyboard navigation.
- **Threat Intel** — trends, brands, departments, sources.
- **Reports** — pending/verified/rejected user feedback; verify/reject; verified-label CSV export.
- **Model & Evaluation** — metrics from `outputs/metrics.json`, comparison table, figures with lightbox, explainability data.
- **Scan** — links, pasted email text, saved email files (`.eml`) and QR codes, with a full explanation and advice on what to do. An email file is also checked for a false sender, a different reply address, failed sender checks, links that hide their address and dangerous attachments. These are plain rules, listed beside the model's score.
- **Fool the AI** — live attacks on both model versions, with the measured results of each attack.
- **You vs the AI** — ten real links from websites the model never trained on; the player and the model are scored on the same links.
- **Settings** — posture rail (monitor → warn → quarantine with confirmation), threshold and quarantine-threshold controls, 0.62 preset, verified CSV export, purge.

### 7.3 Browser extension (`extension/`, Manifest V3)

- Minimal permissions: `storage`, `contextMenus`, `activeTab`; host permissions for `http://127.0.0.1:8000/*` and `http://localhost:8000/*`; content script on http/https.
- **Link guard:** content script checks plain left-clicks on links that leave the current website, including links that open a new tab (ignores modifier clicks, downloads and links within the same website). It acts after the page's own click handling, so websites that handle their own clicks keep working. It then asks the service worker for a verdict and either follows the link or opens the warning/blocked page. It fails open: if the API is down or slow (1.5 s fetch timeout, 1.8 s navigation failsafe), normal browsing continues.
- **All API calls** run in the service worker, with a 60 s verdict cache that is revalidated against the current phase and thresholds before reuse, and an "off" badge when offline.
- **Warning / blocked interstitial** (`warning/`): editorial full-page design with risk dial, URL, reasons, contributions and actions. Warn variant offers "Go back" (primary) / "Continue anyway". Blocked (quarantine) variant hides the destination host until the user deliberately clicks "Ignore warning and continue (unsafe)" and then reveals the URL and "Open … anyway" button.
- **Popup** (`popup/`): 360px card with Link tab (defaults to current tab URL when opened from the toolbar) and Email tab (subject + text), risk gauge, verdict, contributions, extracted links, Report phishing / Not phishing buttons, last 5 checks stored locally, phase chip and connection dot.
- **Gmail check** (`content/gmail.js`, off by default): shows a verdict above each opened email. The text goes only to the local service and is not stored. It was tested on a mock page with Gmail's structure, not on a live account.
- **Options** (`options/`): API base URL, link-guard toggle, Gmail check toggle, test connection, privacy note.
- **Page check:** the popup's "This page" tab scores up to 60 links that lead to other websites and outlines the flagged ones. Nothing is stored.
- **Context menus:** "Check link with PhishGuard" and "Check selected text as email with PhishGuard" open the result page. There is no equivalent of the Gmail check for Outlook; the popup and context menu cover it.

### 7.4 Feedback loop and verified labels

User reports from the extension popup, warning page and context result page create **pending** feedback. In the dashboard Reports view an administrator verifies (`verify_phishing` / `verify_safe`) or rejects them; reviewing a quarantined event also writes an admin-verified feedback row (`source = 'admin'`). `GET /api/feedback/export.csv` exports **only verified labels** (phishing → 1, safe → 0) for future manual/offline retraining. Pending and rejected reports are excluded to mitigate data poisoning, and **nothing retrains automatically**.

### 7.5 Deployment phases

The phase is persisted in SQLite and can be changed in Settings: **monitor** (default; log only, links open normally) → **warn** (links/emails at or above threshold show warning) → **quarantine** (high-risk links blocked, emails quarantined into the review queue). The extension reads the effective phase and thresholds from the API on each score.

### 7.6 Demo data and verification

- **Demo data:** a seeding script scored **240 real dataset emails through the first version's models** and inserted them with synthetic envelope metadata (sender, department, timestamps) marked `demo=1`. It replays monitor (79), warn (97) and quarantine (64) over 14 days, producing 79 logged, 60 warned, 30 quarantined and 71 delivered actions, with 30 emails in the quarantine review queue. `var/phishguard.db` in the repository is this database.
- **First-version service checks:** parity of text cleaning and 27 features with the notebook, model/fusion math, decision table, and HTTP API smoke tests on a throwaway DB — **103 checks passed**.
- `tests/`: 178 automated tests for the lookalike rule, `www.` invariance, both model versions, email files, the API and access from other websites, **all passed**. The service checks above and the walks below were run on the first version; the link guard, Gmail check, Fool the AI page and warning page were tested again in Chromium for the second, as were email files, QR codes (picture and simulated webcam), the page check and the You vs the AI game.
- Playwright end-to-end walks: dashboard, all 7 views of the first version (dark + Paper, scan, review → verified feedback → CSV export, threshold preset/validation, phase switch, palette, lightbox) and extension (popup link/email scans, reports, offline banner, options, warn/blocked pages, reveal, result page, link-guard clicks, offline fail-open, guard off) — **0 console/page errors**.

## 8. How to Run the Prototype

**Windows:** double-click `install.bat` once (creates `.venv` if needed and installs `requirements.txt`), then double-click `launcher.bat` (starts the service at `http://127.0.0.1:8000` and opens the dashboard in the browser). Keep the launcher window open while using PhishGuard.

**Linux and macOS:** run `./start.sh`, which does the same setup on first use, then open `http://127.0.0.1:8000`.

```powershell
# or start manually from the project folder
.venv\Scripts\python.exe -m uvicorn service.main:app --host 127.0.0.1 --port 8000
# dashboard → http://127.0.0.1:8000      API docs → http://127.0.0.1:8000/docs

# browser extension: chrome://extensions (or edge://extensions) → Developer mode →
# Load unpacked → select the extension/ folder
```

Python 3.12 or newer is needed (the first version was developed on 3.14, and the tests also pass on 3.12). The pinned library versions match the saved models. `var/phishguard.db` contains the 240-event demo data and is copied to `var/local.db` on the first start; **Purge everything** in Settings empties the copy.

## 9. Deviations from the Proposal

These points differ from our original proposal and must be read as part of the results.

1. **Datasets changed.** Used the combined public email CSV (`zefang-liu/phishing-email-dataset`) instead of Nazario + Enron + SpamAssassin. Used a URL-string dataset built from 253,098 raw URLs plus the UCI dataset evaluated separately with Random Forest, instead of extending UCI's 30 website features with fresh PhishTank/OpenPhish + Tranco data. No header, attachment, WHOIS, DNS or SSL features were used. The split is stratified 70/15/15 random; **no date-based split** was possible because the legitimate and phishing corpora do not overlap in time.
2. **DistilBERT used as a benchmark only.** It was optional in the proposal. Section 6.5 compares it with TF-IDF + Logistic Regression, which the application keeps because it is fast, explains itself word by word and needs no GPU.
3. **Targets not both met.** At threshold 0.50, recall is 97.32% ✅ but FPR is 2.26% ❌. At the validation-selected FPR ≤ 1% threshold (0.62), recall is 93.72% ❌ and FPR is 0.82% ✅. No test-set tuning was performed.
4. **Feedback loop stops at verified labels.** Reports are reviewed by an administrator and exported as `export.csv`; **no automatic or periodic retraining happened yet**. The proposal's "reports feed back into training" is implemented up to the export of administrator-verified labels for future manual retraining.
5. **No mail-gateway/IMAP integration.** Scanning happens through the browser extension (link guard, popup, right-click selected text, and the optional check of emails opened in Gmail), the dashboard Scan view and the API. This fits the browser-extension + service prototype but not an enterprise mail flow.
6. **Final outcome metrics were not measured.** Average time from arrival to flagging and phishing incidents before/after deployment need a live deployment; the dashboard uses seeded demo rows (real model scores, synthetic envelope metadata) and test-set metrics.
7. **Standalone URL model false-positive bias in the first version (fixed in the second, Section 6).** The first URL XGBoost model learned from its training data that `subdomain_count = 0` is a strong phishing signal. As a result, ordinary modern links without `www.` score near 1.0 in the popup: `discord.com/...` 1.000, `maxroll.gg/...` 0.993, `gemini.google.com/...` 0.974, `youtube.com/` 0.999, `github.com/` 0.999. Adding `www.` changes the score sharply (`discord.com` 1.000 → `www.discord.com` 0.306; `youtube.com` 0.999 → `www.youtube.com` 0.263), confirming the bias. Section 6 replaces this model. The second one still flags about 5% of legitimate links outside the well-known sites, so **monitor** remains the default phase.

## 10. Limitations, Ethics and Privacy

- **Data limitations:** the email corpus is old and English-only; links are old-era (few HTTPS) while the external URL dataset is modern; link labels in the fusion link model are inherited from the email label; the external URL dataset's provenance is undocumented; public dataset licenses must be respected (reference/data use only).
- **Model limitations:** FPR target missed at default threshold; fusion helps only emails with links (420 / 1,943 test emails); the second URL model misses about 30% of later attacks and wrongly flags about 5% of legitimate links; phishing hosted on genuine popular services cannot be recognised from the address, and such links were left out of the URL tests; the email link model is still the first version's; the lookalike rule knows only the brands on its list.
- **System limitations:** local single-admin prototype with no login and no rate limiting; binds loopback only; extension host permission covers loopback port 8000 only; link guard ignores modifier clicks and fails open when the service is offline; no mail gateway/IMAP; the Gmail check is optional and untested on a live account; purge is destructive; email-body storage only on quarantine is still sensitive data stored locally.
- **Privacy and ethics:** processing and storage stay on the user's machine; only clicked/scanned URLs and pasted email text are sent to the local service; minimum data is stored (full body only when quarantined); demo envelope metadata is synthetic and rows are marked `demo=1`; brand mentions are keyword heuristics and departments exist only in demo data (stated in the UI); retraining uses only administrator-verified labels (data-poisoning mitigation) and is never automatic.
- **Unmeasured outcome metrics:** time-to-flag and before/after incident counts (Section 9, item 6).

## 11. Future Work

1. **Refresh the URL model regularly.** Detection drops on later attacks (Section 6.3), so new phishing reports should be added on a schedule. The email link model should be retrained on modern links as well.
2. **Manual retraining pipeline** that consumes `export.csv` verified labels, with evaluation gates and model versioning (never auto-retraining on unreviewed reports).
3. **A stronger text model**, trained on a GPU with all emails and tested on collections it has not seen.
4. **Integrations:** mail-gateway/IMAP plug-in and an Outlook webmail check; richer browser coverage.
5. **More features:** scanning inside attachments, using the email file checks in the risk score, multilingual support, SMS/messaging apps, website screenshot CNN.
6. **Production hardening:** authentication, audit logs, rate limiting, HTTPS, deployment beyond localhost.

## 12. Conclusion

PhishGuard demonstrates a complete, explainable phishing-detection workflow: a two-branch machine-learning pipeline with late fusion (97.53% accuracy, 97.32% recall, ROC-AUC 0.9967 at threshold 0.50), real model-based explanations, and a full local system — FastAPI service, SQLite logging, administrator dashboard, MV3 browser extension, deployment phases, and an administrator-verified feedback loop with CSV export. The project also reports its gaps honestly: different public datasets than proposed, DistilBERT used only as a benchmark, FPR target missed at the default threshold (with the FPR ≤ 1% trade-off reported), no automatic retraining, no mail-gateway integration, and detection that drops on newer attacks.

The most useful result came from doubting our own numbers. A model with 98% test accuracy was mostly checking for `www.`, and only data from other sources showed it. The second version is less accurate on paper, holds up when links are disguised, and was tested on websites it had never seen.

## 13. Data and Code References

- Email dataset: `https://huggingface.co/datasets/zefang-liu/phishing-email-dataset` (`Phishing_Email.csv`)
- Raw URL list + feature extractor: `https://github.com/dattatejaofficial/url-phishing-detection` (`raw_data.csv`, `url_feature_extraction.py`)
- UCI benchmark dataset: `https://github.com/zhang-systems/phishing-detection` (`uci_phishing.csv`)
- Second URL dataset: `https://github.com/JPCERTCC/phishurl-list`, `https://github.com/0xDanielLopez/TweetFeed`, `https://openphish.com`, `https://hn.algolia.com/api`, `https://commoncrawl.org` (CC-MAIN-2026-51), `https://tranco-list.eu`
- Additional email collections: Phishing Email Curated Datasets, `https://zenodo.org/records/8339691` (CC BY 4.0); Apache list archives, `https://lists.apache.org`
- Project documentation: [`README.md`](README.md), [`docs/architecture.md`](docs/architecture.md), [`docs/api.md`](docs/api.md), [`docs/training.md`](docs/training.md)

# PhishGuard

PhishGuard detects phishing links and emails with machine learning and explains each decision. It has three parts: a local scoring service, a dashboard for reviewing what was caught, and a Chrome/Edge extension that checks a link before you open it. Everything runs on your own computer.

![A fake PayPal link, disguised to look harmless, scored by both model versions](docs/images/fool-the-ai.png)

*The Fool the AI page. The same disguised link gets 3% from our first model and 100% from the current one.*

## Features

- **Link guard.** The extension scores the links you click that lead to another website, and can warn you or block the page.
- **Lookalike detection.** It recognises imitations of 41 brands and names the real site: `paypa1.com` imitates `paypal.com`. The list includes JazzCash, Easypaisa and Meezan Bank.
- **Email scoring.** The words of an email and the links inside it are scored separately, then combined.
- **Email file check.** Drop in a saved `.eml` file to check the sender, reply address, hidden links and attachments as well as the wording.
- **QR codes.** Read a code from a picture or your webcam and score the link inside it before you open it.
- **Page check.** One click in the extension checks the links on the current page that lead to other websites and outlines the suspicious ones.
- **Explanations.** Every score shows the words or link features that raised or lowered it.
- **Fool the AI.** Disguise a link or rewrite an email and watch the score change as you type.
- **You vs the AI.** Guess whether ten real links are phishing, then compare your score with the model's.
- **Three modes.** Monitor only records, warn shows a warning page, and quarantine blocks links and holds emails for review.
- **Gmail check.** An optional verdict above each email you open. It is off by default.

| Dashboard | Warning page |
|---|---|
| ![Dashboard overview](docs/images/overview.png) | ![Warning page for a fake PayPal link](docs/images/warning.png) |

| Email file check | You vs the AI |
|---|---|
| ![A fake PayPal email file with its warning signs listed](docs/images/email-file.png) | ![A round of the You vs the AI game](docs/images/you-vs-ai.png) |

## Quick start

You need Python 3.12 or newer.

**Windows:** double-click `install.bat` once, then `launcher.bat`.

**Linux and macOS:**

```bash
git clone https://github.com/ahmadjaved18/Phish-Guard.git
cd Phish-Guard
./start.sh
```

Then open <http://127.0.0.1:8000>. The repository includes the trained models and a demo database of 240 scored emails, so there is something to see straight away.

**Browser extension** (the service must be running):

1. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select the `extension/` folder.
3. Pin PhishGuard. Click its icon to scan a link, an email or the current page, or right-click a link or selected text.

After updating PhishGuard, press the reload button on its card in the extensions page. On Windows, also run `install.bat` again; `start.sh` installs new packages by itself.

PhishGuard starts in monitor mode, which never interrupts browsing. To see the warning page, open **Settings** in the dashboard and switch to **Warn**.

## Results

Our first link model scored 98% on its own test data, but it had mostly learned to check for `www.`. On links from other sources it flagged 71% of the legitimate ones. We rebuilt it with new data and tested it only on websites it had never seen.

| Links | Phishing caught: first | Phishing caught: now | False alarms: first | False alarms: now |
|---|---|---|---|---|
| Websites not seen in training (26,830 links) | 81.7% | **90.6%** | 71.3% | **4.6%** |
| Websites first seen from July 2026 (28,419 links) | 85.6% | 69.6% | 76.1% | **5.0%** |
| Unseen phishing disguised with `www.`, `https` and an article-style path | 8.2% | **88.0%** | not measured | not measured |

| Emails | Phishing caught: first | Phishing caught: now | False alarms: first | False alarms: now |
|---|---|---|---|---|
| Original test set, text and links | 97.2% | 97.9% | 2.1% | 3.1% |
| CEAS 2008 | 79.9% | **99.2%** | 8.0% | **2.0%** |
| TREC 2007 | 86.7% | **94.0%** | 9.0% | **0.6%** |

The current email model was trained on other emails from CEAS and TREC, and the first was not. The [report](report.md) covers the method, the DistilBERT comparison and the remaining results.

## How it works

```mermaid
flowchart LR
    E[Browser extension] --> S[FastAPI service]
    D[Dashboard] --> S
    S --> L[Link model<br/>XGBoost + two rules]
    S --> M[Email model<br/>TF-IDF + logistic regression<br/>combined with link scores]
    L --> R[Risk 0–100%<br/>and reasons]
    M --> R
    R --> B[(SQLite)]
```

| Document | Contents |
|---|---|
| [Architecture](docs/architecture.md) | Components, scoring steps, modes, settings and privacy |
| [API](docs/api.md) | Endpoints with examples |
| [Training](docs/training.md) | Datasets and how to retrain the models |
| [Report](report.md) | Full project report |

## Project structure

```
service/      FastAPI service: models, rules, API and database
dashboard/    Dashboard in plain JavaScript and CSS, no build step
extension/    Chrome/Edge extension (Manifest V3)
training/     Scripts that build the datasets and train the current models
notebooks/    Notebook that trained the first version
outputs/      Trained models, measured results and figures
data/         Datasets
tests/        Automated tests
docs/         Documentation
var/          Demo database, and your own scans in local.db (not in Git)
```

## Tests

```bash
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pytest
```

On Windows, use `.venv\Scripts\python.exe` instead of `.venv/bin/python`.

## Limitations

- The link model misses about 30% of phishing on the newest websites, and wrongly flags about 5% of legitimate links outside the well-known sites.
- It reads only the address. It cannot recognise a phishing page hosted on a genuine service such as Google Docs.
- The email models were trained mostly on older English emails.
- The email file check does not scan what is inside attachments, and it recognises common ways of hiding text in an email, but not all of them. Text hidden by a style sheet is not noticed. It relies on sender checks recorded in the file, which a sender could forge if the receiving server added none.
- The Gmail check was tested on a mock page, not on a live account.
- The service has no login. It is a prototype for one user, so keep it on `127.0.0.1`.
- If the service is off or slow, the extension lets links open normally.

## Team

Group 3, Artificial Intelligence, 6th semester:
Mashhood Khan, Ahmad Javed, Abdul Moeez Mughal, Muhammad Irfan and Muhammad Arsalan Khalid.

Dataset sources and credits are listed in [docs/training.md](docs/training.md#datasets).

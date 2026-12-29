# Architecture

PhishGuard is one FastAPI process on `127.0.0.1:8000`. It loads the trained models, serves the dashboard, and answers the browser extension. Results are stored in a single SQLite file.

| Folder | Role |
|---|---|
| `service/ml/` | Feature extraction, models, lookalike rule, score fusion, explanations |
| `service/routers/` | HTTP endpoints, listed in [api.md](api.md) |
| `service/repositories/` | Database reads and writes |
| `dashboard/` | Nine-page web interface, served by the same process |
| `extension/` | Link guard, warning page, popup, options and Gmail check |

## Scoring a link

1. **Normalise.** `www.`, the scheme, a trailing slash and any `#fragment` are removed, so they cannot change the score.
2. **Measure.** 33 features describe the site name, subdomain, domain ending, path and query. One of them, `name_score`, comes from a character-level model of website names.
3. **Predict.** An XGBoost model turns the features into a probability.
4. **Apply the rules.** Each rule that applies is named in the explanation.

| Rule | Effect on the score |
|---|---|
| The address imitates one of 41 known brands | At least 0.95 |
| The site is among the 5,000 most popular | At most 0.10 |
| The site is a genuine service where anyone can publish, such as Google Docs | At most 0.40, with a caution |

The brand rule catches swapped letters (`paypa1.com`), Cyrillic letters, one-letter typos, and brand names combined with account wording (`paypal-secure-login.xyz`). It takes priority over the other two.

## Scoring an email

1. The subject and body are cleaned and scored by TF-IDF with logistic regression, giving `p_text`.
2. Up to 25 links are scored by a separate link model trained on links from emails. The highest score is `p_url`.
3. With links, risk is `0.80 × p_text + 0.20 × p_url`. Without links, risk is `p_text`.
4. If a link imitates a known brand, risk is at least 0.90.

The email link model still comes from the first version.

## Checking an email file

An `.eml` file holds more than the words. Plain rules in `service/ml/email_file.py` check it, and the wording and links are scored as above. These checks do not change the risk score; they are listed beside it.

| Check | Result |
|---|---|
| Sender's domain imitates a brand | Danger |
| Sender name displays a different email address | Danger |
| Sender name mentions a brand the address does not belong to | Warning |
| Replies go to a different site | Warning |
| DMARC failed | Danger |
| SPF or DKIM failed, with no DMARC result | Warning |
| Link text shows one site but opens another | Danger for a known brand, otherwise a warning |
| Attachment is a program | Danger |
| Attachment type can hide code, such as `.html` or `.docm` | Warning |
| Password box inside the email | Danger |

When an email has an HTML version, that version is judged, because it is what mail apps show. Only the top `Authentication-Results` header is trusted, since a sender can add lower ones.

## Explanations

The reasons come from the model's own numbers. For links they are XGBoost's per-feature contributions. For emails they are each word's coefficient multiplied by its TF-IDF weight.

## Modes and thresholds

The default thresholds are 0.50 for detection and 0.75 for quarantine. Both can be changed in the dashboard under **Settings**.

| Mode | Below 0.50 | 0.50 to 0.75 | 0.75 and above |
|---|---|---|---|
| Monitor (default) | Logged | Logged | Logged |
| Warn | Delivered | Warned | Warned |
| Quarantine | Delivered | Warned | Links blocked, emails held for review |

## Browser extension

- The link guard checks normal left-clicks that lead to another website, including links that open a new tab. It skips downloads, clicks with a modifier key, and links within the same site.
- It runs after the page's own click handling, so sites that handle their own links keep working.
- Requests time out after 1.5 seconds. If the service is off or slow, the link opens normally.
- **This page** in the popup sends up to 60 links that lead to other websites to the service and outlines the flagged ones.
- Verdicts are cached for 60 seconds and checked again against the current mode and thresholds.
- The Gmail check is off by default. It scores each email you open and shows the verdict above it.

## Feedback

Users can report a wrong verdict from the popup or the warning page. Reports stay pending until someone verifies them in the dashboard. Only verified labels appear in the CSV export, and nothing retrains automatically, so false reports cannot reach the models unnoticed.

## Privacy and security

- Links and emails are sent only to the service on the same computer.
- The full body of an email is stored only if it is quarantined. For other scanned emails, the database keeps the subject, sender, links and first 200 characters.
- The Gmail check, page check, email file check, Fool the AI and You vs the AI store nothing.
- QR pictures and the webcam are read inside the browser. Only the link found is sent to the service.
- The service has no login. It answers only to `127.0.0.1` and `localhost`, and other websites cannot read its responses.

## Configuration

Set these environment variables before starting the service.

| Variable | Default | Meaning |
|---|---|---|
| `PHISHGUARD_URL_MODEL` | `v2` | Link model. `v1` is the first version |
| `PHISHGUARD_TEXT_MODEL` | `v2` | Email text model. `v1` is the first version |
| `PHISHGUARD_VAR_DIR` | `var/` | Folder for the database |
| `PHISHGUARD_DB` | `var/phishguard.db` | Database file |

To start with an empty database, stop the service and delete `var/phishguard.db`. It is created again at the next start.

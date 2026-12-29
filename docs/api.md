# API

The base address is `http://127.0.0.1:8000`. While the service is running, interactive documentation for every endpoint is at <http://127.0.0.1:8000/docs>.

There is no authentication. Invalid input returns `422`, and an unknown id returns `404`.

## Endpoints

| Method and path | Purpose |
|---|---|
| `POST /api/score/url` | Score a link and log the result |
| `POST /api/score/email` | Score an email and log the result |
| `POST /api/lab/url` | Score a link with both model versions, without logging |
| `POST /api/lab/email` | Score an email without logging |
| `POST /api/lab/email-file` | Check an `.eml` file, without logging |
| `POST /api/lab/urls` | Score up to 60 links together, without logging |
| `GET /api/lab/quiz` | `n` random links (2 to 30, default 10) with answers and the model's verdict |
| `GET /api/lab/evidence` | Measured results of both model versions |
| `GET /api/events` | List and filter logged results |
| `GET /api/events/{id}` | One result with its explanation |
| `POST /api/events/{id}/review` | Review an email: `confirm_phishing` or `release_safe` |
| `POST /api/feedback` | Report a wrong verdict: `report_phishing` or `not_phishing` |
| `GET /api/feedback` | List reports |
| `PATCH /api/feedback/{id}` | Decide on a report: `verify_phishing`, `verify_safe` or `reject` |
| `GET /api/feedback/export.csv` | Download verified labels |
| `GET /api/stats/overview` | Dashboard figures for the last `days` (1 to 90, default 14) |
| `GET /api/settings`, `PUT /api/settings` | Read or change the mode and thresholds |
| `POST /api/admin/purge` | Permanently delete `events`, `feedback` or `all` |
| `GET /api/system` | Library versions and model files |
| `GET /api/model/report` | First-version evaluation results |
| `GET /api/model/figures/{name}` | Evaluation figures |

## Score a link

```bash
curl -X POST http://127.0.0.1:8000/api/score/url \
  -H "Content-Type: application/json" \
  -d '{"url": "http://paypa1.com/login"}'
```

Shortened response:

```json
{
  "event_id": 241,
  "risk": 0.9866668581962585,
  "verdict": "phishing",
  "action": "logged",
  "suggested_action": "quarantine",
  "p_url": 0.9866668581962585,
  "reasons": [
    "Imitates PayPal (swapped letters: paypa1). The real site is paypal.com",
    "site name spelled like known phishing sites (name_score = 1.81344, +2.23)"
  ],
  "explanation": [
    {
      "feature": "name_score",
      "value": 1.813441,
      "contribution": 2.225251
    }
  ],
  "mode": "monitor",
  "threshold": 0.5,
  "quarantine_threshold": 0.75
}
```

`risk` is the final score after the rules. `p_url` is the model's score before them. `action` is what the current mode does, and `suggested_action` is what quarantine mode would do.

## Score an email

```bash
curl -X POST http://127.0.0.1:8000/api/score/email \
  -H "Content-Type: application/json" \
  -d '{"subject": "Account suspended", "text": "Verify your account now: http://paypa1.com/login"}'
```

`text` is required. `subject` and `sender` are optional. The response also contains `p_text`, `text_signals` (the words that mattered most) and `links` (each link with its own score).

## Check an email file

```bash
curl -X POST http://127.0.0.1:8000/api/lab/email-file \
  -H "Content-Type: message/rfc822" \
  --data-binary @dashboard/assets/samples/fake-paypal.eml
```

The file can be up to 10 MB. `risk` covers the wording and links only. `findings` lists the other checks, each with a `level` of `danger`, `warn`, `info` or `ok`. `flagged` is true when the risk reaches the threshold or any finding is `danger`.

## Filter logged results

`GET /api/events` accepts these query parameters:

| Parameter | Values |
|---|---|
| `kind` | `url`, `email` |
| `action` | `logged`, `deliver`, `warn`, `quarantine` |
| `status` | `new`, `quarantined`, `confirmed_phishing`, `released_safe` |
| `source` | `extension`, `extension-popup`, `dashboard-scan`, `seed`, `api` |
| `q` | Search text |
| `from`, `to` | Dates as `YYYY-MM-DD` |
| `min_risk`, `max_risk` | 0 to 1 |
| `sort` | `ts_desc` (default), `ts_asc`, `risk_desc`, `risk_asc` |
| `limit`, `offset` | Paging; `limit` is 1 to 200, default 50 |

## Change the mode

```bash
curl -X PUT http://127.0.0.1:8000/api/settings \
  -H "Content-Type: application/json" \
  -d '{"mode": "warn", "threshold": 0.5, "quarantine_threshold": 0.75}'
```

`mode` is `monitor`, `warn` or `quarantine`. Fields you leave out keep their value.

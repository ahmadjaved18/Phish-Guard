"""GET /api/stats/overview?days=14 - KPIs, timelines, histograms, heuristics."""
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from fastapi import APIRouter, Query

from ..repositories import events as events_repo
from ..repositories import feedback as feedback_repo
from ..repositories import settings as settings_repo

router = APIRouter(prefix="/api/stats", tags=["stats"])

# Heuristic keyword list: brand impersonation is inferred from mentions in flagged mail.
BRANDS = [
    "PayPal", "Microsoft", "Apple", "Amazon", "Google", "Netflix", "Facebook", "Instagram",
    "WhatsApp", "LinkedIn", "Dropbox", "Bank of America", "Chase", "Wells Fargo", "Citibank",
    "eBay", "DHL", "FedEx", "UPS", "Spotify", "Steam", "Coinbase", "Binance", "Adobe",
    "DocuSign", "Outlook", "Office 365", "iCloud", "Alibaba", "AliExpress", "HSBC",
    "Barclays", "Santander", "American Express", "Mastercard", "Stripe", "Zoom", "GitHub",
]
_BRAND_RE = [(b, re.compile(r"(?<![a-z0-9])" + re.escape(b.lower()) + r"(?![a-z0-9])")) for b in BRANDS]


def _domain(url: str) -> str:
    try:
        return (urlsplit(url).hostname or url)[:80]
    except ValueError:
        return url[:80]


@router.get("/overview")
def overview(days: int = Query(default=14, ge=1, le=90)):
    st = settings_repo.get_settings()
    threshold, threshold_q = st["threshold"], st["quarantine_threshold"]
    now = datetime.now(timezone.utc)
    today = now.date()
    start = today - timedelta(days=days - 1)
    rows = events_repo.events_since(start.isoformat())
    cutoff24 = (now - timedelta(hours=24)).isoformat(timespec="seconds")

    # --- KPIs (24h window unless noted) ---
    last24 = [r for r in rows if r["ts"] >= cutoff24]
    scanned_24h = len(last24)
    warned_24h = sum(1 for r in last24 if r["action"] == "warn")
    flagged_24h = sum(1 for r in last24 if r["risk"] >= threshold)
    counts_now = events_repo.table_counts()
    kpis = {
        "scanned_24h": scanned_24h,
        "warned_24h": warned_24h,
        "quarantined_pending": counts_now["quarantined"],
        "flagged_24h": flagged_24h,
        "flagged_rate": round(flagged_24h / scanned_24h, 4) if scanned_24h else 0.0,
        "pending_reports": feedback_repo.counts()["pending"],
        "scanned_total": counts_now["events"],
        "window_events": len(rows),
    }

    # --- timelines ---
    buckets = {}
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        buckets[d] = {"date": d, "delivered": 0, "warned": 0, "quarantined": 0, "flagged": 0, "safe": 0, "total": 0}
    hist = [{"lo": i / 10, "hi": (i + 1) / 10, "label": f"{i * 10}\u2013{(i + 1) * 10}%", "count": 0} for i in range(10)]
    brand_counts: dict[str, int] = {}
    dept_counts: dict[str, int] = {}
    links: dict[str, dict] = {}

    for r in rows:
        day = r["ts"][:10]
        b = buckets.get(day)
        flagged = r["risk"] >= threshold
        if b is not None:
            b["total"] += 1
            b["flagged" if flagged else "safe"] += 1
            if r["action"] == "quarantine":
                b["quarantined"] += 1
            elif r["action"] == "warn":
                b["warned"] += 1
            else:
                b["delivered"] += 1
        bin_idx = min(9, max(0, int(r["risk"] * 10)))
        hist[bin_idx]["count"] += 1
        if not flagged:
            continue
        text = " ".join(filter(None, [r.get("subject"), r.get("sender"), r.get("snippet")])).lower()
        for brand, rx in _BRAND_RE:
            if rx.search(text):
                brand_counts[brand] = brand_counts.get(brand, 0) + 1
        if r.get("department"):
            dept_counts[r["department"]] = dept_counts.get(r["department"], 0) + 1
        if r["kind"] == "email":
            for link in r["links"]:
                if link.get("p", 0) >= threshold and link.get("url"):
                    dom = _domain(link["url"])
                    agg = links.setdefault(dom, {"domain": dom, "count": 0, "max_p": 0.0, "sum_p": 0.0, "sample_url": link["url"]})
                    agg["count"] += 1
                    agg["max_p"] = max(agg["max_p"], link["p"])
                    agg["sum_p"] += link["p"]
        elif r.get("url"):
            dom = _domain(r["url"])
            agg = links.setdefault(dom, {"domain": dom, "count": 0, "max_p": 0.0, "sum_p": 0.0, "sample_url": r["url"]})
            agg["count"] += 1
            agg["max_p"] = max(agg["max_p"], r["risk"])
            agg["sum_p"] += r["risk"]

    top_links = [
        {"domain": a["domain"], "count": a["count"], "max_p": round(a["max_p"], 4),
         "avg_p": round(a["sum_p"] / a["count"], 4), "sample_url": a["sample_url"]}
        for a in sorted(links.values(), key=lambda a: (-a["count"], -a["max_p"]))[:10]
    ]
    return {
        "days": days,
        "threshold": threshold,
        "quarantine_threshold": threshold_q,
        "generated_at": now.isoformat(timespec="seconds"),
        "kpis": kpis,
        "timeline": list(buckets.values()),
        "risk_histogram": hist,
        "top_brands": [{"brand": b, "count": c} for b, c in sorted(brand_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:8]],
        "top_departments": [{"department": d, "count": c} for d, c in sorted(dept_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:8]],
        "top_links": top_links,
        "pending_reviews": counts_now["quarantined"],
        "pending_reports": feedback_repo.counts()["pending"],
    }

"""Hard port of the notebook's text/URL feature helpers (parity checked by scripts/verify_service.py)."""
import html
import re
from urllib.parse import urlsplit

from .url_feature_extraction import URLFeaturesExtraction

URL_RE = re.compile(r'https?://[^\s<>"\']+', re.IGNORECASE)
IPV4_RE = re.compile(r"(?:\d{1,3}\.){3}\d{1,3}")


def extract_urls(text):
    urls = []
    for u in URL_RE.findall(str(text)):
        u = u.rstrip('.,;:!?)]}\'"')
        if u:
            urls.append(u)
    return list(dict.fromkeys(urls))  # unique, keep order


def clean_text(t):
    t = str(t)
    t = re.sub(r'<[^>]+>', ' ', t)        # strip HTML
    t = html.unescape(t).lower()
    t = URL_RE.sub(' urltoken ', t)       # replace links with a token
    t = re.sub(r'\d+', ' num ', t)        # replace numbers with a token
    t = re.sub(r'\s+', ' ', t).strip()
    return t


def extra_url_features(url):
    url = str(url)
    try:
        host = urlsplit(url).hostname or ""
    except Exception:
        host = ""
    return {
        "at_symbol_count": float(url.count("@")),
        "url_has_ipv4": float(bool(IPV4_RE.fullmatch(host))),
    }


def url_feature_dict(url):
    try:
        f = URLFeaturesExtraction(url).extract_features()
    except Exception:
        f = {}
    f.update(extra_url_features(url))
    return f


def feature_vector(url, feature_order):
    f = url_feature_dict(url)
    return [float(f.get(k, 0.0)) for k in feature_order]

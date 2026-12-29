"""Lookalike-domain detection: does this link pretend to be a known brand?

Pure rules, no model, tuned for precision: it only answers when it can name the brand and the trick.
"""
import re
import unicodedata
from functools import lru_cache
from urllib.parse import urlsplit

import tldextract

# Private suffixes on: "foo.pages.dev" is its own site, not a page of "pages.dev".
_extract = tldextract.TLDExtract(include_psl_private_domains=True)

# keyword -> (display name, official domains). Keywords must be distinctive names, not everyday words.
BRANDS = {
    "paypal": ("PayPal", ("paypal.com", "paypal.me", "paypalobjects.com")),
    "microsoft": ("Microsoft", ("microsoft.com", "microsoftonline.com", "live.com", "azure.com", "windows.net", "microsoft365.com")),
    "outlook": ("Outlook", ("outlook.com", "microsoft.com", "live.com", "office.com")),
    "office365": ("Microsoft 365", ("office365.com", "office.com", "microsoft.com")),
    "google": ("Google", ("google.com", "googleapis.com", "goo.gl", "withgoogle.com", "google.dev", "googleblog.com", "googleusercontent.com", "googlesource.com")),
    "gmail": ("Gmail", ("gmail.com", "google.com")),
    "youtube": ("YouTube", ("youtube.com", "youtu.be", "youtube-nocookie.com")),
    "facebook": ("Facebook", ("facebook.com", "fb.com", "fbcdn.net")),
    "instagram": ("Instagram", ("instagram.com", "cdninstagram.com")),
    "whatsapp": ("WhatsApp", ("whatsapp.com", "whatsapp.net", "wa.me")),
    "telegram": ("Telegram", ("telegram.org", "telegram.me", "t.me")),
    "linkedin": ("LinkedIn", ("linkedin.com", "licdn.com")),
    "netflix": ("Netflix", ("netflix.com", "nflxext.com", "netflixtechblog.com")),
    "spotify": ("Spotify", ("spotify.com", "scdn.co")),
    "amazon": ("Amazon", ("amazon.com", "amazonaws.com", "amazon.dev", "amazon.science", "amazon.jobs")),
    "icloud": ("iCloud", ("icloud.com", "apple.com")),
    "appleid": ("Apple", ("apple.com",)),
    "steamcommunity": ("Steam", ("steamcommunity.com", "steampowered.com")),
    "roblox": ("Roblox", ("roblox.com", "rbxcdn.com")),
    "discord": ("Discord", ("discord.com", "discord.gg", "discordapp.com")),
    "dropbox": ("Dropbox", ("dropbox.com", "dropboxusercontent.com")),
    "docusign": ("DocuSign", ("docusign.com", "docusign.net")),
    "github": ("GitHub", ("github.com", "github.io", "githubusercontent.com", "github.blog")),
    "coinbase": ("Coinbase", ("coinbase.com",)),
    "binance": ("Binance", ("binance.com", "binance.org", "binance.us")),
    "metamask": ("MetaMask", ("metamask.io",)),
    "aliexpress": ("AliExpress", ("aliexpress.com",)),
    "mastercard": ("Mastercard", ("mastercard.com", "mastercard.us")),
    "americanexpress": ("American Express", ("americanexpress.com",)),
    "wellsfargo": ("Wells Fargo", ("wellsfargo.com",)),
    "bankofamerica": ("Bank of America", ("bankofamerica.com", "bofa.com")),
    "citibank": ("Citibank", ("citibank.com", "citi.com")),
    "barclays": ("Barclays", ("barclays.com", "barclays.co.uk")),
    "santander": ("Santander", ("santander.com", "santander.co.uk")),
    "fedex": ("FedEx", ("fedex.com",)),
    # Pakistan
    "jazzcash": ("JazzCash", ("jazzcash.com.pk",)),
    "easypaisa": ("Easypaisa", ("easypaisa.com.pk",)),
    "meezanbank": ("Meezan Bank", ("meezanbank.com",)),
    "daraz": ("Daraz", ("daraz.pk", "daraz.com", "daraz.com.bd", "daraz.lk")),
    "sadapay": ("SadaPay", ("sadapay.pk",)),
    "nayapay": ("NayaPay", ("nayapay.com",)),
}
_OFFICIAL = {d for _, domains in BRANDS.values() for d in domains}

# Words that show up next to a brand name when someone is after an account.
ACCOUNT_WORDS = (
    "login", "logon", "signin", "verify", "verification", "secure", "security", "account", "update", "billing",
    "confirm", "unlock", "suspend", "wallet", "password", "recover", "authenticate", "refund", "webscr", "register",
)
# Real words / companies one letter away from a brand.
_NOT_TYPOS = {"goggle", "goggles", "paypay", "discords", "discard", "telegrams", "telegraf", "amazons", "amazing", "outlooks",
              "sportify", "disco", "biscord", "robox", "finance", "toolbox", "drobox"}
_DEVELOPER_HOSTS = {"github.io", "gitlab.io", "readthedocs.io"}

_CONFUSABLES = str.maketrans({
    "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "$": "s",
    # Cyrillic / Greek letters that look Latin
    "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "һ": "h",
    "ӏ": "l", "ո": "n", "ь": "b", "к": "k", "м": "m", "т": "t", "г": "r", "α": "a", "ο": "o", "ρ": "p", "ν": "v", "ι": "i",
    "κ": "k", "ı": "i", "ɡ": "g", "ł": "l",
})


def split_host(url: str) -> tuple[str, str, str, str]:
    """(host without www, subdomain, site name, suffix), all lower case."""
    try:
        host = (urlsplit(url).hostname or "").rstrip(".")
    except ValueError:
        host = ""
    if host.startswith("www."):
        host = host[4:]
    ext = _extract(host)
    return host, ext.subdomain, ext.domain, ext.suffix


def _decode(label: str) -> str:
    if label.startswith("xn--"):
        try:
            return label[4:].encode("ascii").decode("punycode")
        except (UnicodeError, ValueError):
            return label
    return label


def _skeletons(token: str) -> set[str]:
    """What the token looks like to a hurried reader."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", token) if not unicodedata.combining(c))
    out = {plain.translate(_CONFUSABLES), plain.replace("1", "i").translate(_CONFUSABLES)}
    return out | {s.replace("rn", "m").replace("vv", "w") for s in out}


def _one_edit(a: str, b: str) -> bool:
    """Exactly one insert, delete, substitution or swap of neighbours."""
    if a == b or abs(len(a) - len(b)) > 1:
        return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    if len(a) == len(b):
        return a[i + 1:] == b[i + 1:] or (a[i:i + 2] == b[i:i + 2][::-1] and a[i + 2:] == b[i + 2:])
    return a[i + 1:] == b[i:] if len(a) > len(b) else a[i:] == b[i + 1:]


def _result(brand: str, trick: str, seen: str, host: str) -> dict:
    name, domains = BRANDS[brand]
    return {"brand": name, "official": domains[0], "trick": trick, "seen": seen, "host": host}


@lru_cache(maxsize=4096)
def find_lookalike(url: str) -> dict | None:
    host, sub, site, suffix = split_host(url)
    if not host or not suffix or any(host == d or host.endswith("." + d) for d in _OFFICIAL - _DEVELOPER_HOSTS):
        return None
    try:
        parts = urlsplit(url)
        path = f"{parts.path}?{parts.query}".lower()
    except ValueError:
        path = ""
    labels = [_decode(x) for x in ([*sub.split(".")] if sub else []) + [site]]
    site = labels[-1]
    tokens = [t for label in labels for t in re.split(r"[-_]", label) if t]
    bare_host = ".".join(labels)
    account_host = any(w in bare_host for w in ACCOUNT_WORDS)
    account = account_host or any(w in path for w in ACCOUNT_WORDS)

    for token in tokens:  # paypa1, раypal, rnicrosoft
        if token not in BRANDS:
            hit = next((s for s in _skeletons(token) if s in BRANDS and len(s) >= 5), None)
            if hit:
                return _result(hit, "swapped letters", token, host)
    for brand in BRANDS:
        if sub and re.search(rf"(?:^|[.-]){brand}[.-](?:com|net|org|co)(?:$|[.-])", f"{bare_host}"):
            return _result(brand, "real address used as a prefix", f"{brand}.com", host)
    for token in tokens:
        if token in BRANDS and token != site and account:  # paypal-secure-login.xyz, login.netflix.evil.com
            return _result(token, "brand name plus account wording", bare_host, host)
        if token in BRANDS and token == site and suffix in _extract_private_suffixes() and suffix not in _DEVELOPER_HOSTS and account:
            return _result(token, "brand name on free hosting", host, host)
    for brand in BRANDS:  # paypalsecurelogin.com
        if len(brand) >= 6 and brand in site and site != brand and any(w in site.replace(brand, "") for w in ACCOUNT_WORDS):
            return _result(brand, "brand name plus account wording", site, host)
    if site not in _NOT_TYPOS and len(site) >= 6:  # netfliix.com
        hit = next((b for b in BRANDS if len(b) >= 6 and site not in BRANDS and _one_edit(site, b)), None)
        if hit:
            return _result(hit, "one letter off", site, host)
    return None


@lru_cache(maxsize=1)
def _extract_private_suffixes() -> frozenset[str]:
    """Free-hosting suffixes from the Public Suffix List's private section."""
    public = set(tldextract.TLDExtract(include_psl_private_domains=False).tlds)
    return frozenset(set(_extract.tlds) - public)


def is_free_hosting(suffix: str) -> bool:
    return suffix in _extract_private_suffixes()


def describe(hit: dict) -> str:
    return f"Imitates {hit['brand']} ({hit['trick']}: {hit['seen']}). The real site is {hit['official']}"

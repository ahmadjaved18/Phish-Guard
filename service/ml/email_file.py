"""Checks on a saved email file (.eml) that the words alone cannot show: sender, reply address, links, attachments.

Plain rules, no model. Each finding has a level: "danger" is enough to flag the email, "warn" is worth a look,
"ok" passed and "info" is neutral.
"""
import binascii
import re
import unicodedata
from email import message_from_bytes, policy

from .email_html import MAX_TAGS, Page, read_page
from .lookalike import BRANDS, describe, find_lookalike, split_host

_RUNS_CODE = {"exe", "scr", "com", "pif", "bat", "cmd", "ps1", "vbs", "vbe", "js", "jse", "wsf", "hta", "msi", "jar", "lnk", "reg", "apk"}
_CAN_HIDE_CODE = {"html", "htm", "shtml", "svg", "iso", "img", "docm", "xlsm", "pptm", "one"}
_DOCUMENT = {"pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "jpg", "jpeg", "png"}
_LEVELS = {"danger": 0, "warn": 1, "info": 2, "ok": 3}
_REPLIES, _OTHER_ADDRESS = "Replies go somewhere else", "Shows a different address"
# Python reads these header lines slowly, and real ones are short.
_OVERSIZED = re.compile(rb"^content-[\w-]+:(?:[^\r\n]|\r?\n[ \t]){4000}", re.IGNORECASE | re.MULTILINE)

# A web address anywhere in a link's text. The name before an "@" and the domain after it are not web addresses.
_ADDRESS_TEXT = re.compile(r"(?<![\w@.-])(?:https?://)?(?:[\w-]+\.)+[a-z]{2,}(?![\w@-])(?:[/?#]\S*)?", re.IGNORECASE)
_MAILBOX = re.compile(r"(?<![^\s<>,;:\"()@])[^\s<>,;:\"()@]+@[^\s<>,;:\"()@]+")
# File endings that are also country endings: "README.md" in a link's text is a file, not a website.
_FILE_SUFFIXES = {"md", "pl", "ps", "py", "rs", "sh", "zip", "mov"}
_OFFICIAL_SITES = {d for _, domains in BRANDS.values() for d in domains}
# Real country sites of the brands that people get mail from. Any other ending can be registered by anyone.
_COUNTRY_SITES = {
    "amazon": {"amazon." + s for s in ("ae", "ca", "cn", "co.jp", "co.uk", "co.za", "com.au", "com.be", "com.br", "com.mx", "com.tr", "de", "eg",
                                       "es", "fr", "ie", "in", "it", "nl", "pl", "sa", "se", "sg")},
    "google": {"google." + s for s in ("ae", "at", "be", "bg", "ca", "ch", "cl", "co.id", "co.il", "co.in", "co.jp", "co.ke", "co.kr", "co.nz", "co.th", "co.uk",
                                       "co.za", "com.ar", "com.au", "com.bd", "com.br", "com.co", "com.eg", "com.hk", "com.mx", "com.my", "com.ng", "com.pe",
                                       "com.ph", "com.pk", "com.sa", "com.sg", "com.tr", "com.tw", "com.ua", "com.vn", "cz", "de", "dk", "es", "fi", "fr", "gr",
                                       "hr", "hu", "ie", "it", "lk", "lt", "lv", "nl", "no", "pl", "pt", "ro", "rs", "ru", "se", "si", "sk")},
    # Personal addresses, like outlook.com.
    "outlook": {"outlook." + s for s in ("at", "be", "cl", "co.id", "co.il", "co.th", "com.ar", "com.au", "com.br", "com.gr", "com.tr", "com.vn", "cz", "de",
                                         "dk", "es", "fr", "hu", "ie", "in", "it", "jp", "kr", "lv", "my", "ph", "pt", "sa", "sg", "sk")},
    "paypal": {"paypal." + s for s in ("at", "be", "ca", "co.uk", "com.au", "de", "es", "fr", "it", "nl", "pl")},
}
# Listed for a brand, but ordinary people have addresses here too.
_PERSONAL_MAIL = {"gmail.com", "outlook.com", "live.com", "icloud.com"} | _COUNTRY_SITES["outlook"]


class NotAnEmail(ValueError):
    pass


# --- headers ---

def _site(host_or_url: str) -> str:
    """Registered site of an address: mail.paypal.com -> paypal.com."""
    url = host_or_url if re.match(r"https?://", host_or_url, re.IGNORECASE) else f"http://{host_or_url}"
    host, _, site, suffix = split_host(url)
    return f"{site}.{suffix}" if site and suffix else host


def _raw_header(msg, name: str) -> str:
    """The first header of this name as written. Python's own version is repaired, which can drop what a sender added."""
    value = next((v for k, v in msg.raw_items() if k.lower() == name.lower()), "")
    return " ".join(str(value).encode("utf-8", "surrogateescape").decode("utf-8", "replace").split())


def _safe(text: str) -> str:
    """Bytes that never decoded are replaced, so the result can be sent as JSON."""
    return text.encode("utf-8", "replace").decode("utf-8")


def _decode_word(m: re.Match) -> str:
    charset, kind, data = m[1].partition("*")[0], m[2].lower(), m[3].encode("utf-8", "replace")
    try:
        raw = binascii.a2b_qp(data, header=True) if kind == "q" else binascii.a2b_base64(data + b"=" * (-len(data) % 4))
    except binascii.Error:
        return m[0]
    try:
        return raw.decode(charset, "replace")
    except (LookupError, UnicodeError):
        return raw.decode("utf-8", "replace")


def _decoded(text: str) -> str:
    """Header text with =?utf-8?q?...?= parts decoded, one by one, so that a broken part cannot hide the others."""
    text = re.sub(r"(\?=)\s+(?==\?)", r"\1", text)  # the space between two encoded parts is not shown
    text = re.sub(r"=\?([\w.*:-]+)\?([bq])\?([^?]*)\?=", _decode_word, text, flags=re.IGNORECASE)
    return " ".join(_safe(text).replace('"', "").split())


def _split_outside(text: str, separator: str, keep: bool) -> list[str]:
    """Split where the separator is not inside quotes, (comments) or <brackets>. Without keep, quotes and comments are dropped."""
    parts, now, quoted, depth, angle, escaped = [], [], False, 0, False, False
    for c in text:
        plain = not quoted and not depth
        if escaped:
            escaped = False
        elif c == "\\" and not plain:
            escaped = True
        elif c == '"' and not depth:
            quoted, plain = not quoted, False
        elif c == "(" and not quoted:
            depth, plain = depth + 1, False
        elif c == ")" and depth:
            depth -= 1
        elif plain and c in "<>":
            angle = c == "<"
        elif plain and c == separator and not (angle and keep):
            parts.append("".join(now))
            now = []
            continue
        if plain or keep:
            now.append(c)
    return [*parts, "".join(now)]


def _mailboxes(header: str) -> list[tuple[str, str]]:
    """Every (name, address) in a From or Reply-To line. All text beside the real address counts as the name."""
    out, waiting = [], []
    for piece in _split_outside(header, ",", keep=True):
        brackets = list(re.finditer(r"<([^<>]*)(?:>|$)", piece))
        inside = list(_MAILBOX.finditer(brackets[-1][1])) if brackets else []
        found = inside or list(_MAILBOX.finditer(piece))
        if not found:  # "Khan, Ali <ali@a.example>" without quotes: the first half belongs to the next piece
            waiting.append(piece.strip())
            continue
        start, end = brackets[-1].span() if inside else found[-1].span()
        name = ", ".join([*waiting, f"{piece[:start]} {piece[end:]}".strip()])
        out.append((_decoded(name).strip(" ()"), found[-1][0].strip(".'")))
        waiting = []
    return out or ([(_decoded(", ".join(waiting)), "")] if any(waiting) else [])


def _content(part) -> str:
    try:
        return str(part.get_content())
    except Exception:  # unknown or wrong character set
        return (part.get_payload(decode=True) or b"").decode("utf-8", "replace")


# --- checks ---

def _finding(level: str, title: str, detail: str) -> dict:
    return {"level": level, "title": title, "detail": detail}


def sort_findings(findings: list[dict]) -> list[dict]:
    return sorted(findings, key=lambda f: _LEVELS[f["level"]])


def _check_brand_name(name: str, address: str) -> dict | None:
    """A brand named by the sender, whose address is not on a site of that brand."""
    domain = address.rpartition("@")[2].lower()
    site, label = _site(domain), split_host(f"http://{domain}")[2]
    words = "".join(re.findall(r"[a-z0-9]+", _MAILBOX.sub(" ", name).lower()))
    brand = next((b for b in BRANDS if len(b) >= 5 and (b in words or b == label)), None)
    if not brand or site in {_site(d) for d in BRANDS[brand][1]} | _COUNTRY_SITES.get(brand, set()):
        return None
    if label == brand:
        return _finding("warn", f"Unusual address for {BRANDS[brand][0]}", f"{site} is not on our list of {BRANDS[brand][0]} sites. The main one is {BRANDS[brand][1][0]}.")
    return _finding("warn", f"Name says {BRANDS[brand][0]}, address does not", f"The sender is shown as “{name}”, but the address belongs to {site}.")


def _check_sender(senders: list[tuple[str, str]], replies: list[str], confirmed: bool) -> list[dict]:
    senders = [(n, a) for n, a in senders if a]
    if not senders:
        return [_finding("warn", "No sender address", "The From line has no usable email address.")]
    out = []
    if len(senders) > 1:
        out.append(_finding("warn", "More than one sender", f"The From line lists {', '.join(a for _, a in senders[:5])}. Mail apps may show only one of them."))
    for name, address in senders[:5]:
        domain = address.rpartition("@")[2].lower()
        fake = find_lookalike(f"http://{domain}/")
        brand = None if fake else _check_brand_name(name, address)
        if fake:
            out.append(_finding("danger", "Sender imitates a brand", describe(fake)))
        elif brand:
            out.append(brand)
        shown = next((m[0] for m in _MAILBOX.finditer(name) if _site(m[0].rpartition("@")[2]) != _site(domain)), None)
        if shown:
            # Mailing lists and sharing services write "ali@a.example via Staff list". A company's address there is still suspicious.
            claimed = _site(shown.rpartition("@")[2])
            relayed = confirmed and re.search(r"@.*\bvia\b", name, re.IGNORECASE) and claimed not in _OFFICIAL_SITES - _PERSONAL_MAIL
            out.append(_finding("warn" if relayed else "danger", _OTHER_ADDRESS, f"The sender name displays {shown}, but the email comes from {address}."))
    sites = {_site(a.rpartition("@")[2].lower()) for _, a in senders}
    others = [r for r in replies if _site(r.rpartition("@")[2].lower()) not in sites]
    if others:
        out.append(_finding("warn", _REPLIES, f"The email comes from {', '.join(sorted(sites))}, but a reply would go to {', '.join(others[:5])}."))
    return out or [_finding("ok", "Sender details agree", f"The name and reply address fit {', '.join(sorted(sites))}.")]


def _check_authentication(msg) -> dict:
    """What the receiving mail server recorded. Only the top header is read: lower ones can be written by the sender.

    Only the method that opens each part counts, since values such as smtp.mailfrom are chosen by the sender.
    """
    results = {"spf": [], "dkim": [], "dmarc": []}
    header = _raw_header(msg, "Authentication-Results").lower()
    for part in _split_outside(header, ";", keep=False):
        m = re.match(r"\s*(spf|dkim|dmarc)\s*(?:/\s*\d+\s*)?=\s*(\w+)", part)
        if m:
            results[m[1]].append(m[2])
    # A quote or bracket in the sender's address can swallow the rest of the line, so a failure counts wherever it is written.
    if re.search(r"(?:^|;)\s*dmarc\s*=\s*fail\b", header):
        results["dmarc"].append("fail")
    found = {}
    for key, values in results.items():
        if values:  # one good DKIM signature is enough; for the others, any bad result counts
            bad = [v for v in values if v != "pass"]
            found[key] = "pass" if not bad or (key == "dkim" and len(bad) < len(values)) else "fail" if "fail" in bad else bad[0]
    if not found:
        return _finding("info", "No sender check recorded", "The file has no SPF, DKIM or DMARC result, so the sender address is unproven.")
    summary = ", ".join(f"{k.upper()} {v}" for k, v in found.items())
    if found.get("dmarc") == "fail":
        return _finding("danger", "Sender check failed", f"The mail server could not confirm the sender address ({summary}).")
    if found.get("dmarc") == "pass":
        return _finding("ok", "Sender address confirmed", f"{summary}. This proves the domain, not that the sender is honest.")
    if any(v in ("fail", "softfail", "permerror") for v in found.values()):
        return _finding("warn", "Sender check partly failed", f"{summary}.")
    return _finding("info", "Sender check incomplete", f"{summary}.")


def _same_company(a: str, b: str) -> bool:
    return any(a in domains and b in domains for _, domains in BRANDS.values())


def _check_links(links: list[tuple[str, str]], suspicious: bool) -> list[dict]:
    """Links whose text names one site and that open another.

    Newsletters send clicks through a tracking service, so this is only a warning unless the text names a well-known site
    and something else about the email is wrong too.
    """
    out, seen = [], set()
    for href, shown in links:
        shown = "".join(c for c in shown[:4000] if unicodedata.category(c) != "Cf")  # zero-width characters
        goes = _site(href)
        for m in _ADDRESS_TEXT.finditer(shown):
            says, suffix = _site(m[0]), split_host(m[0] if "://" in m[0] else f"http://{m[0]}")[3]
            is_file = suffix in _FILE_SUFFIXES and not re.match(r"https?://|www\.", m[0], re.IGNORECASE)
            if not suffix or is_file or says == goes or (says, goes) in seen or _same_company(says, goes):
                continue
            seen.add((says, goes))
            bad = says in _OFFICIAL_SITES and (suspicious or find_lookalike(href) or not split_host(href)[3])  # no ending: a bare IP address
            out.append(_finding("danger" if bad else "warn", "Link hides its real address", f"The text shows {says}, but the link opens {split_host(href)[0] or href[:200]}."))
    return sort_findings(out)[:5]


def _check_attachments(names: list[str]) -> list[dict]:
    out = []
    for name in names:
        parts = name.lower().rstrip(". ").split(".")
        ext = parts[-1] if len(parts) > 1 else ""
        if ext in _RUNS_CODE:
            disguised = len(parts) > 2 and parts[-2] in _DOCUMENT
            out.append(_finding("danger", "Attachment can run a program", f"{name} {'is disguised as a document but ' if disguised else ''}is a program file. Do not open it."))
        elif ext in _CAN_HIDE_CODE:
            out.append(_finding("warn", "Attachment type is often misused", f"{name} can contain a fake login page or hidden code."))
    if names and not out:
        out.append(_finding("info", f"{len(names)} attachment(s)", f"{', '.join(names[:5])}. File types look ordinary; the contents were not scanned."))
    return out


class _Contents:
    """Everything found while walking through an email."""

    def __init__(self):
        self.attachments: list[str] = []
        self.forwarded: list[tuple[str, list]] = []  # (subject, parts) of emails inside this one
        self.pages: list[Page] = []
        self.tags_left = MAX_TAGS

    def page(self, source: str) -> Page:
        page = read_page(_safe(source), max(0, self.tags_left))
        self.tags_left -= source.count("<")
        self.pages.append(page)
        return page

    def read(self, part) -> list:
        """What a mail app shows for this part: plain text (str) and HTML (Page), in order."""
        kind, name = part.get_content_type(), part.get_filename()
        if part.get_content_maintype() == "message":  # shown as a separate message, but its links and files can still do harm
            inner = part.get_payload()
            self.attachments.append(str(name or "forwarded message"))
            for m in inner if isinstance(inner, list) else []:
                parts = self.read(m)
                self.forwarded.append((_decoded(_raw_header(m, "Subject")), parts))
            return []
        if part.is_multipart():
            shown = [self.read(p) for p in part.iter_parts()]
            if kind != "multipart/alternative":
                return [x for s in shown for x in s]
            # Versions of the same text: mail apps show the last one they can, which is the HTML one when it has content.
            rich = [s for s in shown if any(isinstance(x, Page) and (x.links or "".join(x.everything).strip()) for x in s)]
            return next(iter((rich or [s for s in shown if s])[-1:]), [])
        readable = kind in ("text/html", "text/plain") or part.get_content_maintype() == "multipart"
        attached = part.get_content_disposition() == "attachment"
        if name or attached or not readable:
            self.attachments.append(str(name or "unnamed file"))
        if attached or not readable:
            return []
        if kind == "text/html":
            return [self.page(_content(part))]
        return [_content(part) if kind == "text/plain" else str(part.get_payload())]


def _visible(parts: list) -> str:
    return _tidy(["".join(p.text) if isinstance(p, Page) else p for p in parts])


def _all_text(parts: list) -> str:
    return _tidy(["".join(p.everything) if isinstance(p, Page) else p for p in parts])


def _tidy(parts: list[str]) -> str:
    return _safe(re.sub(r"\n\s*\n+", "\n\n", "\n".join(parts)).strip())


def read_email_file(raw: bytes) -> dict:
    """Subject, sender, text, links and findings of an .eml file. Nothing in it is opened or downloaded.

    "text" is what the reader sees, and "full_text" also has what is hidden from the reader. "parts" are the pieces of the
    email and "forwarded" the emails inside it, both as (subject, text), so that each can be judged without the rest.
    """
    if _OVERSIZED.search(raw):
        raise NotAnEmail("This email file is damaged: one of its header lines is far too long.")
    try:
        return _read(raw)
    except RecursionError as exc:
        raise NotAnEmail("This email file has too many messages inside each other to read.") from exc


def _read(raw: bytes) -> dict:
    msg = message_from_bytes(raw, policy=policy.default)
    while msg.get_content_maintype() == "message" and not _raw_header(msg, "From") and isinstance(msg.get_payload(), list) and msg.get_payload():
        msg = msg.get_payload()[0]  # only a wrapper around the real email
    if not any(_raw_header(msg, h) for h in ("From", "Subject", "Received", "Message-ID")):
        raise NotAnEmail("This does not look like an email file. Save the email as .eml and try again.")
    contents = _Contents()
    shown = contents.read(msg)
    pages = contents.pages
    # Hidden text is only looked for in what is shown: the other version of a two-version email is hidden by design.
    visible_pages = [p for p in [*shown, *(x for _, parts in contents.forwarded for x in parts)] if isinstance(p, Page)]
    text, full_text = _visible(shown), _all_text(shown)
    subject = _decoded(_raw_header(msg, "Subject"))
    parts = [(subject, view([p])) for p in shown for view in (_visible, _all_text)] if len(shown) > 1 else []
    forwarded = [(title, view(inner)) for title, inner in contents.forwarded for view in (_visible, _all_text)]
    links = [link for p in pages for link in p.links]
    attachments = [_safe(name) for name in contents.attachments]

    senders = _mailboxes(_raw_header(msg, "From"))
    replies = [a for _, a in _mailboxes(_raw_header(msg, "Reply-To")) if a]
    authentication = _check_authentication(msg)
    confirmed = authentication["level"] == "ok"
    sender = _check_sender(senders, replies, confirmed)
    findings = [*sender, authentication, *_check_attachments(attachments)]
    if any(p.password for p in pages):
        findings.append(_finding("danger", "Asks for a password inside the email", "Genuine companies do not put password boxes in emails."))
    hidden = sum(c.isalnum() for p in visible_pages for piece in p.hidden for c in piece)
    if hidden >= 300 and hidden >= 0.3 * sum(c.isalnum() for p in visible_pages for piece in p.text for c in piece):  # newsletters hide a short preview line
        findings.append(_finding("warn", "Contains hidden text", "A large part of the text is invisible to you. This is sometimes done to mislead spam filters."))
    if not all(p.complete for p in pages):
        findings.append(_finding("warn", "Unusually complicated email", "It has too many parts to check completely. Only the words and web addresses of the rest were read."))
    # When the sender is confirmed, these two warnings are normal for newsletters and mailing lists.
    usual = (_REPLIES, _OTHER_ADDRESS) if confirmed else ()
    suspicious = any(f["level"] == "danger" or (f["level"] == "warn" and f["title"] not in usual) for f in findings)
    findings += _check_links(links, suspicious)
    return {"subject": subject, "from_name": senders[0][0] if senders else "", "from_address": ", ".join(a for _, a in senders if a),
            "reply_to": ", ".join(replies), "date": _decoded(_raw_header(msg, "Date")), "text": text, "full_text": full_text,
            "parts": [p for p in dict.fromkeys(parts) if p[1]], "forwarded": [p for p in dict.fromkeys(forwarded) if p[1]],
            "links": list(dict.fromkeys(href for href, _ in links)), "attachments": attachments, "findings": sort_findings(findings)}

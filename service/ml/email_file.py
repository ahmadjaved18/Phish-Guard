"""Checks on a saved email file (.eml) that the words alone cannot show: sender, reply address, links, attachments.

Plain rules, no model. Each finding has a level: "danger" is enough to flag the email, "warn" is worth a look,
"ok" passed and "info" is neutral.
"""
import re
from email import message_from_bytes, policy
from email.utils import parseaddr
from html.parser import HTMLParser
from urllib.parse import urlsplit

from .lookalike import BRANDS, describe, find_lookalike, split_host

_RUNS_CODE = {"exe", "scr", "com", "pif", "bat", "cmd", "ps1", "vbs", "vbe", "js", "jse", "wsf", "hta", "msi", "jar", "lnk", "reg", "apk"}
_CAN_HIDE_CODE = {"html", "htm", "shtml", "svg", "iso", "img", "docm", "xlsm", "pptm", "one"}
_DOCUMENT = {"pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "jpg", "jpeg", "png"}
_ADDRESS_TEXT = re.compile(r"(?:https?://)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?", re.IGNORECASE)


class NotAnEmail(ValueError):
    pass


class _Page(HTMLParser):
    """Visible text, links with the text shown for them, and whether there is a password box."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text, self.links, self.password = [], [], False
        self._skip, self._href, self._shown = 0, None, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style", "title"):
            self._skip += 1
        elif tag == "a":
            self._close_link()
            self._href = (a.get("href") or "").strip()
        elif tag == "input" and (a.get("type") or "").lower() == "password":
            self.password = True
        if tag in ("br", "p", "div", "tr", "li", "h1", "h2", "h3"):
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "title"):
            self._skip = max(0, self._skip - 1)
        elif tag == "a":
            self._close_link()

    def handle_data(self, data):
        if not self._skip:
            self.text.append(data)
            if self._href is not None:
                self._shown.append(data)

    def _close_link(self):
        if self._href is not None and self._href.lower().startswith(("http://", "https://")):
            self.links.append((self._href, " ".join("".join(self._shown).split())))
        self._href, self._shown = None, []


def _site(host_or_url: str) -> str:
    """Registered site of an address: mail.paypal.com -> paypal.com."""
    url = host_or_url if "://" in host_or_url else f"http://{host_or_url}"
    host, _, site, suffix = split_host(url)
    return f"{site}.{suffix}" if site and suffix else host


def _header(msg, name: str) -> str:
    try:
        return " ".join(str(msg.get(name) or "").split())
    except Exception:  # malformed headers are common in phishing: treat them as absent
        return ""


def _content(part) -> str:
    try:
        return str(part.get_content())
    except Exception:  # unknown or wrong character set
        return (part.get_payload(decode=True) or b"").decode("utf-8", "replace")


def _finding(level: str, title: str, detail: str) -> dict:
    return {"level": level, "title": title, "detail": detail}


def _check_sender(name: str, address: str, reply_to: str) -> list[dict]:
    domain = address.rpartition("@")[2].lower()
    if not domain:
        return [_finding("warn", "No sender address", "The From line has no usable email address.")]
    out = []
    site = _site(domain)
    fake = find_lookalike(f"http://{domain}/")
    if fake:
        out.append(_finding("danger", "Sender imitates a brand", describe(fake)))
    else:
        words = "".join(re.findall(r"[a-z0-9]+", name.lower()))
        claimed = next((b for b in BRANDS if len(b) >= 5 and b in words), None)
        if claimed and split_host(f"http://{domain}")[2] != claimed and not any(site == _site(d) for d in BRANDS[claimed][1]):
            out.append(_finding("warn", f"Name says {BRANDS[claimed][0]}, address does not", f"The sender is shown as “{name}”, but the address belongs to {site}."))
    shown = re.search(r"[\w.+-]+@([\w-]+(?:\.[\w-]+)+)", name)
    if shown and _site(shown.group(1)) != site:
        out.append(_finding("danger", "Shows a different address", f"The sender name displays {shown.group(0)}, but the email comes from {address}."))
    reply_site = _site(reply_to.rpartition("@")[2].lower()) if "@" in reply_to else ""
    if reply_site and reply_site != site:
        out.append(_finding("warn", "Replies go somewhere else", f"The email comes from {site}, but a reply would go to {reply_to}."))
    return out or [_finding("ok", "Sender details agree", f"The name and reply address fit {site}.")]


def _check_authentication(msg) -> dict:
    """What the receiving mail server recorded. Only the top header is read: lower ones can be written by the sender."""
    header = _header(msg, "Authentication-Results").lower()
    found = {}
    for key in ("spf", "dkim", "dmarc"):
        values = re.findall(rf"\b{key}=(\w+)", header)
        if values:
            found[key] = "pass" if "pass" in values else values[0]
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


def _check_links(links: list[tuple[str, str]]) -> list[dict]:
    out, seen = [], set()
    official = {_site(d) for _, domains in BRANDS.values() for d in domains}
    for href, shown in links:
        if not _ADDRESS_TEXT.fullmatch(shown):
            continue
        says, goes = _site(shown), _site(href)
        if says == goes or (says, goes) in seen:
            continue
        seen.add((says, goes))
        # Newsletters send clicks through a tracking service, so a mismatch alone is only a warning.
        level = "danger" if says in official else "warn"
        out.append(_finding(level, "Link hides its real address", f"The text shows {says}, but the link opens {urlsplit(href).hostname}."))
    return out[:5]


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


def read_email_file(raw: bytes) -> dict:
    """Subject, sender, visible text, links and findings of an .eml file. Nothing in it is opened or downloaded."""
    msg = message_from_bytes(raw, policy=policy.default)
    if not any(_header(msg, h) for h in ("From", "Subject", "Received", "Message-ID")):
        raise NotAnEmail("This does not look like an email file. Save the email as .eml and try again.")
    pages, plain, attachments = [], [], []
    for part in msg.walk():
        if part.is_multipart():
            continue
        name = part.get_filename()
        if name or part.get_content_disposition() == "attachment":
            attachments.append(str(name or "unnamed file"))
        elif part.get_content_type() == "text/html":
            page = _Page()
            page.feed(_content(part))
            page.close()
            pages.append(page)
        elif part.get_content_type() == "text/plain":
            plain.append(_content(part))
    # Mail apps show the HTML version when there is one, so that is the version to judge.
    text = "\n".join("".join(p.text) for p in pages) if pages else "\n".join(plain)
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    links = [link for p in pages for link in p.links]
    name, address = parseaddr(_header(msg, "From"))
    reply_to = parseaddr(_header(msg, "Reply-To"))[1]
    findings = [*_check_sender(name, address, reply_to), _check_authentication(msg), *_check_links(links), *_check_attachments(attachments)]
    if any(p.password for p in pages):
        findings.append(_finding("danger", "Asks for a password inside the email", "Genuine companies do not put password boxes in emails."))
    order = {"danger": 0, "warn": 1, "info": 2, "ok": 3}
    return {"subject": _header(msg, "Subject"), "from_name": name, "from_address": address, "reply_to": reply_to, "date": _header(msg, "Date"),
            "text": text, "links": list(dict.fromkeys(href for href, _ in links)), "attachments": attachments,
            "findings": sorted(findings, key=lambda f: order[f["level"]])}

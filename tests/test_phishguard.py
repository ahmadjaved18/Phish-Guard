import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from service import config, db
from service.main import app
from service.ml import fusion
from service.ml.email_file import read_email_file
from service.ml.lookalike import find_lookalike
from service.ml.url_features_v2 import canonical


@pytest.fixture(scope="module")
def client():
    with TestClient(app, base_url="http://127.0.0.1") as c:
        yield c


@pytest.mark.parametrize("url,brand", [
    ("http://paypa1.com/", "PayPal"),
    ("https://раypal.com/x", "PayPal"),  # Cyrillic letters
    ("https://xn--pypal-4ve.com/", "PayPal"),  # the same trick, encoded
    ("https://rnicrosoft.com/", "Microsoft"),
    ("https://www.paypal.com.account-check.tk/a", "PayPal"),
    ("https://netfliix.com/", "Netflix"),
    ("https://paypal-secure-login.xyz/", "PayPal"),
    ("https://jazzcash-verify.com", "JazzCash"),
    ("https://easypaisa.pages.dev/login", "Easypaisa"),
])
def test_lookalikes_are_named(url, brand):
    assert find_lookalike(url)["brand"] == brand


@pytest.mark.parametrize("url", [
    "https://paypal.com/signin", "https://www.amazon.co.uk/", "https://amazon.de/account", "https://google.github.io/",
    "https://accounts.google.com/login", "https://goggle.com", "https://paypay.ne.jp", "https://github.com/login", "not a url",
])
def test_real_sites_are_not_lookalikes(url):
    assert find_lookalike(url) is None


def test_www_scheme_slash_and_fragment_cannot_change_a_score():
    forms = ["http://zavluko-kavdani.top/a", "https://zavluko-kavdani.top/a", "https://www.zavluko-kavdani.top/a/", "HTTP://WWW.zavluko-kavdani.top/a#x"]
    assert len({fusion.analyze_url(u)["risk"] for u in forms}) == 1
    assert canonical("https://www.a.com/") == "a.com"


@pytest.mark.parametrize("site", ["github.com", "youtube.com", "en.wikipedia.org/wiki/Phishing", "web.whatsapp.com", "chatgpt.com"])
def test_well_known_sites_pass_with_and_without_www(site):
    assert fusion.analyze_url(f"https://{site}")["risk"] < 0.5
    assert fusion.analyze_url(f"https://www.{site}")["risk"] < 0.5


def test_a_shared_host_is_never_called_genuine_content():
    a = fusion.analyze_url("https://docs.google.com/forms/d/x")
    assert a["standing"] == "shared" and "anyone can publish" in a["notes"][0]


def test_both_url_models_stay_available():
    assert fusion.analyze_url("https://github.com/", "v1")["risk"] > 0.9  # the original's known false alarm
    assert fusion.analyze_url("https://github.com/", "v2")["risk"] < 0.5


def test_brand_imitation_in_an_email_outweighs_friendly_text():
    text = "Hi Sara, lunch on Friday? The menu is here: "
    assert fusion.analyze_email(text + "https://example.org/menu")["risk"] < 0.9
    assert fusion.analyze_email(text + "https://paypa1.com/menu")["risk"] >= 0.9
    assert fusion.analyze_email(text, ["https://paypa1.com/menu"])["risk"] >= 0.9  # link hidden behind other text


def test_subject_is_scored(client):
    body = {"text": "Please see the note below."}
    plain = client.post("/api/score/email", json=body).json()["risk"]
    assert client.post("/api/score/email", json={**body, "subject": "Account suspended, verify your password now"}).json()["risk"] > plain


def test_lab_scores_without_logging(client):
    before = client.get("/api/events").json()["total"]
    r = client.post("/api/lab/url", json={"url": "http://paypa1.com/"}).json()
    assert r["v2"]["flagged"] and "PayPal" in r["v2"]["reasons"][0]
    assert client.post("/api/lab/email", json={"text": "hello", "links": ["javascript:alert(1)", "https://paypa1.com"]}).json()["flagged"]
    assert client.get("/api/events").json()["total"] == before
    client.post("/api/score/url", json={"url": "http://paypa1.com/"})
    assert client.get("/api/events").json()["total"] == before + 1


@pytest.mark.parametrize("url", ["", "ftp://a.com", "http://", "javascript:alert(1)", "http://a b.com"])
def test_bad_links_are_rejected(client, url):
    assert client.post("/api/lab/url", json={"url": url}).status_code == 422


def test_other_websites_cannot_use_the_service(client):
    r = client.get("/api/events", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    assert client.get("/api/settings", headers={"Host": "evil.example"}).status_code == 400
    assert client.post("/api/admin/purge", content='{"scope":"all"}', headers={"Content-Type": "text/plain"}).status_code == 422


def test_model_report_describes_the_active_models(client):
    r = client.get("/api/model/report").json()
    assert r["active"] == {"url": "v2", "text": "v2"}
    assert any(f["feature"] == "name_score" for f in r["url_feature_importance"]) and len(r["top_tfidf_words"]) == 20


SAMPLES = Path(__file__).resolve().parent.parent / "dashboard/assets/samples"
EML = {"Content-Type": "message/rfc822"}


def levels(raw):
    return {f["title"]: f["level"] for f in read_email_file(raw)["findings"]}


def test_fake_email_file_is_flagged_and_explained(client):
    before = client.get("/api/events").json()["total"]
    r = client.post("/api/lab/email-file", content=(SAMPLES / "fake-paypal.eml").read_bytes(), headers=EML).json()
    found = {f["title"]: f["level"] for f in r["findings"]}
    assert r["flagged"] and r["findings"][0]["level"] == "danger"
    for title in ("Sender imitates a brand", "Sender check failed", "Link hides its real address", "Attachment can run a program"):
        assert found[title] == "danger"
    assert found["Replies go somewhere else"] == "warn"
    assert client.get("/api/events").json()["total"] == before  # nothing is stored


def test_ordinary_email_file_passes(client):
    r = client.post("/api/lab/email-file", content=(SAMPLES / "library-notice.eml").read_bytes(), headers=EML).json()
    assert not r["flagged"] and {f["level"] for f in r["findings"]} <= {"ok", "info"}


def test_email_file_judges_the_version_the_reader_sees():
    raw = (b"From: a@b.example\nSubject: hi\nMIME-Version: 1.0\nContent-Type: multipart/alternative; boundary=x\n\n--x\nContent-Type: text/plain\n\nharmless words"
           b"\n--x\nContent-Type: text/html\n\n<style>p{}</style><p>Enter your code</p><input type=password>\n--x--\n")
    r = read_email_file(raw)
    assert r["text"] == "Enter your code"
    assert "Asks for a password inside the email" in {f["title"] for f in r["findings"]}


@pytest.mark.parametrize("sender,title,level", [
    (b"PayPal <x@gmail.com>", "Name says PayPal, address does not", "warn"),
    (b"\"boss@company.example\" <x@other.example>", "Shows a different address", "danger"),
    (b"GitHub <noreply@github.com>", "Sender details agree", "ok"),
    (b"Amazon Web Services <no-reply@amazonaws.com>", "Sender details agree", "ok"),
    (b"Amazon <info@amazon.de>", "Sender details agree", "ok"),
])
def test_sender_checks(sender, title, level):
    assert levels(b"From: " + sender + b"\nSubject: hello\n\ntext")[title] == level


def test_forged_lower_authentication_header_is_ignored():
    raw = b"Authentication-Results: mx.real; dmarc=fail\nAuthentication-Results: mx.fake; dmarc=pass\nFrom: a@b.example\n\ntext"
    assert levels(raw)["Sender check failed"] == "danger"


def test_bad_email_files_are_rejected(client):
    assert client.post("/api/lab/email-file", content=b"just some notes", headers=EML).status_code == 422
    assert client.post("/api/lab/email-file", content=b"", headers=EML).status_code == 422
    assert client.post("/api/lab/email-file", content=b"From: a@b.c\n\nx", headers={"Content-Type": "text/plain"}).status_code == 415
    assert client.post("/api/lab/email-file", content=b"x" * (10 * 1024 * 1024 + 1), headers=EML).status_code == 413
    broken = b"From: =?utf-8?B?!!!?= <\xff\xfe@\nSubject: =?x\nContent-Type: text/html; charset=nonsense\n\n<a href='http://[bad'>http://also[bad</a>\xff"
    assert client.post("/api/lab/email-file", content=broken, headers=EML).status_code == 200


def test_page_links_are_scored_together_without_logging(client):
    before = client.get("/api/events").json()["total"]
    items = client.post("/api/lab/urls", json={"urls": ["https://github.com/", "http://paypa1.com/", "http://paypa1.com/", "nonsense"]}).json()["items"]
    assert [i["flagged"] for i in items] == [False, True] and "PayPal" in items[1]["reason"]
    assert client.get("/api/events").json()["total"] == before
    assert client.post("/api/lab/urls", json={"urls": ["https://a.com"] * 61}).status_code == 422


def test_quiz_gives_different_links_with_answers(client):
    items = client.get("/api/lab/quiz?n=10").json()["items"]
    assert len({i["url"] for i in items}) == 10 and all(isinstance(i["phishing"], bool) and i["reasons"] for i in items)


# --- ways a sender could trick the email file check ---

FAKE_LINK = "http://paypa1.com/login"
URGENT = "URGENT your account has been suspended. Verify your password now or lose access. "


def mail(body, content_type="text/html", headers=""):
    return f"From: a@b.example\nSubject: hi\n{headers}Content-Type: {content_type}\n\n{body}".encode()


def scan(client, raw):
    r = client.post("/api/lab/email-file", content=raw, headers=EML)
    assert r.status_code == 200
    return r.json()


@pytest.mark.parametrize("header,title", [
    ("mx.google.com; spf=pass smtp.mailfrom=dmarc=pass@evil.com; dmarc=fail header.from=paypal.com", "Sender check failed"),
    ('mx.a; spf=pass smtp.mailfrom="x; dmarc=pass"@evil.com; dmarc=fail', "Sender check failed"),
    ("mx.a; spf=pass (domain of dmarc=pass; dmarc=pass) smtp.mailfrom=evil.com", "Sender check incomplete"),
    ("mx.a; dmarc=pass; dmarc=fail", "Sender check failed"),
    ("spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=a.example; dkim=pass; dmarc=pass action=none", "Sender address confirmed"),  # Outlook
    ("mx.a; dkim=fail header.d=x.example; dkim=pass header.d=a.example; dmarc=pass", "Sender address confirmed"),
])
def test_authentication_reads_results_not_sender_text(header, title):
    assert title in levels(f"Authentication-Results: {header}\nFrom: a@b.example\n\ntext".encode())


@pytest.mark.parametrize("sender", [
    "service@paypal.com <x@evil.com>", '"service@paypal.com" <x@evil.com>', "PayPal <service@paypal.com> <x@evil.com>",
    "=?utf-8?q?service=40paypal=2Ecom?= <x@evil.com>", "service@paypal.com x@evil.com",
])
def test_an_address_in_front_of_the_real_one_is_not_the_sender(sender):
    r = read_email_file(f"From: {sender}\nSubject: hi\n\ntext".encode())
    assert r["from_address"] == "x@evil.com"
    assert {f["title"]: f["level"] for f in r["findings"]}["Shows a different address"] == "danger"


def test_every_sender_and_reply_address_is_checked():
    r = read_email_file(b"From: service@paypal.com, x@evil.com\nSubject: hi\n\ntext")
    assert "x@evil.com" in r["from_address"] and "More than one sender" in {f["title"] for f in r["findings"]}
    r = read_email_file(b"From: service@paypal.com\nReply-To: service@paypal.com, x@evil.com\nSubject: hi\n\ntext")
    assert "x@evil.com" in r["reply_to"] and "Replies go somewhere else" in {f["title"] for f in r["findings"]}


@pytest.mark.parametrize("sender,name,address", [
    ("Khan, Ali <ali@a.example>", "Khan, Ali", "ali@a.example"), ('"Khan, Ali" <ali@a.example>', "Khan, Ali", "ali@a.example"),
    ("ali@a.example (Ali)", "Ali", "ali@a.example"), ("=?utf-8?q?Jos=C3=A9?= <jose@a.example>", "Jos\u00e9", "jose@a.example"),
    ("ali@a.example", "", "ali@a.example"), ("<ali@a.example>", "", "ali@a.example"),
])
def test_ordinary_senders_are_read_correctly(sender, name, address):
    r = read_email_file(f"From: {sender}\nSubject: hi\n\ntext".encode())
    assert (r["from_name"], r["from_address"]) == (name, address) and r["findings"][-1]["title"] == "Sender details agree"


def mixed(kind, *parts):
    return mail("".join(f"--x\n{p}\n" for p in parts) + "--x--\n", f"multipart/{kind}; boundary=x", "MIME-Version: 1.0\n")


@pytest.mark.parametrize("raw", [
    mail(f"<p>{URGENT}</p><a href='{FAKE_LINK}'>open</a>", 'text/html; name="b.html"'),
    mixed("mixed", f"Content-Type: text/plain\n\n{URGENT}{FAKE_LINK}", "Content-Type: text/html\n\n<p>list footer</p>"),
    mixed("mixed", f"Content-Type: text/plain\n\n{URGENT}{FAKE_LINK}",
          "Content-Type: message/rfc822\n\nFrom: c@d.example\nContent-Type: text/html\n\n<p>old message</p>"),
    mail(f"<p>x</p><![CDATA[ ><p>{URGENT}</p><a href='{FAKE_LINK}'>open</a>"),
    mail(f"<p>x</p><![nonsense[ ><a href='{FAKE_LINK}'>open</a>"),
    mail(f"<!--><p>{URGENT}</p><a href='{FAKE_LINK}'>open</a><!-- -->"),
    mail(f"<!-- a --!><a href='{FAKE_LINK}'>open</a><!-- -->"),
    mail("<a href='ht&#9;tp://paypa1.com/login'>open</a>"), mail("<a href='//paypa1.com/login'>open</a>"),
    mail("<a href='http:\\\\paypa1.com\\login'>open</a>"), mail(f"<a href='{FAKE_LINK}'>never closed"),
    mail(f"<map><area href='{FAKE_LINK}'></map>"), mail(f"<form action='{FAKE_LINK}'><button>Go</button></form>"),
    mail("".join(f"<a href='https://github.com/{i}'>x</a>" for i in range(60)) + f"<a href='{FAKE_LINK}'>open</a>"),
])
def test_a_fake_link_is_found_wherever_it_hides(client, raw):
    r = scan(client, raw)
    assert r["flagged"] and r["risk"] >= 0.9 and any("paypa1.com" in l["url"] for l in r["links"])


def test_unscored_links_are_reported(client):
    r = scan(client, mail("".join(f"<a href='https://github.com/{i}'>x</a>" for i in range(60))))
    assert len(r["links"]) == 25 and any("25 of 60 links" in f["detail"] for f in r["findings"])
    assert not any("All 25" in reason for reason in r["reasons"])


NOTE = "Hi team, please find the meeting notes attached. We reviewed the quarterly budget and agreed on the timeline for the next release. "


@pytest.mark.parametrize("hide", [
    'style="display:none"', "hidden", 'style="visibility: hidden"', 'style="font-size:0px"', 'style="DISPLAY : NONE !important; display:block"',
    'style="max-height:0;overflow:hidden"', 'style="display:none;display:nonsense"',
])
@pytest.mark.parametrize("tag", ["div", "p"])
def test_hidden_text_cannot_make_a_phishing_email_look_safe(client, hide, tag):
    plain = scan(client, mail(f"<p>{URGENT}</p>"))
    padded = scan(client, mail(f"<{tag} {hide}>{NOTE * 3}</{tag}><p>{URGENT}</p>"))
    unclosed = scan(client, mail(f"<p {hide}>{NOTE * 3}<p>{URGENT}</p>"))
    assert plain["risk"] > 0.9
    for r in (padded, unclosed):
        assert r["risk"] == pytest.approx(plain["risk"]) and "Contains hidden text" in {f["title"] for f in r["findings"]}


def test_text_that_is_switched_back_on_counts_as_visible():
    # Newsletter tools set size 0 on a wrapper and a normal size inside it.
    raw = mail('<td style="font-size:0px"><div style="font-size:14px">Hello</div></td><div style="visibility:hidden"><b style="visibility:visible">you</b></div>')
    assert read_email_file(raw)["text"].split() == ["Hello", "you"]


@pytest.mark.parametrize("sender,title,level", [
    ("PayPal <service@paypal.xyz>", "Unusual address for PayPal", "warn"),
    ("Support <service@paypal.xyz>", "Unusual address for PayPal", "warn"),
    ("PayPal <service@paypal.co.uk>", "Sender details agree", "ok"),
    ("\"'john@company.example' via Staff list\" <staff@lists.example.org>", "Shows a different address", "warn"),
    ('"john@corp.example via DocuSign" <dse@docusign.net>', "Shows a different address", "warn"),
    ('"service@paypal.com via Billing" <x@evil.example>', "Shows a different address", "danger"),
])
def test_senders_when_the_sender_check_passed(sender, title, level):
    assert levels(f"Authentication-Results: mx.a; dmarc=pass\nFrom: {sender}\nSubject: hi\n\ntext".encode())[title] == level


def test_via_is_only_trusted_after_a_passed_sender_check():
    assert levels(b'From: "john@company.example via Staff list" <staff@lists.example.org>\nSubject: hi\n\ntext')["Shows a different address"] == "danger"


@pytest.mark.parametrize("shown", ["https://www.paypal.com", "Log in at www.paypal.com", "www.paypal.com\u200b", "www.pay\u200bpal.com now"])
def test_a_link_naming_another_site_is_reported(shown):
    html = f'<a href="http://evil-site.top/x">{shown}</a>'.replace("\u200b", "&#8203;")
    title = "Link hides its real address"
    assert levels(mail(html))[title] == "warn"  # alone, this could be a newsletter's click counter
    assert levels(mail(html, headers="Authentication-Results: mx.a; dmarc=fail\n"))[title] == "danger"
    assert levels(mail(html).replace(b"a@b.example", b"PayPal <a@b.example>"))[title] == "danger"


@pytest.mark.parametrize("link", [
    '<a href="https://www.microsoft.com/x">outlook.com</a>', '<a href="https://track.example/x">Read README.md</a>',
    '<a href="https://track.example/x">Write to help@paypal.com</a>', '<a href="https://www.paypal.com/x">paypal.com</a>',
])
def test_ordinary_links_are_not_reported(link):
    assert "Link hides its real address" not in levels(mail(link))


def test_newsletter_with_click_tracking_is_not_flagged(client):
    r = scan(client, mail(f'<p>{NOTE}</p><a href="https://click.mailchimp.com/x">github.com/foo/bar</a>'))
    assert not r["flagged"] and r["findings"][0]["level"] == "warn"


def test_broken_link_does_not_break_the_check(client):
    r = scan(client, mail('<a href="http://[evil/x">https://www.paypal.com</a>'))
    assert "Link hides its real address" in {f["title"] for f in r["findings"]}


def test_scans_go_into_a_private_copy_of_the_demo_database(tmp_path, monkeypatch):
    demo = tmp_path / "phishguard.db"
    monkeypatch.setattr(config, "DEMO_DB", demo)
    monkeypatch.setattr(config, "DB_PATH", demo)
    monkeypatch.setattr(config, "COPY_DEMO", True)
    db.init_db()
    before = demo.read_bytes()
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "local.db")
    for _ in range(2):  # the second start keeps what the first one stored
        db.init_db()
        with db.get_conn() as conn:
            conn.execute("INSERT INTO feedback(ts, note) VALUES ('now', 'x')")
    with db.get_conn() as conn:
        assert conn.execute("SELECT count(*) FROM feedback").fetchone()[0] == 2
    assert demo.read_bytes() == before


INNER = (f"From: PayPal <s@paypa1.com>\nSubject: y\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary=y\n\n--y\nContent-Type: text/html\n\n"
         f"<p>{URGENT}</p><a href='{FAKE_LINK}'>open</a><input type=password>\n--y\nContent-Type: application/pdf\n"
         "Content-Disposition: attachment; filename=\"invoice.pdf.exe\"\n\nx\n--y--\n")


def test_a_forwarded_email_is_checked_too(client):
    forwarded = scan(client, mixed("mixed", "Content-Type: text/plain\n\nplease see attached", f"Content-Type: message/rfc822\n\n{INNER}"))
    for r in (forwarded, scan(client, mail(INNER, "message/rfc822"))):
        found = {f["title"]: f["level"] for f in r["findings"]}
        assert r["risk"] >= 0.9 and found["Attachment can run a program"] == found["Asks for a password inside the email"] == "danger"
    assert forwarded["p_text"] > 0.9  # its words are judged, although the outer email is harmless
    assert scan(client, f"Content-Type: message/rfc822\n\n{INNER}".encode())["from_address"] == "s@paypa1.com"
    padded = scan(client, mail(f"From: c@d.example\nSubject: fw\nContent-Type: text/plain\n\n{URGENT}{NOTE}", "message/rfc822"))
    assert padded["flagged"]  # too short to count as a loose part, but it is a whole message


@pytest.mark.parametrize("extra", ["text/plain", 'text/plain; name="notes.txt"', "text/html"])
@pytest.mark.parametrize("first", [True, False])
def test_a_harmless_extra_part_cannot_hide_a_phishing_part(client, extra, first):
    parts = [f"Content-Type: text/html\n\n<p>{URGENT}</p>", f"Content-Type: {extra}\n\n{NOTE * 4}"]
    assert scan(client, mixed("mixed", *(parts if first else parts[::-1])))["p_text"] > 0.9


@pytest.mark.parametrize("footer", [
    "CAUTION: This email originated from outside of the organization. Do not click links or open attachments unless you recognize the sender.",
    "Virus-free. www.avast.com", "Sent from my iPhone",
    "This email and any attachments are confidential and intended solely for the use of the individual to whom they are addressed.",
])
def test_an_ordinary_footer_does_not_flag_an_email(client, footer):
    assert not scan(client, mixed("mixed", f"Content-Type: text/plain\n\n{NOTE * 2}", f"Content-Type: text/plain\n\n{footer}"))["flagged"]


@pytest.mark.parametrize("body", [  # the reader sees everything except PAD
    "<span><div style='display:none'></span>PAD</div><p>SEE</p>", "<div><table style='display:none'><tr><td></div>PAD</td></tr></table><p>SEE</p></div>",
    "<p><font style='display:none'></p>PAD</font>SEE", "<div hidden/>PAD</div>SEE",
    *(f"<div style='{s}'>PAD</div><p>SEE</p>" for s in (
        "font:0/0 a", "color:#fff", "color:white;background:#fefefe", "color:rgba(0,0,0,0)", "color:transparent", "position:absolute;left:-9999px",
        "text-indent:-9999px", "display:n\\6fne", "font-size:1px", "opacity:0.01", "transform:scale(0)", "height:0;overflow:hidden",
        "clip-path:inset(100%)", "position:absolute;clip:rect(0,0,0,0)", "font-size:0;font-size:nonsense", "color:#fff;color:nonsense")),
    "<div style='background:#000'><span style='color:#000'>PAD</span></div>SEE", "<font color=white>PAD</font>SEE", "<iframe>PAD</iframe>SEE",
])
def test_ways_of_hiding_text(client, body):
    r = read_email_file(mail(body.replace("PAD", NOTE * 4).replace("SEE", URGENT)))
    assert r["text"].strip() == URGENT.strip() and "Contains hidden text" in {f["title"] for f in r["findings"]}
    assert scan(client, mail(body.replace("PAD", NOTE * 4).replace("SEE", URGENT)))["p_text"] > 0.9


@pytest.mark.parametrize("body", [
    "<svg><title/><p>SEE</p>", "<svg><style/><p>SEE</p>", "<title/>x</title>SEE", "<div style='background:#036;color:#fff'>SEE</div>",
    "<table bgcolor='#003366'><tr><td><font color='#ffffff'>SEE</font></td></tr></table>", "<div style='background:url(x.png);color:#fff'>SEE</div>",
    "<div style='font:14px/20px Arial'>SEE</div>", "<div style='font:400 1em/0 Arial'>SEE</div>", "<div style='margin:0;left:0;overflow:hidden;height:auto'>SEE</div>",
])
def test_text_that_is_shown_stays_in(body):
    assert read_email_file(mail(body.replace("SEE", URGENT)))["text"].strip() == URGENT.strip()


@pytest.mark.parametrize("sender", ["=?utf-8?q?service=40paypal=2Ecom_=E9?= <x@evil.com>", "=?utf-8?q?service=40paypal=2Ecom?= \u00e9 <x@evil.com>",
                                    "=?nonsense?b?c2VydmljZUBwYXlwYWwuY29t?= <x@evil.com>"])
def test_a_broken_character_does_not_hide_an_address_in_the_name(sender):
    for raw in (f"From: {sender}\nSubject: hi\n\ntext".encode("latin-1"), f"From: {sender}\nSubject: hi\n\ntext".encode()):
        assert levels(raw)["Shows a different address"] == "danger"


@pytest.mark.parametrize("address", ['"x("@evil.com', "x(@evil.com", '"x@evil.com'])
def test_a_bracket_in_the_senders_address_cannot_hide_a_failed_check(address):
    header = f"mx.google.com; spf=pass (google.com: domain of {address} designates 1.2.3.4) smtp.mailfrom=x@evil.com; dmarc=fail (p=NONE) header.from=paypal.com"
    assert levels(f"Authentication-Results: {header}\nFrom: a@b.example\n\ntext".encode())["Sender check failed"] == "danger"


def test_a_second_warning_makes_a_misleading_link_dangerous():
    link, title = '<a href="http://evil-site.top/x">https://www.paypal.com</a>', "Link hides its real address"
    assert levels(mail(link, headers="Reply-To: x@evil.com\n"))[title] == "danger"
    assert levels(mail(f"<div hidden>{NOTE * 4}</div>{link}"))[title] == "danger"
    # Normal for a newsletter whose sender is confirmed.
    assert levels(mail(link, headers="Reply-To: x@evil.com\nAuthentication-Results: mx.a; dmarc=pass\n"))[title] == "warn"


@pytest.mark.parametrize("sender", ["Marie <marie@outlook.fr>", "Ann <ann@google.co.uk>", "Google <no-reply@google.com.pk>"])
def test_real_country_addresses_are_not_unusual(sender):
    assert "Sender details agree" in levels(f"From: {sender}\nSubject: hi\n\ntext".encode())


@pytest.mark.parametrize("raw", [
    b"From: " + b"a," * 100_000 + b" <a@b.example>\n\nx", b"From: " + b"a@b.c <" * 50_000 + b"\n\nx", b"From: " + b"a@" * 100_000 + b"\n\nx",
    b"From: " + b"a" * 1_000_000 + b"\n\nx", b"From: a@b.example\nSubject: " + b"=?utf-8?q?a?= " * 50_000 + b"\n\nx",
    mail("<div>" * 200_000), mail("<b>" * 600 + "</i>" * 200_000), mail("<a href=http://x.top>" + "a." * 500_000),
], ids=["commas", "brackets", "ats", "long name", "encoded", "deep", "closers", "dots"])
def test_oversized_input_is_read_quickly(raw):
    start = time.perf_counter()
    read_email_file(raw)
    assert time.perf_counter() - start < 5


def test_input_that_cannot_be_read_is_refused(client):
    for raw in (b"From: a@b.example\nContent-Type: text/html; " + b"a=b; " * 50_000 + b"\n\nx", b"From: a@b.example\n" + b"Content-Type: message/rfc822\n\n" * 3000 + b"x"):
        assert client.post("/api/lab/email-file", content=raw, headers=EML).status_code == 422


def test_links_after_the_tag_limit_are_still_checked(client):
    r = scan(client, mail("<b>" * 30_000 + f"<a href='{FAKE_LINK}'>open</a>"))
    assert r["risk"] >= 0.9 and "Unusually complicated email" in {f["title"] for f in r["findings"]}


def test_scans_from_an_earlier_version_are_moved_out_of_the_demo_file(client, tmp_path, monkeypatch):
    demo, local = tmp_path / "phishguard.db", tmp_path / "local.db"
    monkeypatch.setattr(config, "DEMO_DB", demo)
    monkeypatch.setattr(config, "COPY_DEMO", True)
    monkeypatch.setattr(config, "DB_PATH", demo)
    db.init_db()
    client.post("/api/score/url", json={"url": "http://my-private-link.example/"})
    monkeypatch.setattr(config, "DB_PATH", local)
    db.init_db()
    assert client.get("/api/events").json()["total"] == 1  # kept for the user
    on_disk = lambda: b"".join(p.read_bytes() for p in tmp_path.iterdir() if p.is_file() and p.name.startswith(("phishguard", "local")))
    assert b"my-private-link" not in demo.read_bytes() and b"my-private-link" in on_disk()
    assert client.post("/api/admin/purge", json={"scope": "all"}).status_code == 200
    assert b"my-private-link" not in on_disk()

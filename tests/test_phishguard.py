from pathlib import Path

import pytest
from fastapi.testclient import TestClient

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

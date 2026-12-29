"""Merge the raw URL downloads into data/modern_urls.csv.gz (url, label, date, source, site, split).

    python training/build_url_dataset.py <folder with the raw downloads>

Splits are by registered site, so no website is in two splits. "future" holds sites first seen on or after 2026-07-01.
Sources: JPCERT/CC phishurl-list, TweetFeed, OpenPhish (phishing); Hacker News, Common Crawl, Tranco (legitimate).
"""
import csv
import hashlib
import io
import re
import sys
import zipfile
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from service.ml.lookalike import is_free_hosting, split_host  # noqa: E402
from service.ml.url_features_v2 import canonical  # noqa: E402

CUTOFF = "2026-07-01"
MAX_PER_SITE = 5  # one phishing campaign can put thousands of links on one domain


def load(raw: Path) -> pd.DataFrame:
    rows = []
    for f in sorted((raw / "jpcert").glob("*.csv")):
        for r in csv.reader(f.open(encoding="utf-8", errors="replace")):
            if len(r) >= 2 and r[1].startswith("http"):
                rows.append((r[1], 1, r[0][:10].replace("/", "-"), "jpcert"))
    for r in csv.reader((raw / "tweet/year.csv").open(encoding="utf-8", errors="replace")):
        if len(r) >= 5 and "#phishing" in r[4].lower() and r[2] in ("url", "domain"):
            rows.append((r[3] if r[2] == "url" else f"http://{r[3]}/", 1, r[0][:10], "tweetfeed"))
    for u in (raw / "openphish/feed.txt").read_text().split():
        rows.append((u, 1, "2026-12-29", "openphish"))
    for d, u in csv.reader((raw / "hn/urls.csv").open(encoding="utf-8")):
        rows.append((u, 0, d, "hackernews"))
    for (u,) in csv.reader((raw / "cc/urls.csv").open(encoding="utf-8")):
        rows.append((u, 0, "", "commoncrawl"))
    with zipfile.ZipFile(raw / "tranco/t.zip") as z:
        ranks = [line.split(",")[1] for line in io.TextIOWrapper(z.open(z.namelist()[0])).read().split("\n") if "," in line]
    ranks = [r.strip() for r in ranks]
    rows += [(f"https://{d}/", 0, "", "tranco") for d in ranks[:4000] + ranks[4000:400000:25]]
    df = pd.DataFrame(rows, columns=["url", "label", "date", "source"])
    df.attrs["popular"] = set(ranks[:5000])
    return df


def main(raw: Path) -> None:
    df = load(raw)
    popular = df.attrs["popular"]
    print("raw rows", df.groupby(["source", "label"]).size().to_dict())
    df = df[df.url.str.match(r"(?i)https?://[^\s/]+")]
    df["key"] = df.url.map(canonical)
    parts = df.url.map(split_host)
    df["site"] = [f"{s}.{x}" if x else h for h, _, s, x in parts]
    hosting = pd.Series([is_free_hosting(x) for *_, x in parts], index=df.index)
    df = df[df.site.str.len() > 2]
    # A phishing report on a top-5000 site is abuse of a real service (or a mistake): the address cannot show that.
    df = df[~((df.label == 1) & df.site.isin(popular) & ~hosting)]
    bad = set(df[df.label == 1].site)
    df = df[~((df.label == 0) & df.site.isin(bad))]
    df = df.sample(frac=1, random_state=42).drop_duplicates("key")
    df = df[df.groupby("site").cumcount() < MAX_PER_SITE]

    first = df[df.date != ""].groupby("site").date.min()
    bucket = df.site.map(lambda s: int(hashlib.md5(s.encode()).hexdigest(), 16) % 100)
    df["split"] = "train"
    df.loc[bucket < 10, "split"] = "val"
    df.loc[(bucket >= 10) & (bucket < 25), "split"] = "test"
    df.loc[df.site.map(first).fillna("") >= CUTOFF, "split"] = "future"
    # Undated legitimate sources: move the same share to "future" so it is not Hacker News only.
    undated = df.source.isin(["commoncrawl", "tranco"]) & (bucket >= 85)
    df.loc[undated, "split"] = "future"
    df = df[["url", "label", "date", "source", "site", "split"]].sort_values(["split", "source", "url"])
    df.to_csv(ROOT / "data/modern_urls.csv.gz", index=False)
    print(df.groupby(["split", "label", "source"]).size().to_string())
    path = df.url.map(lambda u: "/" in canonical(u))
    for name, col in {"www": df.url.str.contains(r"://www\.", regex=True), "https": df.url.str.startswith("https"), "has path": path}.items():
        print(f"{name:9s} legit {col[df.label == 0].mean():.2f}  phishing {col[df.label == 1].mean():.2f}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))

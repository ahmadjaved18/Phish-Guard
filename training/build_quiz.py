"""Pick the links for the You vs the AI game and write data/quiz_links.json.

    python training/build_quiz.py

A random sample of the test split, so the current model never trained on any of these websites. Links are left out
only for being offensive, too long to read, or partly hidden by the source ("*"), never for how the model scores them.
"""
import json
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
PER_CLASS = 100
OFFENSIVE = re.compile(r"porn|sex|xxx|nude|adult|escort|fuck|shit|bitch|cunt|dick|cock|boob|hentai|erotic|milf|slut|rape|nazi|casino|\bbet|gambl|viagra|cialis|suicid|kill|murder|drug", re.I)

if __name__ == "__main__":
    df = pd.read_csv(ROOT / "data/modern_urls.csv.gz", keep_default_na=False)
    df = df[(df.split == "test") & df.url.str.isascii() & ~df.url.str.contains("*", regex=False) & (df.url.str.len() <= 90)]
    df = df[~df.url.str.contains(OFFENSIVE)].drop_duplicates("site")
    picks = pd.concat([df[df.label == y].sample(PER_CLASS, random_state=2026) for y in (0, 1)])
    rows = [{"url": u, "phishing": bool(y)} for u, y in zip(picks.url, picks.label)]
    (ROOT / "data/quiz_links.json").write_text(json.dumps(rows, indent=0) + "\n", encoding="utf-8")
    print(len(rows), "links")

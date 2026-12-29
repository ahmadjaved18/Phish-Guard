"""Build the cross-collection email dataset, a CSV with text, label, source and split.

    python training/build_email_dataset.py <raw folder> <output.csv.gz>

The raw folder holds zen/{CEAS_08,TREC_07,Nazario,Nigerian_Fraud}.csv and apache/*.mbox.

train/val/test  the original notebook split (same seed, same rows)
train/val       plus CEAS_08, which the first model had never seen
unseen          TREC_07 and Nazario: new to the first model and to the DistilBERT benchmark. The v2 text model trains on
                half of them, so its scores there are on the other half (split "unseen", column half = 0)
never           Nigerian_Fraud and Apache mailing lists from autumn 2026: not used to train or tune anything
Extra collections: "Phishing Email Curated Datasets", Zenodo record 8339691, CC BY 4.0.
Apache lists: public archives at lists.apache.org.
"""
import mailbox
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from service.ml.features import clean_text  # noqa: E402

SEED = 42


def original_split() -> pd.DataFrame:
    """Identical to cells 1.1-1.2 of notebooks/PhishGuard_Colab.ipynb."""
    em = pd.read_csv(ROOT / "data/Phishing_Email.csv", encoding="utf-8", encoding_errors="ignore")
    em = em.rename(columns={"Email Text": "text", "Email Type": "kind"}).dropna(subset=["text", "kind"])
    em["label"] = (em.kind.str.strip().str.lower() == "phishing email").astype(int)
    em["text"] = em.text.astype(str)
    em["clean"] = em.text.map(clean_text)
    em = em[em.clean.str.len() > 0].drop_duplicates("clean").reset_index(drop=True)
    n = int(em.label.sum())
    bal = pd.concat([em[em.label == 1], em[em.label == 0].sample(n=n, random_state=SEED)])
    bal = bal.sample(frac=1.0, random_state=SEED).reset_index(drop=True)
    train, rest = train_test_split(bal, test_size=0.30, stratify=bal.label, random_state=SEED)
    val, test = train_test_split(rest, test_size=0.50, stratify=rest.label, random_state=SEED)
    return pd.concat([d.assign(split=s, source="original") for s, d in (("train", train), ("val", val), ("test", test))])


def collection(path: Path) -> pd.DataFrame:
    d = pd.read_csv(path, encoding_errors="replace", engine="python", on_bad_lines="skip")
    d = d[d.label.astype(str).isin(["0", "1", "0.0", "1.0"])]
    text = d.subject.fillna("").astype(str).str.strip() + "\n" + d.body.fillna("").astype(str)
    return pd.DataFrame({"text": text.str[:20000], "label": d.label.astype(float).astype(int), "source": path.stem})


def apache(folder: Path) -> pd.DataFrame:
    rows = []
    for f in sorted(folder.glob("*-*.mbox")):
        for m in mailbox.mbox(f):
            part = next((p for p in m.walk() if p.get_content_type() == "text/plain"), None)
            body = (part.get_payload(decode=True) or b"").decode("utf-8", "replace") if part else ""
            rows.append(f"{m.get('subject', '')}\n{body}"[:20000])
    return pd.DataFrame({"text": rows, "label": 0, "source": "Apache_2026"})


def fingerprint(text: str) -> str:
    return re.sub(r"[^a-z]", "", text.lower())[:120]


def main(raw: Path, out: Path) -> None:
    orig = original_split()
    ceas, trec, naz = (collection(raw / f"zen/{n}.csv") for n in ("CEAS_08", "TREC_07", "Nazario"))
    ceas = pd.concat([ceas[ceas.label == v].sample(6000, random_state=SEED) for v in (0, 1)])
    trec = pd.concat([trec[trec.label == v].sample(3000, random_state=SEED) for v in (0, 1)])
    ceas["split"] = ["val" if i % 8 == 0 else "train" for i in range(len(ceas))]
    trec["split"] = naz["split"] = "unseen"
    never = pd.concat([collection(raw / "zen/Nigerian_Fraud.csv").sample(1500, random_state=SEED), apache(raw / "apache")])
    df = pd.concat([orig[["text", "label", "source", "split"]], ceas, trec, naz, never.assign(split="never")], ignore_index=True)
    df["fp"] = df.text.map(fingerprint)
    df = df[df.fp.str.len() >= 20]
    # Same message in two places: keep the original split's copy, then the unseen test copy, never both.
    order = {"test": 0, "never": 1, "unseen": 2, "val": 3, "train": 4}
    df = df.sort_values("split", key=lambda s: s.map(order), kind="stable").drop_duplicates("fp").drop(columns="fp")
    df["half"] = np.where(df.split == "unseen", np.random.default_rng(SEED).integers(0, 2, len(df)), 0)
    df.to_csv(out, index=False)
    print(df.groupby(["split", "source", "label"]).size().to_string())


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))

"""Train the v2 email text model on several collections and measure both models on each.

    python training/train_text_v2.py <emails.csv.gz>

Settings are chosen on validation rows only. Writes email_text_v2.joblib (vectorizer + model) to outputs/models/ and
the comparison to outputs/email_generalisation.json, keeping any "distilbert" section already there.
"""
import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from service.ml.artifacts import get_artifacts  # noqa: E402
from service.ml.features import clean_text, extract_urls, feature_vector  # noqa: E402

OUT = ROOT / "outputs"


def score(y, p):
    r = {"n": int(len(y))}
    if (y == 1).any():
        r["caught"] = float((p[y == 1] >= 0.5).mean())
    if (y == 0).any():
        r["false_alarms"] = float((p[y == 0] >= 0.5).mean())
    if len(set(y)) == 2:
        r["roc_auc"] = float(roc_auc_score(y, p))
    return r


def main(data: str) -> None:
    d = pd.read_csv(data, keep_default_na=False)
    d["clean"] = d.text.map(clean_text)
    extra = (d.split == "unseen") & (d.half == 1)
    val_extra = extra & (np.random.default_rng(7).random(len(d)) < 0.15)
    train, val = d[(d.split == "train") | (extra & ~val_extra)], d[(d.split == "val") | val_extra]

    best = None
    for features in (50_000, 100_000):
        vec = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=features, sublinear_tf=True, min_df=2)
        X, Xv = vec.fit_transform(train.clean), vec.transform(val.clean)
        for alpha in (1.0, 0.2):  # alpha = 1 / C
            m = LogisticRegression(alpha=alpha, max_iter=1000, class_weight="balanced").fit(X, train.label)
            p = m.predict_proba(Xv)[:, 1] >= 0.5
            # every collection's missed phishing and false alarms count the same, whatever its size
            errors = [(p[(val.source == s) & (val.label == v)] != v).mean() for s in val.source.unique() for v in (0, 1)
                      if ((val.source == s) & (val.label == v)).any()]
            print(f"features {features} alpha {alpha}: mean validation error {np.mean(errors):.4f}", flush=True)
            if best is None or np.mean(errors) < best[0]:
                best = (float(np.mean(errors)), vec, m, {"max_features": features, "alpha": alpha})
    _, vec, model, setup = best
    joblib.dump({"vectorizer": vec, "model": model}, OUT / "models/email_text_v2.joblib", compress=3)

    art = get_artifacts()
    held = d[(d.split.isin(["test", "never"])) | ((d.split == "unseen") & (d.half == 0)) | ((d.split == "val") & (d.source == "CEAS_08"))]
    p1 = art.text_model.predict_proba(art.vectorizer.transform(held.clean))[:, 1]
    p2 = model.predict_proba(vec.transform(held.clean))[:, 1]
    path = OUT / "email_generalisation.json"
    res = json.loads(path.read_text()) if path.exists() else {}
    res |= {"setup": setup, "train_emails": int(len(train)), "validation_error": best[0], "collections": {}}
    for s in ("original", "CEAS_08", "TREC_07", "Nazario", "Nigerian_Fraud", "Apache_2026"):
        k = (held.source == s).to_numpy()
        y = held.label.to_numpy()[k]
        res["collections"][s] = {"v1": score(y, p1[k]), "v2": score(y, p2[k])}

    # Fused score (0.8 text + 0.2 worst link) on the original test split, like the report's headline number.
    t = held[held.split == "test"]
    at = (held.split == "test").to_numpy()
    links = t.text.map(extract_urls)
    pl = np.array([max(art.link_model.predict_proba(np.array([feature_vector(u, art.feature_order) for u in us]))[:, 1]) if us else np.nan
                   for us in links])
    for name, p in (("v1", p1[at]), ("v2", p2[at])):
        res.setdefault("fused_original_test", {})[name] = score(t.label.to_numpy(), np.where(np.isnan(pl), p, 0.8 * p + 0.2 * np.nan_to_num(pl)))
    path.write_text(json.dumps(res, indent=2))
    print(json.dumps({k: res[k] for k in ("setup", "train_emails", "collections", "fused_original_test")}, indent=1))


if __name__ == "__main__":
    main(sys.argv[1])

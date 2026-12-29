"""Train the v2 URL model on data/modern_urls.csv.gz and compare it with the first model.

    python training/train_url_v2.py        (about a minute on a laptop)

Writes url_model_v2.joblib, url_model_v2.json and url_name_model.npz to outputs/models/, and
outputs/url_v2_metrics.json. The first model's files are only read.
"""
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import SGDClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
from xgboost import XGBClassifier

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from service.ml.features import feature_vector  # noqa: E402
from service.ml.lookalike import split_host  # noqa: E402
from service.ml.url_features_v2 import FEATURES, canonical, name_text, name_vectorizer, url_features  # noqa: E402

MODELS = ROOT / "outputs/models"
V1_ORDER = json.loads((MODELS / "url_features.json").read_text())
SEED = 42


def base_features(url):
    return url_features(url, {})


def v1_features(url):
    return feature_vector(url, V1_ORDER)


def host(url):
    return canonical(url).split("/")[0]


def path(url):
    return canonical(url)[len(host(url)):]


def with_www(url):
    return re.sub(r"(?i)^(https?://)(www\.)?", r"\1www.", url)


def with_https(url):
    return re.sub(r"(?i)^http://", "https://", url)


def suffix_table(train):
    """Log-odds of phishing per domain ending, smoothed; rare endings are left out (0)."""
    s, y = train.site.map(lambda x: split_host("http://" + x)[3]), train.label
    a, b = s[y == 1].value_counts(), s[y == 0].value_counts()
    na, nb = (y == 1).sum(), (y == 0).sum()
    return {k: round(float(np.log((a.get(k, 0) / na * 1e4 + 2) / (b.get(k, 0) / nb * 1e4 + 2))), 4)
            for k in sorted(set(a.index) | set(b.index)) if a.get(k, 0) + b.get(k, 0) >= 20}


def disguised(train, rng):
    """Same sites, different paths: teaches the model that a harmless-looking path proves nothing."""
    legit, phish = train[train.label == 0], train[train.label == 1]
    lp, pp = ([p for p in d.url.map(path) if len(p) > 1] for d in (legit, phish))
    out = []
    for d, frac, paths in ((phish, 0.25, lp), (legit, 0.10, pp), (legit, 0.15, ["/"])):
        s = d.sample(frac=frac, random_state=SEED).copy()
        s["url"] = ["https://" + host(u) + paths[rng.integers(len(paths))] for u in s.url]
        out.append(s)
    return pd.concat(out)


def measure(y, p):
    q = p >= 0.5
    return {"n": int(len(y)), "caught": float(q[y == 1].mean()), "false_alarms": float(q[y == 0].mean()),
            "accuracy": float((q == y).mean()), "roc_auc": float(roc_auc_score(y, p))}


def main():
    rng = np.random.default_rng(SEED)
    df = pd.read_csv(ROOT / "data/modern_urls.csv.gz", keep_default_na=False)
    train = df[df.split == "train"]
    risk = suffix_table(train)
    lp = [p for p in df[(df.split == "val") & (df.label == 0)].url.map(path) if len(p) > 1]  # unseen by training
    held = df[(df.label == 1) & df.split.isin(["test", "future"])]
    article = lambda u: "https://www." + host(u) + lp[rng.integers(len(lp))]  # noqa: E731
    attacks = {"add_www": with_www, "use_https": with_https, "article_path": article}
    frames = [df.assign(set=df.split), disguised(train, rng).assign(set="extra")]
    frames += [held.assign(url=held.url.map(fn), set=held.split + ":" + name) for name, fn in attacks.items()]
    D = pd.concat(frames, ignore_index=True)

    evaluated = ~D.set.isin(["train", "extra", "val"])
    with ProcessPoolExecutor() as ex:
        X = pd.DataFrame(list(ex.map(base_features, D.url, chunksize=2000)))[FEATURES]
        names = list(ex.map(name_text, D.url, chunksize=2000))
        X1 = np.array(list(ex.map(v1_features, D.url[evaluated], chunksize=2000)))
    X["suffix_risk"] = D.site.map(lambda s: risk.get(split_host("http://" + s)[3], 0.0)).to_numpy()

    # Character model on site names. For training rows the score comes from folds that never saw that site.
    H, y = name_vectorizer().transform(names), D.label.to_numpy()
    fit_on = D.set.isin(["train", "extra"]).to_numpy()
    idx = np.where(fit_on)[0]

    def name_model(rows):
        return SGDClassifier(loss="log_loss", alpha=3e-6, max_iter=12, tol=None, class_weight="balanced", random_state=SEED).fit(H[rows], y[rows])

    s = np.zeros(len(D))
    for a, b in GroupKFold(4).split(idx, groups=D.site.to_numpy()[idx]):
        s[idx[b]] = name_model(idx[a]).decision_function(H[idx[b]])
    full = name_model(idx)
    s[~fit_on] = full.decision_function(H[~fit_on])
    X["name_score"] = s

    # Each source counts by the square root of its size, and both classes count the same.
    w = 1 / np.sqrt(D.source[fit_on].map(D.source[fit_on].value_counts()).to_numpy(float))
    for v in (0, 1):
        w[y[fit_on] == v] *= len(w) / 2 / w[y[fit_on] == v].sum()
    val = (D.set == "val").to_numpy()
    model = XGBClassifier(n_estimators=400, max_depth=7, learning_rate=0.09, subsample=0.8, colsample_bytree=0.7, min_child_weight=5,
                          tree_method="hist", eval_metric="logloss", early_stopping_rounds=25, random_state=SEED)
    model.fit(X[fit_on].to_numpy(), y[fit_on], sample_weight=w, eval_set=[(X[val].to_numpy(), y[val])], verbose=False)

    p2, p1 = np.zeros(len(D)), np.full(len(D), np.nan)
    p2[:] = model.predict_proba(X.to_numpy())[:, 1]
    p1[evaluated] = joblib.load(MODELS / "url_model.joblib").predict_proba(X1)[:, 1]
    res = {"rows": {f"{a}/{'phishing' if b else 'legitimate'}": int(n) for (a, b), n in df.groupby(["split", "label"]).size().items()},
           "validation": {"v2": measure(y[val], p2[val])}, "attacks": {}, "features": len(FEATURES)}
    for part in ("test", "future"):
        m = (D.set == part).to_numpy()
        res[part] = {"v1": measure(y[m], p1[m]), "v2": measure(y[m], p2[m])}
        res["attacks"][part] = {"none": {k: res[part][k]["caught"] for k in ("v1", "v2")}}
        for name in attacks:
            m = (D.set == f"{part}:{name}").to_numpy()
            res["attacks"][part][name] = {"v1": float((p1[m] >= 0.5).mean()), "v2": float((p2[m] >= 0.5).mean())}
    res["importance"] = sorted(({"feature": f, "importance": round(float(v), 4)} for f, v in zip(FEATURES, model.feature_importances_)),
                               key=lambda r: -r["importance"])
    joblib.dump(model, MODELS / "url_model_v2.joblib", compress=3)
    np.savez_compressed(MODELS / "url_name_model.npz", coef=full.coef_[0].astype(np.float32), intercept=np.float32(full.intercept_[0]))
    (MODELS / "url_model_v2.json").write_text(json.dumps({"features": FEATURES, "suffix_risk": risk}, indent=1))
    (ROOT / "outputs/url_v2_metrics.json").write_text(json.dumps(res, indent=2))
    print(json.dumps({k: res[k] for k in ("validation", "test", "future", "attacks")}, indent=1))
    print(res["importance"][:8])


if __name__ == "__main__":
    main()

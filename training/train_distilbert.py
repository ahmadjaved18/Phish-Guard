"""Benchmark: DistilBERT against TF-IDF, trained on the same emails and tested on collections neither has seen.

    python training/train_distilbert.py <emails.csv.gz> <distilbert-base-uncased folder> <output folder>

Sized for a laptop CPU: 4,000 training emails, first 128 tokens, lower four layers frozen. Their output is computed
once and cached, then only the top two layers and the classifier are trained. Needs torch + transformers, which are not
in requirements.txt because the app does not use this model.
"""
import copy
import json
import re
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from service.ml.features import clean_text  # noqa: E402

N_TRAIN, N_TEST, EPOCHS, BATCH, MAX_LEN, LR, FROZEN = 4000, 500, 2, 16, 128, 5e-5, 4


class PassThrough(torch.nn.Module):
    """Stands in for the embedding layer when the input is already a cached hidden state."""

    def forward(self, input_ids=None, inputs_embeds=None, *args, **kwargs):
        return inputs_embeds


def tidy(t: str) -> str:
    t = re.sub(r"<[^>]+>", " ", str(t)[:20000])
    t = re.sub(r"https?://\S+", " link ", t)
    return re.sub(r"\s+", " ", t).strip()[:3000]


def score(y, p) -> dict:
    r = {"n": int(len(y)), "recall": float((p[y == 1] >= 0.5).mean())}
    if (y == 0).any():
        r |= {"fpr": float((p[y == 0] >= 0.5).mean()), "auc": float(roc_auc_score(y, p))}
    return r


def main(data: str, base: str, out: Path) -> None:
    torch.manual_seed(42)
    torch.set_num_threads(5)
    rng = np.random.default_rng(42)
    df = pd.read_csv(data, keep_default_na=False)
    train = df[(df.split == "train") & (df.source == "original")].sample(N_TRAIN, random_state=42)
    tests = {"original": df[df.split == "test"].sample(N_TEST, random_state=1)}
    for src in ("CEAS_08", "TREC_07", "Nazario"):  # none of these is in `train`
        tests[src] = df[df.source == src].sample(N_TEST, random_state=1)
    results = {"tfidf": {}, "distilbert": {}}

    vec = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=50000, sublinear_tf=True)
    lr = LogisticRegression(max_iter=1000).fit(vec.fit_transform(train.text.map(clean_text)), train.label)
    for name, g in tests.items():
        results["tfidf"][name] = score(g.label.to_numpy(), lr.predict_proba(vec.transform(g.text.map(clean_text)))[:, 1])
    print("tfidf", results["tfidf"], flush=True)

    tok = AutoTokenizer.from_pretrained(base)
    top = AutoModelForSequenceClassification.from_pretrained(base, num_labels=2)
    bottom = copy.deepcopy(top.distilbert)
    bottom.transformer.layer = bottom.transformer.layer[:FROZEN]
    top.distilbert.transformer.layer = top.distilbert.transformer.layer[FROZEN:]
    top.distilbert.embeddings = PassThrough()
    bottom.eval()
    t0 = time.time()

    def cache(texts):
        """Per email: float16 hidden states after the frozen layers."""
        ids = tok([tidy(t) for t in texts], truncation=True, max_length=MAX_LEN)["input_ids"]
        order, store = np.argsort([len(i) for i in ids]), [None] * len(ids)
        with torch.inference_mode():
            for k in range(0, len(ids), 32):
                j = order[k:k + 32]
                enc = tok.pad({"input_ids": [ids[i] for i in j]}, return_tensors="pt")["input_ids"]
                h = bottom(input_ids=enc, attention_mask=(enc != tok.pad_token_id).long()).last_hidden_state.half()
                for row, i in enumerate(j):
                    store[i] = h[row, :len(ids[i])].clone()
        return store

    def batch(states):
        n = max(len(s) for s in states)
        x, mask = torch.zeros(len(states), n, states[0].shape[1]), torch.zeros(len(states), n, dtype=torch.long)
        for i, s in enumerate(states):
            x[i, :len(s)], mask[i, :len(s)] = s.float(), 1
        return {"inputs_embeds": x, "attention_mask": mask}

    def predict(states):
        top.eval()
        with torch.inference_mode():
            return np.concatenate([top(**batch(states[k:k + 32])).logits.softmax(-1)[:, 1].numpy() for k in range(0, len(states), 32)])

    held = {k: cache(v.text) for k, v in tests.items()}
    print(f"tests cached {time.time() - t0:.0f}s", flush=True)
    X, y = cache(train.text), train.label.to_numpy()
    print(f"train cached {time.time() - t0:.0f}s", flush=True)
    steps = EPOCHS * (len(X) // BATCH)
    opt = torch.optim.AdamW(top.parameters(), lr=LR, weight_decay=0.01)
    sched = get_linear_schedule_with_warmup(opt, steps // 10, steps)
    for epoch in range(EPOCHS):
        top.train()
        perm = rng.permutation(len(X))
        for n, k in enumerate(range(0, len(perm), BATCH)):
            b = perm[k:k + BATCH]
            loss = top(**batch([X[i] for i in b]), labels=torch.tensor(y[b])).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(top.parameters(), 1.0)
            opt.step(), sched.step(), opt.zero_grad()
            if n % 50 == 0:
                print(f"epoch {epoch} step {n} loss {loss.item():.3f} {time.time() - t0:.0f}s", flush=True)
        for name, g in tests.items():
            results["distilbert"][name] = score(g.label.to_numpy(), predict(held[name]))
        print("epoch", epoch, results["distilbert"], flush=True)
    out.mkdir(parents=True, exist_ok=True)
    results["setup"] = {"train_emails": N_TRAIN, "epochs": EPOCHS, "max_tokens": MAX_LEN, "frozen_layers": FROZEN}
    (out / "distilbert_vs_tfidf.json").write_text(json.dumps(results, indent=2))
    print("DONE", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], Path(sys.argv[3]))

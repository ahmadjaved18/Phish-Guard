# Training

The trained models are in `outputs/models/`, so none of this is needed to run PhishGuard. Run the commands from the project folder with its virtual environment active.

> The datasets contain real phishing addresses. Never open them.

## Current link model

```bash
python training/train_url_v2.py
```

This takes about a minute on a laptop. It reads `data/modern_urls.csv.gz` and writes `url_model_v2.joblib`, `url_model_v2.json` and `url_name_model.npz` to `outputs/models/`, and the results to `outputs/url_v2_metrics.json`.

The splits are by website, so no website appears in two of them. The `future` split holds websites first seen from July 2026 onward.

The reported results also used 262 OpenPhish links that are not in the repository, because OpenPhish does not allow its feed to be redistributed. Retraining from the repository will therefore give slightly different numbers.

To rebuild the dataset from its sources, follow [training/collect/README.md](../training/collect/README.md), then run:

```bash
python training/build_url_dataset.py <folder with the downloads>
```

## Current email text model

```bash
python training/build_email_dataset.py <folder with the downloads> data/emails_v2.csv.gz
python training/train_text_v2.py data/emails_v2.csv.gz
```

The merged email dataset is not in the repository because it contains private people's messages from public archives. The top of `build_email_dataset.py` lists the files it expects. The second command writes `outputs/models/email_text_v2.joblib` and `outputs/email_generalisation.json`.

## DistilBERT benchmark

```bash
pip install torch transformers
python training/train_distilbert.py data/emails_v2.csv.gz <distilbert-base-uncased folder> <output folder>
```

This is only a comparison. PhishGuard does not use DistilBERT.

## First version

`notebooks/PhishGuard_Colab.ipynb` downloads its own datasets and reproduces the first version's models, metrics and figures. Upload it to [Google Colab](https://colab.research.google.com) and choose **Runtime → Run all**.

## Links for the You vs the AI game

```bash
python training/build_quiz.py
```

This writes `data/quiz_links.json`: 100 phishing and 100 legitimate links chosen at random from the test split, one per website. Links that are offensive, longer than 90 characters, not plain ASCII or partly hidden by the source are left out. On these 200 links the current model is right 188 times (94%).

## Datasets

| Dataset | Used for | Source |
|---|---|---|
| `Phishing_Email.csv` | Both email text models, email link model | [zefang-liu/phishing-email-dataset](https://huggingface.co/datasets/zefang-liu/phishing-email-dataset) (LGPL-3.0) |
| `raw_data.csv`, `url_feature_extraction.py` | First link model | [dattatejaofficial/url-phishing-detection](https://github.com/dattatejaofficial/url-phishing-detection) |
| `uci_phishing.csv` | Benchmark | [zhang-systems/phishing-detection](https://github.com/zhang-systems/phishing-detection) |
| `modern_urls.csv.gz`, phishing | Current link model | [JPCERT/CC phishurl-list](https://github.com/JPCERTCC/phishurl-list), [TweetFeed](https://github.com/0xDanielLopez/TweetFeed) (CC0) |
| `modern_urls.csv.gz`, legitimate | Current link model | [Hacker News](https://hn.algolia.com/api), [Common Crawl](https://commoncrawl.org), [Tranco](https://tranco-list.eu) |
| CEAS 2008, TREC 2007, Nazario, Nigerian Fraud (not included) | Current email text model and its tests | [Phishing Email Curated Datasets](https://zenodo.org/records/8339691) (CC BY 4.0) |
| Apache mailing lists (not included) | Email false-alarm test | [lists.apache.org](https://lists.apache.org) |

QR codes are read with [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (Apache-2.0), included in `dashboard/js/vendor/`.

Each dataset remains under its owner's terms.

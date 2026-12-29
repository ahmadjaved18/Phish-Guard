# Raw URL downloads

`build_url_dataset.py` expects this layout in its raw folder:

| Path | Source |
|---|---|
| `jpcert/YYYYMM.csv` | `https://github.com/JPCERTCC/phishurl-list`, one file per month |
| `tweet/year.csv` | `https://github.com/0xDanielLopez/TweetFeed` |
| `openphish/feed.txt` | `https://openphish.com/feed.txt` |
| `tranco/t.zip` | `https://tranco-list.eu/top-1m.csv.zip` |
| `hn/urls.csv` | `python hacker_news.py hn/urls.csv` |
| `cc/urls.csv` | `python common_crawl.py cc/urls.csv` |

`outputs/models/popular_sites.txt` is the first 5,000 names of the Tranco file, sorted.

These are live lists, so a new download gives slightly different data. The dataset behind the reported results is
`data/modern_urls.csv.gz` plus 262 OpenPhish links, left out of the repository because OpenPhish does not allow its feed
to be redistributed. Never open the phishing links in these files.

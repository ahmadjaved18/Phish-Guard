| model | n | threshold | accuracy | precision | recall | f1 | roc_auc | fpr |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Keyword rule baseline (all test emails) | 1943 | 0.5 | 0.5939 | 0.6757 | 0.3605 | 0.4701 | 0.5938 | 0.1728 |
| Text model only (all test emails) | 1943 | 0.5 | 0.9727 | 0.9742 | 0.9712 | 0.9727 | 0.9966 | 0.0257 |
| URL link model only (420 test emails with links) | 420 | 0.5 | 0.8881 | 0.7857 | 0.7476 | 0.7662 | 0.8936 | 0.0662 |
| Fused model (all test emails) | 1943 | 0.5 | 0.9753 | 0.9772 | 0.9732 | 0.9752 | 0.9967 | 0.0226 |

# Frozen log · 4,199 records · 3 timed pairs and 1 counted pair per row

| Tip | Command | Before (s) | After (s) | Speedup | Git before | Git after | Exit both | Stdout identical |
|---|---|---:|---:|---:|---:|---:|---:|---|
| 2225579c | --summary | 41.471 | 2.232 | 18.58× | 3076 | 108 | 1 | yes |
| 2225579c | --tier-json | 38.639 | 2.134 | 18.11× | 3075 | 107 | 3 | yes |
| 87585dac | --summary | 24.711 | 0.529 | 46.75× | 1895 | 25 | 0 | yes |
| 87585dac | --tier-json | 24.037 | 0.658 | 36.51× | 1895 | 25 | 0 | yes |
| adf9935e | --summary | 43.410 | 2.956 | 14.68× | 3243 | 105 | 1 | yes |
| adf9935e | --tier-json | 41.527 | 2.097 | 19.80× | 3242 | 104 | 3 | yes |
| f55528c8 | --summary | 70.828 | 3.954 | 17.91× | 5318 | 198 | 0 | yes |
| f55528c8 | --tier-json | 67.079 | 3.916 | 17.13× | 5318 | 198 | 0 | yes |
| adf9935e + 1 override | --summary | 44.746 | 1.958 | 22.85× | 3243 | 105 | 0 | yes |

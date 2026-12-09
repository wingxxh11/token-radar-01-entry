# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wingxxh11/token-radar-01-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wingxxh11/token-radar-01-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the [make.fun](https://make.fun/bounty/token-radar-01) bounty **token-radar-01**: a Node 22 program (`main.ts`, standard library only) that reads the sealed DefiLlama snapshot at `/input/snapshot.json`, ranks tokenless protocols by implied launch value from a Huber-robust power law with Mondrian conformal bands per TVL quartile, and writes the board, dashboard, screenshots, and dossier to `/output`. Each protocol's detail view shows its value waterfall, uncertainty band, and a farm plan with tier EVs and break-even allocations.

Run: `MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts --input <snapshot.json>`

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qiwzpro/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qiwzpro/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar — pre-token protocols ranked by implied value

A working [token-radar-01](https://make.fun/bounty/token-radar-01) entry: read the sealed
DefiLlama snapshot of every protocol, find the ones that still record no token and are not a
wrapped or staked product of one that trades, rank them by what their launch would be worth, and
hand in a web dashboard with a detail view per protocol and a costed plan to farm it.

## What the board holds

- **178 ranked rows** — the whole 40-slug watchlist, plus 138 pre-token protocols below the
  $50M floor the early radar exists to find. Rank is by implied value, never by expected value.
- **758 of 758 protocols accounted for** — ranked, live-token (shown at market cap, never
  ranked), or set aside with a reason each: token already trades, wrapped/staked product,
  versioned pool, or below the floor past the early radar.
- **A farm verdict per row, costed in dollars per hour** — 1 FARM, 18 WATCH, 159 SKIP at
  $25/h and $5/h. Every row carries 6 farm steps with costs and times.

## How implied value is computed

The model is fitted from the snapshot itself on every run — no protocol name is special-cased,
and no row is hand-picked:

```
implied  = round( tvl_usd x multiple(category, shrunk k=8 toward 0.214)
                  x (1 + clamp(change_7d, -60, 120) / 400)
                  x (0.95 + min(age_days, 1095) / 1095 x 0.05) )
odds     = launch_share(category, shrunk k=10) x 0.92 ^ (age in years with no token)
expected = round( implied x odds )
range    = tvl x p25/p75 multiple x growth x maturity
```

Two blind tests run on the traded protocols on every run and the dashboard prints them:
leave-one-out favours the global median (1.62 vs 1.64 category) while walk-forward favours the
flat 0.25 (1.42 vs 1.66 category) — so the board uses heavy shrinkage and states the
disagreement instead of hiding it. The growth term does not predict the traded multiple
(1.65 with it, 1.62 without), so it moves the value only 0.85x–1.30x; age is priced through
launch odds, and maturity stays within 0.95x–1.00x.

Farm economics, stated so the reader can disagree: 5% of the implied value goes to farmers;
farmed capital is 2% of TVL; a $50–$250 position by TVL, held 90 days with a weekly action,
about 3 hours of work; gas by chain (Ethereum $12, Solana $0.50, Base/Arbitrum/Optimism $1,
Binance/Polygon $0.50, other $3).

## Run it

Node 22.18+ (standard library only), no network at run time:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

That writes `out/board.json`, `out/data.js`, `out/dashboard/` (the static page, no network),
`out/screenshots/` and `out/dossier.json`. Run it twice and the bytes are identical.

## Layout

- `main.ts` — entrypoint: reads the snapshot, runs the gate, writes the output.
- `lib/model.ts` — the fitted model, the board, the farm plans and the gate check.
- `dashboard/` — `index.html`, `app.css`, `app.js`: the static page.
- `screenshots/` — board, protocol detail, filtered view (1440×900).
- `vendor/makefun-board.ts` — the make.fun dossier builder, copied byte-for-byte from the kit.

## Licence

MIT — see [LICENSE](LICENSE).

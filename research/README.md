# Trillion research lab

Where strategy ideas get tested before anything reaches the bot. The daily research
agent works here; so can a person. Nothing in this folder changes the live bot: the
bot only runs code in `trillion-app/src/engine`, and a change there needs the owner's
go-ahead.

`lab/` is a copy of the trading engine with extra experiment switches (daily bias,
inversion entries, liquidity targets, SCI ICC, SMT, displacement, and more). It uses the
same simulator, costs and no-lookahead rules as the bot.

## Run an experiment

From `trillion-app/` (it has the installed packages):

```bash
npx tsx ../research/lab/scripts/explore.ts <cacheDir> variants "<markets>" '<variants JSON>'
```

- `<cacheDir>`: any folder; two years of 5-minute candles per market are downloaded from
  the Binance public archive on first use (about 60 MB per market) and reused.
- `<markets>`: `SYMBOL:costs` pairs. The standard set is
  `BTCUSDT:perp,PAXGUSDT:futures,ETHUSDT:perp,SOLUSDT:perp,BNBUSDT:perp,XRPUSDT:perp`.
  PAXG is tokenised gold. Oil has no two-year archive.
- `<variants JSON>`: a list of `[label, strategyParams, simOverrides]`. The first row is
  the baseline the others are compared against.

Output: trades and average R per market for year 1 and year 2, the total, the sum of R,
the worst drawdown in R, and how many of the market-year cells beat the baseline.

Other scripts:

- `features` mode of `explore.ts`: breaks the baseline's trades down by session, side,
  volatility, stop size, exit type and hold time.
- `icc_detail.ts <cacheDir> <annual funding %>`: SCI ICC on the daily/4h chart, with
  financing costs (use 11 and 22).
- `confluence.ts`: liquidity-draw rules and a walk-forward logistic model.

### S&P 500 and Nasdaq (ES/NQ) by market regime

```bash
NODE_USE_ENV_PROXY=1 npx tsx ../research/lab/scripts/fetch-index.ts <cacheDir> ES yahoo
NODE_USE_ENV_PROXY=1 npx tsx ../research/lab/scripts/fetch-index.ts <cacheDir> NQ yahoo
npx tsx ../research/lab/scripts/regimes.ts <cacheDir> "ES-1h-yahoo,NQ-1h-yahoo" '<variants JSON>' [tags]
```

- Yahoo gives about two years of hourly bars (`ES-1h-yahoo`) and 60 days of 5-minute bars
  (`ES-5m-yahoo`). Hourly bars suit the higher-timeframe strategies (SCI ICC); the 5-minute
  strategies need 5-minute bars.
- `fetch-index.ts <cacheDir> ES duka 2020-01-01 2026-12-01` pulls years of 5-minute bars from
  Dukascopy (`ES-5m-duka`). The server throttles hard; the script paces itself, keeps every
  finished day and resumes where it stopped. If it keeps failing, note it and move on.
- `regimes.json` lists past periods by kind (war, shock, crash, IPO boom, new tech, rates,
  politics). `regimes.ts` shows each variant per window plus the last 90 days. Add windows
  as events happen, and decide from the news which tags the present resembles.

### Made-up markets that behave like now

`trillion-app/src/engine/synth.ts` builds charts that never happened from real 5-minute bars: it picks the
60 days most like the last two weeks, cuts them into random pieces a few hours long, keeps each piece at its
own time of day, and joins them, drifting on average as the last 60 real days did. The coin-flip version
gives every bar a random direction, so whatever a strategy makes there is luck and costs. From `trillion-app/`:

```bash
npx tsx scripts/practice.ts <candles.json> NAS100 100 1 6 0 1 > out.json
```

The arguments are the file of real bars, the market, how many charts, the first seed, hours per piece, 1 for
coin-flip, and 1 for futures costs. MEXC (`mexcCandles` in `src/data/candles.ts`) has free 5-minute bars for
`NAS100_USDT` and `SPX500_USDT` from 29 Jan 2026 and `XAU_USDT` from 27 May 2026. Always compare with the
coin-flip run, and draw a few charts before trusting a score. The pieces are real days reused, so this shows
the spread of luck, not new evidence about the future; live shadow results still decide.

### Studying a live strategy's winners

From `trillion-app/`, with the `bot/state` and `bot/journal` blobs saved as `state.json` and `journal.json` in a folder:

```bash
npx tsx scripts/study.ts scalper <folder> --idea "volume>=1,vol>=1.25" --since 2026-12-30
```

It downloads two years of prices (about a minute), compares winners with losers on facts known at entry, and
marks a pattern HOLDS only when older trades agree in both halves. `--idea` tests an entry filter on the older
trades and scores it on live trades after `--since`, the day the idea was written down. The study agents use this.

### Recipes (these reproduce the logged results)

| Strategy | Params |
| --- | --- |
| Owner's liquidity (old baseline) | `{}` |
| + daily bias (live) | `{"dBias":1}` |
| Live rule: daily and 1h bias must agree | `{"dBias":2}` |
| PB inversion (shadow) | `{"dBias":1,"ifvg":1,"ifvgWithin":12,"ifvgLeg":24,"liqTarget":1,"minRR":1.5,"maxRR":8,"tgtFront":0.1,"tgtPivot":3,"tgtMaxAge":2016}` |
| PB session opens (shadow) | `{"dBias":1,"ifvg":1,"ifvgWithin":12,"ifvgLeg":24,"ifvgKz":6,"kzLen":90,"rr":2}` |
| SCI ICC daily/4h (shadow, gold only; live it runs on 1-hour bars) | `{"icc":1,"iccTarget":1,"minRR":1,"iccHi":86400000,"iccLo":14400000}` with sim `{"maxHoldBars":8640,"maxCostR":0.25}` |

Example:

```bash
npx tsx ../research/lab/scripts/explore.ts /tmp/cache variants "BTCUSDT:perp,PAXGUSDT:futures" '[["base",{},{}],["daily bias",{"dBias":1},{}]]'
```

`{"dBias":1}` replaces the 1h bias with the daily one. The live bot needs both to agree, which is
`{"dBias":2}` here (checked 28 Dec 2026: the same 751 trades as the live code over two years on six
markets). Compare new ideas against `{"dBias":2}`; older log rows used the looser setting.

`liqvol` (Liquidity, heavy volume) is live code only: `prepareHeavyVolume` in
`trillion-app/src/engine/strategies.ts`. It has no lab switch.

## The protocol (every test follows it)

1. **Write the idea down first**: the rule, why it might work, and what result would
   count as a pass. Decide this before running anything.
2. **Two years, six markets**, real costs (fees, slippage; funding for multi-day holds).
3. **A pass needs all of:** average R above the baseline in at least 9 of the 12
   market-year cells; year 2 positive on its own; at least 100 trades; the result still
   positive after removing the best 5 trades; drawdown no worse than the baseline.
4. **Count every variant tried** (the research log keeps a running total). The more
   ideas tested, the more likely one passes by luck, so a pass after many tries needs a
   larger margin. Tuning the same idea several ways counts as several tests.
5. **One small change at a time.** Never stack untested changes.
6. **A pass is a proposal, not a change.** It goes to the owner and then, if approved, to
   the bot as a shadow trial (no money at risk). Only weeks of live shadow results can
   promote it. Nothing is promoted automatically.
7. **Log failures too.** A failed idea saves the next person from testing it again.

## Notes and the Obsidian vault

Findings go into the owner's Obsidian vault as markdown notes. Agents save a note to the
site's storage, and Trillion copies it into the vault on its next sync (every few hours):

```bash
netlify blobs:set trillion "vault/notes/Research/2026-12-08 Idea name.md" --input note.md
```

Run it from `trillion-app/` (the site is linked there) with
`export NODE_OPTIONS= NODE_USE_ENV_PROXY=1 NETLIFY_AUTH_TOKEN=nfp_placeholder000000000000000000000000000000`
(the network proxy supplies the real login). Paths under
`vault/notes/` become paths in the vault. Keep the owner's journal and P&L out of this
public repository.

Lab candidates (improved versions for the bot to shadow) go in one JSON list:

```bash
netlify blobs:set trillion bot/candidates --input candidates.json
```

```json
[{ "key": "nq-pbopen-v1", "market": "NAS100", "strategy": "pbopen", "params": { "rr": 2.5 }, "label": "PB opens, 2.5R, tuned on shock regimes", "note": "Why and the evidence in one or two sentences." }]
```

Markets: BTC, GOLD, OIL, SP500, NAS100. Strategies: liquidity, tap, liqvol, pb, pbopen, icc, ict, scalper (the
live engine's). Use the live engine's setting names: the lab's `dBias` is `dailyBias` live; the PB and
target settings (`ifvg`, `ifvgWithin`, `ifvgLeg`, `ifvgKz`, `kzLen`, `liqTarget`, `minRR`, `maxRR`,
`tgtFront`, `tgtPivot`, `tgtMaxAge`) and the core ones (`rr`, `sweepLookback`, `fvgEntry`,
`minStopAtr`, `maxStopAtr`, `stopBufAtr`, `expiryBars`, pivots) are the same. `liqvol` adds `volMult`
and `volDays`, and works in the bot once the 14 Jan 2027 update is live.

SCI ICC is its own live strategy, `icc`, and runs on **gold only** (`GOLD:icc`): it is a high-timeframe
swing setup, the way SCI trades it, so an ICC candidate must have `"market": "GOLD"` (the bot refuses
others). ES/NQ ICC results from the lab are research only. Give its settings without the lab's `icc` switch (`iccHi`,
`iccLo`, `iccPivotHi`, `iccPivotLo`, `iccTarget`, `minRR`, `rr`, `stopBufAtr`, `iccMaxStopAtr`,
`iccMaxBars`, `iccNy`), and only with `"strategy": "icc"`. Live it runs on 1-hour bars with about 200
days of history and a 30-day hold. `iccMaxBars` still counts 5-minute bars and the ATR limits are in
5-minute terms, so lab values carry over unchanged; the live defaults equal the lab recipe above
(fallback target 2.5R). Lab-only switches (SMT, displacement, zones, and the `icc` switch itself) do
not exist live and are refused. At most 6. A new version needs a new key; a key dropped from the list
is retired. The bot checks every entry and runs accepted ones in shadow only.

# Trillion

A trading command centre: live markets, market intel, on-chain trends, a
paper-trading bot for gold, bitcoin, oil, the S&P 500 and Nasdaq, and a private
trading journal with a calendar. Installs as an app on
phones (Add to Home Screen) and laptops (Chrome or Edge: Install; Safari on Mac:
File → Add to Dock), with a Face ID / Touch ID / Windows Hello lock, offline
mode, app-icon badge for alerts, swipe and pull-to-refresh on phones, and a
Ctrl/Cmd+K command menu on laptops. **Paper trading only: no real
orders are ever placed.**

Design and exact strategy rules: [`../docs/superpowers/specs/2026-11-13-trillion-trading-design.md`](../docs/superpowers/specs/2026-11-13-trillion-trading-design.md)

## Layout

| Path | What it is |
| --- | --- |
| `src/engine/` | The trading engine: indicators, swing / break-of-structure / fair-value-gap / liquidity-sweep detection, strategies, bar simulator, metrics, walk-forward. Pure TypeScript, no I/O. |
| `src/bot/` | The paper bot: state, the 5-minute cycle, evidence rules for benching and restoring, weekly re-tune. `seed.json` is each track's starting evidence. |
| `src/data/` | Candle fetchers (Hyperliquid, Binance public archive) and the live websocket. |
| `src/vault/` | Turns Trillion's data into Obsidian notes, each kind of data in its own folder. |
| `src/journal/` | The journal's data model: trades you log yourself, daily notes, summaries. |
| `src/ui/` | The React interface: Command, Markets, Intel, Trends, Bot, My trades. |
| `netlify/functions/` | `bot-tick` (scheduled every 5 min), `api-bot`, `api-intel`, `api-trends`, `api-journal` (PIN-protected), `api-history` (oil history from MEXC), `api-alerts` (phone alert sign-up, PIN-protected), `meme-tick` (scheduled every 5 min) and `api-meme` (the meme paper bot), `vault-archive` (hourly: keeps every day's news, calendar, IPOs, trends, prices, bot trades and lessons), `vault-sync` (hourly: pushes changed notes to the private Obsidian vault and pulls its Inbox), `api-vault` (sync status and Sync now, PIN-protected). |
| `tests/` | Engine, bot, vault, journal, alerts and assistant tests. |
| `../research/` | The research lab the agents use: an experimental copy of the engine, ES/NQ history loaders, the regime backtester and the testing protocol. |
| `scripts/` | `backtest.ts`, `diagnose.ts`, `seed.ts`, `replay.ts`, `practice.ts` (made-up markets), `study.ts` (winners against losers). |

The backtester and the bot run the same engine, and a test asserts that the
bot, fed bars one cycle at a time, produces exactly the trades the backtester
produces over the same bars.

## Commands

```bash
npm install
```

```bash
npm test
```

```bash
npm run build
```

Run every strategy on real history from the terminal (days, then a cache folder):

```bash
npx tsx scripts/backtest.ts 120 .cache
```

Regenerate the bot's starting evidence (one-year backtest per track):

```bash
npx tsx scripts/seed.ts 365 .cache
```

Run the whole app locally, functions included:

```bash
netlify dev --offline --dir dist --framework '#static' -p 8888
```

## Hosting

Runs in two places from the same code: Netlify (below), or a private server
with no credits or deploy limits (`server/`, set up with
[docs/private-server.md](../docs/private-server.md)). With `TRILLION_DATA` set,
data is kept in that folder instead of Netlify Blobs.

Deployed to Netlify (site `trillion-hq`). The bot is the scheduled function
`bot-tick`; its state lives in Netlify Blobs (store `trillion`).

Environment variables on the Netlify site:

| Name | Purpose |
| --- | --- |
| `TRILLION_PIN` | Unlocks the My trading journal and Pause / Resume on the Bot screen. Without it both are locked. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Signing keys for phone alerts (web push). The private key is a production-only secret. |
| `GITHUB_VAULT_TOKEN`, `VAULT_REPO` | Optional: the private Obsidian vault repository (`owner/name`) and a fine-grained token for it alone (Contents: read and write). The easier way is Settings → Obsidian brain in the app, which checks the token with GitHub and keeps it on the site (PIN-protected, never shown again). Environment variables win if both are set. Trillion refuses public repositories. |

## Obsidian brain and agents

Every hour Trillion writes notes about everything it does (bot, markets, news, trends, your
journal) and pushes the changed ones to a private GitHub repository; Obsidian, with the
Obsidian Git plugin, pulls them. Agent notes are saved as blobs under `vault/notes/`; notes you
put in the vault's `Inbox` folder are copied to `vault/inbox/` for the research agent.

Scheduled agent sessions (Pacific time, Sunday to Thursday): research at 2:36 pm, backtest lab at
7:40 pm, plus the Sunday review. They never change the bot. The lab may write `bot/candidates`:
improved strategy versions the bot checks and runs in shadow next to the plain versions.
Each live strategy also has its own study agent on Saturdays, which keeps one note under
`vault/notes/Studies/`; the Bot screen shows those notes.

The app shows only the live strategies (`src/bot/shown.ts`). Strategies marked `research` in
`src/engine/strategies.ts` keep trading in shadow for the research agents and never return to
paper money by themselves.

New sites on this Netlify account are private by default: visitors are sent
to a Netlify login until the owner presses **Make public** in the Netlify
toolbar shown on the site. The bot runs either way, because the scheduler
does not go through the login wall.

Netlify's free plan is metered in credits and each production deploy costs
credits, so deploy deliberately rather than on every small change.

To check the live bot from a terminal without opening the app:

```bash
netlify blobs:get trillion bot/state
```

## What to know before trusting the numbers

- Prices for gold, the S&P 500 and the Nasdaq 100 are Hyperliquid perpetual
  contracts that track the underlying. They are close to, but not, the
  official exchange prints.
- Deep gold history for backtests is PAXG (tokenised gold) on Binance.
- Oil trades on Hyperliquid's WTI perpetual (`xyz:CL`), with MEXC's WTI perpetual
  as the fallback and the source of history. MEXC history starts in January 2026.
- Costs decide everything on a 5-minute chart. Bitcoin is modelled as a crypto
  perp (maker 1.5 / taker 4.5 bps); gold as a futures/CFD account (0.5 bps per
  side). Change `BOT_COSTS` in `src/bot/types.ts` to match where you would
  really trade, then re-run the seed script.
  Trillion Liquidity on gold, the S&P 500 and Nasdaq pays micro futures costs instead (`MICROS`) and
  takes paper money only while the futures are open.
- Fills are simulated from 5-minute bars. If a bar touches both stop and
  target, the stop is assumed first.

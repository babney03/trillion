# Trillion — trading command centre: design

Approved 2026-11-13. Lives in `trillion-app/`. Paper trading only.

## Shape

One installable web app (PWA) on Netlify, plus Netlify Functions and Netlify
Blobs for state. One TypeScript trading engine (`src/engine/`) is imported by
both the in-browser backtester and the server-side bot, so a backtest and the
live paper bot run identical rules.

```
browser (React PWA)                    Netlify
  Command  voice orb + brief     ─┐
  Markets  live charts ───────────┼──► Hyperliquid public API (REST + WS)
  Intel    calendar/IPO/news ─────┼──► /api/intel   (RSS, ForexFactory, IPOScoop; cached)
  Trends   trending coins ────────┼──► /api/trends  (CoinGecko, GeckoTerminal, DexScreener; cached)
  Bot      journal, health ───────┼──► /api/bot     (reads Blobs state)
  Backtest worker ────────────────┘──► Binance public archive (deep 5m history)

  bot-tick (scheduled */5)  ──► candles ──► engine ──► Blobs (state, journal, equity)
```

## Data

| Need | Source | Notes |
| --- | --- | --- |
| Live BTC, gold, S&P 500, Nasdaq-100 | Hyperliquid `BTC`, `xyz:GOLD`, `xyz:SP500`, `xyz:XYZ100` | Perpetual contracts that track the underlying; 24/7; no key. Not the official cash index print. |
| Deep history for backtests | Binance public archive `BTCUSDT`, `PAXGUSDT` (tokenised gold) | 5m candles back to 2017 / 2020. |
| Recent history | Hyperliquid, ~17 days of 5m | Same instrument the bot trades. |
| Calendar / IPOs / news | ForexFactory weekly JSON, IPOScoop public lists, RSS | Server-side, cached 10 min (IPOs 3 h). |
| Trends | CoinGecko trending, GeckoTerminal trending + new pools, DexScreener boosts | Cached 5 min. |

## Strategies

All trade the 5-minute chart. Shared definitions:

- **Swing high/low**: a bar whose high (low) is above (below) the `n` bars on
  each side. Known only `n` bars later; the engine never uses it earlier.
- **Break of structure (BOS)**: a close beyond the most recent unbroken swing.
  Trend is the direction of the latest break.
- **Fair value gap (FVG)**: three bars where bar 3's low is above bar 1's high
  (bullish) or bar 3's high is below bar 1's low (bearish). Gaps smaller than
  0.1 ATR are ignored.
- **Liquidity level**: an unswept 15m or 1h swing high/low, or the previous
  day's high/low. A **sweep** is a bar trading through a level and closing
  back inside.

### 1. Buy and hold
Enter at the first bar, exit at the last. The baseline every result is shown against.

### 2. Trillion Liquidity (owner's strategy)
0. **Daily bias** (added 2026-11-18 at the owner's request): from the last completed UTC
   day against the day before it. A close above the prior day's high is bullish, below its
   low bearish; a run above the prior high that closes back inside is bearish, a run below
   the prior low that closes back inside is bullish; anything else is neutral and blocks
   trades. The 1h bias must agree with it.
1. **Bias (1h)**: latest 1h break of structure sets long-only or short-only.
2. **Confirmation (15m)**: 15m structure must point the same way.
3. **Setup (5m)**, for longs (shorts mirrored):
   - a sell-side liquidity level is swept within the last 36 bars (3h);
   - then a 5m close breaks above the most recent 5m swing high;
   - the move from the sweep to the break left a bullish FVG.
4. **Entry**: limit order at the middle of the FVG, valid for 12 bars.
5. **Stop**: below the low of the sweep, minus 0.1 ATR.
6. **Target**: 2.5 × risk.
7. Skipped if the stop is tighter than 0.5 ATR or wider than 4 ATR.

### 2b. Liquidity, tap entry (trial, added 2026-11-18)
Same setup as Trillion Liquidity. Instead of a resting limit order, wait for price to tap
the gap, then enter at market on the first close that breaks a 1-bar swing back in the
trade direction. Same stop, 2.5R target. Shadow only: the bot never restores a trial
track to paper money on its own. Two years, six markets: 103 trades, +0.03R per trade.

### 2b-2. Liquidity, heavy volume (trial, added 2026-12-29)
Trillion Liquidity's signals, kept only when the sweep happened on heavy volume: the busiest
5-minute bar at the extreme of the move (that bar or either neighbour, within the last 48 bars)
traded at least 1.5 times the median for that New York time of day over the last 10 days. Same
entry, stop and 2.5R target. A separate strategy (`liqvol`) at the owner's request; Trillion
Liquidity is unchanged. Shadow only, and its settings stay fixed (no weekly re-tune) so live
results test exactly what was backtested. Two years, six markets: 493 trades, +0.095R per trade
(90% range -0.02 to +0.21), against 751 at -0.009R without the rule; worst drawdown 20R against 31R.

### 2c. PB inversion (trial, added 2026-11-20)
From PB Trading's (Blake) videos: after a liquidity sweep, with the daily and 1h bias
agreeing, enter at market on the first close straight back through the opposing fair value
gap left by the move into the sweep (an inversion). Stop past the sweep extreme. Target just
in front of the nearest untouched 1h swing or daily high/low that is 1.5R to 8R away; no
level, no trade. Shadow only. Two years, six markets: 537 trades, +0.08R per trade; last
year gold +0.67R over 61 trades, bitcoin -0.34R over 23, oil -0.37R over 32.

### 2d. PB session opens (trial, added 2026-11-20)
The PB inversion entry, taken only in the 90 minutes after the 9:30 New York open and the
8pm New York Asia open (PB Blake's Judas-swing and Asia-session timing), with a 2R target.
Shadow only. Two years, six markets: 178 trades, +0.11R per trade, worst drawdown 8R.

### 2e. SCI ICC (trial, added 2026-12-08)
Indication, correction, continuation, as the owner trades it: a daily break of structure,
the 4-hour trend turning against it, then a 4-hour break back in the daily direction past
the indication level while the daily trend agrees. Market entry at that close, stop beyond
the correction's extreme, target the nearest untouched daily swing at least 1R away (2.5R
when there is none). The bot runs it on its own 1-hour feed (about 200 days, fetched once an
hour from the market's current source) with a 30-day hold; perpetual funding is not modelled.
Shadow only, not re-tuned. Lab, two years, six markets: 101 trades, +0.44R per trade.
Gold only (from 2026-12-14): SCI trades ICC as a high-timeframe swing setup on gold and
nothing else, so the bot keeps one ICC track (GOLD:icc), fetches hourly prices for gold
only, and refuses lab candidates for ICC on other markets. The backtester still offers it
everywhere, for research.

### 3. ICT (session model)
1. Only during the London (02:00–05:00 New York) and New York AM
   (08:30–11:00 New York) windows.
2. Liquidity is the Asian session range (20:00–00:00 New York) and the
   previous day's high/low.
3. Price sweeps one of those levels, then a 5m close breaks the opposing swing
   (market structure shift) leaving an FVG.
4. Limit entry at the middle of the FVG, stop beyond the sweep extreme,
   target 2 × risk.

### 4. VWAP + EMA scalper (public)
Long when the 9 EMA crosses above the 21 EMA with price above the day's VWAP
and the 200 EMA and RSI(14) above 50. Short mirrored. Market entry on the next
bar, stop 1.5 ATR, target 2 × risk.

## Simulation rules (backtest and bot)

- Signals form on a closed bar; orders act from the next bar.
- If a bar touches both stop and target, the stop is assumed first.
- On the entry bar only the stop is checked, unless the bar closes beyond target.
- Costs: 4.5 bps fee per side, plus 1 bp slippage on market and stop fills. Adjustable.
- Size: 1% of equity risked per trade in the bot (raised from 0.5% on 2026-11-16 at the owner's request), notional capped at 5× equity.
- Time stop: 96 bars (8h).

## Backtest output

Net return, max drawdown, Sharpe, profit factor, win rate, expectancy in R,
trade list and equity curve against buy and hold; the same figures for the
last 30% of the data on its own (out-of-sample); a 1,000-run reshuffle of the
trade sequence for the 5th–95th percentile of outcomes; and a walk-forward
check that tunes on one window and scores on the next.

## Bot

- Runs every 5 minutes. Six tracks: three strategies × gold and BTC.
- $10,000 paper equity, 1% risk per trade, one position per market and strategy,
  daily loss limit 2% per strategy, three losses in a row pauses that track for 2h.
- **Self-healing**: every tick is idempotent and replays any bars it missed;
  candles are validated (gaps, order, staleness) and the bot falls back to a
  second data source; state is backed up each tick and restored if unreadable;
  a position is only managed on the source it was opened on; every incident
  is logged and shown.
- **Learning**: every signal is journalled with its context (session,
  volatility regime, side). A context or track whose shrunk expectancy drops
  below −0.15R after 12+ trades is benched. Benched contexts keep trading in
  shadow (no equity at risk) and are restored when their numbers recover.
  Once a week each track re-tunes a small parameter grid on recent data and
  adopts a change only if it also wins on bars it was not tuned on.

## Broker imports into the journal (added 2026-12-11)

- **TradeLocker** (paper/demo, or live read-only): connected in Settings with
  email, password and server. The password is used once to sign in; only the
  session tokens are kept, in a private blob. Every hour (`broker-sync`) each
  account's order history is read, filled orders are grouped by position, and
  each closed position becomes a journal trade tagged with its account. P&L is
  gross, worked out from fills × lot size when the instrument's quote (or base)
  currency is the account currency. The first sync reads 90 days; later syncs
  read from two days before the last one, or from when the oldest open
  position opened. Trillion never places, changes or closes an order.
- **Tradovate** prop and evaluation accounts have no API access, so they come
  in as CSV files on the My trades page: the Performance report (Tradovate's
  own P&L per trade) or the Orders report (fills paired first in, first out;
  P&L from contract point values). Any other CSV with date, symbol and side
  columns also works.
- Imports match trades by id, so re-importing or re-syncing never duplicates.
  The broker's numbers are refreshed; tags, notes, swept level and draw stay
  as the owner wrote them, and a typed stop or target is never overwritten.
  Imported trades from one account can be removed in one step; typed-in
  trades are never touched by imports.
- Liquid (LiquidJournal) has no public API, so Trillion cannot sync with it
  directly. Liquid can sync the same Tradovate and TradeLocker accounts itself.

## Prop firm evaluation tracker (added 2026-12-14)

- An evaluation is a set of rules tied to one imported account: size, profit
  target, drawdown (trailing the highest balance, the end-of-day balance, or
  fixed), an optional lock level, daily loss limit, contract limit (in minis;
  10 micros = 1), days allowed, minimum days, best-day cap and commission per
  contract. Buttons fill in the owner's Apex 25K evaluation on Tradovate
  ($1,500 target, $1,000 drawdown trailing the end-of-day balance, $500
  daily loss limit, 4 minis, $3.10 commission) and the Apex 50K as
  third-party guides list it in 2026.
- Days are futures sessions (5 pm to 4 pm Chicago), so Sunday evening
  trades count towards Monday, as the firms count them. End-of-day trailing
  moves when a session closes. A dashboard reading is stamped with the time
  it was typed in; trades entered after it are added on top.
- From that account's trades since the start day, My trades shows profit
  against the target, room to the threshold, balance, today, trading days,
  days left, most contracts used, and the most that can be lost right now as
  a stop in points on one contract.
- Imports only carry closed trades, so an intraday trailing threshold is a
  floor (open profit given back also moves it). The owner can type in the
  balance and threshold from the firm's dashboard; trades after that day are
  added on top.
- After an import or a broker sync, a phone alert goes out when an
  evaluation reaches half its drawdown, a quarter, the threshold, the
  target or its last day, once per level. ICC alerts carry no evaluation
  line: they are gold swing trades, and prop evaluations close every day.

## ICC alerts for trading by hand (added 2026-12-14)

- ICC entries alert with the distance to stop and target in points (futures
  ticks), R, dollars per mini and micro contract, and why it qualified. Prices
  are the index perps', which trade a few points off the futures.
- Heads-ups as a setup forms: the daily break (indication), the 4-hour
  pullback (correction), and a cancel when price closes beyond the swing.
- ICC alerts are for gold only, with risk per GC or MGC contract and per
  XAUUSD lot (1 GC is 100 ounces, 1 lot), and have their own switches,
  apart from the other trials. Settings saved with other ICC markets fall
  back to gold. Any device can keep quiet outside
  set hours in its own time zone, and on weekends.

## Trading plan and the checklist before a trade (added 2026-12-14)

- A plan on My trades: trades per session (1 by default), losses after which
  the session is over (1), minutes to wait after a loss (15), and a checklist
  to answer yes to before every trade. Stored with the journal (`plan`).
- "Before a trade" (header button, command palette, home-screen shortcut,
  `#check`): market, side, entry, stop, target, contracts and one sentence of
  why; shows the dollar risk and the share of each running evaluation's room
  it uses. Ready stays off until every item is ticked. After a loss it counts
  down the wait and stays off. Past the plan's limits it asks for a written
  reason before it logs anything. Each run is saved (`checks`, last 1,000)
  and later marked win, loss, breakeven or not taken; a loss marked there
  starts the wait before the trades are imported.
- Plan check: imported trades are grouped by account and futures session and
  flagged when past the trade limit, after the loss limit, within the wait
  after a loss (measured from the exit, which imports now record as
  `exitTime`), or without a checklist once the plan exists. The card shows
  sessions on plan, the P&L of the trades the plan allowed against the extra
  ones, and the flags appear on each trade in the day view.

## Morning brief and session wrap (added 2026-12-14)

- A scheduled function (every 15 minutes) sends each device, on weekdays in
  its own time zone, a morning brief (06:00 by default) and a session wrap
  (13:30), once a day each; times are set per device in the alert settings.
- Brief: today's high-impact US news in local time, what each running
  evaluation can lose today and the biggest stop on one contract, the plan
  and whether the last session kept it, the Nasdaq perp's range for the last
  New York cash session and overnight since the 5 pm Chicago open, and an
  open gold ICC swing trade if there is one. Tapping it opens the checklist.
- Wrap: mark an open checklist, how the session went against the plan, the
  Tradovate import, two lines in the journal.
- The checklist holds Ready from 10 minutes before high-impact US news to
  10 minutes after, and shows the next one.

## Stats and trade charts (added 2026-12-15)

- My trades has a Calendar / Stats switch (also `#stats` and the command
  palette). Stats filters by this week, this month or all time (by futures
  session) and by account, and shows: the headline numbers; P&L of the trades
  the plan allowed against the extra trades past its limits, with running P&L
  for both by session; what the next trade did, by what came just before it
  in the session (first trade, after a win, after a loss, within the plan's
  wait after a loss); each running evaluation's pace (sessions to the target
  at the average session after commission, with every trade and with plan
  trades only); P&L by time of entry (half hours) and by session weekday; and
  the breakdown by market, setup and account that used to sit under the
  calendar. The logic is `src/journal/stats.ts`, shared with the review script.
- Tapping a trade opens it on a chart instead of the edit form (Edit trade is
  a button there). Futures and CFDs on the Nasdaq 100, S&P 500, gold, oil and
  bitcoin are drawn on Hyperliquid's perp, fetched from the browser at the
  finest bar size (1, 5 or 15 minutes, 1 or 4 hours) that shows the whole
  trade and that Hyperliquid still keeps (about 5,000 bars). When the fills
  sit outside their bars the perp is moved by the average gap so the levels
  line up, and the caption says by how much. Entry, stop, target and exit are
  price lines; the entry and exit bars are marked. A trade with no time shows
  its whole day.
- The weekly review runs `scripts/plan-report.ts` on its copy of the journal
  for the week's sessions, so its plan score matches the Stats view.

## Smarter talking bot answers (added 2026-12-19)

All worked out on the phone from data the app already has (`src/ui/smart.ts`,
routed in `src/ui/assistant.ts`). Free: nothing calls an outside AI. Quick
commands (a price, the bot, the next event, opening a tab) answer as before.

- **How will the news affect the market?** (also "what matters today",
  "how will CPI move gold"): the next high-impact US releases, grouped when
  they come out together (CPI with core CPI), when in your time, the forecast
  and previous, and what that kind of release usually does to the Nasdaq, gold,
  the dollar or oil (a fixed playbook for Fed, inflation, jobs, claims, growth
  and oil releases; tendencies, not promises). Then the release after it within
  36 hours, which of the five markets a surprise either way is bullish or
  bearish for, the checklist's news hold times, the result of a release from
  the last six hours (see News results below), and the newest market headline.
- **Am I clear to trade?**: futures hours, the news hold, then the saved plan
  (trades and losses this session, the cooldown after a loss) and how much each
  live evaluation can lose today, plus any big release in the next hour. The
  phone loads the journal with the PIN already saved on it only for these
  questions; without it, it asks you to unlock My trades once.
- **Why is gold (or the Nasdaq, oil, the S&P 500, bitcoin) moving?**: the
  day's move, the two newest headlines from the last day that mention that
  market, and any big US release in the last six hours.
- **Is the market open?**: New York's regular hours and the CME futures hours
  (daily 5–6 pm New York break, Friday close to Sunday 6 pm) in your time.
  Holidays aren't known.

## News results and market holidays (added 2026-12-19)

- **Numbers.** The free BLS public API (no key, 25 requests a day) gives CPI,
  core CPI, CPI y/y, PPI, core PPI, payrolls, unemployment, hourly earnings and
  job openings. Each Forex Factory title maps to one series and a calculation
  (`BLS` in `src/news/results.ts`), rounded the way the calendar prints it.
- **Never a wrong number.** Up to three hours before a release the job reads
  each series and checks its number for the latest month against the
  calendar's "previous". After the release it takes a number only once BLS
  shows a newer month, and only for series that passed the check. A series
  that failed is skipped, and the release gets the price reaction alone.
- **Verdict and lean.** Each number is hotter or cooler (stronger or weaker)
  than forecast, or in line. Several numbers together are mixed when they
  disagree. Hotter inflation or a stronger job market is bearish for the
  Nasdaq, the S&P 500, gold and bitcoin; softer is bullish. Before a release,
  the same table says what a surprise either way would mean per market
  (growth data: stocks and gold go opposite ways; oil stocks: oil only).
- **Reaction.** For every high-impact US release, including the ones BLS
  doesn't cover (claims, retail sales, the Fed), the five-minute move of the
  Nasdaq, S&P 500, gold, oil and bitcoin perps since the release, measured
  against the noise of the six hours before. A move counts when it is at least
  two times the usual noise and above a small floor per market. The talking
  bot says when the market moves against the usual reaction.
- **Where it shows.** Runs on the bot's 5-minute tick (`netlify/lib/results.ts`,
  stored in `cache/results`, served with `/api/intel`). One phone alert per
  release (the "News results" switch in Settings, on by default): when the
  numbers are in, or the reaction alone after 15 minutes (45 when numbers are
  expected). The Intel calendar shows the actual, the verdict, the lean and the
  moves; Home shows the latest result for six hours; the talking bot reads it.
- **Holidays.** NYSE's published 2026 to 2027 holidays and 1 pm early closes
  (`src/data/holidays.ts`). CME is treated as shut on Christmas and New Year's
  Day, from the evening before; other holidays are a shortened futures
  session. Market hours, "am I clear to trade", the next futures open and the
  morning brief and wrap (skipped on full holidays, early close noted) use it.

## Tilt pushes and trading around the news (added 2026-12-20)

- **Tilt pushes** (`src/journal/tilt.ts`, `netlify/lib/tilt.ts`, state in
  `cache/tilt`). Run whenever a trade or checklist is saved, on each broker
  sync and on the bot's 5-minute tick, and only once a plan is saved. Three
  pushes, each at most once a session:
  - "Done for this session" when the plan says stop (trades or losses used),
    with when the next session opens and, for each live evaluation, the room
    above the drawdown and what is left to the target.
  - "Loss logged: wait until …" after a new loss, with the plan's wait and
    the trades and losses left.
  - "The wait is over" when that wait ends (dropped if the session changed
    or the wait ended over 30 minutes ago).
  The "tilt" switch in Settings turns them off (on by default); quiet hours
  apply. Losses are known only once they are in the journal: TradeLocker
  syncs hourly, and Tradovate trades come from the CSV, so for Apex the
  checklist's loss marks drive them.
- **Trading around the news** (Stats on My trades). Entries within 30 minutes
  of a high-impact US release, split into the run-up and right after, against
  the rest, plus the same trades by kind of release, and a line comparing P&L
  a trade. Past releases come from the archived daily calendars
  (`netlify/lib/newshistory.ts`, cached in `cache/news-history`, served by
  `/api/news-history`). The archive starts 7 December 2026, so earlier trades
  aren't counted.

## Redesign, Goals and the meme bot (added 2026-12-24)

**Redesign.** The app is now light: porcelain plates, violet-black ink and one deep ultraviolet. Navigation is four sections: Home, Markets (Prices, News, Trends), My trading (Journal, Plan, Stats, Goals), Lab (Paper bot, Meme bot, Backtests), plus Settings. Home is a trading-day cockpit: the breathing avatar beside a plain verdict, the plan's limits as notched gauges, today's goals, news, markets and the bot. The design system is in `trillion-app/DESIGN.md`; the product notes are in `trillion-app/PRODUCT.md`. The app icon and iPhone launch screens match.

**Goals.** Long-term and short-term goals with target dates and progress, plus daily goals ticked off each day (repeating or today only) with a streak. They are stored in the PIN-protected journal (`journal/v1`) through the `saveGoal`, `deleteGoal` and `tickGoal` actions; logic in `src/journal/goals.ts`.

**Meme bot (paper only).** A second paper bot for Solana meme coins, built to answer one question honestly: would this be profitable? Every 5 minutes (`meme-tick`, at 2, 7, 12… past the hour, clear of the main bot) six agents run in order:

- Scanner: GeckoTerminal trending pools (5 minutes and 1 hour), the day's busiest pools, and DexScreener's latest boosted tokens and profiles; each token's most liquid pool against SOL or a dollar coin. Stablecoins and majors are excluded.
- Rug check: RugCheck's full report. Blocked if rugged, mint or freeze authority is still on, there is a transfer tax, any "danger" risk, a risk score above 40, or the real liquidity is under 40% of what DexScreener shows.
- Sizer: 10% of the account's available cash per trade (15% until version 2), never more than 1% of the pool.
- Executor: paper fills with constant-product price impact from the pool's depth, the pool's own swap fee each way (`src/meme/fees.ts`: pump.fun's published scale, about 1% on small coins falling to 0.3%; 0.3% elsewhere), 1% lost to delay and front-running each way, and $0.25 network fee per swap. Stops and targets are checked on 1-minute candles, assuming the worst inside each candle. Pulled liquidity (down 65%) sells into what is left; a pool missing from the feeds for three cycles is written off at zero.
- Logger: the reason for every rug check, size, buy and sell. Each trade also keeps what the bot saw at the buy (`seen`).
- Equity: each account valued at what it would really sell for.

Three accounts start with $1,000 each: **Early breakout** (the owner's design: buy when 5-minute volume surges to 2.5× its hourly pace with buys 1.5× sells while the price is only up 1–10%; only the strongest setup each cycle; out at +18%, a 5% stop (8% until 2026-12-24, tightened by the owner), a 5% trailing stop once up 8%, or 45 minutes), **Momentum** (late entry, for comparison) and a **Random baseline** with Early's exits. A strategy is only called profitable when the 90% range of its average trade is above zero after costs, over at least 100 trades, and a bootstrap shows it beats the random baseline. Holding SOL over the same period is shown alongside.

Data is in Netlify Blobs `meme/state` and `meme/trades`; `/api/meme` reads it, `kick` restarts a stalled clock, and `reset` (PIN) starts over. Engine: `src/meme/` (pure, tested in `tests/meme.test.ts`). Paper cannot show honeypots that block selling after launch, being slower than snipers, or real emotion; a good paper record only justifies testing with very small money.

**Meme bot screen.** Built around the *breakout radar*: every token read in the last cycle is a dot (5-minute price change across, volume surge up, size for pool depth) against Early breakout's buy zone. Tapping one lists each buy rule with its current value; the list and the bot's own signal are the same function (`earlyChecks`), so the screen cannot disagree with the bot. The five steps (read, liquid, wanted, rug check, bought) filter the dots and can be replayed. Open positions move between stop and target, and closed trades open to a 1-minute chart. The avatar counts down to the next cycle. While the screen is visible the browser re-reads prices from DexScreener every 30 seconds and chart candles from GeckoTerminal, directly, so it costs no function time; that view never feeds the bot, which decides once per cycle. The last cycle's board is kept in `meme/state` (`board`), and trades now keep their pool and signal price for the chart.

**Missed movers.** Answers "is the bot smart, or too strict?" without changing how it trades. After each trading cycle has saved, `missedCycle` picks up to 8 tokens (none while finished ones are still queueing: price histories are fetched one at a time and stop at the feed's first refusal) Early breakout passed on (nearest to a buy first, pools of $10K or more, no repeat for two hours unless the token comes within one rule), notes every rule that kept it out and runs the same rug check. After 45 minutes, the longest the bot would have held, `settle` replays the 1-minute candles as a $100 buy with the bot's own exits, fills and costs, once with the 5% stop and once with 8%. Each token ran (up 18% first), crashed (down 18% first) or went nowhere. A *real missed winner* ran, was safe to trade and would have made money with the bot's exits. A rule is judged only on tokens where it was the only thing in the way, and a rule or stop only after 30 results with the 90% range clear of zero. Stored in `meme/missed` as running totals plus the last 300 tokens; the record restarts when a rule, exit or cost changes. Read with `/api/meme?view=missed`. Engine: `src/meme/missed.ts`, tests in `tests/missed.test.ts`.

**Meme rules, version 2 (built 2026-12-31, after the 30 December study of 267 buy moments).** No strategy buys a token under two days old (`MIN_AGE_MIN`): 32% of younger tokens crashed 80% or more within four hours, against 4% of older ones. It cuts crashes but does not prevent them (Early breakout lost 95% on a seven-day-old coin on 30 December), so the owner also cut each trade from 15% to 10% of available cash, and it leaves Momentum a window of two to three days, so that account rarely trades. pump.fun coins pay their real fees both ways; without a SOL price the small-coin fee is charged. Every buy stores age, liquidity, value, volume, buys and sells, price moves, rug score, fee, SOL price and free hype signs from DexScreener (X link type, number of links, paid boosts); no rule uses the hype signs yet. `state.rules` stamps when the new rules began (`RULES_V`), and the screen counts trades and averages only from then, while balances carry on. A rule change restarts Missed movers; the old record is kept as `meme/missed-until-<date>`. Reading posts on X itself is not built: X charges for every post read.

## Private server

The same app without Netlify, for an always-on machine the owner controls.
`server/main.ts` is one Node process: the built website, the ten `/api`
handlers and the six scheduled jobs on their existing schedules. It listens on
127.0.0.1 only; Tailscale Serve gives it an https address that works on the
owner's devices and nowhere else. Requests for any other host name, and changes
sent from another website, are refused. `netlify/lib/store.ts` keeps data in
one private folder (a file per key, written whole or not at all) when
`TRILLION_DATA` is set.

`server/trillion.sh` installs it and then looks for a new version of the branch
every hour: it builds beside the running one, switches, and goes back by itself
if the new one does not come up healthy. Data is backed up daily (14 kept) and
before every update. `server/import.ts` copies the data from the Netlify site,
which it only reads. Saved logins, phone registrations and the Obsidian sync
position stay behind on purpose.

Still to do: the three scheduled agents read and write Netlify Blobs, so they
need moving before the Netlify site is retired.

## Live strategies, research and study agents (added 2026-12-29)

Only Trillion Liquidity and the VWAP + EMA scalper show in the app, on markets where they trade or have
traded paper money. The other six (tap, heavy volume, PB inversion, PB session opens, SCI ICC, ICT) carry
`research: true`: they keep trading in shadow for the research agents and Obsidian, send no alerts (SCI ICC
on gold keeps its own), and never return to paper money without the owner. The Backtests screen is gone; the
engine and command-line backtests stay for the agents. Each live strategy has a weekly study agent that runs
`scripts/study.ts`: winners against losers on facts known at entry, checked on two years of trades from before
the bot started. A pattern holds only if the older trades agree in both halves by more than two standard
errors. Ideas are scored only on live trades taken after the day they were written down.

## Trillion Liquidity on micro futures (added 2026-12-29, live from the 14 Jan 2027 deploy)

At the owner's request Trillion Liquidity trades gold, the S&P 500 and the Nasdaq on paper money at real micro
futures costs (MGC, MES, MNQ presets in `src/engine/types.ts`; `MICROS` in `src/bot/types.ts`). Its rules are
unchanged. A signal that comes while the futures are shut, or within an hour of the close, runs in shadow with the
note "futures market closed" and does not count as evidence. The heavy volume version stays in shadow and is
charged and timed the same way, so the two compare fairly. Bitcoin, oil and every other strategy are charged as before.
Each strategy has its own 2% daily loss limit, three-position limit and slot in each market, so the scalper can no
longer block it; with both live strategies the account can lose about 4% in a day. `upgradePlan` in `src/bot/core.ts`
applies this once to the running bot and restarts the evidence for those three tracks. Real 5-minute prices, gold from
June and the indices from February to December 2026: 140 trades, +0.21R each (standard error 0.13R), both halves
positive, most of it from the S&P 500. Not proven: hourly S&P and Nasdaq tests over longer periods lost.

## Not in this version

Real-money execution. Tracking fomo wallets (removed on 2026-12-24: it needed a
Bitquery key and the meme bot covers that ground). A conversational LLM
behind the voice (tried on 2026-12-15 and removed: the owner doesn't want API
costs).

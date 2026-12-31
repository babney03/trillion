# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One owner, a discretionary futures trader who trades index futures by hand on prop-firm evaluations and watches gold, oil, the S&P 500 and bitcoin. Uses Trillion on the phone and on the laptop beside the trading platform equally: before the New York open, between trades, and in the evening reviewing trades. Wants help staying out of revenge trades after a loss.

## Product Purpose

A private trading command centre. It keeps the trader inside their own plan (a checklist before every trade, limits on trades and losses, a wait after a loss, pushes when the plan says stop), tells them what the news is doing to their markets, records and analyses their trades, and runs a self-learning paper-trading bot. Success is fewer trades outside the plan and passed evaluations, not more screen time.

## Positioning

Built for one trader's actual rules and accounts: it knows their plan and their evaluation limits, and speaks plainly about both. Free to run: no paid APIs, all answers worked out in the app.

## Operating Context

- Morning: a brief push before the New York open. Opens Trillion to see whether they're clear to trade, the next big US release and its result.
- During the session: runs the checklist before a trade, logs losses, gets wait-after-loss and "done for the session" pushes.
- After: imports Tradovate CSV exports (TradeLocker syncs hourly), reviews stats and trade charts, reads the weekly review.
- Voice assistant ("Ask Trillion") for quick questions: prices, the bot, news impact, am I clear to trade.
- Installed as a PWA on phone and laptop, locked with a PIN / Face ID.

## Capabilities and Constraints

- Sections: Home (trading-day cockpit), Markets (live prices and charts, Intel calendar with news results, Trends), My trading (journal and calendar, checklist and plan, stats, evaluations, broker imports), Lab (paper bot with a study per live strategy, meme bot), Settings (alerts, lock, install).
- Paper trading only for the bot; never real-money execution. Not financial advice.
- React 18 + Vite PWA on Netlify Functions and Blobs. No paid services.
- The journal holds private P&L; the code repository is public, so no real trade data in fixtures or screenshots.

## Brand Commitments

- Name: Trillion, set in capitals as the wordmark, with the T mark.
- The Trillion avatar (the voice orb) is the product's personality and must feel alive: breathing, expanding and contracting.
- Owner-pinned look (2026-12-21): white background with dark, glowing purple accents.
- Voice: plain, direct English to the trader ("You're done for this session"), no hype.

## Evidence on Hand

Live app data (prices, calendar, bot state). No testimonials, customers or marketing claims exist; none may be invented. Screenshots use made-up trades only.

## Product Principles

1. The plan comes first: the state of the trader's plan is always one glance away.
2. Calm under pressure: the app lowers the temperature after a loss, never raises it.
3. Plain words over numbers alone: every number says what it means for this trader.
4. Same product on phone and laptop, each at full care.

## Accessibility & Inclusion

Readable in daylight and at a desk; honour reduced motion for every animation.

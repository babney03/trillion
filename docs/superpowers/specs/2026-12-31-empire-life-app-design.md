# Empire: one app for the day, health, money and businesses

Approved by the owner on 2026-12-31. Working name: Empire.

## What it is

A private app for one person, used mostly on a laptop and also on an iPhone, with the same data on both.
It shows the day's schedule, a daily checklist, food and water, trading results, money and businesses.

## Decisions the owner made

| Topic | Decision |
| --- | --- |
| Hosting | Cloudflare free plan. Never Netlify: its credits are kept for Trillion and Keelson. |
| Background | Thomas Cole, *The Course of Empire*: *The Consummation* by day, *Desolation* by night, switched by the clock. |
| Look | A few rounded panels that appear to hover: dark wine glass, thin gold edge, cream text. Never sharp corners. |
| Grouping | Things that belong together share one panel with tabs, never a stack of separate bars. Each tab shows its key number. Every area follows this. |
| Opening | "Welcome back" with the owner's name for about 1.5 seconds, then the panels rise. A tap skips it. |
| Food | Barcode scan and saved meals (one tap). No food search and no photo estimates. Calories, protein, carbs, fat, sugar. |
| Checklist | Calories, protein, water, gym, study trading, read 20 minutes, sleep 8 hours, stretch, meditate, journal. |
| Lumber Boys | Jobs from quote to paid, and money in and out with profit per job. |
| Wealth | Net worth, income and spending, prop firm fees and payouts, each business. Typed in first, Stripe later. |
| Calendar | This app is the calendar. A private link lets the iPhone calendar show it. |
| Trading | One journal shared with Trillion: a trade or a day's note saved in either shows in both. |

## Areas

1. **Today**: schedule with a strip of days, quick add in plain words, checklist, water, food, trading result.
2. **Health**: water, food log, barcode scan, saved meals, gym, sleep, stretching, meditation, trends.
3. **Calendar**: month and day views, quick add, reminders with a chosen lead time.
4. **Trading**: a calendar of profit or loss per day; a day opens its trades, how it felt, and the pre-trade checklist from Trillion's plan.
5. **Wealth**: net worth chart, monthly money in and out against a budget, prop firm costs against payouts, targets.
6. **Businesses**: Lumber Boys, Keelson and website work, each with income, costs and profit.

## How it is built

- `empire-app/`: React and Vite for the screens, one Cloudflare Worker for the API and reminders, D1 for the data.
- **Data**: one `records` table (`id`, `kind`, `day`, `data` as JSON, `updated_at`, `deleted`). Every kind of entry uses it, so
  syncing two devices is one rule: the newest edit of a record wins. Each device keeps a copy, works offline and sends its changes later.
- **Reminders**: a job runs every minute, finds events whose reminder is due and sends a web push. A reminder is recorded before it is sent, so it is never sent twice; if no device could be reached it is tried again for 15 minutes.
  On an iPhone this needs the app on the Home Screen (iOS 16.4 or later).
- **Shared journal**: Trillion reads and writes its journal through one function, `store()`. Its `journal/` keys move to this app behind a
  long random key kept as a secret on both sides. Trillion's journal is copied across and compared before the switch. This is one Trillion update; ask the owner before publishing it.
  Trillion drops fields it does not know, so the mood fields are added to its model in the same update.
- **Lock**: a passcode, then Face ID or Touch ID on each device. Six wrong guesses from one place, or 30 from anywhere, and it waits. The app locks after an hour away unless
  set otherwise. The first passcode is chosen through a private link that works once. Changing it signs out every other device, for a lost phone.
- **Time zones**: reminders follow the clock of the device last used, even where the server's own time zone list is out of date.
- **Privacy**: this repository is public. No real name, balance, trade, customer or target goes in the code, tests, pictures or commits. They are typed or imported into the private database.

## Errors

- Nothing typed is lost: it is saved on the device first, and a small mark shows what has not reached the server yet.
- A barcode that is not in the food list opens a form to type the label once; it is remembered after that.
- If the journal cannot be reached, Trillion says so and keeps its last copy read-only. It never writes to an old copy.

## Checks

Unit tests for the quick-add parser, checklist rules, money sums, sync and reminders; browser checks on a laptop and an iPhone size, day and night.

## Order

1. Today screen, day and night, for the owner to approve. **Done.**
2. Today, Health and Calendar with reminders, live on Cloudflare. **Done.**
3. Trading, linked to Trillion. Until then the Trading tab says it is not linked, and Journal on the checklist is ticked by hand. **Next.**
4. Wealth and Businesses. Then Stripe and Keelson.

Not included: food search, photo estimates, Apple Health (a web app cannot read it), placing trades.

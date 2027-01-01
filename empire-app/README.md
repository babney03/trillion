# Empire

One private app for a day: schedule, checklist, food and water now; trading, wealth and businesses next. It runs on Cloudflare's free plan, never on Netlify.

- **Agreed design:** `../docs/superpowers/specs/2026-12-31-empire-life-app-design.md`
- **Paintings:** Thomas Cole, *The Course of Empire* (1836). *The Consummation* by day, *Desolation* by night. Public domain.

This repository is public. The owner's name, goals and entries live only in the private database. Nothing personal belongs in the code, tests, pictures or commits.

## How it fits together

| Part | Where | What it does |
| --- | --- | --- |
| App | `src/` | Works from a copy on the device, so it opens and saves without internet |
| Saving and syncing | `src/data/store.ts`, `worker/index.ts` | Every entry is one record; the newest edit wins; deletions are remembered |
| Lock | `worker/auth.ts`, `src/data/device.ts` | One passcode, plus Face ID or Touch ID for each device |
| Reminders | `worker/remind.ts`, `worker/push.ts` | Checked every minute, sent once, tried again if nothing got through |
| Food | `worker/food.ts`, `src/ui/Scanner.tsx` | Barcode to numbers through Open Food Facts; unknown ones are typed once |
| iPhone calendar | `worker/ics.ts` | The schedule as a private calendar link |

Things that belong together share one panel with tabs. Every new area follows that.

## Commands

```bash
npm run check
```

Unit tests, build, then the whole app end to end: the real worker and a database on this machine, used from a laptop and an iPhone-sized browser. About a minute. Add a folder to `node tests/e2e.cjs` to get pictures.

```bash
SETUP_LINK_FILE=/somewhere/private npm run deploy
```

Needs `CLOUDFLARE_API_TOKEN`. The first run makes the database and keys and writes the private link for choosing the passcode. Later runs update the app and leave data and keys alone.

If the passcode is ever forgotten: delete the `passcode` row from the `meta` table and the worker's `SETUP_CODE` secret, then deploy again with `SETUP_LINK_FILE` set. That makes a new private link. No data is lost.

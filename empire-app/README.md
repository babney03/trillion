# Empire

One private app for the day: schedule, checklist, food and water, trading, money and businesses.
Agreed design: [`docs/superpowers/specs/2026-12-31-empire-life-app-design.md`](../docs/superpowers/specs/2026-12-31-empire-life-app-design.md).

**Where it stands:** the Today screen works on made-up data (`src/data/sample.ts`). Nothing is saved yet: no server, sync, reminders or barcode scanner.
It runs on Cloudflare, never on Netlify.

| Path | What it is |
| --- | --- |
| `src/data/` | Types, dates, the quick-add parser, checklist rules and the store. No screens in here. |
| `src/ui/` | The screens: painting, welcome, menu, Today. `Tabs.tsx` is the tabbed panel every area uses. |
| `src/styles.css` | The whole look. Colours are set once at the top. |
| `public/paintings/` | Thomas Cole, *The Course of Empire* (1836), public domain, from Wikimedia Commons. `wide` for laptops, `tall` for phones. |

```bash
npm install
```

```bash
npm test
```

```bash
VITE_OWNER_NAME="Your name" npm run build
```

This repository is public. Never put a real name, balance, trade or customer in the code, tests, pictures or commits.

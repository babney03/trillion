# Keelson

Safety management system (SMS) software for small Canadian commercial vessels: workboats, aquaculture boats, water taxis, charters and tugs.

Transport Canada's Marine Safety Management System Regulations (SOR/2024-133) require a documented SMS on most commercial vessels; the last group (Class 5) must comply by **July 2, 2027**. Keelson finds an operator's class and deadline, drafts a tailored SMS manual, and keeps the records the rules expect: drills, crew familiarization, checks, incident reports, maintenance and the annual review. It works offline on a phone.

## What's here

| Path | What it is |
| --- | --- |
| [`OWNER-BRIEF.md`](OWNER-BRIEF.md) | **Everything about Keelson**: the law (classes, deadlines, where it applies), the market, what the product does and doesn't do yet, money, risks, glossary |
| [`PLAYBOOK.md`](PLAYBOOK.md) | **How to run it as a hands-off owner**: who does what, pricing, company setup, build list, the marine partner, channels, support, monthly routine |
| [`research/market.md`](research/market.md) | The evidence: the regulation, market size from Transport Canada's registry, competitors, rejected ideas, sources |
| `app/page.tsx` | Landing page with the free class finder |
| `app/app/page.tsx` → `components/KeelsonApp.tsx` | The app: setup, Today (what's due), Boat & crew, Hazards, Manual, Records |
| `components/Manual.tsx` | The generated SMS manual (prints to PDF) |
| `lib/classify.ts` | Vessel class and deadline logic |
| `lib/library.ts` | Starting hazards, procedures and checklists — **must be reviewed by a marine expert before selling** |
| `lib/store.ts` | On-device storage, sample vessel, due-item logic |
| `public/sw.js` | Offline cache |
| `PRODUCT.md`, `DESIGN.md` | Product brief and design system |

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. To build the static site (output in `out/`):

```bash
npm run build
```

Any static host can serve `out/`.

## Accounts and email reminders

Server code lives in `netlify/functions` (one file per API route) and `netlify/lib`. Data is stored in Netlify Blobs: `keelson-users` (accounts), `keelson-data` (each account's records), `keelson-misc` (sessions, reset links, sign-in attempts) `keelson-signoffs` (crew sign-off links) and `keelson-photos` (photos on records). Photos are also kept on the device in IndexedDB, and backup files include them.

| Route | What it does |
| --- | --- |
| `POST /api/signup`, `/api/login`, `/api/logout` | Accounts (email + password, scrypt-hashed, 60-day session cookie) |
| `GET /api/me` | Who's signed in |
| `GET/PUT /api/state` | Load and save an account's records |
| `PATCH/POST/DELETE /api/account` | Reminder setting, resend confirmation, delete account |
| `POST /api/forgot`, `/api/reset` | Password reset by email |
| `GET /api/verify`, `/api/unsubscribe` | Links in emails |
| `GET/POST /api/signoffs` | The master's crew sign-off links: list, create, cancel, mark imported |
| `GET/PUT/DELETE /api/photo?id=` | Photos on records (JPEG/PNG/WebP up to 2.5 MB, checked by their first bytes; private to the account) |
| `GET/POST /api/sign?t=` | Public: the crew member opens and signs a sign-off link (the token is the key; only its hash is stored) |
| `reminders` (scheduled, 15:30 UTC daily) | Sends reminder emails |

Environment variables on the Netlify site:

| Variable | Status |
| --- | --- |
| `KEELSON_SECRET` | Set (random; signs email links) |
| `RESEND_API_KEY` | **Not set.** Needed to send any email |
| `KEELSON_FROM_EMAIL` | **Not set.** e.g. `Keelson <reminders@yourdomain.ca>` |

### Switching on email

1. Buy a domain (e.g. `keelson.ca`).
2. Create a free account at resend.com, add the domain, and add the DNS records it gives you.
3. In Netlify → Site configuration → Environment variables, add `RESEND_API_KEY` and `KEELSON_FROM_EMAIL`, then redeploy.

Until then, accounts and sync work; reminder emails, email confirmation and password reset stay off, and the app says so.

## Live site

**https://keelson-sms.netlify.app** (Netlify site `keelson-sms`, free version, no accounts or payments yet).

To redeploy after changes, build and upload `out/`:

```bash
npm run build
```

```bash
npx netlify-cli deploy --no-build --dir out --functions netlify/functions --prod
```

Or drag the `out` folder onto the site's Deploys page in Netlify. `netlify.toml` holds the build settings if the site is later linked to this repo (base directory `keelson`).

Note: new sites on this Netlify team default to "team login required". Keelson's site has it switched off so anyone with the link can open it.

## Status

Working prototype. Data stays on the device (no accounts yet), there are no payments, and the safety content is a draft that has not yet been reviewed by a marine professional. Legal statements were checked against the regulation text (SOR/2024-133) in November 2026. See PLAYBOOK.md section 4 for the build list before charging customers.

Keelson is not affiliated with or endorsed by Transport Canada.

## Keeping data in Canada

By default the server stores accounts, records, photos and sign-offs in Netlify Blobs, which is in the United States. To keep them in Canada, create an S3-compatible bucket in a Canadian region (AWS `ca-central-1` Montreal or `ca-west-1` Calgary), make an access key limited to that bucket, and set these on the Netlify site:

| Variable | Example |
| --- | --- |
| `KEELSON_S3_ENDPOINT` | `https://s3.ca-central-1.amazonaws.com` |
| `KEELSON_S3_REGION` | `ca-central-1` |
| `KEELSON_S3_BUCKET` | the bucket name |
| `KEELSON_S3_KEY` / `KEELSON_S3_SECRET` | the access key |

Every store switches over at once (`netlify/lib/kv.mts`). Data already in Netlify Blobs is not copied: switch before the first customers, or copy it across first. Then change the "Where is my information kept?" answer on the home page to say Canada. The functions themselves still run on Netlify's servers in the United States; the data is stored in Canada.

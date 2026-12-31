# Deploying Keelson

## The short version
```bash
scripts/deploy.sh          # build, check, free preview, test the preview
scripts/deploy.sh --prod   # the same, then go live and test the live site
```
Every check must pass before it goes live. The checks use a throwaway account that is deleted at the end.

## Netlify credits (free plan)
- 300 credits a month. **A production deploy costs 15.** Preview deploys are free.
- Test on previews, then do **one** production deploy per batch of changes.
- In December 2026 the account ran out; Netlify paused production deploys until the next billing cycle, which starts **January 13, 2027**.
- If the separate operational credits run out, the live site is suspended. Don't spend them on deploys.

## Ready to go live (waiting on credits)
Everything since the last production deploy (December 25, 2026), all tested on previews:
- New pricing: $300/year or $30/month per vessel; Fleet of 5 $1,200/year; Fleet of 10 $2,000/year.
- Stripe subscriptions and paid plans (keys needed, see below).
- Word export of the manual and inspection pack.
- Client files for consultants.
- The help centre at /help/, with search, 29 articles and a contact form.
- Storage that can move to Canada (off until switched on).
- Password field style fix.

## Site settings (Netlify → Site configuration → Environment variables)
| Variable | What it does | Status |
| --- | --- | --- |
| `KEELSON_SECRET` | Signs links in emails | Set |
| `KEELSON_OWNER_EMAIL` | The account allowed to read help centre messages at /help/inbox/ | Needed |
| `RESEND_API_KEY`, `KEELSON_FROM_EMAIL` | Turns on all emails (reminders, password reset, verification) | Needs a domain |
| `KEELSON_SUPPORT_EMAIL` | Where help centre messages are emailed | Needs email set up |
| `KEELSON_S3_*` | Moves storage to Canada (see README) | Optional |
| `KEELSON_STRIPE_KEY` | Turns on card payments (Stripe secret key, or a restricted key) | Needed for payments |
| `KEELSON_STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret, so renewals, cancellations and payments reach Keelson | Needed for payments |
## Turning on Stripe payments (owner, about 15 minutes)
Do this **before** the next production deploy, because variables only take effect at a deploy.
1. Finish Stripe's identity check (photo ID) so payouts are switched on.
2. In Stripe, Settings → Business: set the business name to Keelson, the website to the Keelson site, the description to "Safety management software for small commercial boats", and the statement descriptor to KEELSON.
3. Settings → Billing → Customer portal: turn it on and allow customers to cancel and update payment methods. Save.
4. Developers → API keys: create a **restricted key** with write access to Checkout Sessions, Customers, Subscriptions, Invoices (read is enough) and Customer portal. Copy it.
5. In Netlify (Site configuration → Environment variables), add `KEELSON_STRIPE_KEY` with that key. Mark it secret. Don't paste it anywhere else.
6. Stripe → Developers → Webhooks → Add endpoint: `https://keelson-sms.netlify.app/api/billing/webhook` (or the new domain later), events `checkout.session.completed`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`.
7. Copy the endpoint's **Signing secret** (whsec_…) into Netlify as `KEELSON_STRIPE_WEBHOOK_SECRET`.
8. If the domain changes later, add a new webhook endpoint for it.

How it works: the price is worked out on the server, Stripe takes the card, and the plan turns on once Keelson has checked the payment with Stripe. Every plan is a subscription that renews on its own until the customer cancels under Manage billing (Stripe's page). A cancelled plan stays on to the end of the paid period. Deleting a Keelson account cancels its subscription. Free: drafting and preview. Paid: issuing, printing and Word, the inspection pack, records, photos, crew sign-off, and reminder emails and calendar. The sample vessel is always unlocked.

Changing a variable takes effect at the next deploy.

## After going live
- Open https://keelson-sms.netlify.app/#pricing and check it shows $300.
- Then the outreach emails in Gmail drafts can go out.

## Domain (decided December 28, 2026; not bought yet)
- **Chosen: keelsonsms.ca.** Buy it once a few people are interested. Register it at Namecheap in the owner's name, with no add-ons.
- keelson.ca is taken: registered through Namecheap on March 24, 2026, expires March 24, 2027, parked. The registrant is listed as "Keelson". Check the trademark before building more on the name.
- Once bought: add the domain to the Netlify site and switch its nameservers to Netlify DNS. Set `KEELSON_SITE_URL`. Forward hello@keelsonsms.ca to the owner's inbox. Add Resend's DNS records and set `RESEND_API_KEY` and `KEELSON_FROM_EMAIL` (e.g. reminders@keelsonsms.ca). Set `KEELSON_SUPPORT_EMAIL` and `KEELSON_OWNER_EMAIL`. Then update the links in the overview PDF and the email templates.
- **Until then, no emails go out:** no reminder emails, password-reset emails or email confirmations. Records, the manual, crew sign-off and the help centre all work. Help centre messages are saved, and Claude can read them on request.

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
- New pricing: $300/year or $30/month per vessel; Fleet $1,500/year for up to 10.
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

Changing a variable takes effect at the next deploy.

## After going live
- Open https://keelson-sms.netlify.app/#pricing and check it shows $300.
- Then the outreach emails in Gmail drafts can go out.

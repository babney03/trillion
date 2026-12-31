# Missed-call assistant

Calls the owner misses are forwarded here. It asks what is wrong, texts the owner the answers, rings them when it is urgent, and texts callers who hang up without a word.

- `flow.js`: everything it says and asks, by trade. Change wording here first.
- `worker.js`: the phone side. Twilio carries calls and texts; Cloudflare runs the code.
- `test.mjs`: `npm install`, then `npm test`. Runs the real code against a stand-in phone company. Run it after every change.
- `demo/`: the sample page. Publish it together with `flow.js`, so it always shows the real conversation.

## Who pays
Nothing is bought until a customer has paid. The customer opens the Twilio account in their business's name, with their card, and invites us to it. The number is theirs and Twilio bills them directly. Show the sample page to sell it. No real call has been made through this system yet: run step 6 in full with the first customer before their phone is forwarded, and promise no start date until texting is registered.

## Setting up a client
`templates/customer/customer.sh assistant` does steps 2 to 5 below, and `--connect` checks the number, account and texting approval. The steps are kept for doing it by hand.

Each customer with their own Twilio account gets their own copy running, with only their keys in it: add `--name missed-call-<client>` to every `wrangler` command below.

1. In Twilio, upgrade the account (trial numbers are shared, so a trial can't keep one for us), then buy a local number that has voice and SMS. Register it for business texting, which can take days. Until that is approved texts may be blocked, and the assistant rings the owner instead.
2. Fill in a copy of `clients.example.json`. It holds real phone numbers and this repository is public, so keep it elsewhere.
3. In Cloudflare, deploy with `npx wrangler deploy`, then add three secrets: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `CLIENTS` (the whole JSON on one line).
4. On the Twilio number, all as HTTP POST: a call comes in `/voice`, call status changes `/status`, a message comes in `/sms`.
5. Set the number's "primary handler fails" to a TwiML Bin that asks the caller to try again shortly.
6. Test by calling the Twilio number: a normal job, an emergency, a gas smell, silence, and hanging up. Listen to every line.
7. Only then have the owner turn on "forward when unanswered or busy" with their phone company. Call their normal number to confirm it, and check whether the caller's own number comes through.

If several clients ever share one Twilio account, they can share one running copy, with one entry per number. Notes are deleted after 30 days.

## Running cost (US dollars, Twilio's Canada price pages, December 2026)
Number $1.15 a month. Each question $0.02, calls in $0.0085 a minute, spoken words $0.0032 per 100 characters, texts $0.0083 a part plus carrier fees. A finished call comes to about $0.20. Cloudflare's free plan covers this volume.

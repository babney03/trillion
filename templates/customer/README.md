# One customer, from yes to live

`customer.sh` does each step. Customer details live in a separate **private** repository, `trades-customers`, cloned beside this one (or set `CUSTOMERS`). It holds `me.json` (name, address, prices, payment links by country, our Cloudflare account id), `agreement.html`, the owner's guide, and a folder per customer. Nothing from it belongs in this public repository.

| Command | What it does |
|---|---|
| `customer.sh new "Company" --contact "Name" --us --site --assistant` | Makes the agreement PDF and a private form link, and prints their payment links. Use `--ca` for Canada; leave out what they didn't buy. |
| `customer.sh pull "Company"` | Brings in their answers and photos, drafts `site.json` and `clients.json`, and lists what's missing. |
| `customer.sh site "Company"` | Builds, checks and puts up a review copy that search engines skip. |
| `customer.sh site "Company" --live` | Puts it on their own address, in their own Cloudflare account. |
| `customer.sh assistant "Company" --line "+1..."` | Starts their own missed-call assistant and says where the owner's two Twilio keys go. |
| `customer.sh assistant "Company" --connect` | Joins it to their Twilio number and says what isn't ready. |
| `customer.sh done "Company" signed` | Notes a step done by hand: `signed`, `paid`, `tested`, `forwarded`. |
| `customer.sh status` | Everyone's next step. |
| `customer.sh off "Company"` | Takes the form link, answers and review copy offline. `--assistant` switches that off too. |

`customer.sh form` puts the customer form online again after a change to `form/`. Run `node test.mjs` after changing `draft.mjs`.

## Before a site goes to the owner
- Read `site.json` from top to bottom. `draft.mjs` leaves out claims the owner didn't tick, but extra services, reviews and requests are only printed as notes: add them by hand.
- Only real reviews, word for word. Look once at the pictures in the customer's `shots/`.

## Going live
- The owner adds their domain to their own free Cloudflare account, checks that their email settings came across, and invites us. Our `CLOUDFLARE_API_TOKEN` has to be a *user* token for all accounts; an account token (`/user/tokens/verify` refuses it) only reaches our own.
- `--live` stops if the domain isn't ready, shows what it would replace, and leaves email settings alone. It has not been run on a real domain yet: watch the first one closely.
- Quote requests go through the owner's own Web3Forms key (free, 250 a month). Send one real request after going live.

## Keys
Nobody pastes a password or key into a chat, the form or a repository. The owner's Twilio keys go straight into Cloudflare. The Web3Forms key is the exception: it's public by design and sits in the page.

# Working on client websites

The owner sells these sites and wants several per 5-hour usage limit, so keep each one cheap.
Target: at most half of what the first 3D plumber site took; a site on an existing template should take far less.

## One sample per trade, not one per company
Every plumbing company gets the same sample (`clients/demo-plumber`), which says it is only a sample and that anything can be changed or added. Do not build a sample for each prospect. Build a real site only after an owner says yes.

## A new customer
Follow `templates/customer/README.md`: `customer.sh` makes the agreement and form link, drafts the site from their answers, publishes it and sets up the assistant. Customer details stay in the private `trades-customers` repository. Attach it with `add_repo` and clone it beside this one if it isn't there. Never ask for passwords or keys in chat.

## Another plumbing or heating client
1. Copy `clients/demo-plumber/site.json` to the new client's folder and edit it: business, colours, van lettering, film text, services, towns, questions, hours. For a live site set `"demo": false`, `url` and `form.key` (`customer.sh pull` does this). This repository is public: keep real client folders outside it.
2. Run `templates/home-services/make.sh <client folder>`. It builds, redraws the stills and runs every check.
3. Look at the pictures it names once, fix what is wrong, publish.

Leave `site/`, `model/` and `assets/` alone. No new modelling or lighting is needed.

## Another trade that fits the house (electrician, roofer, HVAC, painter)
Reuse the model and the page. Change the film text, camera stops (`SHOT` in `site/scene.js`) and markers first; add an object to `model/house.py` only when the story needs it.

## Missed-call assistant
`templates/missed-call` is one system for every client. A new client is a few private settings, never a changed copy of the code. Buy nothing for a client until they have paid; they open the Twilio account and pay for it themselves. Follow its README, and run `npm test` after any change.

## A new 3D scene, or a change to the house
- Agree the look with the owner from one quick picture (`bake.py preview`) before going further.
- Get every shape right on cheap previews. Check all sides, day and evening, for gaps and for surfaces sharing a plane (they turn black).
- Then run the full lighting once. The first site paid for it several times over by finding faults afterwards.

## Always
- Start each site in a new session: a long conversation makes every later step cost more.
- Put several views in one contact sheet instead of opening many pictures. Chain long jobs into one background command.
- No sub-agents, and no paid image or video credits, unless the owner asks.
- Cut waste, not quality: the checks still run every time.

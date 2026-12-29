# Keelson: the owner's brief

Everything you need to know about Keelson in one place: what it is, the law behind it, who buys it, what the product does today, what it doesn't do yet, how it makes money, and how you can own it without running it day to day.

How to run it is in [`PLAYBOOK.md`](PLAYBOOK.md). The research and sources are in [`research/market.md`](research/market.md).

Live site: **https://keelson-sms.netlify.app**

---

## 1. Keelson in 60 seconds

- **What it is:** software that builds and keeps the safety management system (SMS) Canadian law now requires on small commercial boats: workboats, aquaculture boats, water taxis, tour and fishing-charter boats, small tugs.
- **Why anyone pays:** it's the law. The smallest boats (Class 5) must have a documented SMS when their grace period ends on **July 2, 2027**. Penalties for companies reach $250,000 for the most serious violations.
- **How it works:** the operator answers plain questions about the boat and the work. Keelson drafts a tailored SMS manual, then keeps the records that prove the system is used: drills, crew sign-offs, checks, incident reports, maintenance and the yearly review. It works on a phone with no signal.
- **Price:** free to draft. $30 per vessel per month, or $300 per vessel per year. Fleet of 5: $1,200 a year. Fleet of 10: $2,000 a year, $200 for each vessel after 10.
- **Market:** Transport Canada counts 16,143 vessels in scope, owned by 6,137 businesses and governments. That covers the whole country, not just BC.
- **Competition:** consultants who charge by the job, a $1,099 PDF manual, and an app built for New Zealand and Australia. No Canadian software.
- **Your role:** owner. You sell to the first customers yourself; after that, marine schools and trainers bring new customers in. You maintain and improve the product with Claude, and a marine partner supplies the expertise.

---

## 2. The law, explained

### What it is
The **Marine Safety Management System Regulations**, SOR/2024-133, made under the **Canada Shipping Act, 2001**. They were registered June 17, 2024 and came into force when published, on **July 3, 2024** (section 608). Transport Canada enforces them. Its guide to complying is called **TP 15566**.

### Where it applies: all of Canada, yes including the East Coast
It's a federal law about **Canadian vessels**, so it applies by type of boat, not by province. It covers the Atlantic and Pacific coasts, the St. Lawrence, the Great Lakes, the Arctic, and commercial boats on lakes and rivers in every province and territory.

Registered small commercial vessels by region (Transport Canada registry, January 2026):

| Region | Vessels |
| --- | --- |
| British Columbia | 5,570 |
| Ontario | 4,104 |
| Quebec | 3,274 |
| Atlantic (NL 2,358, NS 864, NB 454, PE 248) | 3,924 |
| Prairies (AB 995, MB 731, SK 183) | 1,909 |
| North (NT 160, YT 97, NU 37) | 294 |
| **Total** | **19,076** |

Quebec matters: selling there means offering French.

### Why it exists
Small commercial boats have had serious accidents for decades, and the Transportation Safety Board kept recommending that small operators be made to run proper safety systems. Big international ships have had to since the 1990s, under the ISM Code. These regulations bring the same idea down to small Canadian boats.

### Who has to comply: the classes
Every Canadian commercial vessel falls into a class (section 1):

| Class | Who | What it needs | Deadline |
| --- | --- | --- | --- |
| 1 | International ships under SOLAS | International certificates | Already in force |
| 2 | 500 gross tonnes or more, or passenger vessels 24 m+ certified for 50+ passengers | SMS plus Transport Canada certificates | Grace ended 2025–2026 |
| 3 | 24 m or longer | SMS plus certificates | Grace ended 2025–2026 |
| 4 | Under 24 m and **over 15 GT**, or **15 GT or less carrying passengers or towing** | SMS plus a Canadian Document of Compliance and Safety Management Certificate; evaluate the SMS at least every 12 months and keep results 5 years | Grace ended 2025–2026 |
| 5 | **15 GT or less**, everything else (workboats, aquaculture, survey, crew boats…) | SMS only, kept on board and shown on request, with procedures for improving it | **Grace ends July 2, 2027** |

Keelson's sweet spot is Class 4 vessels of 15 GT or less (small passenger boats and tugs) and Class 5.

Two details to know:
- **Small passenger boats and tugs (Class 4, 15 GT or less):** the regulation gives Class 4 vessels certificates. Transport Canada's own explanations describe a simpler declaration process for this group. Keelson tells these operators to confirm the steps with Transport Canada.
- **Class 5 is lighter than people think.** No certificate, no fixed review interval, and no record-keeping period in the regulation. Records are still the operator's proof that the system is real, and Transport Canada's guide recommends keeping them. Keelson never claims more than the law says.

### Who is left out (section 7)
- Fishing vessels covered by the Fishing Vessel Safety Regulations, which have their own rules.
- Pleasure craft.
- Human-powered boats.
- Unpowered vessels carrying no people, oil or chemicals.
- Special-purpose vessels.

A boat taking **paying sport-fishing guests is a passenger vessel**, not a fishing vessel, so it is covered.

### What an SMS must contain
For small vessels (sections 402–404 and 500):
1. A safety and environmental protection policy.
2. Instructions and procedures for complying with the law.
3. Who has what authority, and how people communicate.
4. How accidents and failures to follow the system are reported.
5. Emergency procedures.
6. How the system is reviewed and improved.

It also covers checking equipment, seaworthiness and stability, voyage planning, and responding to accidents, equipment failures and pollution.

### New vessels
The grace periods only applied to boats registered by July 3, 2024. A boat registered later must comply from the start. Around 1,300–1,800 small commercial vessels register every year, so demand doesn't stop after 2027.

### Penalties and enforcement
- **Penalties:** the regulations added 72 new administrative penalties. For companies, the most serious reach $250,000. For individuals they are much lower.
- **Enforcement:** Transport Canada can ask to see the SMS at any time, and it checks small vessels through inspections and its Small Vessel Compliance Program.

### What Transport Canada thinks it costs
Transport Canada's own impact statement estimates, in labour time:
- **Developing an SMS:** about $558 for a Class 5 ship manager, $837 for Class 4.
- **Maintaining it:** about $977 per ship manager per year, plus $279 per vessel.

So a one-boat operator spends roughly $1,250 a year of their own time keeping it going. Keelson's $300 a year is pitched as doing that work for them, for about a quarter of that.

---

## 3. The customers

| Kind of operator | Typical class | What they care about |
| --- | --- | --- |
| Workboats, aquaculture and crew boats, survey and dive boats | Class 5 (or 4 if over 15 GT) | Getting it done before July 2027 without hiring anyone |
| Water taxis, tour, whale-watching, fishing-charter boats | Class 4 (small passenger) | Already late; want to be inspection-ready |
| Small tugs and towboats | Class 4 | Already late; towing adds hazards |
| Governments, First Nations guardian programs, search-and-rescue societies | Mixed | Buy through procurement; a later segment |

What they're like: working mariners, often older and paper-first, on phones at the dock with poor signal. They trust people they know. That's why Keelson is built for the phone, works offline, prints to paper, and leans on marine partners for trust.

---

## 4. What Keelson does today

**Landing page** (keelson-sms.netlify.app):
- A free class finder: answer 2–4 questions and get your class, deadline and what you need.
- The rule in plain words, how Keelson works, what's in the manual, pricing and FAQs.
- Footer: based out of Calgary, Alberta.

**The app** (keelson-sms.netlify.app/app/):

| Screen | What it does |
| --- | --- |
| **Setup** | Vessel name, number, type, size, the work it does, the ship manager. A sample vessel lets anyone look around first. |
| **Today** | Everything overdue and due soon in one list: drills, crew sign-offs and certificate expiries, documents and equipment, open reports, the yearly review, an out-of-date manual, the Class 5 deadline, backups. Mark items done right there. "Add to my calendar" puts every due date in the phone's calendar with alerts two weeks and one day ahead. Quick-log buttons and a built-in help guide. |
| **Boat** | **Your vessels** (add, switch, remove; each boat has its own manual, hazards, records and due dates, with crew and policy shared); vessel details; **documents and equipment** (registration, insurance, inspections, permits, beacon registration, flares, extinguishers, lifejackets, liferaft, EPIRB, first aid, CO alarm, engine, steering, towing and lifting gear), each labelled as required by law, maker's interval, date on the document or good practice; ship manager, safety policy, crew and their certificates, drill frequency, backups. |
| **Hazards** | A hazard register built from the work the boat does, each hazard rated for likelihood and severity, with controls you can edit. |
| **Manual** | The full SMS manual, generated from all of the above, with its own revision history per vessel. Print it or save it as a PDF. **Inspection pack:** one document with the manual, every record for a chosen period, documents and equipment, and crew certificates, ready to hand an inspector. |
| **Records** | Drills (with a 12-month table), crew familiarization, pre-departure checks, incident and non-conformity reports, maintenance, yearly reviews. Print any list. |

**How it's built:** a Next.js web app that works offline after the first visit, hosted on your Netlify account.

**Accounts and reminders:** operators can create a free account (email and password). Their records then save to the account automatically, sync across phones and computers, and survive a lost phone; edits made with no signal sync when the connection returns. A daily job emails reminders (two weeks before, the day before, the day of, and a Monday round-up) once email is switched on. Accounts, records and sessions are stored in Netlify Blobs (United States); passwords are hashed with scrypt; sign-ins lock for 15 minutes after 10 wrong passwords. Without an account, data stays on the device.

**Design:** modelled on the fire-and-safety plan posted on a vessel, readable in sunlight, with a low-glare night mode.

---

## 5. What it doesn't do yet

Be clear-eyed about these. They're the gap between a strong prototype and a product people pay for.

1. **The safety content hasn't been reviewed by a marine professional yet.** That's the job for Jason or another consultant, and it comes before any sale.
2. **Email isn't switched on yet.** Accounts and sync work, but reminder emails, email confirmation and password reset need an email service (Resend) and your own domain. See "Switching on email" in the README.
3. **No payments.** The prices are shown but there's no checkout.
4. **No receipts yet** (they come with payments).
5. **No French.** Needed before selling in Quebec.
6. **No crew logins yet.** One account can run several boats, but crew can't sign things on their own phones yet.
7. **No terms of service or privacy policy reviewed by a lawyer.**
8. **The name "Keelson" isn't trademark-checked,** and there's no own domain yet.

Items 2, 3, 4, 6 and the help centre are build work for you and Claude. Items 1 and 7 need outside professionals.

---

## 6. Competition

| Option | Price | Weakness Keelson exploits |
| --- | --- | --- |
| Marine consultants (e.g. Broadwater Marine) | ~$1,950 to set up, ~$900/year to maintain, $125/hour for audits | Limited by their hours; Jason says he has more enquiries than time |
| Lerus PDF manual | $1,099 once | A static document; keeps no records; written before the rules were final |
| Sea-Flux (NZ/AU/UK) | Quote | Not built for Canada |
| Doing it yourself with Transport Canada's guide | Free | Hours of work, and most operators stall on the records |

**Keelson's edge:** Canadian, built for these exact classes, phone-first, keeps the records, and costs less than a consultant. The best position isn't to beat consultants but to **work with them**: Keelson does the routine, and they do the expert work.

---

## 7. Money

### Pricing
| Plan | Price |
| --- | --- |
| Draft | Free |
| Keeper, monthly | $30 per vessel per month |
| Keeper, yearly | $300 per vessel per year (saves $60) |
| Fleet of 5 | $1,200 per year for up to 5 vessels. Also works for consultants (separate client files) |
| Fleet of 10 | $2,000 per year for up to 10 vessels; $200 for each vessel after 10 |

Hands-on help and audits come from independent consultants, who bill operators directly. An expert-review add-on comes later, once there's a partner to send people to.

**One honest note on price:** $300 a year is a third of a consultant's yearly maintenance package ($900) and about a quarter of Transport Canada's own cost estimate for a one-boat operator (about $1,250 of their time). It was cut from $800 in December 2026 after finding MaritimePlus, Canadian SMS software at $250 a year for one boat and $800 for ten. Keelson is a little more for one boat but does more (see research/market.md); the Fleet plan answers their fleet pricing. Watch two groups: one-boat Class 5 operators, whose legal duties are light and who may only want a one-time manual, and fleets, where per-boat pricing adds up fast. Fleet pricing is the first change to consider if those groups push back.

### Revenue scenarios
At $300 per vessel per year (monthly payers bring in $360; fleets less per boat):

| Paying vessels | Share of Transport Canada's 16,143 | Revenue per year |
| --- | --- | --- |
| 100 | 0.6% | $30,000 |
| 500 | 3% | $150,000 |
| 1,000 | 6% | $300,000 |
| 2,500 | 15% | $750,000 |

Referral fees to schools, trainers and partners (say 20% of the first year on customers they send) come out of this.

### Costs
- **Running the product:** hosting near $0 to start; a database and email later, about $50–100/month; Stripe about 2.9% + 30¢ per payment.
- **One-time:** an expert content review, about $1,000–2,500; a lawyer for terms and privacy, about $500–1,500.
- **Ongoing:** liability insurance, about $1,000–2,000/year.

---

## 8. Owning it without running it

You want to own Keelson, not spend your days with skippers. Here's how that works, and what it honestly takes.

**The model:** the product does the work, partners supply the marine knowledge, and you run the business behind it.

| Job | Who does it |
| --- | --- |
| Product, site, upgrades, fixes | You + Claude |
| Safety content accuracy | Marine partner (paid review, then yearly updates) |
| "Is my boat Class 4?", "Is this procedure right for my boat?" | Marine partner, or Transport Canada |
| Hands-on set-up and audits | Marine partner, paid by the operator |
| Finding customers | You at the start (calls and emails), then marine schools and trainers as the main source, plus consultants, associations, insurance brokers and website content |
| Sign-up, onboarding, billing, cancellations | The app and Stripe, automatically |
| Product and billing questions | Help guide in the app, then a support inbox with saved replies (later a part-time assistant) |
| Contracts, money, final decisions | You |

**Your time:** roughly 5–8 hours a week for the next 2–3 months while it gets built and partners are signed, then about 2–4 hours a week.

**What still needs the owner, rarely:**
- Signing partner agreements.
- Approving content changes.
- Big decisions on money and pricing.
- Rare escalations, like a serious complaint or a letter from a lawyer or regulator. You forward the marine side to your partner and the legal side to a lawyer.

Nobody can make it zero, but this keeps it small.

---

## 9. Risks to know

| Risk | How it's handled |
| --- | --- |
| Content is wrong and someone relies on it | Expert review before selling; "draft, you're responsible" wording; terms of service; liability insurance |
| Owning a safety-compliance business you don't know | A trusted marine partner, plus the built-in help, so you're never the one answering a skipper's technical question |
| The partner becomes a competitor | Written agreement: Keelson owns the content and the customers' accounts; no exclusivity at first; keep a second consultant in reserve |
| Price feels high | Clear proof it saves the work; partner endorsement; yearly plan saves $60; Fleet plan for 5+ boats |
| Transport Canada publishes free templates | Templates aren't the product; the records, reminders and inspection-ready printouts are |
| The rush ends after July 2027 | Yearly subscriptions, about 1,300–1,800 new vessels a year, and Class 4 operators who are already late |
| Lost phone, lost records | Backup reminder now; cloud accounts next |

---

## 10. Words you'll hear

| Term | Meaning |
| --- | --- |
| SMS | Safety management system: the written system plus proof it's used |
| MSMSR | The Marine Safety Management System Regulations (SOR/2024-133) |
| TP 15566 | Transport Canada's guide to complying |
| Ship manager | The person or company legally responsible for the SMS |
| DPA | Designated person ashore: an on-land safety contact |
| GT | Gross tonnage, a measure of a vessel's size (on its registration) |
| CDOC / CSMC | The Class 4 certificates: Canadian Document of Compliance and Canadian Safety Management Certificate |
| Non-conformity | Something not done the way the system says, recorded with its cause and fix |
| Internal review / evaluation | A yearly check of the whole system |
| SVCP | Transport Canada's Small Vessel Compliance Program |
| TSB | Transportation Safety Board, which investigates accidents |
| SOLAS / ISM Code | International ship-safety rules this idea comes from |

---

## 11. Where everything lives

| What | Where |
| --- | --- |
| Live site | https://keelson-sms.netlify.app (Netlify site `keelson-sms`) |
| Code | `keelson/` in your GitHub repo `babney03/trillion`, branch `claude/bold-johnson-5c7e87` |
| How to run the business | `keelson/PLAYBOOK.md` |
| Research and sources | `keelson/research/market.md` |
| Safety content (what the expert reviews) | `keelson/lib/library.ts` |
| Class rules logic | `keelson/lib/classify.ts` |
| Product and design notes | `keelson/PRODUCT.md`, `keelson/DESIGN.md` |

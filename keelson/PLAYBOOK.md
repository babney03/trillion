# Keelson playbook: owning it without running it

This is how to run Keelson as an owner who doesn't deal with skippers. The product does the work, a marine partner supplies the expertise, and you run the business behind it with Claude.

What Keelson is, the law, and the market are in [`OWNER-BRIEF.md`](OWNER-BRIEF.md). Sources are in [`research/market.md`](research/market.md).

---

## 1. Who does what

| Job | Who | How |
| --- | --- | --- |
| Product, site, fixes, upgrades | **You + Claude** | Sessions like this one. Most changes take an hour or less. |
| Safety content accuracy | **Marine partner** | A paid review before launch, then a yearly check when the rules or guidance change. |
| Technical questions from operators ("Is my boat Class 4?", "Is this procedure right for my boat?") | **Marine partner** | Support passes them on; the partner answers or bills the operator for real work. |
| Hands-on set-up and audits | **Marine partner** | Booked and paid by the operator directly. |
| Finding customers | **You first, then schools and trainers** | You sell to the first customers by phone and email. After that, marine schools and trainers become the main source, with consultants, associations, insurance brokers and website content alongside. |
| Sign-up, onboarding, billing, cancellations | **The product** | Self-serve app, built-in help, Stripe checkout and customer portal. |
| Product and billing questions | **Support inbox** | Saved replies at first (about 15 minutes a day at most), later a part-time assistant. |
| Contracts, money, final decisions | **You** | A monthly routine (section 8). |

**Your time:** about 5–8 hours a week for the next 2–3 months while the product is finished and partners are signed, then about 2–4 hours a week.

**What will still need you, rarely:** signing partner agreements, approving content changes, pricing decisions, and the odd escalation (a serious complaint, a refund dispute, a letter from a lawyer or Transport Canada). For those you forward the marine side to your partner and the legal side to a lawyer. You never have to answer a technical boat question yourself.

---

## 2. Money

### Pricing
| Plan | What they get | Price (CAD, + tax) |
| --- | --- | --- |
| **Draft** | Class finder and full draft manual, preview only | Free |
| **Keeper, monthly** | Issue and print the manual, all records, reminders | **$30 / vessel / month** |
| **Keeper, yearly** | The same, paid once a year | **$300 / vessel / year** (saves $60) |
| **Fleet of 5** | Keeper for up to 5 vessels, yearly; also for consultants with several clients | **$1,200 / year** |
| **Fleet of 10** | Keeper for up to 10 vessels, yearly | **$2,000 / year**, then $200 per extra vessel |

Keelson sells software only. Set-up help and audits come from independent consultants, who bill operators directly. An expert-review add-on comes later, once a marine partner is signed and there's someone to send customers to.

**Founding offer (optional):** the first 25 vessels lock in $300 a year for as long as they stay subscribed, even if the price goes up later, in exchange for feedback and permission to quote them. It wins your first customers without cutting the price.

**Watch for pushback** from one-boat Class 5 operators (light legal duties, may only want a one-time manual) and from fleets (per-boat pricing adds up). The Fleet plans ($1,200 for up to 5, $2,000 for up to 10) already answers fleets; for one-boat Class 5 operators, lean on the reminders and records, not the manual.

### Partner money
- **A school, trainer or partner sends you a customer:** pay a referral fee of 20% of that customer's first year (for example, $60 on a $300 yearly plan, $300 on a Fleet plan).
- **You send the partner work:** the partner keeps their full fee for set-up and audits. It's their reward for answering escalated questions quickly. If you'd rather, take a 10–15% referral fee instead.
- **The content review:** a fixed fee agreed upfront (budget $1,000–2,500), then a small yearly fee for updates.

### What it costs to run
| Item | Cost |
| --- | --- |
| Hosting (Netlify) | $0 to start |
| Database, accounts and email, once added | about $50–100/month |
| Stripe | about 2.9% + 30¢ per payment |
| Domain and business email | about $20/year + $10/month |
| Expert content review | about $1,000–2,500 once, then yearly updates |
| Lawyer for terms and privacy | about $500–1,500 once |
| Liability insurance (E&O) | about $1,000–2,000/year, get quotes |

### Revenue at $300 per vessel per year
| Paying vessels | Revenue / year |
| --- | --- |
| 100 | $30,000 |
| 500 | $150,000 |
| 1,000 | $300,000 |
| 2,500 | $750,000 |

Monthly payers bring in more ($360 a year), fleets less per boat; referral fees come out of these figures.

---

## 3. Set up the company

None of these needs the product to be finished.

1. **Check the name.** Search "Keelson" in the [Canadian Trademarks Database](https://ised-isde.canada.ca/cipo/trademark-search/srch) and check domains (`keelson.ca`, `getkeelson.ca`). If it's taken in software or marine, pick another name now. Renaming the product takes Claude minutes.
2. **Register the business in Alberta.** As a sole proprietor, register a trade name through an Alberta registry agent (roughly $60–100). Incorporating separates the business from you personally, and is worth it once revenue is real or before you take on partner agreements and safety-related liability. An accountant can tell you when.
3. **Get a CRA business number and sort out sales tax.** You must register for GST/HST once taxable sales pass $30,000 over four consecutive quarters. Selling software across Canada means charging tax based on where the customer is (HST in Ontario and the Atlantic provinces), and BC, Saskatchewan, Manitoba and Quebec can require provincial sales tax registration once your sales there pass their thresholds. Ask an accountant once; Stripe Tax can calculate it automatically.
4. **Open a business bank account.**
5. **Open a Stripe account.** Claude will connect it when the payment step is built.
6. **Set up bookkeeping:** Wave (free) or QuickBooks.
7. **Get liability insurance quotes.** You're selling a safety-compliance tool.
8. **Book a lawyer** for terms of service, a privacy policy, and the partner agreement.
9. **Get a domain and a support email address** (e.g. `support@keelson.ca`) so customers never see your personal email.

---

## 4. Finish the product before charging

In order:

1. **Expert content review.** The partner reviews everything in `lib/library.ts` (hazards, procedures, checklists) and the class wording in `lib/classify.ts` against TP 15566 and the regulation. Claude applies their changes. The partner's name and review date go on the site, with their permission.
2. **Accounts and cloud sync,** so records survive a lost phone and crew can share a vessel.
3. **Stripe checkout and customer portal.** Customers pay, upgrade, switch monthly/yearly, update cards and cancel themselves. No emails to you.
4. **Automatic emails:** receipts, drill and certificate reminders, the yearly review, and a monthly backup nudge.
5. **Help centre and support inbox.** The in-app help guide exists; add a public help page and a contact form that goes to the support address.
6. **Terms of service and privacy policy,** reviewed by your lawyer.
7. **Later:** French (before Quebec), fleet accounts for ship managers with several boats, photos and signatures on records.

Claude can build items 2–5 once you have a Stripe account and a support email. The rest needs your partner and your lawyer.

---

## 5. The marine partner

The partner is the person who knows boats so you don't have to. Jason Caple (Broadwater Marine, Victoria) has said he's very interested.

**What the partner does**
- Reviews and approves the safety content, once now and yearly after.
- Answers the technical questions support passes on.
- Offers set-up help and audits to Keelson customers who want a human, billed by them.
- Sends Keelson the small operators he doesn't have time for.

**What Keelson does for the partner**
- Sends him paying work he doesn't have to find.
- Takes the drafting and record-keeping off his hands, so he can serve more clients at a higher rate.
- Pays referral fees for customers he sends.

**Put it in writing** (your lawyer can turn this into a short agreement):
- Keelson owns the product, the content and the customer accounts, including any content the partner improves. The partner can be credited as reviewer.
- Fees: the review price, the referral percentages, and response times for escalated questions (for example, two business days).
- No exclusivity at first, on either side.
- The partner carries his own professional liability insurance.
- Nobody implies Transport Canada approval.

**Keep a second partner in reserve,** such as another consultant on Transport Canada's list or Safer Ocean Systems in Nanaimo, so Keelson never depends on one person.

**No equity at the start.** Pay for work and referrals. If a partner becomes central over a year or two, you can revisit a small advisor stake then.

---

## 6. Getting customers

Two phases: **you sell to the first customers**, then **marine schools and trainers become the engine** that brings new operators in without you.

### Phase 1: you, for the first 25 or so vessels

The point of selling yourself at the start isn't volume. It's to learn what operators say, what they object to, and what makes them pay, so the schools and trainers later have a proven offer to pass on.

- **Who to contact:** small operators whose business phone and email are listed on Google Maps or their websites. Water taxis, tour and fishing-charter boats, small tug companies and aquaculture services in BC; lake tour and work boats in Alberta.
- **How:** a short call or email with the class finder link, then the founding offer ($300 a year, locked in) to close. No set-up calls: if they want hands-on help, point them to an independent consultant.
- **What to write down after each conversation:** boat type and class, whether they've started, who's helping them, their reaction to the price, and why they said yes or no.
- **When to stop:** after about 25 paying vessels, or once the same objections keep coming up and you know the answers. Then hand the offer to the channels below.

**Phone opener:**

> "Hi, is this [business]? My name's Braxton, I'm calling from Keelson in Calgary about the new safety management system rules for small commercial boats. Have you sorted that out for your boats yet? … I built a tool that works out your class and deadline in about thirty seconds, free. Can I text you the link?"

Text the link, stay on the line while they try it, and let the class finder do the talking. Common objections and answers are at the end of this section.

### Phase 2: schools and trainers bring new customers

Every new commercial operator has to take courses: Small Vessel Operator Proficiency (SVOP), Marine Emergency Duties (MED), first aid, and in some schools a course on writing an SMS. That puts training schools in front of every new operator, right when they're setting up a business. Transport Canada publishes a list of recognized training institutions; that list is your pipeline.

**The offer to schools and trainers:**
- Every student gets a free Keelson draft and a discount code (for example, 20% off their first year).
- The school earns 20% of each student's first year when they sign up (about $60 on a yearly plan), paid quarterly.
- Keelson supplies a one-page handout and a 5-minute slide for instructors: "What the SMS rules mean for your boat, and a free way to start."
- Instructors teaching SMS development can use Keelson as a hands-on tool in class.

**Where to start:** schools close to your first customers. In BC, Western Maritime Institute (Ladysmith and Surrey, which already teaches an SMS development course) and Safer Ocean Systems (Nanaimo and North Vancouver). Then schools in Atlantic Canada, Ontario and Quebec as the product grows (Quebec needs French first).

**What makes it work:** a school only promotes something its students thank it for. Keep the student experience excellent: a free draft that's genuinely useful, clear pricing, and no pressure.

### Alongside, all the way through

1. **Marine consultants.** Jason already has more enquiries than he can handle. Every consultant on Transport Canada's list is a possible referral partner on the same 20% terms.
2. **Associations.** Groups for tugs and towing, aquaculture, tourism, sport fishing and whale watching. Offer a member discount and a short newsletter article.
3. **Marine insurance brokers.** Insurers want safer clients. Ask brokers to mention Keelson to small commercial policyholders, for a referral fee.
4. **Website content.** Claude can write plain answers to what operators search for ("Do I need an SMS for my water taxi?", "What is a Class 5 vessel?", "MSMSR deadline July 2027"). The free class finder turns readers into sign-ups.
5. **A commission-only sales rep (later),** ideally from the marine world, paid 20–25% of each customer's first year, if you want someone else making calls once Phase 1 ends.

**Not yet:** paid ads, until you know which message converts.

**Canada's anti-spam law (CASL):** B2B email to a publicly listed business address is generally allowed when it's relevant to their work and they haven't said "no unsolicited messages". Every email must name the business, include a mailing address, and offer a working opt-out. Keep a do-not-contact list.

### Outreach email (sent from the support address)

> Subject: [Boat type] and the July 2027 SMS deadline
>
> Hi [Name],
>
> Under Transport Canada's Marine Safety Management System Regulations, [boat type] like yours need a documented safety management system when the grace period ends on July 2, 2027.
>
> Keelson makes that simple: it drafts the manual from a few questions and keeps the records on your phone, even offline. Find your class and deadline free: https://keelson-sms.netlify.app
>
> Keelson · Calgary, Alberta · [mailing address]
> Reply "no thanks" and we won't email again.

### Objections and answers

| They say | You say |
| --- | --- |
| "I'll just use Transport Canada's guide myself." | "You can. The guide tells you what to include; Keelson writes it for your boat and keeps the records. Try the free draft and compare." |
| "I already paid a consultant." | "Keep the manual. Keelson keeps the drills, sign-offs and reviews that prove it's in use, and reminds you when they're due." |
| "I'm too small for this." | "Class 5 is exactly the small boats: 15 tonnes or less. That's who the 2027 deadline is for." |
| "Is this approved by Transport Canada?" | "No software is. Transport Canada doesn't approve SMS tools or consultants. Keelson is built on its guide and the regulation, and you review and sign it." |
| "I run a fishing boat." | "Fishing vessels under the Fishing Vessel Safety Regulations are excluded. If you take paying guests, though, it's a passenger vessel and it's covered." |
| "I'm not good with phones." | "It works like filling in a form, prints everything for the binder, and the help guide walks you through it. If you'd rather have someone sit with you, an independent consultant can." |
| "$300 is a lot." | "A consultant charges about $1,950 to set it up and $900 a year to maintain it, and Transport Canada estimates the work at about $1,250 a year of your own time. Keelson does it for $300, or $30 a month if you'd rather not commit." |

**Never exaggerate** inspections, fines or deadlines. In a small industry, trust is the whole business.

---

## 7. Support without you

| Question type | Who answers | How |
| --- | --- | --- |
| How do I use the app, print the manual, back up? | The built-in help guide, then support with saved replies | Most never reach the inbox |
| Billing, refunds, cancellations | The Stripe customer portal, then support | Customers do it themselves |
| "Which class is my boat?", "Is this procedure right?" | Marine partner | Support forwards with the customer's permission |
| Legal or Transport Canada interpretation | Transport Canada or a lawyer | Support replies with Transport Canada's contact; Keelson doesn't give legal advice |
| Serious complaint, dispute, lawyer or regulator letter | You | Rare; forward to partner or lawyer as needed |

Promise replies within two business days. When the inbox needs more than 15 minutes a day, hire a part-time virtual assistant to work from the saved replies.

---

## 8. Your monthly routine (about 1–2 hours)

1. **Look at the numbers** (below).
2. **Skim the support inbox tags:** what are people stuck on? Ask Claude to fix the top issue in the product or help guide.
3. **Partner check-in:** referrals both ways, questions answered, anything in the content that needs updating.
4. **Approve and deploy** any product changes with Claude.
5. **Quarterly:** ask Claude to check Transport Canada's bulletins and TP 15566 for changes, and have the partner confirm any content updates.

### Numbers to watch
- **Paying vessels and yearly revenue,** the two headline numbers.
- **Free drafts started, and how many become paid.**
- **Activation:** % of new paying vessels that issue revision 1 within 7 days.
- **Use:** records logged per vessel per month. Zero means they're about to cancel.
- **Renewals** at the one-year mark, and monthly cancellations.
- **Where customers came from,** so you know which partner or channel to double down on.
- **Support load:** emails per week, and the top three reasons.

---

## 9. Risks

| Risk | What to do |
| --- | --- |
| Content is wrong and someone relies on it | Expert review before selling, "draft, you're responsible" wording, terms of service, liability insurance |
| You own a safety business you don't know | A written partner agreement and the support routing in section 7, so you never answer technical questions |
| The partner becomes a competitor or walks away | You own the content and accounts; keep a second partner; no exclusivity |
| $300 a year feels high for a one-boat operator | Show it saves the work, carry the partner's endorsement, offer the yearly saving and the founding offer; add fleet pricing if fleets push back |
| Transport Canada publishes free templates | The product is the records, reminders and inspection-ready printouts, not the template |
| The rush ends after July 2027 | Yearly plans, 1,300–1,800 new vessels a year, Class 4 operators already late, and expansion to fleets and French |
| Lost phone, lost records | Backup reminders now; cloud accounts next |
| Support grows faster than expected | Saved replies, then a part-time assistant; fix the causes in the product |

---

## 10. How it scales

**Stage 1: 0 → 100 vessels.** One marine partner, training schools and associations, website content. You and Claude finish accounts, payments and emails.

**Stage 2: 100 → 500 vessels.**
- A second and third marine partner in other regions (Atlantic, Ontario/Great Lakes).
- A part-time support assistant.
- A commission-only rep from the marine world.
- French version for Quebec.
- Incorporate, with an accountant.

**Stage 3: 500 → 2,000 vessels.**
- A partner network across Canada.
- Fleet accounts for ship managers with many boats.
- Insurer partnerships.
- Public-sector fleets through procurement.
- Consider hiring an operations manager so the business runs without you entirely.

**Stage 4: beyond.** Fishing vessels (about 13,000 small ones, under their own safety rules), larger Class 4 vessels, and other countries with similar rules where there's a clear edge. A business like this becomes interesting to marine software companies and insurers as an acquisition.

**The rule for spending:** spend only on what removes the current bottleneck: credibility first (the expert review), then automation (payments, emails), then people (support, sales) once revenue pays for them.

---

## 11. What not to do

- Don't claim Transport Canada approval.
- Don't give legal advice, and don't let support improvise technical answers; route them to the partner.
- Don't claim more than the law says (Class 5 has no fixed review interval or record period).
- Don't build features nobody has asked for twice.
- Don't buy ads before 25 paying vessels.
- Don't use fear in marketing.
- Don't sell in Quebec in English only.
- Don't give away equity early.

---

## 12. Your next 7 days

- [ ] Read `OWNER-BRIEF.md` once.
- [ ] Reply to Jason and book the call (Claude can draft it).
- [ ] Check the Keelson name and domain.
- [ ] Register the business name and open a business bank account.
- [ ] Open a Stripe account and set up a support email address.
- [ ] Ask Claude to build accounts, payments and automatic emails.
- [ ] Start a list of 30 operators to call for the founding offer once payments work (section 6, Phase 1).

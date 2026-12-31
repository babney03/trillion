// The help centre: every article, in one place. Pages under /help/ are built
// from this at build time, and the search on /help/ runs over it.
//
// Rules for writing here: plain words, short steps, the exact names of the
// buttons in the app. Never say more than the regulation does, and never say
// Keelson is approved by Transport Canada.

export type Block = string | { steps: string[] } | { list: string[] } | { note: string };

export interface Article {
  slug: string;
  cat: CatKey;
  title: string;
  summary: string;
  body: Block[];
  related?: string[];
  keywords?: string; // everyday words people search with
}

export type CatKey = "start" | "rules" | "manual" | "records" | "crew" | "inspect" | "fleet" | "account" | "plans" | "fix";

export const categories: { key: CatKey; title: string; blurb: string }[] = [
  { key: "start", title: "Getting started", blurb: "Your first session, the class finder, and using it on the boat." },
  { key: "rules", title: "The rules", blurb: "What the regulations ask of small vessels, in plain words." },
  { key: "manual", title: "Your manual", blurb: "Drafting, hazards, issuing revisions, printing and Word." },
  { key: "records", title: "Records and reminders", blurb: "What to log, due dates, reminders and the yearly review." },
  { key: "crew", title: "Crew", blurb: "Crew lists, certificates and sign-off on their own phones." },
  { key: "inspect", title: "Inspections", blurb: "The inspection pack and what to have ready." },
  { key: "fleet", title: "Fleets and clients", blurb: "More than one boat, and separate files for consultants." },
  { key: "account", title: "Account and data", blurb: "Signing in, syncing, backups and where your data is kept." },
  { key: "plans", title: "Plans and pricing", blurb: "What's free and what the plans cost." },
  { key: "fix", title: "Something's not right", blurb: "Fixes for the common problems, and who to ask." },
];

export const articles: Article[] = [
  /* ── Getting started ─────────────────────────────────────────── */
  {
    slug: "start-here",
    cat: "start",
    title: "Start here: your first 20 minutes",
    summary: "From opening the app to a draft manual you can read.",
    body: [
      "You don't need an account to start. Everything you enter is saved on your phone or computer as you go.",
      {
        steps: [
          "Open the app at keelson-sms.netlify.app/app and answer the questions about your boat and the work it does.",
          "In Boat, check the vessel details, add your crew, and fill in who is responsible (the ship manager).",
          "In Hazards, read each hazard Keelson suggested. Change the ratings and controls so they match your boat, and add anything missing.",
          "In Manual, read the whole draft. Change anything that isn't how your boat really works by editing your answers, crew or hazards.",
          "When it's right, issue revision 1. Print it or save it as a PDF, and keep a copy on board.",
        ],
      },
      "After that, Keelson is mostly about the Today screen: it shows what's due, and you log things as they happen.",
      { note: "Want to look around first? On the first screen, choose \u201cOr look around with a sample vessel\u201d. Everything in the sample is made up. Choose \u201cStart my own\u201d when you're ready." },
    ],
    related: ["class-finder", "drafting", "issue-revision"],
  },
  {
    slug: "class-finder",
    keywords: "class 4 class 5 4b deadline tonnage length",
    cat: "start",
    title: "Find your vessel's class and deadline",
    summary: "Which class your boat is in decides what you need and by when.",
    body: [
      "The class finder on the home page asks what the boat does, its gross tonnage, its length and how many passengers it carries. It's free and needs no account.",
      { list: [
        "Class 5: 15 GT or less, under 24 m, not carrying passengers and not a tug. Most small workboats. A documented SMS is needed by July 2, 2027.",
        "Class 4B: 15 GT or less and carrying 12 or fewer passengers, or a small tug or towboat.",
        "Class 4: over 15 GT and under 24 m, or 15 GT or less carrying more than 12 passengers.",
        "24 m or longer: Class 2 or 3. Keelson isn't built for these; talk to a marine consultant.",
      ] },
      "A boat registered after July 3, 2024 had no grace period, so its SMS was needed from the start (within 6 months of registration for Class 5).",
      { note: "The class finder is a guide, not a legal decision. If your boat sits on a boundary, confirm with Transport Canada." },
    ],
    related: ["what-the-rules-require", "is-my-boat-covered"],
  },
  {
    slug: "no-signal",
    keywords: "offline signal reception install home screen app",
    cat: "start",
    title: "Using Keelson on the water with no signal",
    summary: "It keeps working offline once you've opened it with signal.",
    body: [
      "Open the app once while you have signal. After that it keeps working with none: you can read the manual, log drills and checks, and take photos.",
      "Everything saves on the phone as you go. If you're signed in, it saves to your account the next time you have signal. The badge at the top shows \u201cOffline\u201d or \u201cSaved to your account\u201d.",
      { steps: [
        "To put Keelson on your home screen on an iPhone: open it in Safari, tap Share, then \u201cAdd to Home Screen\u201d.",
        "On Android: open it in Chrome, tap the menu, then \u201cAdd to Home screen\u201d or \u201cInstall app\u201d.",
      ] },
      "Crew sign-off links and reminder emails need signal, because they go through your account.",
    ],
    related: ["account-and-sync", "backups"],
  },

  /* ── The rules ───────────────────────────────────────────────── */
  {
    slug: "what-the-rules-require",
    keywords: "law regulation legal requirement deadline sms",
    cat: "rules",
    title: "What the SMS rules require",
    summary: "The Marine Safety Management System Regulations, for small vessels.",
    body: [
      "The Marine Safety Management System Regulations (SOR/2024-133) came into force on July 3, 2024. They're federal, so they apply on every coast and on inland waters across Canada.",
      "A safety management system (SMS) is a written description of how you run the boat safely, plus the records that show you actually do it: your policy, your hazards and how you control them, your procedures and emergency drills, maintenance, reporting, and how you improve over time.",
      "For Class 5 vessels:",
      { list: [
        "A documented SMS, kept on board and shown to Transport Canada when asked. Most Class 5 vessels need it by July 2, 2027.",
        "A named ship manager responsible for it.",
        "Procedures for improving it over time.",
        "No certificate to apply for. The regulations set no fixed review interval or record-keeping period for Class 5, but your drill and check records are your proof the system is in use.",
      ] },
      "For Class 4 vessels:",
      { list: [
        "A documented SMS in use on board.",
        "Compliance documents from Transport Canada.",
        "An evaluation of the SMS at least every 12 months, with the results kept for at least 5 years.",
      ] },
      "Keelson drafts the system around Transport Canada's guide for small vessels (TP 15566). You review it, change it to fit your boat and sign it off, and you remain responsible for it.",
      { note: "This is a plain-words summary, not legal advice. The regulation itself is at laws-lois.justice.gc.ca (SOR/2024-133)." },
    ],
    related: ["class-finder", "is-my-boat-covered", "who-to-ask"],
  },
  {
    slug: "is-my-boat-covered",
    cat: "rules",
    title: "Is my boat covered?",
    summary: "Pleasure craft, fishing boats, charters and big vessels.",
    body: [
      { list: [
        "Pleasure craft: not covered. If the boat is ever used for hire or for work, it becomes a commercial vessel and is covered.",
        "Fishing vessels up to 24.4 m and 150 GT: not covered by these regulations. They fall under the Fishing Vessel Safety Regulations instead.",
        "Sport-fishing charters with paying guests: covered. A boat carrying paying guests is a passenger vessel, not a fishing vessel.",
        "Workboats, water taxis, tour boats, tugs and service boats: covered.",
        "Vessels 24 m or longer: covered, as Class 2 or 3, with a certificate. Keelson isn't built for these.",
      ] },
      "Not sure? Use the class finder on the home page, then confirm with Transport Canada if your boat is close to a boundary.",
    ],
    related: ["class-finder", "what-the-rules-require"],
  },

  /* ── Your manual ─────────────────────────────────────────────── */
  {
    slug: "drafting",
    cat: "manual",
    title: "Draft your SMS manual",
    summary: "How Keelson builds the manual from your answers.",
    body: [
      "The manual is built from what you enter in Boat (the vessel, the work it does, the crew, the ship manager and policy) and in Hazards. Change those and the manual changes with them.",
      "It covers: ship manager and vessel, safety and environmental policy, crew and communication, the hazard register, operating procedures, emergency procedures, drills and familiarization, maintenance, reporting, the internal review, and document control.",
      "Procedures for towing, lifting, diving or passengers are only added if you say the boat does that work.",
      { steps: [
        "Fill in Boat as fully as you can. Blank fields show as gaps in the manual.",
        "Go through every hazard in Hazards.",
        "Read the draft in Manual from top to bottom, slowly. It's your system, so it has to describe how your boat really works.",
      ] },
      { note: "Keelson doesn't write anything with AI. Every line comes from a fixed library based on Transport Canada's guide, then fitted to your answers." },
    ],
    related: ["hazards", "issue-revision", "print-and-word"],
  },
  {
    slug: "hazards",
    keywords: "risk assessment rating likelihood severity",
    cat: "manual",
    title: "Check your hazard register",
    summary: "Rate each hazard and set controls that match your boat.",
    body: [
      "Keelson suggests hazards for your boat and your work: person overboard, cold water, fire, flooding, collision, grounding, weather, fuelling, slips and fatigue, plus ones for towing, lifting and passengers if you do that work.",
      "Each hazard has a likelihood and a severity, each from 1 (lowest) to 5 (highest). Multiplied together they give the risk: 12 or more is high, 6 to 11 is medium.",
      { steps: [
        "Open Hazards and go through each one.",
        "Change the likelihood and severity to fit your boat and where you work.",
        "Edit the controls so they say what you actually do. Delete controls you don't use; add ones you do.",
        "Add any hazard that's missing. If you change the work the boat does in Boat, use the option to add the hazards for the new work.",
      ] },
    ],
    related: ["drafting", "issue-revision"],
  },
  {
    slug: "issue-revision",
    cat: "manual",
    title: "Issue your manual and keep it up to date",
    summary: "Revisions, and what to do when something changes.",
    body: [
      "A draft becomes your manual when you issue it. Each issue is a numbered revision with a date, who issued it and what changed.",
      { steps: [
        "Open Manual and read the draft.",
        "Under \u201cIssue revision 1\u201d, enter who is issuing it and what changed (\u201cFirst issue\u201d the first time).",
        "Choose \u201cIssue rev 1\u201d, then print it or save it as a PDF for the boat.",
      ] },
      "If you change anything the manual is built from after issuing it, such as a crew member or a hazard, Today shows \u201cUpdate your manual\u201d, because the copy on board no longer matches. Issue a new revision and replace the copy on board.",
      "Do this at least once a year as part of your internal review, even if nothing changed.",
    ],
    related: ["yearly-review", "print-and-word"],
  },
  {
    slug: "print-and-word",
    keywords: "pdf printer print docx microsoft edit",
    cat: "manual",
    title: "Print, save as PDF, or open in Word",
    summary: "A copy for the binder, or an editable Word file.",
    body: [
      "In Manual, choose \u201cPrint or save as PDF\u201d. To save a PDF, pick \u201cSave as PDF\u201d as the printer.",
      "Choose \u201cDownload for Word\u201d for an editable Word file of the manual. The inspection pack has an \u201cOpen in Word\u201d button too.",
      "Edits made in Word stay in that file. They don't come back into Keelson. To change the manual Keelson keeps, change your answers, crew or hazards in the app and issue a new revision.",
      { note: "On a phone, the Word file goes to your downloads. Open it with Word, Google Docs or Pages." },
    ],
    related: ["issue-revision", "inspection-pack"],
  },

  /* ── Records and reminders ───────────────────────────────────── */
  {
    slug: "what-to-log",
    cat: "records",
    title: "What to log, and when",
    summary: "Drills, familiarization, checks, maintenance, reports and reviews.",
    body: [
      "Records are your proof that the system is used, not just written. Log them in Records, or from \u201cLog something now\u201d on Today.",
      { list: [
        "Drills: each drill you run, who took part, and what you learned. Today reminds you when one is due.",
        "Familiarization: each new crew member shown the boat, its equipment and its emergency procedures. They can sign it on their own phone.",
        "Checks: pre-departure checks and other routine checks.",
        "Maintenance: work on the vessel and its equipment.",
        "Reports: every incident, injury, hazardous situation or near miss, with its cause and what you changed.",
        "Reviews: the yearly internal review of the whole system.",
      ] },
      "Any record can carry photos (a defect, a flare label, a repair) and a signature drawn with your finger.",
    ],
    related: ["add-a-record", "reminders", "yearly-review"],
  },
  {
    slug: "add-a-record",
    cat: "records",
    title: "Add a record, with photos and a signature",
    summary: "Logging something takes under a minute.",
    body: [
      { steps: [
        "Go to Records and pick the kind: Drills, Familiarization, Checks, Reports, Maintenance or Reviews.",
        "Choose \u201cNew \u2026 record\u201d. The date is filled in for today.",
        "Fill in what happened and who was there.",
        "Add up to 6 photos if they help. Keelson shrinks them so they don't fill your phone.",
        "Sign in the box with your finger if you want a signature on the record.",
        "Save it.",
      ] },
      "Photos are kept on your phone. If you're signed in, they're also saved to your account, so they show up on your other devices and in backups.",
      "Deleting a record deletes its photos too.",
    ],
    related: ["what-to-log", "backups"],
  },
  {
    slug: "reminders",
    keywords: "notifications alerts alarm email remind",
    cat: "records",
    title: "Reminders: what's tracked and how you're told",
    summary: "Today, email reminders and your phone's calendar.",
    body: [
      "Keelson tracks drills, crew certificates, and everything in \u201cDocuments and equipment\u201d on the Boat screen: flares, fire extinguishers, lifejackets, liferaft, EPIRB, insurance, registration, inspections and servicing.",
      "There are three ways to be reminded:",
      { list: [
        "Today: everything overdue or coming up, at the top of the app.",
        "Email: with a free account and reminders turned on, Keelson emails you 14 days before something is due, the day before, and on the day, plus a Monday round-up of everything overdue or due within 30 days. Nothing is sent on quiet weeks.",
        "Your phone's calendar: on Today, choose \u201cAdd to my calendar\u201d to add every due date with alerts two weeks and one day ahead. Download it again after you change dates.",
      ] },
      "To turn email reminders on or off, go to Boat, then \u201cAccount and reminders\u201d. Every reminder email also has a link to turn them off.",
    ],
    related: ["due-dates", "account-and-sync"],
  },
  {
    slug: "due-dates",
    keywords: "expiry expire expired flares liferaft epirb extinguisher lifejacket insurance registration service",
    cat: "records",
    title: "Set due dates for equipment and documents",
    summary: "Enter the date from the tag or label once, and Keelson keeps track.",
    body: [
      { steps: [
        "Go to Boat and find \u201cDocuments and equipment\u201d.",
        "For each item, enter the date from the document, tag or label: when the flares expire, when the liferaft is due for service, when the insurance renews.",
        "Add items that apply to your boat from the list below it, and remove ones that don't.",
        "When you replace or service something, choose \u201cMark done\u201d. Keelson logs it in Records as proof and sets the next due date.",
      ] },
      "Crew certificates are tracked from the crew list in Boat.",
    ],
    related: ["reminders", "crew-list"],
  },
  {
    slug: "yearly-review",
    cat: "records",
    title: "The yearly internal review",
    summary: "A check of the whole system, once a year.",
    body: [
      "Once a year, step back and check the whole system: are the procedures still right, are drills happening, what did incidents teach you, what needs to change?",
      { steps: [
        "Go to Records, then Reviews, and start a new review. Keelson gives you a checklist to work through.",
        "Note what you found and what you'll change.",
        "Make the changes in the app, then issue a new revision of the manual in Manual.",
      ] },
      "Class 4 vessels must evaluate the SMS at least every 12 months and keep the results for 5 years. Class 5 has no fixed interval in the regulations, but a yearly review is good practice and good proof.",
    ],
    related: ["issue-revision", "what-the-rules-require"],
  },

  /* ── Crew ────────────────────────────────────────────────────── */
  {
    slug: "crew-list",
    cat: "crew",
    title: "Add crew and their certificates",
    summary: "Who's on board, their roles, and when their tickets expire.",
    body: [
      { steps: [
        "Go to Boat, then Crew.",
        "Add each person with their role (for example master or deckhand).",
        "Add their certificates with expiry dates: SVOP, Marine First Aid, MED and others.",
      ] },
      "The crew list goes into the manual. Certificates show up on Today when they're about to expire, and in the inspection pack.",
    ],
    related: ["crew-signoff", "reminders"],
  },
  {
    slug: "crew-signoff",
    keywords: "deckhand new crew familiarisation familiarization link text",
    cat: "crew",
    title: "Crew sign-off on their own phones",
    summary: "Send a link; they read, tick and sign; the record files itself.",
    body: [
      "Every new crew member has to be shown the boat, its safety equipment and its emergency procedures. Keelson lets them confirm it on their own phone.",
      { steps: [
        "Walk the new crew member through the boat first. The link confirms the familiarization; it doesn't replace it.",
        "In Boat, under Crew, choose \u201cSend sign-off link\u201d next to their name.",
        "Send it with \u201cText it\u201d, \u201cShare\u201d or \u201cCopy link\u201d.",
        "They open it, read the safety policy, the equipment list and the emergency procedures, tick each line, type their name and sign with a finger.",
        "The signed familiarization record shows up in Records on its own, with their signature.",
      ] },
      "You need a free account for this. Each link works once and expires after 30 days. If it expires, send a new one.",
    ],
    related: ["for-crew", "crew-list"],
  },
  {
    slug: "for-crew",
    keywords: "crew deckhand signature sign link",
    cat: "crew",
    title: "For crew: signing your sign-off link",
    summary: "Your skipper sent you a link. Here's what to do.",
    body: [
      "Your skipper uses Keelson to keep their safety system. The link they sent you confirms you've been shown the boat.",
      { steps: [
        "Open the link on your phone. You don't need an account or an app.",
        "Read the safety policy, the safety equipment and the emergency procedures for the boat.",
        "Tick each line only if it was really covered. If something wasn't, ask your skipper before you sign.",
        "Type your full name and sign in the box with your finger.",
      ] },
      "That's it. Your skipper sees it right away. The link only works once, so if you need to change something, ask them for a new one.",
    ],
    related: ["crew-signoff"],
  },

  /* ── Inspections ─────────────────────────────────────────────── */
  {
    slug: "inspection-pack",
    keywords: "inspector audit transport canada show binder",
    cat: "inspect",
    title: "Prepare an inspection pack",
    summary: "Everything an inspector asks for, in one document.",
    body: [
      { steps: [
        "Go to Manual and find \u201cInspection pack\u201d.",
        "Pick the period the records should cover. The last 12 months is the default.",
        "Choose \u201cPrepare the pack\u201d.",
        "Choose \u201cPrint or save as PDF\u201d, or \u201cOpen in Word\u201d.",
      ] },
      "The pack has four parts: the current manual, every record in the period (drills, familiarization, checks, reports, maintenance, reviews) with photos and signatures, your documents and equipment with their dates, and your crew with their certificates.",
    ],
    related: ["inspection-day", "print-and-word"],
  },
  {
    slug: "inspection-day",
    keywords: "inspector audit visit transport canada",
    cat: "inspect",
    title: "Getting ready for an inspection",
    summary: "What to have on board and how to show it.",
    body: [
      "Under the regulations, a Class 5 SMS must be kept on board and shown to Transport Canada when asked. What an inspector looks at is up to them, but the system is meant to be in use, not just written down.",
      { list: [
        "The current issued manual, printed or on a phone or tablet.",
        "Records that show it's used: drills, crew familiarization, checks, maintenance and reports.",
        "Equipment and documents in date.",
        "Crew who know the emergency procedures.",
      ] },
      "Keelson's inspection pack puts all of the paperwork in one place. Keelson can't tell you how an inspection will go, and it doesn't replace an inspector's or a consultant's judgement.",
    ],
    related: ["inspection-pack", "who-to-ask"],
  },

  /* ── Fleets and clients ──────────────────────────────────────── */
  {
    slug: "more-than-one-boat",
    keywords: "fleet vessels boats several multiple",
    cat: "fleet",
    title: "More than one boat",
    summary: "Each vessel gets its own manual, records and due dates.",
    body: [
      { steps: [
        "Go to Boat and choose \u201cAdd another vessel\u201d.",
        "Name it and say what it does.",
        "Switch between vessels at the top of the screen.",
      ] },
      "Each boat has its own manual, hazards, records and due dates. The crew list, ship manager and safety policy are shared across your vessels.",
      "Removing a vessel removes its records and revisions too, so save a backup first.",
    ],
    related: ["client-files", "pricing"],
  },
  {
    slug: "client-files",
    keywords: "consultant manager clients operators customers",
    cat: "fleet",
    title: "Client files for consultants and managers",
    summary: "Keep a separate file for every operator you look after.",
    body: [
      "If you set up or keep the SMS for several operators, give each one their own file: their own company, ship manager, crew, vessels and records, with nothing mixed between them.",
      { steps: [
        "Go to Boat and choose \u201cSet up client files\u201d. What you have now becomes your first client.",
        "Choose \u201cAdd a client\u201d, enter their company and their first vessel.",
        "Switch clients at the top of the screen.",
      ] },
      { list: [
        "Reminder emails cover every client, with each boat labelled by client.",
        "Crew sign-off links land in the right client's records, even when another client is open.",
        "\u201cDownload file\u201d saves one client's file on its own. They can restore it in their own Keelson under Backup.",
      ] },
    ],
    related: ["more-than-one-boat", "pricing", "backups"],
  },

  /* ── Account and data ────────────────────────────────────────── */
  {
    slug: "account-and-sync",
    keywords: "login log in sign in sync another phone tablet computer laptop",
    cat: "account",
    title: "Create an account and use more than one device",
    summary: "Free, and it keeps your records safe if you lose your phone.",
    body: [
      "You can use Keelson without an account; everything stays on that device. A free account adds three things: your records are saved to your account, you can sign in on any phone or computer, and you can get email reminders and send crew sign-off links.",
      { steps: [
        "Go to Boat, then \u201cAccount and reminders\u201d.",
        "Choose \u201cCreate account\u201d, enter your email and a password of at least 8 characters.",
        "Leave \u201cEmail me when things are coming due\u201d ticked if you want reminders.",
      ] },
      "If the account is new, the records already on your device go into it. On another device, choose \u201cSign in\u201d and they appear.",
      { note: "Keelson keeps one copy per account. If a device and your account both have records, the one changed most recently is kept and replaces the other. If a device has records you haven't saved to your account, save a backup file before you sign in on it." },
      "The badge at the top tells you where things stand: \u201cSaved to your account\u201d, \u201cSaving to your account\u2026\u201d, \u201cOffline\u201d (it'll catch up later) or \u201cSaved on this device only\u201d (not signed in).",
    ],
    related: ["backups", "your-data", "forgot-password"],
  },
  {
    slug: "backups",
    keywords: "lost phone new phone broken phone dropped restore copy export",
    cat: "account",
    title: "Backups, and moving to a new phone",
    summary: "A file with everything in it, photos included.",
    body: [
      "If you're signed in, your records are already saved to your account. A backup file is a second copy you keep yourself, and it's the only copy if you don't use an account.",
      { steps: [
        "Go to Boat, then Backup, and choose \u201cSave backup file\u201d. It goes to your downloads, photos included.",
        "Keep a copy somewhere off the boat: email it to yourself or put it in cloud storage.",
        "To restore it on another device, choose \u201cRestore from file\u201d and pick the file.",
      ] },
      "Without an account, save a backup at least once a month.",
      { note: "Restoring replaces what's on that device with what's in the file." },
    ],
    related: ["account-and-sync", "your-data"],
  },
  {
    slug: "your-data",
    keywords: "privacy private secure security stored canada united states",
    cat: "account",
    title: "Where your data is kept",
    summary: "On your device, and in your account if you have one.",
    body: [
      "Your records are always kept on your phone or computer, so the app works with no signal.",
      "If you create a free account, they're also saved to your account, stored with our hosting provider, Netlify, in the United States. Crew sign-offs and photos are kept the same way.",
      "Keelson never sells your information. Without an account, nothing leaves your device.",
      "Your account is protected by your password. Sign-off links work once and expire after 30 days.",
    ],
    related: ["delete-account", "backups"],
  },
  {
    slug: "forgot-password",
    keywords: "reset login can't sign in locked out",
    cat: "account",
    title: "Forgot your password",
    summary: "Reset it by email.",
    body: [
      { steps: [
        "Go to Boat, then \u201cAccount and reminders\u201d, and choose \u201cSign in\u201d.",
        "Choose \u201cForgot password?\u201d, enter your email and choose \u201cSend reset link\u201d.",
        "Open the email and follow the link to set a new password. Check your junk folder if it doesn't arrive in a few minutes.",
      ] },
      "Your records are safe while you do this. They're still on your device and in your account.",
    ],
    related: ["account-and-sync"],
  },
  {
    slug: "delete-account",
    keywords: "close cancel remove erase",
    cat: "account",
    title: "Delete your account",
    summary: "Removes your account and everything saved in it.",
    body: [
      { steps: [
        "Save a backup file first if you might want your records again (Boat, then Backup).",
        "Go to Boat, then \u201cAccount and reminders\u201d, and choose \u201cDelete my account\u201d.",
        "Enter your password and confirm.",
      ] },
      "This deletes your account, your saved records, your photos and your crew sign-off links from Keelson's servers. It can't be undone.",
    ],
    related: ["backups", "your-data"],
  },

  /* ── Plans and pricing ───────────────────────────────────────── */
  {
    slug: "pricing",
    keywords: "cost price prices subscription pay payment billing money how much",
    cat: "plans",
    title: "Prices and plans",
    summary: "Free to draft. $300 a year per boat. $1,200 for up to 5, $2,000 for up to 10.",
    body: [
      "Prices are in Canadian dollars, before GST.",
      { list: [
        "Draft: free. Find your class, answer the questions, and preview your full manual. No account needed.",
        "Keeper, yearly: $300 per vessel per year. Issue and print your manual, keep every record, have crew sign off on their own phones, and get reminders for everything that comes due.",
        "Keeper, monthly: $30 per vessel per month. The same, and you can cancel any month.",
        "Fleet of 5: $1,200 per year for up to 5 vessels.",
        "Fleet of 10: $2,000 per year for up to 10 vessels, then $200 for each vessel after 10.",
        "Consultants can use either Fleet plan for their clients' boats.",
      ] },
      "Hands-on help setting up, or an audit on board, comes from independent marine consultants, who charge separately.",
    ],
    related: ["paying", "more-than-one-boat", "client-files"],
  },
  {
    slug: "paying",
    keywords: "pay card stripe renew renewal receipt invoice billing plan cancel expired ended subscription",
    cat: "plans",
    title: "Paying, renewing and cancelling",
    summary: "Pay by card through Stripe. Plans renew on their own; cancel any time.",
    body: [
      { steps: [
        "Create a free account, or sign in. Your plan is tied to your account, so it works on every device you sign in to.",
        "Go to Boat, then Your plan.",
        "Choose a plan and how many vessels. Keelson points out if another plan is cheaper for your number of boats.",
        "Tap Subscribe and pay on Stripe's secure page. Keelson never sees your card.",
        "Stripe sends you back to Keelson, and your plan turns on. Stripe emails you a receipt.",
      ] },
      "Your plan renews on its own each month or year, on the same card, and Stripe emails a receipt each time.",
      "To update your card, download receipts or cancel, go to Boat, then Your plan, then Manage billing. If you cancel, the plan stays on until the end of the period you've paid for, then stops. Nothing more is charged.",
      "If a plan ends, nothing is deleted. You can still open and read everything, and choosing a plan again turns logging, issuing and crew sign-off back on.",
      "Deleting your Keelson account cancels the subscription too.",
      { note: "To add boats or change plan part way through, contact us under \u201cPlans and billing\u201d and we'll sort it out." },
    ],
    related: ["pricing", "more-than-one-boat"],
  },

  /* ── Something's not right ───────────────────────────────────── */
  {
    slug: "troubleshooting",
    keywords: "not working broken bug sync error problem",
    cat: "fix",
    title: "Fixes for common problems",
    summary: "Sync, sign-off links, photos and emails.",
    body: [
      "\u201cOffline\u201d won't go away: your entries are safe on the device. Move somewhere with signal and wait a minute, or close and reopen the app.",
      "My records aren't on my other phone: check you're signed in to the same account on both (Boat, then \u201cAccount and reminders\u201d), and that both have had signal. The copy changed most recently is the one kept.",
      "A crew member says the link doesn't work: links work once and expire after 30 days. Send a new one from Boat, under Crew.",
      "A photo shows a grey box on another device: it hasn't uploaded yet. Open Keelson on the phone that took it while you have signal.",
      "I'm not getting reminder or reset emails: check your junk folder, and add Keelson to your contacts. Check reminders are turned on in \u201cAccount and reminders\u201d.",
      "Today keeps showing \u201cUpdate your manual\u201d: you changed something the manual is built from since your last revision. Issue a new revision in Manual.",
      "Still stuck? Use the contact form below.",
    ],
    related: ["who-to-ask", "account-and-sync"],
  },
  {
    slug: "who-to-ask",
    keywords: "contact phone consultant expert emergency help",
    cat: "fix",
    title: "Who to ask: Keelson, a consultant, or Transport Canada",
    summary: "The right person for each kind of question.",
    body: [
      "Keelson is software. We can help with the app itself, but we can't tell you how to run your boat or what an inspector will accept.",
      { list: [
        "The app, your account, billing or something not working: contact Keelson with the form below.",
        "How to run your boat safely, what your procedures should say, or a check of your system before you rely on it: an independent marine consultant. Transport Canada lists consultants on its safety management systems page.",
        "What the law requires of your vessel, your class, inspections or compliance documents: Transport Canada.",
        "An emergency on the water: call the Coast Guard on VHF channel 16, or 911.",
      ] },
    ],
    related: ["what-the-rules-require", "troubleshooting"],
  },
];

export const bySlug = (slug: string) => articles.find((a) => a.slug === slug);

export function blockText(b: Block): string {
  if (typeof b === "string") return b;
  if ("steps" in b) return b.steps.join(" ");
  if ("list" in b) return b.list.join(" ");
  return b.note;
}

// Must match TOPICS in netlify/functions/contact.mts.
export const contactTopics = ["The app isn't working", "My account or signing in", "Plans and billing", "Partnering (schools, trainers, consultants)", "Something else"];

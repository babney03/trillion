"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Brand from "./Brand";
import Manual, { vesselClass } from "./Manual";
import AccountPanel, { SetupSignIn, SyncBadge } from "./AccountPanel";
import { useKeelson, SyncStatus } from "@/lib/useKeelson";
import type { Account } from "@/lib/account";
import UpkeepPanel, { markUpkeepDone } from "./Upkeep";
import FleetPanel from "./Fleet";
import ClientsPanel from "./Clients";
import { allClients, hasClients, openClient } from "@/lib/clients";
import CrewSignoff from "./CrewSignoff";
import SignaturePad, { SignatureView } from "./SignaturePad";
import { PhotoPicker, PhotoStrip } from "./Photos";
import { usePhotoSync } from "@/lib/usePhotoSync";
import { deletePhotos, deletePhotoLocal, photosForBackup, restorePhotos } from "@/lib/photos";
import { useSignoffs } from "@/lib/useSignoffs";
import type { SignoffItem } from "@/lib/signoffs";
import InspectionPack from "./InspectionPack";
import PlanPanel, { PlanContext, Locked, usePlan } from "./Plan";
import { isPaid } from "@/lib/plan";
import { downloadDocx } from "@/lib/docx";
import { buildCalendar, downloadCalendar } from "@/lib/ics";
import { coreItems } from "@/lib/upkeep";
import {
  KeelsonState,
  Vessel,
  VesselType,
  LogRecord,
  RecordKind,
  Crew,
  Hazard,
  newVessel,
  sampleState,
  emptyState,
  migrate,
  hazardsFor,
  dueItems,
  drillKeysFor,
  calendarEvents,
  manualHash,
  revisionsFor,
  upkeepContext,
  formatDate,
  today,
  addMonths,
  uid,
} from "@/lib/store";
import { activities, ActivityKey, drillTypes, predepartureChecklist, reviewChecklist, riskLevel, hazardLibrary, forActivities } from "@/lib/library";
import { daysUntil, CLASS5_DEADLINE } from "@/lib/classify";

type Tab = "today" | "boat" | "hazards" | "manual" | "records";
type Update = (fn: (s: KeelsonState) => KeelsonState) => void;

const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: "today", label: "Today", icon: <path d="M4 6h16M4 12h10M4 18h7M17 15l2 2 4-4" /> },
  { key: "boat", label: "Boat", icon: <path d="M3 13h18l-3 6H6zM7 13V8h7l3 5M10 8V4" /> },
  { key: "hazards", label: "Hazards", icon: <path d="M12 3l10 18H2zM12 10v5M12 18v.5" /> },
  { key: "manual", label: "Manual", icon: <path d="M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h8" /> },
  { key: "records", label: "Records", icon: <path d="M4 4h16v16H4zM4 9h16M9 9v11" /> },
];

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="ico" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const kindLabels: Record<RecordKind, string> = {
  drill: "Drills",
  familiarization: "Familiarization",
  check: "Checks",
  incident: "Reports",
  maintenance: "Maintenance",
  review: "Reviews",
};

export default function KeelsonApp() {
  const { state, ready, update, replace, account, setAccount, sync, signedIn, signedOut } = useKeelson();
  const signoffs = useSignoffs(account, sync, state, update);
  usePhotoSync(account, state.sample);
  const [tab, setTab] = useState<Tab>("today");
  const [recordIntent, setRecordIntent] = useState<{ kind: RecordKind; preset?: string } | null>(null);

  useEffect(() => {
    const read = () => {
      const h = location.hash.replace("#", "") as Tab;
      if (tabs.some((t) => t.key === h)) setTab(h);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const go = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `#${t}`);
    window.scrollTo({ top: 0 });
  };

  const vessel = state.vessels.find((v) => v.id === state.activeVesselId) ?? state.vessels[0];

  if (!ready) {
    return (
      <div className="app app--loading">
        <p className="muted">Opening your vessel…</p>
      </div>
    );
  }

  if (!vessel) {
    return <Setup state={state} update={update} replace={replace} account={account} sync={sync} signedIn={signedIn} signedOut={signedOut} setAccount={setAccount} />;
  }

  const cls = vesselClass(vessel);
  const paid = isPaid(state, account);
  const showPlans = () => {
    go("boat");
    setTimeout(() => document.getElementById("plan")?.scrollIntoView({ block: "start" }), 60);
  };

  return (
    <PlanContext.Provider value={{ paid, showPlans }}>
    <div className={paid ? "app" : "app app--draft"}>
      <header className="bar no-print">
        <Brand />
        <div className="bar__vessel">
          {hasClients(state) && (
            <select aria-label="Client" className="bar__client" value={state.activeClientId} onChange={(e) => update((s) => openClient(s, e.target.value))}>
              {allClients(state).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label || "Unnamed client"}
                </option>
              ))}
            </select>
          )}
          {state.vessels.length > 1 ? (
            <select
              aria-label="Vessel"
              value={vessel.id}
              onChange={(e) => update((s) => ({ ...s, activeVesselId: e.target.value }))}
            >
              {state.vessels.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name || "Unnamed vessel"}
                </option>
              ))}
            </select>
          ) : (
            <b>{vessel.name || "Unnamed vessel"}</b>
          )}
          <span className="bar__class">{cls.classLabel}</span>
          <SyncBadge account={account} sync={sync} />
        </div>
        <nav className="tabs" aria-label="App sections">
          {tabs.map((t) => (
            <button key={t.key} className="tab" aria-current={tab === t.key ? "page" : undefined} onClick={() => go(t.key)}>
              <Icon>{t.icon}</Icon>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </header>

      {state.sample && (
        <div className="sample no-print" role="note">
          <span>
            <b>Sample vessel.</b> Everything here is made up so you can look around.
          </span>
          <button className="btn btn--small" onClick={() => replace(emptyState())}>
            Start my own
          </button>
        </div>
      )}

      <main className="screen" id="main">
        {tab === "today" && (
          <Today
            state={state}
            vessel={vessel}
            update={update}
            account={account}
            sync={sync}
            onAction={(t, kind, preset) => {
              if (kind) setRecordIntent({ kind, preset });
              go(t as Tab);
            }}
          />
        )}
        {tab === "boat" && (
          <Boat
            state={state}
            vessel={vessel}
            update={update}
            replace={replace}
            account={account}
            links={signoffs.items}
            setLinks={signoffs.setItems}
          >
            <PlanPanel state={state} account={account} setAccount={setAccount} />
            <AccountPanel account={account} sync={sync} onSignedIn={signedIn} onSignedOut={signedOut} setAccount={setAccount} />
          </Boat>
        )}
        {tab === "hazards" && <Hazards vessel={vessel} update={update} />}
        {tab === "manual" && <ManualScreen state={state} vessel={vessel} update={update} />}
        {tab === "records" && (
          <Records state={state} vessel={vessel} update={update} intent={recordIntent} clearIntent={() => setRecordIntent(null)} />
        )}
      </main>
    </div>
    </PlanContext.Provider>
  );
}

/* ── Setup ─────────────────────────────────────────────────────────── */

function Setup({
  state,
  update,
  replace,
  account,
  sync,
  signedIn,
  signedOut,
  setAccount,
}: {
  state: KeelsonState;
  update: Update;
  replace: (s: KeelsonState) => void;
  account: Account | null;
  sync: SyncStatus;
  signedIn: (a: Account) => void;
  signedOut: () => void;
  setAccount: (a: Account) => void;
}) {
  const [hasReset] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("reset"));
  const [v, setV] = useState<Vessel>(() => newVessel());
  const [company, setCompany] = useState(state.company);
  const canSave = v.name.trim().length > 0 && company.shipManager.trim().length > 0;

  const create = () => {
    const vessel = { ...v, hazards: hazardsFor(v.activities), upkeep: coreItems(upkeepContext(v), uid) };
    update((s) => ({ ...s, company, vessels: [...s.vessels, vessel], activeVesselId: vessel.id, sample: false }));
  };

  return (
    <div className="app">
      <header className="bar bar--setup">
        <Brand />
      </header>
      <main className="screen setup">
        <div className="setup__intro">
          <h1>Set up your vessel</h1>
          <p className="lead">A few facts about the boat and the work. Keelson drafts your hazard register and manual from them. You can change anything later.</p>
          <button className="btn btn--quiet" onClick={() => replace(sampleState())}>
            Or look around with a sample vessel
          </button>
          {!account && !hasReset && <SetupSignIn onDone={signedIn} />}
          {account && <p className="muted small">Signed in as {account.email}. {sync === "syncing" ? "Loading your records…" : "No vessel saved to this account yet."}</p>}
        </div>

        {hasReset && <AccountPanel account={account} sync={sync} onSignedIn={signedIn} onSignedOut={signedOut} setAccount={setAccount} />}

        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) create();
          }}
        >
          <h2>The vessel</h2>
          <div className="form-grid">
            <label className="field">
              <span>Vessel name</span>
              <input type="text" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required autoComplete="off" />
            </label>
            <label className="field">
              <span>Official number</span>
              <input type="text" value={v.officialNumber} onChange={(e) => setV({ ...v, officialNumber: e.target.value.toUpperCase() })} placeholder="C12345BC" autoComplete="off" />
            </label>
          </div>
          <fieldset className="q">
            <legend>What it does</legend>
            <div className="choices">
              {(
                [
                  ["work", "Work"],
                  ["passenger", "Carries passengers"],
                  ["tug", "Tows or pushes"],
                ] as [VesselType, string][]
              ).map(([val, label]) => (
                <label className="choice" key={val}>
                  <input type="radio" name="vtype" checked={v.type === val} onChange={() => setV({ ...v, type: val })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-grid form-grid--3">
            <label className="field">
              <span>Length (m)</span>
              <input type="number" inputMode="decimal" step="0.1" min="0" value={v.lengthM} onChange={(e) => setV({ ...v, lengthM: e.target.value })} />
            </label>
            <label className="field">
              <span>Gross tonnage</span>
              <input type="number" inputMode="decimal" step="0.1" min="0" value={v.grossTonnage} onChange={(e) => setV({ ...v, grossTonnage: e.target.value })} />
            </label>
            <label className="field">
              <span>Max persons</span>
              <input type="number" inputMode="numeric" min="1" value={v.maxPersons} onChange={(e) => setV({ ...v, maxPersons: e.target.value })} />
            </label>
          </div>
          <label className="field">
            <span>Home port</span>
            <input type="text" value={v.homePort} onChange={(e) => setV({ ...v, homePort: e.target.value })} />
          </label>
          <Activities value={v.activities} onChange={(acts) => setV({ ...v, activities: acts })} />

          <h2 className="panel__h2">Who is responsible</h2>
          <div className="form-grid">
            <label className="field">
              <span>Ship manager</span>
              <input type="text" value={company.shipManager} onChange={(e) => setCompany({ ...company, shipManager: e.target.value })} required autoComplete="name" />
              <small>The person or company responsible for the SMS.</small>
            </label>
            <label className="field">
              <span>Company or owner</span>
              <input type="text" value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} autoComplete="organization" />
            </label>
            <label className="field">
              <span>Phone</span>
              <input type="tel" value={company.phone} onChange={(e) => setCompany({ ...company, phone: e.target.value })} autoComplete="tel" />
            </label>
            <label className="field">
              <span>Email</span>
              <input type="email" value={company.email} onChange={(e) => setCompany({ ...company, email: e.target.value })} autoComplete="email" />
            </label>
          </div>
          <div className="actions">
            <button className="btn btn--ink" type="submit" disabled={!canSave}>
              Draft my SMS
            </button>
            {!canSave && <span className="muted">Add the vessel name and ship manager to continue.</span>}
          </div>
        </form>
      </main>
    </div>
  );
}

function Activities({ value, onChange }: { value: ActivityKey[]; onChange: (a: ActivityKey[]) => void }) {
  return (
    <fieldset className="q">
      <legend>The work you do</legend>
      <div className="acts">
        {activities.map((a) => {
          const on = value.includes(a.key);
          return (
            <label key={a.key} className="act">
              <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== a.key) : [...value, a.key])} />
              <span className="act__box" aria-hidden="true" />
              <span>
                <b>{a.label}</b>
                <small>{a.hint}</small>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ── Today ─────────────────────────────────────────────────────────── */

function Today({
  state,
  vessel,
  update,
  account,
  sync,
  onAction,
}: {
  state: KeelsonState;
  vessel: Vessel;
  update: Update;
  account: Account | null;
  sync: SyncStatus;
  onAction: (tab: string, kind?: RecordKind, preset?: string) => void;
}) {
  const plan = usePlan();
  const items = useMemo(() => dueItems(state, vessel, new Date(), { cloud: !!account && sync === "synced" }), [state, vessel, account, sync]);
  const doneToday = state.records.filter((r) => r.vesselId === vessel.id && r.date === today());
  const cls = vesselClass(vessel);
  const vrevs = revisionsFor(state, vessel.id);
  const rev = vrevs[vrevs.length - 1];
  const [days, setDays] = useState<number | null>(null);
  useEffect(() => setDays(daysUntil(CLASS5_DEADLINE)), []);
  const overdue = items.filter((i) => i.level === "overdue").length;

  return (
    <>
      <div className="tb head-tb">
        <div className="tb__row">
          <div className="tb__cell">
            <span className="label">Vessel</span>
            <span className="tb__val">{vessel.name}</span>
          </div>
          <div className="tb__cell">
            <span className="label">Official no.</span>
            <span className="tb__val">{vessel.officialNumber || "—"}</span>
          </div>
        </div>
        <div className="tb__row">
          <div className="tb__cell">
            <span className="label">Class</span>
            <span className="tb__val">{cls.classLabel}</span>
          </div>
          <div className="tb__cell">
            <span className="label">Manual</span>
            <span className="tb__val">{rev ? `Rev ${rev.rev}` : "Draft"}</span>
          </div>
          <div className="tb__cell">
            <span className="label">{cls.status === "due" ? "Days to deadline" : "Status"}</span>
            <span className="tb__val">{cls.status === "due" ? (days ?? "—") : cls.status === "passed" ? "In force" : "—"}</span>
          </div>
        </div>
      </div>

      <section className="block" aria-labelledby="due-h">
        <div className="block__head">
          <h1 id="due-h">{overdue > 0 ? `${overdue} thing${overdue === 1 ? "" : "s"} overdue` : "Nothing overdue"}</h1>
          <p className="muted">{cls.deadlineText}</p>
        </div>
        <ul className="due">
          {items.map((i) => (
            <li key={i.id} className={`due__item due__item--${i.level}`}>
              <div className="due__text">
                <span className={`mark mark--${i.level}`}>{i.level === "overdue" ? "Overdue" : i.level === "soon" ? "Due soon" : "On track"}</span>
                <b>{i.title}</b>
                <span className="muted">
                  {i.detail}
                  {i.due ? ` · ${formatDate(i.due)}` : ""}
                </span>
              </div>
              {i.upkeepId && i.level !== "ok" && (
                <button className="btn btn--small" onClick={() => (plan.paid ? markUpkeepDone(update, vessel, i.upkeepId!, state.company.shipManager) : plan.showPlans())}>
                  Mark done
                </button>
              )}
              {i.action && i.level !== "ok" && (
                <button className="btn btn--small" onClick={() => onAction(i.action!.tab, i.action!.kind, i.action!.preset)}>
                  {i.action.kind === "drill"
                    ? "Log drill"
                    : i.action.kind === "familiarization"
                      ? "Sign off"
                      : i.action.kind === "review"
                        ? "Start review"
                        : i.action.tab === "manual"
                          ? "Open manual"
                          : i.id === "backup"
                            ? "Back up"
                            : "Open"}
                </button>
              )}
            </li>
          ))}
          {doneToday.map((r) => (
            <li key={r.id} className="due__item due__item--done">
              <div className="due__text">
                <span className="mark mark--ok">Done</span>
                <b>
                  <s>{r.kind === "drill" ? `${r.title} drill` : r.kind === "familiarization" ? `Familiarize ${r.title}` : r.title}</s>
                </b>
                <span className="muted">Logged today · signed {r.signedBy || "—"}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="block remind" aria-labelledby="remind-h">
        <div>
          <h2 id="remind-h" className="block__h2">
            Reminders on your phone
          </h2>
          <p className="muted">
            Add every due date to your phone&rsquo;s calendar, with alerts two weeks and one day ahead. Download it again after you change dates.
          </p>
        </div>
        <button
          className="btn"
          onClick={() => {
            if (!plan.paid) return plan.showPlans();
            const events = calendarEvents(state, vessel);
            const slug = (vessel.name || "vessel").toLowerCase().replace(/[^a-z0-9]+/g, "-");
            downloadCalendar(buildCalendar(events, `Keelson: ${vessel.name || "Vessel"}`), `keelson-${slug}-reminders.ics`);
          }}
        >
          Add to my calendar
        </button>
      </section>

      <section className="block" aria-labelledby="quick-h">
        <h2 id="quick-h" className="block__h2">Log something now</h2>
        <div className="quick">
          <button className="btn" onClick={() => onAction("records", "check")}>
            Pre-departure check
          </button>
          <button className="btn" onClick={() => onAction("records", "drill")}>
            Drill
          </button>
          <button className="btn" onClick={() => onAction("records", "incident")}>
            Incident or near miss
          </button>
          <button className="btn" onClick={() => onAction("records", "maintenance")}>
            Maintenance
          </button>
        </div>
      </section>

      <Help />
    </>
  );
}

function Help() {
  return (
    <section className="block help" aria-labelledby="help-h">
      <h2 id="help-h" className="block__h2">
        How Keelson works
      </h2>
      <div className="help__list">
        <details>
          <summary>What do I have to do under the rules?</summary>
          <p>
            Every Class 4 and Class 5 vessel needs a documented safety management system (SMS) with a named ship manager. Class 4 vessels also need
            compliance documents from Transport Canada and must evaluate the SMS at least every 12 months, keeping the results for 5 years. Class 5
            vessels need no certificate, but the SMS must be kept on board, shown to Transport Canada on request, and include procedures for improving it.
          </p>
        </details>
        <details>
          <summary>How do I get my manual done?</summary>
          <p>
            Fill in Boat (vessel, crew, the work you do), check every hazard in Hazards, then read the draft in Manual. Change anything that does not
            match how your boat really works. When it is right, issue revision 1 and print it, or save it as a PDF for the boat.
          </p>
        </details>
        <details>
          <summary>What should I log, and when?</summary>
          <p>
            Log each drill, sign off each new crew member, record pre-departure checks and maintenance, and report every incident or near miss with its
            cause and fix. Today shows what is due. Once a year, do the internal review in Records and issue a new revision if anything changed.
            Any record can carry photos (a defect, a flare label, a repair) and a signature drawn with your finger. Both go into the inspection
            pack.
          </p>
        </details>
        <details>
          <summary>How do crew sign off on their own phones?</summary>
          <p>
            Walk the new crew member through the boat first. Then in Boat, under Crew, choose &ldquo;Send sign-off link&rdquo; and text it to them. They
            read the safety policy, the safety equipment list and the emergency procedures for this vessel, tick each line, type their name and sign with their finger. The
            signed record shows up in Records on its own. You need a free account for this, and the link works once and expires after 30 days.
          </p>
        </details>
        <details>
          <summary>What do I show an inspector?</summary>
          <p>
            Go to Manual and choose &ldquo;Prepare the pack&rdquo;. It puts the current manual, every record for the period you pick, your documents
            and equipment, and your crew&rsquo;s certificates into one document you can print or save as a PDF.
          </p>
        </details>
        <details>
          <summary>Where is my data, and what if I lose my phone?</summary>
          <p>
            Everything is saved on this device, and works with no signal. With a free Keelson account (Boat, then Account and reminders) your records
            are also saved to your account, so they&rsquo;re safe if you lose your phone and you can sign in on any phone or computer. Without an
            account, save a backup file from Boat at least once a month and keep it somewhere off the boat.
          </p>
        </details>
        <details>
          <summary>I run more than one boat. How does that work?</summary>
          <p>
            In Boat, choose &ldquo;Add another vessel&rdquo;. Each boat gets its own manual, hazards, records and due dates, and you switch between them
            at the top of the screen. Your crew list, ship manager and safety policy are shared.
          </p>
        </details>
        <details>
          <summary>I look after boats for other operators. Can I keep them apart?</summary>
          <p>
            Yes. In Boat, choose &ldquo;Set up client files&rdquo;. Each client gets their own company, ship manager, crew, vessels and records, and you
            switch clients at the top of the screen. Reminder emails cover every client. &ldquo;Download file&rdquo; saves one client&rsquo;s file on its
            own, which they can restore in their own Keelson.
          </p>
        </details>
        <details>
          <summary>Can I edit the manual in Word?</summary>
          <p>
            Yes. In Manual, choose &ldquo;Download for Word&rdquo;. The inspection pack has an &ldquo;Open in Word&rdquo; button too. Edits made in Word stay
            in that file: to change the manual Keelson keeps, change your answers, crew or hazards in the app and issue a new revision.
          </p>
        </details>
        <details>
          <summary>Is this legal advice? Who checks it?</summary>
          <p>
            No. Keelson drafts your SMS from Transport Canada&rsquo;s guide (TP 15566) and the regulations (SOR/2024-133), but you review it, adapt it and
            sign it, and you remain responsible. For hands-on help or an audit on board, use an independent marine consultant. Transport Canada keeps a
            list on its{" "}
            <a href="https://tc.canada.ca/en/marine-transportation/vessel-inspection-certification/safety-management-systems-marine-sector">
              safety management systems page
            </a>
            .
          </p>
        </details>
      </div>
      <p className="help__more">
        <a href="/help/">More answers in the help centre</a>, or <a href="/help/#contact">send us a message</a>.
      </p>
    </section>
  );
}

/* ── Boat ──────────────────────────────────────────────────────────── */

function Boat({
  state,
  vessel,
  update,
  replace,
  account,
  links,
  setLinks,
  children,
}: {
  state: KeelsonState;
  vessel: Vessel;
  update: Update;
  replace: (s: KeelsonState) => void;
  account: Account | null;
  links: SignoffItem[];
  setLinks: (fn: (l: SignoffItem[]) => SignoffItem[]) => void;
  children?: React.ReactNode;
}) {
  const setVessel = (patch: Partial<Vessel>) =>
    update((s) => ({ ...s, vessels: s.vessels.map((v) => (v.id === vessel.id ? { ...v, ...patch } : v)) }));
  const setCompany = (patch: Partial<KeelsonState["company"]>) => update((s) => ({ ...s, company: { ...s.company, ...patch } }));
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");

  const exportData = async () => {
    const ids = allClients(state).flatMap((c) => c.data.records.flatMap((r) => (r.photos ?? []).map((p) => p.id)));
    const photos = ids.length ? await photosForBackup(ids) : {};
    const blob = new Blob([JSON.stringify(ids.length ? { ...state, photos } : state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `keelson-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    update((s) => ({ ...s, lastBackup: today() }));
    setMsg("Backup saved to your downloads. Keep a copy somewhere off the boat.");
  };

  const importData = (file: File) => {
    file
      .text()
      .then(async (t) => {
        const { photos, ...parsed } = JSON.parse(t) as KeelsonState & { photos?: Record<string, string> };
        if (parsed.version !== 1 || !Array.isArray(parsed.vessels)) throw new Error("bad");
        if (photos && typeof photos === "object") await restorePhotos(photos);
        replace(migrate({ ...emptyState(), ...parsed }));
        setMsg("Backup restored.");
      })
      .catch(() => setMsg("That file is not a Keelson backup. Nothing was changed."));
  };

  const addMissingHazards = () => {
    const have = new Set(vessel.hazards.map((h) => h.key));
    const add = hazardsFor(vessel.activities).filter((h) => !have.has(h.key));
    setVessel({ hazards: [...vessel.hazards, ...add] });
    setMsg(add.length ? `Added ${add.length} hazard${add.length === 1 ? "" : "s"} for the new work.` : "Your hazard register already covers this work.");
  };

  return (
    <>
      <h1 className="screen__h1">Boat, crew and settings</h1>
      {msg && (
        <p className="toast" role="status">
          {msg}
        </p>
      )}

      {children}

      <FleetPanel state={state} vessel={vessel} update={update} />
      <ClientsPanel state={state} update={update} />

      <section className="panel">
        <h2>Vessel details</h2>
        <div className="form-grid">
          <label className="field">
            <span>Vessel name</span>
            <input type="text" value={vessel.name} onChange={(e) => setVessel({ name: e.target.value })} />
          </label>
          <label className="field">
            <span>Official number</span>
            <input type="text" value={vessel.officialNumber} onChange={(e) => setVessel({ officialNumber: e.target.value.toUpperCase() })} />
          </label>
        </div>
        <fieldset className="q">
          <legend>What it does</legend>
          <div className="choices">
            {(
              [
                ["work", "Work"],
                ["passenger", "Carries passengers"],
                ["tug", "Tows or pushes"],
              ] as [VesselType, string][]
            ).map(([val, label]) => (
              <label className="choice" key={val}>
                <input type="radio" name="vtype-edit" checked={vessel.type === val} onChange={() => setVessel({ type: val })} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="form-grid form-grid--3">
          <label className="field">
            <span>Length (m)</span>
            <input type="number" inputMode="decimal" step="0.1" value={vessel.lengthM} onChange={(e) => setVessel({ lengthM: e.target.value })} />
          </label>
          <label className="field">
            <span>Gross tonnage</span>
            <input type="number" inputMode="decimal" step="0.1" value={vessel.grossTonnage} onChange={(e) => setVessel({ grossTonnage: e.target.value })} />
          </label>
          <label className="field">
            <span>Max persons</span>
            <input type="number" inputMode="numeric" value={vessel.maxPersons} onChange={(e) => setVessel({ maxPersons: e.target.value })} />
          </label>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Home port</span>
            <input type="text" value={vessel.homePort} onChange={(e) => setVessel({ homePort: e.target.value })} />
          </label>
          <label className="field">
            <span>Operating area</span>
            <input type="text" value={vessel.area} onChange={(e) => setVessel({ area: e.target.value })} />
          </label>
          <label className="field">
            <span>Season</span>
            <input type="text" value={vessel.season} onChange={(e) => setVessel({ season: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>Weather limits</span>
          <textarea value={vessel.weatherLimits} onChange={(e) => setVessel({ weatherLimits: e.target.value })} />
          <small>When does this boat stay in, or turn back? Be specific.</small>
        </label>
        <Activities value={vessel.activities} onChange={(acts) => setVessel({ activities: acts })} />
        <div className="actions">
          <button className="btn btn--small" onClick={addMissingHazards}>
            Add hazards for this work
          </button>
        </div>
      </section>

      <UpkeepPanel state={state} vessel={vessel} update={update} />

      <section className="panel">
        <h2>Ship manager and policy</h2>
        <div className="form-grid">
          <label className="field">
            <span>Ship manager</span>
            <input type="text" value={state.company.shipManager} onChange={(e) => setCompany({ shipManager: e.target.value })} />
          </label>
          <label className="field">
            <span>Company or owner</span>
            <input type="text" value={state.company.name} onChange={(e) => setCompany({ name: e.target.value })} />
          </label>
          <label className="field">
            <span>Phone</span>
            <input type="tel" value={state.company.phone} onChange={(e) => setCompany({ phone: e.target.value })} />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="email" value={state.company.email} onChange={(e) => setCompany({ email: e.target.value })} />
          </label>
          <label className="field">
            <span>Address</span>
            <input type="text" value={state.company.address} onChange={(e) => setCompany({ address: e.target.value })} />
          </label>
          <label className="field">
            <span>Designated person ashore</span>
            <input type="text" value={state.company.dpa} onChange={(e) => setCompany({ dpa: e.target.value })} placeholder="Optional for this class" />
          </label>
        </div>
        <label className="field">
          <span>Safety and environmental protection policy</span>
          <textarea rows={5} value={state.company.policy} onChange={(e) => setCompany({ policy: e.target.value })} />
          <small>Put it in your own words. Keep the master’s authority to stop work.</small>
        </label>
      </section>

      <CrewPanel state={state} vessel={vessel} update={update} account={account} links={links} setLinks={setLinks} />

      <section className="panel">
        <h2>Drills</h2>
        <label className="field field--inline">
          <span>Practise each drill at least every</span>
          <select value={state.drillCycleMonths} onChange={(e) => update((s) => ({ ...s, drillCycleMonths: Number(e.target.value) }))}>
            {[1, 2, 3, 4, 6, 12].map((m) => (
              <option key={m} value={m}>
                {m} month{m === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="panel">
        <h2>Backup</h2>
        <p className="muted">Your records and photos live on this device. Save a backup file regularly (photos are included) and keep a copy off the boat.</p>
        <div className="actions">
          <button className="btn btn--small" onClick={exportData}>
            Save backup file
          </button>
          <button className="btn btn--small" onClick={() => fileRef.current?.click()}>
            Restore from file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importData(f);
              e.target.value = "";
            }}
          />
          <button
            className="btn btn--small btn--danger"
            onClick={() => {
              if (confirm("Delete every vessel and record on this device? This cannot be undone without a backup file.")) replace(emptyState());
            }}
          >
            Delete all data
          </button>
        </div>
      </section>
    </>
  );
}

function CrewPanel({
  state,
  vessel,
  update,
  account,
  links,
  setLinks,
}: {
  state: KeelsonState;
  vessel: Vessel;
  update: Update;
  account: Account | null;
  links: SignoffItem[];
  setLinks: (fn: (l: SignoffItem[]) => SignoffItem[]) => void;
}) {
  const [draft, setDraft] = useState<Crew>({ id: "", name: "", role: "Deckhand", certs: [] });
  const setCrew = (id: string, patch: Partial<Crew>) => update((s) => ({ ...s, crew: s.crew.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  return (
    <section className="panel">
      <h2>Crew</h2>
      {state.crew.length === 0 && <p className="muted">No crew yet. Add everyone who works on board, including yourself.</p>}
      {state.crew.length > 0 && (
        <p className="muted">
          {state.sample
            ? "On your own vessel you can send each crew member a link to sign their familiarization on their own phone."
            : account
              ? `After you walk someone through ${vessel.name}, send them a sign-off link. They read the safety policy and emergency procedures and sign on their own phone, and the record lands in Records.`
              : "With a free account (Account and reminders, above) you can send each crew member a link to sign their familiarization on their own phone."}
        </p>
      )}
      <ul className="crew">
        {state.crew.map((c) => (
          <li key={c.id} className="crew__item">
            <div className="crew__top">
              <b>{c.name}</b>
              <span className="muted">{c.role}</span>
              <button className="btn btn--quiet btn--small" onClick={() => update((s) => ({ ...s, crew: s.crew.filter((x) => x.id !== c.id) }))}>
                Remove
              </button>
            </div>
            <CrewSignoff state={state} vessel={vessel} crew={c} account={account} links={links} setLinks={setLinks} />
            <div className="certs">
              {c.certs.map((cert, i) => (
                <div className="cert" key={i}>
                  <input
                    type="text"
                    aria-label="Certificate"
                    value={cert.name}
                    onChange={(e) => setCrew(c.id, { certs: c.certs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                  />
                  <input
                    type="date"
                    aria-label={`${cert.name || "Certificate"} expiry`}
                    value={cert.expires}
                    onChange={(e) => setCrew(c.id, { certs: c.certs.map((x, j) => (j === i ? { ...x, expires: e.target.value } : x)) })}
                  />
                  <button className="btn btn--quiet btn--small" aria-label={`Remove ${cert.name}`} onClick={() => setCrew(c.id, { certs: c.certs.filter((_, j) => j !== i) })}>
                    Remove
                  </button>
                </div>
              ))}
              <button className="btn btn--small" onClick={() => setCrew(c.id, { certs: [...c.certs, { name: "", expires: "" }] })}>
                Add certificate
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="crew__add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.name.trim()) return;
          update((s) => ({ ...s, crew: [...s.crew, { ...draft, id: uid() }] }));
          setDraft({ id: "", name: "", role: "Deckhand", certs: [] });
        }}
      >
        <label className="field">
          <span>Name</span>
          <input type="text" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="field">
          <span>Role</span>
          <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>
            {["Master", "Mate", "Deckhand", "Engineer", "Guide", "Diver"].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <button className="btn btn--small" type="submit" disabled={!draft.name.trim()}>
          Add crew member
        </button>
      </form>
    </section>
  );
}

/* ── Hazards ───────────────────────────────────────────────────────── */

function Scale({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="scale">
      <legend>{label}</legend>
      <div className="scale__row">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="scale__opt">
            <input type="radio" checked={value === n} onChange={() => onChange(n)} />
            <span>{n}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Hazards({ vessel, update }: { vessel: Vessel; update: Update }) {
  const setHazards = (hazards: Hazard[]) => update((s) => ({ ...s, vessels: s.vessels.map((v) => (v.id === vessel.id ? { ...v, hazards } : v)) }));
  const setH = (id: string, patch: Partial<Hazard>) => setHazards(vessel.hazards.map((h) => (h.id === id ? { ...h, ...patch } : h)));
  const sorted = [...vessel.hazards].sort((a, b) => b.likelihood * b.severity - a.likelihood * a.severity);
  const unused = forActivities(hazardLibrary, vessel.activities).filter((t) => !vessel.hazards.some((h) => h.key === t.key));

  return (
    <>
      <div className="screen__head">
        <h1 className="screen__h1">Hazard register</h1>
        <p className="muted">Highest risk first. Rate each hazard for this boat and say how you control it.</p>
      </div>
      <ul className="hazards">
        {sorted.map((h) => {
          const s = h.likelihood * h.severity;
          const lvl = riskLevel(s);
          return (
            <li key={h.id}>
              <details className="hz-item">
                <summary>
                  <span className="hz-item__title">{h.title}</span>
                  <span className={`mark ${lvl === "High" ? "mark--overdue" : lvl === "Medium" ? "mark--soon" : "mark--ok"}`}>
                    {lvl} · {s}
                  </span>
                </summary>
                <div className="hz-item__body">
                  <label className="field">
                    <span>Hazard</span>
                    <input type="text" value={h.title} onChange={(e) => setH(h.id, { title: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>What could happen</span>
                    <textarea rows={2} value={h.description} onChange={(e) => setH(h.id, { description: e.target.value })} />
                  </label>
                  <div className="scales">
                    <Scale label="Likelihood" value={h.likelihood} onChange={(n) => setH(h.id, { likelihood: n })} />
                    <Scale label="Severity" value={h.severity} onChange={(n) => setH(h.id, { severity: n })} />
                  </div>
                  <label className="field">
                    <span>Controls, one per line</span>
                    <textarea
                      rows={Math.max(3, h.controls.length + 1)}
                      value={h.controls.join("\n")}
                      onChange={(e) => setH(h.id, { controls: e.target.value.split("\n") })}
                      onBlur={(e) => setH(h.id, { controls: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })}
                    />
                  </label>
                  <button className="btn btn--quiet btn--small" onClick={() => setHazards(vessel.hazards.filter((x) => x.id !== h.id))}>
                    Remove this hazard
                  </button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
      <div className="actions">
        <button
          className="btn"
          onClick={() =>
            setHazards([
              ...vessel.hazards,
              { id: uid(), title: "New hazard", description: "", likelihood: 3, severity: 3, controls: [] },
            ])
          }
        >
          Add a hazard
        </button>
        {unused.length > 0 && (
          <button
            className="btn btn--quiet"
            onClick={() =>
              setHazards([
                ...vessel.hazards,
                ...unused.map((t) => ({ id: uid(), key: t.key, title: t.title, description: t.description, likelihood: t.likelihood, severity: t.severity, controls: [...t.controls] })),
              ])
            }
          >
            Restore {unused.length} suggested hazard{unused.length === 1 ? "" : "s"}
          </button>
        )}
      </div>
    </>
  );
}

/* ── Manual ────────────────────────────────────────────────────────── */

function ManualScreen({ state, vessel, update }: { state: KeelsonState; vessel: Vessel; update: Update }) {
  const { paid } = usePlan();
  const [note, setNote] = useState("");
  const [by, setBy] = useState(state.company.shipManager);
  const vrevs = revisionsFor(state, vessel.id);
  const next = (vrevs[vrevs.length - 1]?.rev ?? 0) + 1;
  const yearAgo = addMonths(today(), -12);
  const [from, setFrom] = useState(yearAgo);
  const [to, setTo] = useState(today());
  const [pack, setPack] = useState<{ from: string; to: string } | null>(null);
  const docRef = useRef<HTMLDivElement>(null);
  const fileBase = (vessel.name || "vessel").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "vessel";
  const word = (name: string) => downloadDocx(docRef.current?.firstElementChild ?? null, `${vessel.name || "Vessel"} ${name}`, `${fileBase}-${name.replace(/ /g, "-")}.docx`);

  if (pack) {
    return (
      <>
        <div className="pack__bar no-print">
          <button className="btn btn--quiet btn--small" onClick={() => setPack(null)}>
            Back to the manual
          </button>
          <button className="btn btn--quiet btn--small" onClick={() => word("inspection pack")}>
            Open in Word
          </button>
          <button className="btn btn--ink" onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </div>
        <div ref={docRef}>
          <InspectionPack state={state} vessel={vessel} from={pack.from} to={pack.to} />
        </div>
      </>
    );
  }

  return (
    <>
      <div className="screen__head no-print">
        <h1 className="screen__h1">SMS manual</h1>
        <p className="muted">Built from your answers, crew and hazard register. Edit those and the manual follows.</p>
      </div>
      {!paid ? (
        <section className="panel no-print">
          <h2>Issue your manual</h2>
          <p className="muted">
            This is your full draft. Read it through, and change your answers, crew or hazards until it matches how {vessel.name || "the vessel"} works.
          </p>
          <Locked what="Issuing, printing and opening the manual in Word" />
        </section>
      ) : (
      <section className="panel no-print">
        <h2>{next === 1 ? "Issue revision 1" : `Issue revision ${next}`}</h2>
        <p className="muted">
          {next === 1
            ? "When you have read the draft and it matches how this vessel works, issue it. Then print it for the boat."
            : "Changed something? Issue a new revision so the record shows what changed, then replace the copy on board."}
        </p>
        <form
          className="form-grid form-grid--rev"
          onSubmit={(e) => {
            e.preventDefault();
            if (!by.trim()) return;
            update((s) => ({
              ...s,
              revisions: [
                ...s.revisions,
                { rev: next, date: today(), by: by.trim(), note: note.trim() || (next === 1 ? "First issue" : "Revised"), hash: manualHash(s, vessel), vesselId: vessel.id },
              ],
            }));
            setNote("");
          }}
        >
          <label className="field">
            <span>Issued by</span>
            <input type="text" value={by} onChange={(e) => setBy(e.target.value)} />
          </label>
          <label className="field">
            <span>What changed</span>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={next === 1 ? "First issue" : "e.g. Added towing procedures"} />
          </label>
          <button className="btn btn--ink" type="submit" disabled={!by.trim()}>
            Issue rev {next}
          </button>
        </form>
        <div className="actions">
          <button className="btn btn--small" onClick={() => window.print()}>
            Print or save as PDF
          </button>
          <button className="btn btn--small btn--quiet" onClick={() => word("SMS manual")}>
            Download for Word
          </button>
        </div>
        <p className="fine">The Word copy is for editing wording or adding your own pages. Keelson keeps its own copy; changes made in Word don&rsquo;t come back into the app.</p>
      </section>
      )}
      <section className="panel no-print" aria-labelledby="pack-h">
        <h2 id="pack-h">Inspection pack</h2>
        <p className="muted">
          One document with everything an inspector asks for: the manual, every record in the period you choose, your documents and equipment, and your
          crew&rsquo;s certificates.
        </p>
        {!paid ? (
          <Locked what="The inspection pack" />
        ) : (
        <form
          className="form-grid form-grid--rev"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to && from <= to) {
              setPack({ from, to });
              window.scrollTo({ top: 0 });
            }
          }}
        >
          <label className="field">
            <span>Records from</span>
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>To</span>
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          <button className="btn btn--ink" type="submit" disabled={!from || !to || from > to}>
            Prepare the pack
          </button>
        </form>
        )}
      </section>
      <div ref={docRef}>
        <Manual state={state} vessel={vessel} />
      </div>
    </>
  );
}

/* ── Records ───────────────────────────────────────────────────────── */

function Records({
  state,
  vessel,
  update,
  intent,
  clearIntent,
}: {
  state: KeelsonState;
  vessel: Vessel;
  update: Update;
  intent: { kind: RecordKind; preset?: string } | null;
  clearIntent: () => void;
}) {
  const [kind, setKind] = useState<RecordKind>(intent?.kind ?? "drill");
  const [open, setOpen] = useState<boolean>(!!intent);
  const [preset, setPreset] = useState<string | undefined>(intent?.preset);

  useEffect(() => {
    if (intent) {
      setKind(intent.kind);
      setPreset(intent.preset);
      setOpen(true);
      clearIntent();
    }
  }, [intent, clearIntent]);

  const { paid } = usePlan();
  const list = state.records.filter((r) => r.vesselId === vessel.id && r.kind === kind).sort((a, b) => b.date.localeCompare(a.date));

  const save = (r: LogRecord) => {
    update((s) => ({ ...s, records: [...s.records, r] }));
    setOpen(false);
    setPreset(undefined);
  };

  return (
    <>
      <div className="screen__head no-print">
        <h1 className="screen__h1">Records</h1>
        <p className="muted">
          Saved on this device. Keep records for at least 5 years (required for Class 4, recommended for Class 5), save a backup regularly, and print any
          list for the binder.
        </p>
      </div>
      <div className="seg no-print" role="tablist" aria-label="Record type">
        {(Object.keys(kindLabels) as RecordKind[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            className="seg__btn"
            onClick={() => {
              setKind(k);
              setOpen(false);
            }}
          >
            {kindLabels[k]}
          </button>
        ))}
      </div>

      <div className="actions no-print">
        {!open && paid && (
          <button className="btn btn--ink" onClick={() => setOpen(true)}>
            New {kindLabels[kind].toLowerCase().replace(/s$/, "")} record
          </button>
        )}
        {list.length > 0 && (
          <button className="btn btn--small" onClick={() => window.print()}>
            Print this list
          </button>
        )}
      </div>

      {kind === "drill" && <DrillCadence state={state} vessel={vessel} />}

      {!paid && <Locked what="Keeping records" />}

      {open && paid && <RecordForm key={kind + (preset ?? "")} kind={kind} preset={preset} state={state} vessel={vessel} onSave={save} onCancel={() => setOpen(false)} />}

      <section className="records" aria-label={kindLabels[kind]}>
        <h2 className="print-only">
          {vessel.name} · {kindLabels[kind]}
        </h2>
        {list.length === 0 && !open && <p className="empty">No {kindLabels[kind].toLowerCase()} recorded yet.</p>}
        {list.map((r) => (
          <article key={r.id} className="rec">
            <header className="rec__head">
              <time dateTime={r.date}>{formatDate(r.date)}</time>
              <b>{r.title}</b>
              {r.kind === "incident" && <span className={`mark ${r.closed ? "mark--ok" : "mark--soon"}`}>{r.closed ? "Closed" : "Open"}</span>}
            </header>
            {r.people && <p>
                <span className="muted">People:</span> {r.people}
              </p>}
            {r.items && (
              <ul className="rec__items">
                {r.items.map((it) => (
                  <li key={it.label} className={it.ok ? "ok" : "no"}>
                    <span className="tick" aria-hidden="true" />
                    <span className="sr">{it.ok ? "Done: " : "Not done: "}</span>
                    {it.label}
                  </li>
                ))}
              </ul>
            )}
            {r.notes && <p>{r.notes}</p>}
            {r.kind === "incident" && (
              <dl className="rec__nc">
                {r.ncType && (
                  <>
                    <dt>Type</dt>
                    <dd>{r.ncType}</dd>
                  </>
                )}
                {r.section && (
                  <>
                    <dt>Manual section</dt>
                    <dd>{r.section}</dd>
                  </>
                )}
                {r.rootCause && (
                  <>
                    <dt>Root cause</dt>
                    <dd>{r.rootCause}</dd>
                  </>
                )}
                {r.correction && (
                  <>
                    <dt>Correction</dt>
                    <dd>{r.correction}</dd>
                  </>
                )}
              </dl>
            )}
            {r.photos && r.photos.length > 0 && <PhotoStrip photos={r.photos} />}
            <footer className="rec__foot">
              <span className="rec__signed">
                Signed: {r.signedBy || "—"}
                {r.signature && <SignatureView sig={r.signature} name={r.signedBy} />}
              </span>
              <span className="no-print rec__btns">
                {r.kind === "incident" && !r.closed && (
                  <button
                    className="btn btn--small"
                    onClick={() => update((s) => ({ ...s, records: s.records.map((x) => (x.id === r.id ? { ...x, closed: true } : x)) }))}
                  >
                    Mark closed
                  </button>
                )}
                <button
                  className="btn btn--quiet btn--small"
                  onClick={() => {
                    if (!confirm(r.photos?.length ? "Delete this record and its photos?" : "Delete this record?")) return;
                    if (r.photos?.length) deletePhotos(r.photos.map((p) => p.id));
                    update((s) => ({ ...s, records: s.records.filter((x) => x.id !== r.id) }));
                  }}
                >
                  Delete
                </button>
              </span>
            </footer>
          </article>
        ))}
      </section>
    </>
  );
}

function DrillCadence({ state, vessel }: { state: KeelsonState; vessel: Vessel }) {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 11 + i, 1));
  const due = dueItems(state, vessel);
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const drills = state.records.filter((r) => r.vesselId === vessel.id && r.kind === "drill");

  return (
    <section className="cadence" aria-labelledby="cadence-h">
      <h2 id="cadence-h" className="block__h2">
        Last 12 months
      </h2>
      <table className="cadence__table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr">Drill</span>
            </th>
            {months.map((m) => (
              <th scope="col" key={key(m)} abbr={m.toLocaleDateString("en-CA", { month: "long", year: "numeric" })}>
                {m.toLocaleDateString("en-CA", { month: "narrow" })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drillKeysFor(vessel).map((k) => {
            const doneMonths = new Set(drills.filter((r) => r.title === k).map((r) => r.date.slice(0, 7)));
            const status = due.find((d) => d.id === `drill-${k}`)?.level;
            return (
              <tr key={k}>
                <th scope="row">{k}</th>
                {months.map((m, i) => {
                  const done = doneMonths.has(key(m));
                  const last = i === months.length - 1;
                  const cls = done ? "done" : last && status === "overdue" ? "overdue" : last && status === "soon" ? "soon" : "";
                  const label = done ? "held" : cls === "overdue" ? "overdue" : cls === "soon" ? "due soon" : "no drill";
                  const month = m.toLocaleDateString("en-CA", { month: "long", year: "numeric" });
                  return (
                    <td key={key(m)} className={cls}>
                      <span className="sr">{`${k} drill, ${month}: ${label}`}</span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="cadence__key muted">
        <span className="cell done" aria-hidden="true" /> Held <span className="cell soon" aria-hidden="true" /> Due soon{" "}
        <span className="cell overdue" aria-hidden="true" /> Overdue
      </p>
    </section>
  );
}

function RecordForm({
  kind,
  preset,
  state,
  vessel,
  onSave,
  onCancel,
}: {
  kind: RecordKind;
  preset?: string;
  state: KeelsonState;
  vessel: Vessel;
  onSave: (r: LogRecord) => void;
  onCancel: () => void;
}) {
  const initialItems = kind === "check" ? predepartureChecklist : kind === "review" ? reviewChecklist : kind === "familiarization" ? ["Safety equipment locations", "Emergency procedures", "Duties and authority", "Read this SMS manual"] : [];
  const [r, setR] = useState<LogRecord>({
    id: uid(),
    vesselId: vessel.id,
    kind,
    date: today(),
    title:
      preset ??
      (kind === "drill" ? drillTypes[0].label : kind === "familiarization" ? (state.crew[0]?.name ?? "") : kind === "check" ? "Pre-departure check" : kind === "review" ? "Annual internal review" : ""),
    people: "",
    notes: "",
    signedBy: state.company.shipManager,
    ncType: kind === "incident" ? "Near miss" : undefined,
    closed: kind === "incident" ? false : undefined,
    items: initialItems.length ? initialItems.map((label) => ({ label, ok: false })) : undefined,
  });
  const set = (patch: Partial<LogRecord>) => setR((p) => ({ ...p, ...patch }));
  const valid = r.title.trim() && r.date && r.signedBy.trim();
  const titleLabel = kind === "drill" ? "Drill" : kind === "familiarization" ? "Crew member" : kind === "incident" ? "What happened, in a line" : kind === "maintenance" ? "Item or system" : "Title";

  return (
    <form
      className="panel recform"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave({ ...r, title: r.title.trim(), photos: r.photos?.map((p) => ({ ...p, caption: p.caption.trim() })) });
      }}
    >
      <h2>New {kindLabels[kind].toLowerCase().replace(/s$/, "")} record</h2>
      <div className="form-grid">
        <label className="field">
          <span>Date</span>
          <input type="date" value={r.date} onChange={(e) => set({ date: e.target.value })} required />
        </label>
        {kind === "drill" ? (
          <label className="field">
            <span>{titleLabel}</span>
            <select value={r.title} onChange={(e) => set({ title: e.target.value })}>
              {drillTypes.map((d) => (
                <option key={d.key}>{d.label}</option>
              ))}
            </select>
          </label>
        ) : kind === "familiarization" && state.crew.length > 0 ? (
          <label className="field">
            <span>{titleLabel}</span>
            <select value={r.title} onChange={(e) => set({ title: e.target.value })}>
              {state.crew.map((c) => (
                <option key={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <label className="field">
            <span>{titleLabel}</span>
            <input type="text" value={r.title} onChange={(e) => set({ title: e.target.value })} required />
          </label>
        )}
      </div>

      {kind === "incident" && (
        <fieldset className="q">
          <legend>Type</legend>
          <div className="choices">
            {["Near miss", "Injury", "Damage", "Pollution", "Non-conformity"].map((t) => (
              <label className="choice" key={t}>
                <input type="radio" name="nc" checked={r.ncType === t} onChange={() => set({ ncType: t })} />
                <span>{t}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {r.items && (
        <fieldset className="q">
          <legend>{kind === "check" ? "Checked" : kind === "review" ? "Reviewed" : "Shown"}</legend>
          <div className="checks">
            {r.items.map((it, i) => (
              <label key={it.label} className="act act--row">
                <input type="checkbox" checked={it.ok} onChange={() => set({ items: r.items!.map((x, j) => (j === i ? { ...x, ok: !x.ok } : x)) })} />
                <span className="act__box" aria-hidden="true" />
                <span>{it.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {kind !== "check" && (
        <label className="field">
          <span>{kind === "familiarization" ? "Shown by" : "People involved"}</span>
          <input type="text" value={r.people} onChange={(e) => set({ people: e.target.value })} placeholder={state.crew.map((c) => c.name).slice(0, 2).join(", ")} />
        </label>
      )}

      <label className="field">
        <span>{kind === "drill" ? "How it went and what to improve" : kind === "incident" ? "Description" : "Notes"}</span>
        <textarea value={r.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>

      {kind === "incident" && (
        <>
          <label className="field">
            <span>Manual section involved</span>
            <input type="text" value={r.section ?? ""} onChange={(e) => set({ section: e.target.value })} placeholder="e.g. 6.2 Voyage planning and navigation" />
          </label>
          <label className="field">
            <span>Root cause</span>
            <textarea rows={2} value={r.rootCause ?? ""} onChange={(e) => set({ rootCause: e.target.value })} />
          </label>
          <label className="field">
            <span>Correction</span>
            <textarea rows={2} value={r.correction ?? ""} onChange={(e) => set({ correction: e.target.value })} />
          </label>
          <p className="muted small">Report marine occurrences to the TSB and Transport Canada as the regulations require. This log does not do that for you.</p>
        </>
      )}

      <PhotoPicker photos={r.photos ?? []} onChange={(photos) => set({ photos: photos.length ? photos : undefined })} />

      <label className="field">
        <span>Signed by</span>
        <input type="text" value={r.signedBy} onChange={(e) => set({ signedBy: e.target.value })} required />
      </label>
      <SignaturePad label={`Signature${r.signedBy.trim() ? ` of ${r.signedBy.trim()}` : ""} (optional)`} value={r.signature} onChange={(signature) => set({ signature })} />
      <div className="actions">
        <button className="btn btn--ink" type="submit" disabled={!valid}>
          Save record
        </button>
        <button
          className="btn btn--quiet"
          type="button"
          onClick={() => {
            // Photos taken for a record that was never saved.
            (r.photos ?? []).forEach((p) => deletePhotoLocal(p.id).catch(() => {}));
            onCancel();
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

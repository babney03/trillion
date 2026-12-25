import { SignatureView } from "./SignaturePad";
import { Thumb } from "./Photos";
import { KeelsonState, Vessel, LogRecord, RecordKind, formatDate, today, revisionsFor } from "@/lib/store";
import { basisLabel } from "@/lib/upkeep";
import Manual, { vesselClass } from "./Manual";

// Everything an inspector asks for, in one printable document: the current
// manual, then every record in the chosen period, then what's coming due.

const sections: { kind: RecordKind; title: string; empty: string }[] = [
  { kind: "drill", title: "Drills", empty: "No drills recorded in this period." },
  { kind: "familiarization", title: "Crew familiarization", empty: "No familiarization records in this period." },
  { kind: "check", title: "Pre-departure checks", empty: "No checks recorded in this period." },
  { kind: "incident", title: "Incidents, near misses and non-conformities", empty: "No reports in this period." },
  { kind: "maintenance", title: "Maintenance", empty: "No maintenance recorded in this period." },
  { kind: "review", title: "Internal reviews", empty: "No internal reviews in this period." },
];

function RecordRow({ r }: { r: LogRecord }) {
  const done = r.items?.filter((i) => i.ok).length ?? 0;
  return (
    <tr>
      <td className="nowrap">{formatDate(r.date)}</td>
      <td>
        <b>{r.title}</b>
        {r.people && <div className="muted">People: {r.people}</div>}
        {r.items && (
          <div className="muted">
            {done} of {r.items.length} items checked
            {done < r.items.length && `: not done: ${r.items.filter((i) => !i.ok).map((i) => i.label).join("; ")}`}
          </div>
        )}
        {r.notes && <div>{r.notes}</div>}
        {r.photos && r.photos.length > 0 && (
          <div className="pack__photos">
            {r.photos.map((p) => (
              <figure key={p.id}>
                <Thumb photo={p} />
                {p.caption && <figcaption>{p.caption}</figcaption>}
              </figure>
            ))}
          </div>
        )}
        {r.kind === "incident" && (
          <div className="pack__nc">
            {r.ncType && <span>Type: {r.ncType}. </span>}
            {r.section && <span>Manual section: {r.section}. </span>}
            {r.rootCause && <span>Root cause: {r.rootCause}. </span>}
            {r.correction && <span>Correction: {r.correction}. </span>}
            <span>Status: {r.closed ? "closed" : "open"}.</span>
          </div>
        )}
      </td>
      <td>
        {r.signedBy || "—"}
        {r.signature && <SignatureView sig={r.signature} name={r.signedBy} />}
      </td>
    </tr>
  );
}

export default function InspectionPack({ state, vessel, from, to }: { state: KeelsonState; vessel: Vessel; from: string; to: string }) {
  const cls = vesselClass(vessel);
  const revs = revisionsFor(state, vessel.id);
  const rev = revs[revs.length - 1];
  const inRange = state.records
    .filter((r) => r.vesselId === vessel.id && r.date >= from && r.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
  const upkeep = [...vessel.upkeep].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  const t = today();

  return (
    <article className="pack" aria-label="Inspection pack">
      <header className="pack__cover">
        <h1>Safety management system: inspection pack</h1>
        <p className="doc__vessel">
          {vessel.name || "Vessel"}
          {vessel.officialNumber ? ` · ${vessel.officialNumber}` : ""}
        </p>
        <div className="tb">
          <div className="tb__row">
            <div className="tb__cell">
              <span className="label">Class</span>
              <span className="tb__val">{cls.classLabel}</span>
            </div>
            <div className="tb__cell">
              <span className="label">Ship manager</span>
              <span className="tb__val">{state.company.shipManager || "—"}</span>
            </div>
          </div>
          <div className="tb__row">
            <div className="tb__cell">
              <span className="label">Records from</span>
              <span className="tb__val">
                {formatDate(from)} to {formatDate(to)}
              </span>
            </div>
            <div className="tb__cell">
              <span className="label">Manual</span>
              <span className="tb__val">{rev ? `Revision ${rev.rev}, ${formatDate(rev.date)}` : "Draft, not issued"}</span>
            </div>
            <div className="tb__cell">
              <span className="label">Prepared</span>
              <span className="tb__val">{formatDate(t)}</span>
            </div>
          </div>
        </div>
        <ol className="pack__toc">
          <li>The SMS manual</li>
          <li>Records: {sections.map((s) => s.title.toLowerCase()).join(", ")}</li>
          <li>Documents and equipment</li>
          <li>Crew and certificates</li>
        </ol>
      </header>

      <section className="pack__part">
        <h2 className="pack__h">Part 1. The SMS manual</h2>
        <Manual state={state} vessel={vessel} />
      </section>

      <section className="pack__part">
        <h2 className="pack__h">Part 2. Records</h2>
        <p>
          {inRange.length} record{inRange.length === 1 ? "" : "s"} between {formatDate(from)} and {formatDate(to)}.
        </p>
        {sections.map((sec) => {
          const rows = inRange.filter((r) => r.kind === sec.kind);
          return (
            <div key={sec.kind} className="pack__records">
              <h3>
                {sec.title} ({rows.length})
              </h3>
              {rows.length === 0 ? (
                <p className="muted">{sec.empty}</p>
              ) : (
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Record</th>
                      <th>Signed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <RecordRow key={r.id} r={r} />
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </section>

      <section className="pack__part">
        <h2 className="pack__h">Part 3. Documents and equipment</h2>
        {upkeep.length === 0 ? (
          <p className="muted">No documents or equipment tracked.</p>
        ) : (
          <table className="grid">
            <thead>
              <tr>
                <th>Item</th>
                <th>Next due</th>
                <th>Last done</th>
                <th>Basis</th>
              </tr>
            </thead>
            <tbody>
              {upkeep.map((u) => (
                <tr key={u.id}>
                  <td>
                    <b>{u.title}</b>
                    {u.due && u.due < t && <div className="pack__over">Overdue</div>}
                  </td>
                  <td className="nowrap">{u.due ? formatDate(u.due) : "Not set"}</td>
                  <td className="nowrap">{u.lastDone ? formatDate(u.lastDone) : "—"}</td>
                  <td>{basisLabel[u.basis]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="pack__part">
        <h2 className="pack__h">Part 4. Crew and certificates</h2>
        {state.crew.length === 0 ? (
          <p className="muted">No crew listed.</p>
        ) : (
          <table className="grid">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Certificates</th>
                <th>Familiarized on this vessel</th>
              </tr>
            </thead>
            <tbody>
              {state.crew.map((c) => {
                const fam = state.records
                  .filter((r) => r.vesselId === vessel.id && r.kind === "familiarization" && r.title === c.name)
                  .sort((a, b) => b.date.localeCompare(a.date))[0];
                return (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.role}</td>
                    <td>{c.certs.map((x) => (x.expires ? `${x.name} (expires ${formatDate(x.expires)})` : x.name)).join(", ") || "—"}</td>
                    <td>
                      {fam ? <span className="nowrap">{formatDate(fam.date)}</span> : "Not recorded"}
                      {fam?.signoff && <small className="pack__note">Signed by {fam.signedBy} on their own phone</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <footer className="doc__foot">
        Prepared with Keelson from the operator&rsquo;s own records. Keelson is not affiliated with Transport Canada.
      </footer>
    </article>
  );
}

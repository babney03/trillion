import { KeelsonState, Vessel, formatDate, revisionsFor } from "@/lib/store";
import {
  emergencyProcedures,
  operatingProcedures,
  forActivities,
  riskLevel,
  drillTypes,
  activities,
  predepartureChecklist,
  reviewChecklist,
  ProcedureTemplate,
} from "@/lib/library";
import { categoryLabel, basisLabel } from "@/lib/upkeep";
import { classify, answersFor } from "@/lib/classify";

export { answersFor };

export function vesselClass(v: Vessel) {
  return classify(answersFor(v));
}

function Blank({ v, hint }: { v: string; hint: string }) {
  return v ? <>{v}</> : <span className="blank">{hint}</span>;
}

// Policy, then who does what, for each chapter. Kept short so a skipper reads it.
function Policy({ children }: { children: React.ReactNode }) {
  return (
    <>
      <h3>Policy</h3>
      <p>{children}</p>
    </>
  );
}

function Who({ rows }: { rows: [string, string][] }) {
  return (
    <>
      <h3>Responsibilities</h3>
      <table className="kv">
        <tbody>
          {rows.map(([r, d]) => (
            <tr key={r}>
              <th>{r}</th>
              <td>{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Proc({ p, num }: { p: ProcedureTemplate; num: string }) {
  return (
    <div className="proc">
      <h3>
        {num} {p.title}
      </h3>
      {p.purpose && (
        <p>
          <b>Purpose.</b> {p.purpose}
        </p>
      )}
      {p.who && (
        <p>
          <b>Responsible.</b> {p.who}
        </p>
      )}
      <ol>
        {p.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {p.record && (
        <p>
          <b>Record.</b> {p.record}
        </p>
      )}
    </div>
  );
}

function FormRows({ cols, rows }: { cols: string[]; rows: number }) {
  return (
    <table className="grid form">
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, i) => (
          <tr key={i}>
            {cols.map((c) => (
              <td key={c}>&nbsp;</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CHAPTERS = [
  "Introduction and scope",
  "Safety and environmental protection policy",
  "Responsibility and authority",
  "Resources and personnel",
  "Hazards and risk",
  "Operating procedures",
  "Emergency preparedness",
  "Drills and exercises",
  "Maintenance",
  "Reporting occurrences, hazards and non-conformities",
  "Review and continuous improvement",
  "Documents and records",
];

const APPENDICES = ["A. Pre-departure checklist", "B. Familiarization record", "C. Drill record", "D. Occurrence and non-conformity report", "E. Internal review checklist"];

export default function Manual({ state, vessel }: { state: KeelsonState; vessel: Vessel }) {
  const c = state.company;
  const cls = vesselClass(vessel);
  const class4 = cls.classLabel.startsWith("Class 4");
  const ops = forActivities(operatingProcedures, vessel.activities);
  const ems = forActivities(emergencyProcedures, vessel.activities);
  const revisions = revisionsFor(state, vessel.id);
  const rev = revisions[revisions.length - 1];
  const actLabels = activities.filter((a) => vessel.activities.includes(a.key)).map((a) => a.label.toLowerCase());
  const carriesPassengers = vessel.activities.includes("passengers") || vessel.activities.includes("fishingGuests");
  const drills = drillTypes.filter((d) => d.key !== "passengers" || carriesPassengers);
  const master = state.crew.find((p) => /master|skipper|captain/i.test(p.role))?.name;
  const vname = vessel.name || "the vessel";
  const sm = c.shipManager || "the ship manager";
  const upkeep = [...vessel.upkeep].sort((a, b) => a.category.localeCompare(b.category) || (a.due || "9").localeCompare(b.due || "9"));
  const h = (n: number) => `${n}. ${CHAPTERS[n - 1]}`;

  return (
    <article className="doc" aria-label="Safety management system manual">
      <header className="doc__cover">
        <div>
          <h1>Safety Management System</h1>
          <p className="doc__vessel">
            <Blank v={vessel.name} hint="Vessel name" /> · <Blank v={vessel.officialNumber} hint="Official number" />
          </p>
        </div>
        <div className="tb doc__tb">
          <div className="tb__row">
            <div className="tb__cell">
              <span className="label">Ship manager</span>
              <span className="tb__val">
                <Blank v={c.shipManager} hint="Name" />
              </span>
            </div>
            <div className="tb__cell">
              <span className="label">Class</span>
              <span className="tb__val">{cls.classLabel}</span>
            </div>
          </div>
          <div className="tb__row">
            <div className="tb__cell">
              <span className="label">Revision</span>
              <span className="tb__val">{rev ? `${rev.rev} · ${formatDate(rev.date)}` : "Draft, not issued"}</span>
            </div>
            <div className="tb__cell">
              <span className="label">Ref.</span>
              <span className="tb__val">SOR/2024-133 · TP 15566</span>
            </div>
          </div>
        </div>
      </header>

      {!rev && (
        <p className="doc__draft">
          Draft. Read every section, change what does not match how this vessel works, then issue revision 1. You are responsible for the final content.
        </p>
      )}

      <section className="doc__toc">
        <h2>Contents</h2>
        <ol>
          {CHAPTERS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
        <p>
          <b>Appendices.</b> {APPENDICES.join(" · ")}
        </p>
      </section>

      <section>
        <h2>Revision record</h2>
        <table className="grid">
          <thead>
            <tr>
              <th>Rev</th>
              <th>Date</th>
              <th>By</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {revisions.length === 0 ? (
              <tr>
                <td colSpan={4} className="blank">
                  Not issued yet
                </td>
              </tr>
            ) : (
              revisions.map((r) => (
                <tr key={r.rev}>
                  <td>{r.rev}</td>
                  <td className="nowrap">{formatDate(r.date)}</td>
                  <td>{r.by}</td>
                  <td>{r.note}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <p>
          <b>Copies.</b> The current revision is kept on board {vname}, and a copy is kept by the ship manager ashore. Old copies are removed from the
          vessel when a new revision is issued.
        </p>
      </section>

      {/* 1 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(1)}</h2>
        <h3>Purpose</h3>
        <p>
          This manual is the safety management system for {vname}. It sets out how the vessel is operated safely and without pollution: who is
          responsible for what, the hazards of the work and how they are controlled, what to do in an emergency, and how the system is kept up and
          improved. Everyone who works on board must know it and follow it.
        </p>
        <h3>Scope</h3>
        <table className="kv">
          <tbody>
            <tr>
              <th>Company</th>
              <td>
                <Blank v={c.name} hint="Company or owner name" />
                {c.address && `, ${c.address}`}
              </td>
            </tr>
            <tr>
              <th>Ship manager</th>
              <td>
                <Blank v={c.shipManager} hint="Name" /> · <Blank v={c.phone} hint="Phone" /> · <Blank v={c.email} hint="Email" />
              </td>
            </tr>
            <tr>
              <th>Designated person ashore</th>
              <td>{c.dpa || "Not appointed (recommended for this class, not required)"}</td>
            </tr>
            <tr>
              <th>Vessel</th>
              <td>
                <Blank v={vessel.name} hint="Name" />, official number <Blank v={vessel.officialNumber} hint="C00000BC" />
              </td>
            </tr>
            <tr>
              <th>Particulars</th>
              <td>
                Length <Blank v={vessel.lengthM} hint="—" /> m · <Blank v={vessel.grossTonnage} hint="—" /> GT · up to <Blank v={vessel.maxPersons} hint="—" />{" "}
                persons
              </td>
            </tr>
            <tr>
              <th>Home port</th>
              <td>
                <Blank v={vessel.homePort} hint="Home port" />
              </td>
            </tr>
            <tr>
              <th>Operations</th>
              <td>
                {vessel.area}. {vessel.season}.{actLabels.length > 0 && ` Work includes ${actLabels.join(", ")}.`}
              </td>
            </tr>
            <tr>
              <th>Weather limits</th>
              <td>{vessel.weatherLimits}</td>
            </tr>
          </tbody>
        </table>
        <p>Any work outside these operations or limits is planned and assessed first (chapter 5), and this manual is revised if it becomes regular.</p>
        <h3>Basis</h3>
        <p>
          This system is written to meet the Marine Safety Management System Regulations (SOR/2024-133) for a {cls.classLabel.toLowerCase()} vessel,
          following Transport Canada&rsquo;s guidance in TP 15566. It works alongside, and does not replace, the other regulations that apply to the
          vessel, which may include the Small Vessel Regulations, the Collision Regulations, the Marine Personnel Regulations and the Vessel Pollution and
          Dangerous Chemicals Regulations.
        </p>
        <h3>Words used in this manual</h3>
        <table className="kv">
          <tbody>
            <tr>
              <th>Ship manager</th>
              <td>The person responsible for this system and for the safe operation of the vessel: {sm}.</td>
            </tr>
            <tr>
              <th>Master</th>
              <td>The person in command of the vessel on a trip{master ? ` (usually ${master})` : ""}.</td>
            </tr>
            <tr>
              <th>Crew</th>
              <td>Everyone who works on board.</td>
            </tr>
            <tr>
              <th>Occurrence</th>
              <td>An accident or incident: injury, damage, fire, flooding, grounding, collision, person overboard or pollution.</td>
            </tr>
            <tr>
              <th>Near miss</th>
              <td>Something that could have caused an occurrence but did not.</td>
            </tr>
            <tr>
              <th>Non-conformity</th>
              <td>Any time this system was not followed, or did not work as written.</td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* 2 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(2)}</h2>
        <p className="doc__policy">{c.policy}</p>
        <h3>Objectives</h3>
        <ul>
          <li>Provide safe working practices and a safe working environment on board.</li>
          <li>Assess the risks to people, the vessel and the environment, and put controls in place.</li>
          <li>Keep crew trained and practised in emergencies.</li>
          <li>Prevent pollution of the water and the shore.</li>
          <li>Meet the regulations that apply to the vessel.</li>
          <li>Learn from occurrences, near misses and reviews, and keep improving.</li>
        </ul>
        <h3>How the policy is put into practice</h3>
        <p>
          The ship manager makes sure the policy is understood by every person who works on board. It is shown to new crew during familiarization
          (chapter 4), kept in this manual on board, and checked at every review (chapter 11).
        </p>
        <p className="sig">
          Signed: ______________________ <Blank v={c.shipManager} hint="Ship manager" />, ship manager &nbsp; Date: ____________
        </p>
      </section>

      {/* 3 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(3)}</h2>
        <Policy>
          Every person who works on board knows who is in charge, what they are responsible for and how to raise a safety concern. The master has
          overriding authority on board for safety and pollution prevention.
        </Policy>
        <Who
          rows={[
            [
              "Ship manager",
              `Responsible for this system. Gives the master and crew what they need to follow it: a fit vessel, equipment, trained people and time. Keeps the manual current, follows up reports, and carries out the review.`,
            ],
            ...(c.dpa
              ? ([["Designated person ashore", `${c.dpa}. A link between the vessel and the ship manager. Any crew member can raise a safety concern with them directly.`]] as [string, string][])
              : []),
            [
              "Master",
              "In command on board. Makes sure this system is followed on every trip. Has the authority, and the duty, to refuse a trip, stop any work, change plans or return to port when safety requires it, without having to ask the ship manager first.",
            ],
            ["Crew", "Follow this system and the master's orders. Report hazards, near misses, occurrences and anything not working. Stop work that is unsafe."],
          ]}
        />
        <h3>People</h3>
        {state.crew.length > 0 ? (
          <table className="grid">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Certificates</th>
              </tr>
            </thead>
            <tbody>
              {state.crew.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.role}</td>
                  <td>{p.certs.map((x) => (x.expires ? `${x.name} (exp. ${formatDate(x.expires)})` : x.name)).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="blank">Add crew in Boat → Crew.</p>
        )}
        <h3>Communication</h3>
        <ol>
          <li>On board: by voice, with agreed hand signals for deck work, and by VHF radio.</li>
          <li>Ship to shore: by VHF or phone. The master tells the ship manager of any occurrence as soon as it is safe to do so.</li>
          <li>The ship manager and master speak before each trip outside the usual area and after any occurrence.</li>
          <li>Safety concerns can be raised by anyone, at any time, with the master or the ship manager, without blame.</li>
        </ol>
      </section>

      {/* 4 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(4)}</h2>
        <Policy>
          Everyone who works on board holds the certificates their job needs, is familiarized with the vessel before they start, and is fit for
          duty.
        </Policy>
        <Who
          rows={[
            ["Ship manager", "Checks certificates before a person starts, keeps a copy, and tracks expiry dates."],
            ["Master", "Familiarizes each new crew member and does not let anyone work who is not qualified or not fit."],
            ["Crew", "Keep their certificates valid and tell the master if they are not fit for duty."],
          ]}
        />
        <h3>4.1 Qualifications</h3>
        <p>
          Certificates of competency, training and medical fitness are held as required by the Marine Personnel Regulations for the vessel and the
          work. The certificates held are listed in chapter 3. Expiry dates are tracked and renewed before they lapse.
        </p>
        <h3>4.2 Familiarization of new crew</h3>
        <p>Before a new crew member works on board, or returns after a long absence, the master shows them:</p>
        <ol>
          <li>The location and use of every item of safety equipment: lifejackets, lifebuoys, extinguishers, flares, EPIRB, liferaft, first aid kit.</li>
          <li>The emergency procedures in chapter 7, and their own duties in each.</li>
          <li>How to raise the alarm and use the VHF radio.</li>
          <li>Their duties, who they report to, and the master's authority.</li>
          <li>The hazards of the work and the controls in chapter 5.</li>
          <li>Where this manual is kept.</li>
        </ol>
        <p>The crew member and the master sign the familiarization record (appendix B).</p>
        <h3>4.3 Training</h3>
        <p>
          Crew are trained on the job in the procedures in this manual and practise emergencies in drills (chapter 8). Any further training a person
          needs is agreed with the ship manager and recorded.
        </p>
      </section>

      {/* 5 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(5)}</h2>
        <Policy>
          The risks of every operation on board are identified and assessed, and controls are in place to reduce them as far as practical. The
          hazard register below is kept current.
        </Policy>
        <Who
          rows={[
            ["Ship manager", "Keeps the hazard register, and reviews it at least yearly and after any occurrence or change to the work."],
            ["Master and crew", "Follow the controls, and report new hazards and controls that do not work."],
          ]}
        />
        <h3>5.1 How risks are assessed</h3>
        <ol>
          <li>List the hazards of each operation: what could hurt someone, damage the vessel or cause pollution.</li>
          <li>Rate the likelihood and severity of each, from 1 (lowest) to 5 (highest).</li>
          <li>Risk = likelihood × severity. High is 12 or more; medium is 6 to 11; low is 5 or less.</li>
          <li>Put controls in place, starting with the highest risks. Remove the hazard if you can; if not, guard against it, set a procedure, and use protective equipment.</li>
          <li>Before new work, a new route or a new piece of equipment, assess it the same way and add it to the register.</li>
        </ol>
        <h3>5.2 Hazard register</h3>
        <table className="grid hz">
          <thead>
            <tr>
              <th>Hazard</th>
              <th>Risk</th>
              <th>Controls</th>
            </tr>
          </thead>
          <tbody>
            {vessel.hazards.map((hz) => {
              const s = hz.likelihood * hz.severity;
              return (
                <tr key={hz.id}>
                  <td>
                    <b>{hz.title}</b>
                    <br />
                    <span className="muted">{hz.description}</span>
                  </td>
                  <td className="nowrap">
                    {hz.likelihood}×{hz.severity} = <b>{s}</b>
                    <br />
                    {riskLevel(s)}
                  </td>
                  <td>
                    <ul>
                      {hz.controls.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* 6 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(6)}</h2>
        <Policy>
          Every routine operation on board follows a written procedure. Procedures are kept simple, match how the vessel actually works, and are
          changed when they do not.
        </Policy>
        <Who
          rows={[
            ["Master", "Makes sure each procedure is followed on every trip."],
            ["Crew", "Follow the procedures and say when one does not match the work."],
            ["Ship manager", "Updates procedures after reports and reviews."],
          ]}
        />
        {ops.map((p, i) => (
          <Proc key={p.key} p={p} num={`6.${i + 1}`} />
        ))}
      </section>

      {/* 7 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(7)}</h2>
        <Policy>
          The vessel and its crew are ready for the emergencies that could happen on board. Every person knows where the safety equipment is and
          what to do in each emergency below.
        </Policy>
        <Who
          rows={[
            ["Master", "Takes charge in every emergency, sends distress or urgency calls, and gives the order to abandon."],
            ["Crew", "Raise the alarm, carry out their duties in each procedure, and help others."],
            ["Ship manager", "Provides the equipment, makes sure it is serviced, and supports the vessel from shore."],
          ]}
        />
        <h3>Emergency contacts</h3>
        <table className="kv">
          <tbody>
            <tr>
              <th>Distress at sea</th>
              <td>VHF channel 16 or DSC distress. Marine Communications and Traffic Services and the Joint Rescue Coordination Centre respond.</td>
            </tr>
            <tr>
              <th>Ashore or in cell coverage</th>
              <td>911</td>
            </tr>
            <tr>
              <th>Pollution</th>
              <td>Canadian Coast Guard regional pollution line (1-800-889-8852 in the Pacific region; check the number for your region)</td>
            </tr>
            <tr>
              <th>Ship manager</th>
              <td>
                <Blank v={c.shipManager} hint="Name" /> · <Blank v={c.phone} hint="Phone" />
              </td>
            </tr>
            <tr>
              <th>Shore contact for trip plans</th>
              <td>______________________ · ______________</td>
            </tr>
          </tbody>
        </table>
        {ems.map((p, i) => (
          <Proc key={p.key} p={p} num={`7.${i + 1}`} />
        ))}
      </section>

      {/* 8 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(8)}</h2>
        <Policy>
          Emergencies are practised often enough that every person can do their part without thinking about it. Each drill is recorded.
        </Policy>
        <Who
          rows={[
            ["Master", "Plans and runs drills, and records them."],
            ["Crew", "Take part and say what did not work."],
            ["Ship manager", "Checks drills are done and acts on what they find."],
          ]}
        />
        <h3>8.1 Schedule</h3>
        <p>
          Drills are held on a rotating schedule so that each one below is practised at least every {state.drillCycleMonths} months, at the start of
          each season, and when a new crew member joins. Check the Marine Personnel Regulations for any drill frequency that applies to your vessel.
        </p>
        <ul>
          {drills.map((d) => (
            <li key={d.key}>{d.label}</li>
          ))}
        </ul>
        <h3>8.2 Running a drill</h3>
        <ol>
          <li>Pick the drill and a safe time and place. Tell the crew it is a drill.</li>
          <li>Run it as close to the real thing as is safe: raise the alarm, use the equipment, do each step of the procedure.</li>
          <li>Afterwards, talk through what went well and what did not.</li>
          <li>Fix any equipment or procedure that did not work.</li>
          <li>Record the date, the drill, who took part and what was learned (appendix C).</li>
        </ol>
      </section>

      {/* 9 ─────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(9)}</h2>
        <Policy>
          The vessel, its machinery and its safety equipment are kept in working order, serviced on schedule, and checked before each trip. Defects
          that affect safety are fixed before the vessel sails.
        </Policy>
        <Who
          rows={[
            ["Ship manager", "Plans maintenance and servicing, and makes sure it is done and recorded."],
            ["Master", "Does the pre-departure check and does not sail with a defect that affects safety."],
            ["Crew", "Report defects to the master."],
          ]}
        />
        <h3>9.1 Planned maintenance</h3>
        <ol>
          <li>Machinery is maintained to the maker&rsquo;s schedule: engine hours, filters, belts, impellers, steering, bilge pumps and alarms.</li>
          <li>Safety equipment is serviced or replaced by the dates below.</li>
          <li>The hull and fittings are inspected at each haul-out.</li>
          <li>Each job is recorded with the date, what was done and by whom.</li>
        </ol>
        <h3>9.2 Defects</h3>
        <ol>
          <li>Anyone who finds a defect reports it to the master.</li>
          <li>The master decides whether the vessel can sail. If the defect affects safety, it does not sail until it is fixed.</li>
          <li>The defect and the repair are recorded.</li>
        </ol>
        <h3>9.3 Equipment, servicing and certificates</h3>
        {upkeep.length > 0 ? (
          <table className="grid">
            <thead>
              <tr>
                <th>Item</th>
                <th>Type</th>
                <th>Next due</th>
                <th>Interval from</th>
              </tr>
            </thead>
            <tbody>
              {upkeep.map((u) => (
                <tr key={u.id}>
                  <td>{u.title}</td>
                  <td>{categoryLabel[u.category]}</td>
                  <td className="nowrap">{u.due ? formatDate(u.due) : <span className="blank">Set date</span>}</td>
                  <td>{basisLabel[u.basis]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="blank">Add equipment and dates in Boat → Documents and equipment.</p>
        )}
      </section>

      {/* 10 ────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(10)}</h2>
        <Policy>
          Every occurrence, near miss, hazard and non-conformity is reported, looked into and put right, so it does not happen again. Anyone can
          report without blame.
        </Policy>
        <Who
          rows={[
            ["Anyone on board", "Reports to the master as soon as it is safe to do so."],
            ["Master", "Makes the vessel safe, tells the ship manager, and makes the required reports to authorities."],
            ["Ship manager", "Finds the root cause, agrees the correction, and follows the report until it is closed."],
          ]}
        />
        <h3>10.1 What to report</h3>
        <ul>
          <li>Occurrences: injury, death, person overboard, fire, flooding, collision, grounding, capsize, loss of the vessel, pollution.</li>
          <li>Near misses.</li>
          <li>Hazards that are not in the register, or controls that do not work.</li>
          <li>Non-conformities: any time this system was not followed or did not work.</li>
        </ul>
        <h3>10.2 Reporting to authorities</h3>
        <p>
          A marine occurrence is reported to the Transportation Safety Board as soon as possible, by the quickest means available, as the
          Transportation Safety Board Regulations require (see tsb.gc.ca). Transport Canada is told as its regulations require. Pollution is
          reported to the Canadian Coast Guard.
        </p>
        <h3>10.3 Inside the company</h3>
        <ol>
          <li>Record the report: type, date, what happened, and the section of this manual involved (appendix D).</li>
          <li>Find the root cause. Ask why it happened until you reach something that can be changed.</li>
          <li>Agree a correction and who will do it by when.</li>
          <li>Update the hazard register or procedures if needed, and tell the crew.</li>
          <li>Close the report, signed by the ship manager, once the correction is done.</li>
        </ol>
      </section>

      {/* 11 ────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(11)}</h2>
        <Policy>The system is checked regularly to make sure it works and is followed, and it is improved when it is not.</Policy>
        <Who
          rows={[
            ["Ship manager", "Carries out or arranges the review, and makes the changes it calls for."],
            ["Master and crew", "Take part and say what is not working."],
          ]}
        />
        <h3>11.1 Review</h3>
        <ol>
          <li>The whole system is reviewed at least every 12 months, and after any serious occurrence or major change to the vessel or the work.</li>
          <li>Where possible the review is done by someone other than the person who runs the area being reviewed.</li>
          <li>Use the internal review checklist (appendix E). Look at the records: drills, checks, maintenance, familiarizations and reports.</li>
          <li>Talk to the master and crew.</li>
          <li>Record findings and actions, with who will do each by when.</li>
          <li>Revise this manual where something needs to change, and issue a new revision.</li>
        </ol>
        <p className="muted">
          {class4
            ? "For Class 4 vessels the regulations require this evaluation at intervals of no more than 12 months, with results kept for at least 5 years."
            : "For Class 5 vessels the regulations require procedures for continuous improvement; this yearly review is how this vessel meets that."}
        </p>
      </section>

      {/* 12 ────────────────────────────────────────────────────────── */}
      <section>
        <h2>{h(12)}</h2>
        <Policy>
          The current revision of this manual is on board and available to the crew and to inspectors. Records show the system is in use.
        </Policy>
        <Who rows={[["Ship manager", "Controls the manual, issues revisions, and keeps the records."]]} />
        <h3>12.1 Document control</h3>
        <ol>
          <li>Only the ship manager issues a new revision. Each revision gets a number, a date and a note of what changed.</li>
          <li>The revision record at the front of this manual is updated.</li>
          <li>Old copies are removed from the vessel. One copy of each old revision is kept ashore.</li>
          <li>Crew are told of changes that affect them.</li>
        </ol>
        <h3>12.2 Records</h3>
        <table className="grid">
          <thead>
            <tr>
              <th>Record</th>
              <th>Kept by</th>
            </tr>
          </thead>
          <tbody>
            {[
              "Pre-departure checks",
              "Drills",
              "Familiarizations",
              "Maintenance and defects",
              "Occurrence, near miss and non-conformity reports",
              "Reviews",
              "Crew certificates",
              "Revisions of this manual",
            ].map((r) => (
              <tr key={r}>
                <td>{r}</td>
                <td>Ship manager</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Records are kept for at least 5 years{class4 ? "." : ". The regulations set no period for Class 5; keeping them shows an inspector the system is in use."}
        </p>
      </section>

      {/* Appendices ───────────────────────────────────────────────── */}
      <section className="doc__appx">
        <h2>Appendix A. Pre-departure checklist</h2>
        <p>Vessel: {vname} &nbsp; Date: ____________ &nbsp; Master: ______________________</p>
        <table className="grid form">
          <thead>
            <tr>
              <th>Check</th>
              <th>OK</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {[...predepartureChecklist, "Crew fit for duty", "Everyone on board counted", ...(carriesPassengers ? ["Passenger safety briefing given"] : [])].map((x) => (
              <tr key={x}>
                <td>{x}</td>
                <td>&nbsp;</td>
                <td>&nbsp;</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="doc__appx">
        <h2>Appendix B. Familiarization record</h2>
        <p>Crew member: ______________________ &nbsp; Role: ______________ &nbsp; Date: ____________</p>
        <table className="grid form">
          <thead>
            <tr>
              <th>Shown</th>
              <th>Done</th>
            </tr>
          </thead>
          <tbody>
            {["Safety equipment: location and use", "Emergency procedures and own duties", "Raising the alarm and the VHF radio", "Duties and authority", "Hazards and controls", "Where this manual is kept"].map((x) => (
              <tr key={x}>
                <td>{x}</td>
                <td>&nbsp;</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sig">Crew member: ______________________ &nbsp; Master: ______________________</p>
      </section>

      <section className="doc__appx">
        <h2>Appendix C. Drill record</h2>
        <FormRows cols={["Date", "Drill", "Who took part", "What we learned", "Signed"]} rows={6} />
      </section>

      <section className="doc__appx">
        <h2>Appendix D. Occurrence and non-conformity report</h2>
        <table className="kv form">
          <tbody>
            {[
              "Type (occurrence, near miss, hazard, non-conformity)",
              "Date, time and position",
              "Reported by",
              "What happened",
              "Manual section involved",
              "Reported to authorities (who, when)",
              "Root cause",
              "Correction, who, by when",
              "Closed (date, ship manager's signature)",
            ].map((x) => (
              <tr key={x}>
                <th>{x}</th>
                <td>&nbsp;</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="doc__appx">
        <h2>Appendix E. Internal review checklist</h2>
        <p>Date: ____________ &nbsp; Reviewed by: ______________________</p>
        <table className="grid form">
          <thead>
            <tr>
              <th>Check</th>
              <th>OK</th>
              <th>Finding and action</th>
            </tr>
          </thead>
          <tbody>
            {reviewChecklist.map((x) => (
              <tr key={x}>
                <td>{x}</td>
                <td>&nbsp;</td>
                <td>&nbsp;</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <footer className="doc__foot">
        Prepared with Keelson. Based on Transport Canada TP 15566. This manual is the operator&rsquo;s document; Keelson is not affiliated with Transport
        Canada.
      </footer>
    </article>
  );
}

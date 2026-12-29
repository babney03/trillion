"use client";

import { useState } from "react";
import { usePlan } from "./Plan";
import { KeelsonState, Vessel, LogRecord, uid, today, addMonths, formatDate, upkeepContext } from "@/lib/store";
import {
  UpkeepItem,
  UpkeepCategory,
  basisLabel,
  categoryLabel,
  repeatOptions,
  suggestionsFor,
  itemFromTemplate,
} from "@/lib/upkeep";

type Update = (fn: (s: KeelsonState) => KeelsonState) => void;

// Marks an item done: logs a maintenance record as proof and moves the due
// date on by its repeat interval. Shared by the Boat panel and Today.
export function markUpkeepDone(update: Update, vessel: Vessel, itemId: string, signedBy: string) {
  update((s) => {
    const v = s.vessels.find((x) => x.id === vessel.id);
    const item = v?.upkeep.find((u) => u.id === itemId);
    if (!v || !item) return s;
    const t = today();
    const next = item.repeatMonths > 0 ? addMonths(t, item.repeatMonths) : "";
    const record: LogRecord = {
      id: uid(),
      vesselId: v.id,
      kind: "maintenance",
      date: t,
      title: item.title,
      people: "",
      notes: next ? `Done. Next due ${formatDate(next)}.` : "Done. Set the new date when the replacement is in place.",
      signedBy,
    };
    return {
      ...s,
      records: [...s.records, record],
      vessels: s.vessels.map((x) =>
        x.id === v.id ? { ...x, upkeep: x.upkeep.map((u) => (u.id === itemId ? { ...u, lastDone: t, due: next } : u)) } : x,
      ),
    };
  });
}

function dueState(due: string): "overdue" | "soon" | "ok" | "none" {
  if (!due) return "none";
  const d = Math.round((new Date(due + "T00:00:00").getTime() - new Date(today() + "T00:00:00").getTime()) / 86_400_000);
  return d < 0 ? "overdue" : d <= 30 ? "soon" : "ok";
}

export default function UpkeepPanel({ state, vessel, update }: { state: KeelsonState; vessel: Vessel; update: Update }) {
  const plan = usePlan();
  const [adding, setAdding] = useState(false);
  const [custom, setCustom] = useState("");
  const setItem = (id: string, patch: Partial<UpkeepItem>) =>
    update((s) => ({
      ...s,
      vessels: s.vessels.map((v) => (v.id === vessel.id ? { ...v, upkeep: v.upkeep.map((u) => (u.id === id ? { ...u, ...patch } : u)) } : v)),
    }));
  const setUpkeep = (upkeep: UpkeepItem[]) => update((s) => ({ ...s, vessels: s.vessels.map((v) => (v.id === vessel.id ? { ...v, upkeep } : v)) }));

  const have = new Set(vessel.upkeep.map((u) => u.key).filter(Boolean));
  const unused = suggestionsFor(upkeepContext(vessel)).filter((t) => !have.has(t.key) || t.key === "permits");
  const groups: UpkeepCategory[] = ["document", "equipment", "machinery"];

  return (
    <section className="panel" aria-labelledby="upkeep-h">
      <div>
        <h2 id="upkeep-h">Documents and equipment</h2>
        <p className="muted small upkeep__intro">
          Everything that expires or comes due. Enter the date from the document, tag or label, and Keelson reminds you on Today and in your phone&rsquo;s
          calendar. Marking an item done logs it in Records as proof.
        </p>
      </div>

      {vessel.upkeep.length === 0 && <p className="empty">No items yet. Add the ones that apply to this boat below.</p>}

      {groups.map((g) => {
        const items = vessel.upkeep.filter((u) => u.category === g);
        if (items.length === 0) return null;
        return (
          <div key={g} className="upkeep__group">
            <h3 className="upkeep__h3">{categoryLabel[g]}</h3>
            <ul className="upkeep">
              {items.map((u) => {
                const st = dueState(u.due);
                return (
                  <li key={u.id} className={`upkeep__item upkeep__item--${st}`}>
                    <div className="upkeep__head">
                      <div className="upkeep__title">
                        <b>{u.title}</b>
                        <span className="upkeep__basis">{basisLabel[u.basis]}</span>
                      </div>
                      {st === "overdue" && <span className="mark mark--overdue">Overdue</span>}
                      {st === "soon" && <span className="mark mark--soon">Due soon</span>}
                      {st === "none" && <span className="mark mark--info">Add date</span>}
                    </div>
                    <p className="upkeep__hint">{u.hint}</p>
                    <div className="upkeep__fields">
                      <label className="field">
                        <span>Next due</span>
                        <input type="date" value={u.due} onChange={(e) => setItem(u.id, { due: e.target.value })} />
                      </label>
                      <label className="field">
                        <span>Repeats</span>
                        <select value={u.repeatMonths} onChange={(e) => setItem(u.id, { repeatMonths: Number(e.target.value) })}>
                          {repeatOptions.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="upkeep__actions">
                      <button className="btn btn--small" disabled={!u.due} onClick={() => (plan.paid ? markUpkeepDone(update, vessel, u.id, state.company.shipManager) : plan.showPlans())}>
                        Mark done
                      </button>
                      {u.lastDone && <span className="muted small">Last done {formatDate(u.lastDone)}</span>}
                      <button className="btn btn--quiet btn--small upkeep__remove" onClick={() => setUpkeep(vessel.upkeep.filter((x) => x.id !== u.id))}>
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}

      {adding ? (
        <div className="upkeep__add">
          <h3 className="upkeep__h3">Add items</h3>
          {unused.length > 0 && (
            <ul className="upkeep__suggest">
              {unused.map((t) => (
                <li key={t.key}>
                  <div>
                    <b>{t.title}</b>
                    <span className="muted small">{t.hint}</span>
                  </div>
                  <button className="btn btn--small" onClick={() => setUpkeep([...vessel.upkeep, itemFromTemplate(t, uid())])}>
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="upkeep__custom"
            onSubmit={(e) => {
              e.preventDefault();
              if (!custom.trim()) return;
              setUpkeep([
                ...vessel.upkeep,
                { id: uid(), title: custom.trim(), category: "document", due: "", repeatMonths: 12, basis: "document", hint: "Your own item." },
              ]);
              setCustom("");
            }}
          >
            <label className="field">
              <span>Something else that expires</span>
              <input type="text" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. Harbour moorage licence" />
            </label>
            <button className="btn btn--small" type="submit" disabled={!custom.trim()}>
              Add my own
            </button>
          </form>
          <button className="btn btn--quiet btn--small" onClick={() => setAdding(false)}>
            Done adding
          </button>
        </div>
      ) : (
        <div className="actions">
          <button className="btn btn--small" onClick={() => setAdding(true)}>
            Add items
          </button>
        </div>
      )}
    </section>
  );
}

"use client";

import { useState } from "react";
import { KeelsonState, Vessel, VesselType, newVessel, hazardsFor, upkeepContext, uid } from "@/lib/store";
import { coreItems } from "@/lib/upkeep";
import { vesselClass } from "./Manual";

type Update = (fn: (s: KeelsonState) => KeelsonState) => void;

// Lists the operator's vessels, switches between them, adds and removes.
export default function FleetPanel({ state, vessel, update }: { state: KeelsonState; vessel: Vessel; update: Update }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<VesselType>("work");
  const [removing, setRemoving] = useState(false);
  const many = state.vessels.length > 1;

  const add = () => {
    const v = newVessel({ name: name.trim(), type });
    const ready = { ...v, hazards: hazardsFor(v.activities), upkeep: coreItems(upkeepContext(v), uid) };
    update((s) => ({ ...s, vessels: [...s.vessels, ready], activeVesselId: ready.id }));
    setName("");
    setType("work");
    setAdding(false);
    window.scrollTo({ top: 0 });
  };

  const remove = () => {
    update((s) => {
      const vessels = s.vessels.filter((v) => v.id !== vessel.id);
      return {
        ...s,
        vessels,
        activeVesselId: vessels[0]?.id ?? null,
        records: s.records.filter((r) => r.vesselId !== vessel.id),
        revisions: s.revisions.filter((r) => r.vesselId !== vessel.id),
      };
    });
    setRemoving(false);
  };

  return (
    <section className="panel" aria-labelledby="fleet-h">
      <h2 id="fleet-h">{many ? `Your vessels (${state.vessels.length})` : "Your vessels"}</h2>
      <ul className="fleet">
        {state.vessels.map((v) => {
          const active = v.id === vessel.id;
          return (
            <li key={v.id} className={active ? "fleet__item fleet__item--active" : "fleet__item"}>
              <div>
                <b>{v.name || "Unnamed vessel"}</b>
                <span className="muted small">
                  {vesselClass(v).classLabel}
                  {v.officialNumber ? ` · ${v.officialNumber}` : ""}
                </span>
              </div>
              {active ? (
                <span className="mark mark--info">Open</span>
              ) : (
                <button className="btn btn--small" onClick={() => update((s) => ({ ...s, activeVesselId: v.id }))}>
                  Switch to
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {adding ? (
        <form
          className="fleet__add"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) add();
          }}
        >
          <label className="field">
            <span>New vessel’s name</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
          </label>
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
                  <input type="radio" name="fleet-type" checked={type === val} onChange={() => setType(val)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="muted small">
            It gets its own manual, hazards, records and due dates. Your crew list, ship manager and safety policy are shared across vessels.
          </p>
          <div className="actions">
            <button className="btn btn--ink" type="submit" disabled={!name.trim()}>
              Add vessel
            </button>
            <button className="btn btn--quiet" type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button className="btn btn--small" onClick={() => setAdding(true)}>
            Add another vessel
          </button>
          {many && !removing && (
            <button className="btn btn--quiet btn--small" onClick={() => setRemoving(true)}>
              Remove {vessel.name || "this vessel"}
            </button>
          )}
        </div>
      )}

      {removing && (
        <div className="fleet__remove" role="alert">
          <p>
            Remove <b>{vessel.name || "this vessel"}</b> and all of its records, manual revisions and due dates? Save a backup first if you might need
            them.
          </p>
          <div className="actions">
            <button className="btn btn--small btn--danger" onClick={remove}>
              Remove vessel
            </button>
            <button className="btn btn--quiet btn--small" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

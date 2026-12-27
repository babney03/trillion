"use client";

import { useState } from "react";
import { KeelsonState, VesselType, newVessel, hazardsFor, upkeepContext, uid, dueItems, today } from "@/lib/store";
import { coreItems } from "@/lib/upkeep";
import { addClient, allClients, asState, hasClients, openClient, removeClient, renameClient, startClients } from "@/lib/clients";
import { deletePhotos, photosForBackup } from "@/lib/photos";

type Update = (fn: (s: KeelsonState) => KeelsonState) => void;

const fileName = (label: string) => (label.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "client").toLowerCase();

// Separate files for each client, for consultants and managers who keep the
// system for several operators. Each client has its own company, crew,
// vessels and records.
export default function ClientsPanel({ state, update }: { state: KeelsonState; update: Update }) {
  const on = hasClients(state);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [boat, setBoat] = useState("");
  const [type, setType] = useState<VesselType>("work");
  const [removing, setRemoving] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const files = allClients(state);
  const open = files.find((c) => c.open)!;

  const add = () => {
    const v = newVessel({ name: boat.trim(), type });
    const ready = { ...v, hazards: hazardsFor(v.activities), upkeep: coreItems(upkeepContext(v), uid) };
    update((s) => addClient(s, label.trim(), ready));
    setMsg(`${label.trim()} is open. Fill in their company, crew and vessel below.`);
    setLabel("");
    setBoat("");
    setType("work");
    setAdding(false);
    window.scrollTo({ top: 0 });
  };

  // A client's own file: a normal Keelson backup holding only their data, to
  // hand over or for the client to open in their own account.
  const download = async (id: string) => {
    const c = files.find((f) => f.id === id);
    if (!c) return;
    const one = { ...asState(state, c.data), sample: false };
    delete (one as Partial<KeelsonState>).clients;
    delete (one as Partial<KeelsonState>).activeClientId;
    const ids = c.data.records.flatMap((r) => (r.photos ?? []).map((p) => p.id));
    const photos = ids.length ? await photosForBackup(ids) : {};
    const blob = new Blob([JSON.stringify(ids.length ? { ...one, photos } : one, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `keelson-${fileName(c.label)}-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg(`Saved ${c.label}'s file to your downloads. They can restore it in their own Keelson under Backup.`);
  };

  const remove = (id: string) => {
    const { recordIds } = removeClient(state, id);
    update((s) => removeClient(s, id).state);
    const photoIds = files.find((f) => f.id === id)?.data.records.filter((r) => recordIds.includes(r.id)).flatMap((r) => (r.photos ?? []).map((p) => p.id)) ?? [];
    if (photoIds.length) deletePhotos(photoIds);
    setRemoving(null);
  };

  if (!on && !adding) {
    return (
      <section className="panel" aria-labelledby="clients-h">
        <h2 id="clients-h">Looking after boats for other operators?</h2>
        <p className="muted">
          Consultants and managers can keep a separate file for each client: their own company, ship manager, crew, vessels and records, with nothing
          mixed between them. Everything you have now becomes your first client.
        </p>
        <div className="actions">
          <button className="btn btn--small" onClick={() => setAdding(true)}>
            Set up client files
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="clients-h">
      <h2 id="clients-h">{on ? `Clients (${files.length})` : "Client files"}</h2>
      {msg && (
        <p className="toast" role="status">
          {msg}
        </p>
      )}
      {on && (
        <ul className="fleet">
          {files.map((c) => {
            const st = asState(state, c.data);
            const due = c.data.vessels.flatMap((v) => dueItems(st, v));
            const overdue = due.filter((i) => i.level === "overdue").length;
            const soon = due.filter((i) => i.level === "soon").length;
            return (
              <li key={c.id} className={c.open ? "fleet__item fleet__item--active" : "fleet__item"}>
                <div>
                  {c.open ? (
                    <input
                      className="clients__name"
                      aria-label="Client name"
                      value={c.label}
                      onChange={(e) => update((s) => renameClient(s, c.id, e.target.value))}
                    />
                  ) : (
                    <b>{c.label || "Unnamed client"}</b>
                  )}
                  <span className="muted small">
                    {c.data.vessels.length} vessel{c.data.vessels.length === 1 ? "" : "s"}
                    {overdue ? ` · ${overdue} overdue` : ""}
                    {soon ? ` · ${soon} coming up` : ""}
                    {!overdue && !soon ? " · nothing due" : ""}
                  </span>
                </div>
                <div className="actions">
                  {c.open ? (
                    <span className="mark mark--info">Open</span>
                  ) : (
                    <button className="btn btn--small" onClick={() => update((s) => openClient(s, c.id))}>
                      Open
                    </button>
                  )}
                  <button className="btn btn--quiet btn--small" onClick={() => download(c.id)}>
                    Download file
                  </button>
                  {files.length > 1 && (
                    <button className="btn btn--quiet btn--small" onClick={() => setRemoving(c.id)}>
                      Remove
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {removing && (
        <div className="fleet__remove" role="alert">
          <p>
            Remove <b>{files.find((f) => f.id === removing)?.label || "this client"}</b> with all of their vessels, crew, records and manual revisions?
            Download their file first if they or you might need it.
          </p>
          <div className="actions">
            <button className="btn btn--small btn--danger" onClick={() => remove(removing)}>
              Remove client
            </button>
            <button className="btn btn--quiet btn--small" onClick={() => setRemoving(null)}>
              Keep them
            </button>
          </div>
        </div>
      )}

      {adding ? (
        <form
          className="fleet__add"
          onSubmit={(e) => {
            e.preventDefault();
            if (label.trim() && boat.trim()) add();
          }}
        >
          {!on && (
            <p className="muted small">
              What you have now ({open.label}, {open.data.vessels.length} vessel{open.data.vessels.length === 1 ? "" : "s"}) becomes your first client.
            </p>
          )}
          <label className="field">
            <span>Client&rsquo;s company</span>
            <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" required />
          </label>
          <label className="field">
            <span>Their first vessel&rsquo;s name</span>
            <input type="text" value={boat} onChange={(e) => setBoat(e.target.value)} autoComplete="off" required />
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
              ).map(([val, l]) => (
                <label className="choice" key={val}>
                  <input type="radio" name="client-type" checked={type === val} onChange={() => setType(val)} />
                  <span>{l}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="actions">
            <button className="btn btn--ink" type="submit" disabled={!label.trim() || !boat.trim()}>
              Add client
            </button>
            <button className="btn btn--quiet" type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
            {!on && (
              <button className="btn btn--quiet" type="button" onClick={() => { update(startClients); setAdding(false); }}>
                Just turn on client files
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="actions">
          <button className="btn btn--small" onClick={() => setAdding(true)}>
            Add a client
          </button>
        </div>
      )}
      <p className="muted small">
        Reminder emails cover every client, with each boat labelled by client. Crew sign-off links land in the right client&rsquo;s records even when
        another client is open.
      </p>
    </section>
  );
}

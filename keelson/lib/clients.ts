// Client files, for consultants and managers who look after several operators.
// Each client has its own company, crew, vessels and records. The open client
// lives at the top of the state, so every screen works unchanged; the others
// wait in state.clients until they are opened.

import type { KeelsonState } from "./store";

export type ClientData = Pick<KeelsonState, "company" | "vessels" | "activeVesselId" | "crew" | "records" | "revisions" | "drillCycleMonths">;

export interface ClientFile {
  id: string;
  label: string;
  data?: ClientData; // empty for the client that is open
}

const FIELDS = ["company", "vessels", "activeVesselId", "crew", "records", "revisions", "drillCycleMonths"] as const;

export const clientData = (s: KeelsonState): ClientData => {
  const out = {} as Record<string, unknown>;
  for (const f of FIELDS) out[f] = s[f];
  return out as unknown as ClientData;
};

const blankCompany = (): KeelsonState["company"] => ({ name: "", address: "", shipManager: "", phone: "", email: "", dpa: "", policy: "" });

export const hasClients = (s: KeelsonState) => (s.clients?.length ?? 0) > 0;

export const activeClient = (s: KeelsonState) => s.clients?.find((c) => c.id === s.activeClientId) ?? null;

// Every client with its data, the open one included. For overviews, reminders
// and imports that must reach clients that aren't open.
export function allClients(s: KeelsonState): { id: string; label: string; open: boolean; data: ClientData }[] {
  if (!hasClients(s)) return [{ id: "", label: s.company.name || "Your company", open: true, data: clientData(s) }];
  return s.clients!.map((c) => (c.id === s.activeClientId ? { id: c.id, label: c.label, open: true, data: clientData(s) } : { id: c.id, label: c.label, open: false, data: c.data! }));
}

// A whole state for one client, as if it were the only one.
export const asState = (s: KeelsonState, d: ClientData): KeelsonState => ({ ...s, ...d, clients: undefined, activeClientId: undefined });

const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));

// Turn client files on: the work so far becomes the first client.
export function startClients(s: KeelsonState): KeelsonState {
  if (hasClients(s)) return s;
  const id = newId();
  return { ...s, clients: [{ id, label: s.company.name || "Client 1" }], activeClientId: id };
}

export function openClient(s: KeelsonState, id: string): KeelsonState {
  if (!hasClients(s) || id === s.activeClientId) return s;
  const target = s.clients!.find((c) => c.id === id);
  if (!target?.data) return s;
  const clients = s.clients!.map((c) => (c.id === s.activeClientId ? { ...c, data: clientData(s) } : c.id === id ? { id: c.id, label: c.label } : c));
  return { ...s, ...target.data, clients, activeClientId: id };
}

// Adds a client with its own company and first vessel, and opens it.
export function addClient(s: KeelsonState, label: string, firstVessel: KeelsonState["vessels"][number]): KeelsonState {
  const base = startClients(s);
  const id = newId();
  const data: ClientData = {
    company: { ...blankCompany(), name: label, policy: s.company.policy },
    vessels: [firstVessel],
    activeVesselId: firstVessel.id,
    crew: [],
    records: [],
    revisions: [],
    drillCycleMonths: s.drillCycleMonths,
  };
  const withNew = { ...base, clients: [...base.clients!, { id, label, data }] };
  return openClient(withNew, id);
}

export function renameClient(s: KeelsonState, id: string, label: string): KeelsonState {
  return { ...s, clients: s.clients?.map((c) => (c.id === id ? { ...c, label } : c)) };
}

// Removes a client and everything in it. Returns the record ids whose photos
// should be deleted. Removing the last client but one turns client files off.
export function removeClient(s: KeelsonState, id: string): { state: KeelsonState; recordIds: string[] } {
  const all = allClients(s);
  const gone = all.find((c) => c.id === id);
  if (!gone || all.length < 2) return { state: s, recordIds: [] };
  let next = s;
  if (gone.open) next = openClient(s, all.find((c) => c.id !== id)!.id);
  const clients = next.clients!.filter((c) => c.id !== id);
  const state = clients.length === 1 ? { ...next, clients: undefined, activeClientId: undefined } : { ...next, clients };
  return { state, recordIds: gone.data.records.map((r) => r.id) };
}

// Applies a change to every client's data, the open one included.
export function eachClient(s: KeelsonState, fn: (d: ClientData) => ClientData): KeelsonState {
  const open = fn(clientData(s));
  return {
    ...s,
    ...open,
    clients: s.clients?.map((c) => (c.data ? { ...c, data: fn(c.data) } : c)),
  };
}

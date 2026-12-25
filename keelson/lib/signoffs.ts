// Crew sign-off links, the app side. The master walks a crew member through
// the boat, sends them a link, and they confirm and sign on their own phone.
// Signed sign-offs come back here and become familiarization records.

import { api } from "./account";
import { KeelsonState, Vessel, Crew, LogRecord, uid } from "./store";
import { emergencyProcedures, forActivities } from "./library";

// What the crew member confirms. Written in their voice because they sign it.
export const signoffItems = [
  "I was shown where the safety equipment is and how to use it",
  "I was taken through the emergency procedures",
  "I know my duties on board, and that the master can stop any work",
  "I have read the safety policy",
];

export interface SignoffItem {
  id: string;
  vesselId: string;
  crewId: string;
  crewName: string;
  shownBy: string;
  created: string;
  expires: string;
  status: "waiting" | "signed" | "expired";
  imported: boolean;
  signed?: { name: string; at: string; items: { label: string; ok: boolean }[]; note: string; signature?: { d: string; w: number; h: number } };
}

export function signoffContent(state: KeelsonState, vessel: Vessel) {
  return {
    policy: state.company.policy,
    procedures: forActivities(emergencyProcedures, vessel.activities).map((p) => ({ title: p.title, steps: p.steps })),
    equipment: vessel.upkeep.filter((u) => u.category === "equipment").map((u) => u.title),
    items: signoffItems,
  };
}

export const signLink = (token: string) => `${location.origin}/sign/#${token}`;

export async function createSignoff(state: KeelsonState, vessel: Vessel, crew: Crew, shownBy: string) {
  return api<{ item: SignoffItem; token: string }>("/api/signoffs", {
    method: "POST",
    body: {
      action: "create",
      vesselId: vessel.id,
      vesselName: vessel.name,
      officialNumber: vessel.officialNumber,
      company: state.company.name,
      crewId: crew.id,
      crewName: crew.name,
      role: crew.role,
      shownBy,
      content: signoffContent(state, vessel),
    },
  });
}

export const cancelSignoff = (id: string) => api("/api/signoffs", { method: "POST", body: { action: "cancel", id } });

const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const signedTime = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// Turn signed sign-offs into familiarization records, once each.
export function recordsFromSignoffs(state: KeelsonState, items: SignoffItem[]): LogRecord[] {
  const have = new Set(state.records.map((r) => r.signoff?.id).filter(Boolean));
  const vessels = new Set(state.vessels.map((v) => v.id));
  return items
    .filter((i) => i.status === "signed" && i.signed && !have.has(i.id) && vessels.has(i.vesselId))
    .map((i) => {
      const s = i.signed!;
      const crew = state.crew.find((c) => c.id === i.crewId);
      return {
        id: uid(),
        vesselId: i.vesselId,
        kind: "familiarization" as const,
        date: localDate(s.at),
        title: crew?.name ?? i.crewName,
        people: i.shownBy,
        notes: `Signed by ${s.name} on their own phone, ${signedTime(s.at).replace(/\.$/, "")}.${s.note ? ` Their note: “${s.note}”` : ""}`,
        signedBy: s.name,
        items: s.items,
        signoff: { id: i.id, at: s.at },
        signature: s.signature,
      };
    });
}

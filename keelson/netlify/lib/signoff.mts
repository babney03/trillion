// Crew sign-off links: the master creates one for a crew member, the crew
// member opens it on their own phone, reads what they were shown, and signs.
// The token is the only credential; only its hash is stored.

import { getStore } from "@netlify/blobs";
import { randomBytes } from "node:crypto";
import { sha256, newId } from "./server.mts";

export const signoffs = () => getStore({ name: "keelson-signoffs", consistency: "strong" });

export const LINK_DAYS = 30;
export const MAX_OPEN = 60;

export interface SignoffContent {
  policy: string;
  procedures: { title: string; steps: string[] }[];
  equipment: string[];
  items: string[]; // what the crew member confirms, in order
}

export interface Signoff {
  id: string;
  userId: string;
  tokenHash: string;
  vesselId: string;
  vesselName: string;
  officialNumber: string;
  company: string;
  crewId: string;
  crewName: string;
  role: string;
  shownBy: string;
  created: string; // ISO time
  expires: string; // ISO time
  status: "waiting" | "signed" | "cancelled";
  imported?: boolean;
  content: SignoffContent;
  signed?: { name: string; at: string; items: { label: string; ok: boolean }[]; note: string; signature?: { d: string; w: number; h: number } };
}

export const ownerKey = (userId: string, id: string) => `u/${userId}/${id}`;
export const tokenKey = (hash: string) => `t/${hash}`;

export function newToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: sha256(token), id: newId() };
}

export async function byToken(token: string): Promise<Signoff | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const ref = (await signoffs().get(tokenKey(sha256(token)), { type: "json" })) as { userId: string; id: string } | null;
  if (!ref) return null;
  return (await signoffs().get(ownerKey(ref.userId, ref.id), { type: "json" })) as Signoff | null;
}

export async function listFor(userId: string): Promise<Signoff[]> {
  const { blobs } = await signoffs().list({ prefix: `u/${userId}/` });
  const all = await Promise.all(blobs.map((b) => signoffs().get(b.key, { type: "json" }) as Promise<Signoff | null>));
  return all.filter((s): s is Signoff => !!s);
}

export const expired = (s: Signoff) => s.status === "waiting" && Date.parse(s.expires) < Date.now();

// What the owner's app needs: no token hash, no user id.
export const ownerView = (s: Signoff) => ({
  id: s.id,
  vesselId: s.vesselId,
  crewId: s.crewId,
  crewName: s.crewName,
  shownBy: s.shownBy,
  created: s.created,
  expires: s.expires,
  status: expired(s) ? "expired" : s.status,
  imported: !!s.imported,
  signed: s.signed,
});

// What the crew member sees: only what's on the link.
export const crewView = (s: Signoff) => ({
  status: expired(s) ? "expired" : s.status,
  vesselName: s.vesselName,
  officialNumber: s.officialNumber,
  company: s.company,
  crewName: s.crewName,
  role: s.role,
  shownBy: s.shownBy,
  expires: s.expires,
  content: s.content,
  signed: s.signed ? { name: s.signed.name, at: s.signed.at } : undefined,
});

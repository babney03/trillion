import type { Config } from "@netlify/functions";
import { guard, json, fail, currentUser, readJson } from "../lib/server.mts";
import { planActive } from "../lib/billing.mts";
import { signoffs, newToken, ownerKey, tokenKey, listFor, ownerView, expired, LINK_DAYS, MAX_OPEN, Signoff, SignoffContent } from "../lib/signoff.mts";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strs = (v: unknown, max: number, n: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, max)).filter(Boolean) : []);

function cleanContent(c: unknown): SignoffContent | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  const procedures = Array.isArray(o.procedures)
    ? o.procedures.slice(0, 30).map((p) => ({ title: str((p as { title?: unknown })?.title, 120), steps: strs((p as { steps?: unknown })?.steps, 600, 20) })).filter((p) => p.title)
    : [];
  const items = strs(o.items, 120, 12);
  if (items.length === 0) return null;
  return { policy: str(o.policy, 3000), procedures, equipment: strs(o.equipment, 120, 60), items };
}

export default async (req: Request) => {
  const bad = guard(req, ["GET", "POST"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  if (!cur) return fail("Please sign in again.", 401);
  const uid = cur.user.id;

  if (req.method === "GET") {
    const all = await listFor(uid);
    // Keep the list short: drop cancelled links and ones imported more than 30 days ago.
    const cutoff = Date.now() - 30 * 86400_000;
    const shown = all.filter((s) => s.status !== "cancelled" && !(s.imported && Date.parse(s.signed?.at ?? s.created) < cutoff));
    shown.sort((a, b) => b.created.localeCompare(a.created));
    return json({ items: shown.map(ownerView) });
  }

  const body = await readJson<Record<string, unknown>>(req, 120_000);
  if (!body) return fail("That request couldn't be read.");

  if (body.action === "create") {
    if (!planActive(cur.user)) return fail("Crew sign-off is part of Keeper. Start a plan to send links.", 402);
    const content = cleanContent(body.content);
    const crewName = str(body.crewName, 120);
    const vesselId = str(body.vesselId, 40);
    const crewId = str(body.crewId, 40);
    if (!content || !crewName || !vesselId || !crewId) return fail("Something is missing from that sign-off.");
    const open = (await listFor(uid)).filter((s) => s.status === "waiting" && !expired(s));
    if (open.length >= MAX_OPEN) return fail("You have a lot of open sign-off links. Cancel some old ones first.", 429);
    // One open link per crew member per vessel: a new link replaces the old one.
    for (const s of open.filter((s) => s.crewId === crewId && s.vesselId === vesselId)) {
      await signoffs().setJSON(ownerKey(uid, s.id), { ...s, status: "cancelled" });
      await signoffs().delete(tokenKey(s.tokenHash));
    }
    const { token, hash, id } = newToken();
    const now = new Date();
    const rec: Signoff = {
      id,
      userId: uid,
      tokenHash: hash,
      vesselId,
      vesselName: str(body.vesselName, 120) || "the vessel",
      officialNumber: str(body.officialNumber, 40),
      company: str(body.company, 160),
      crewId,
      crewName,
      role: str(body.role, 60),
      shownBy: str(body.shownBy, 120),
      created: now.toISOString(),
      expires: new Date(now.getTime() + LINK_DAYS * 86400_000).toISOString(),
      status: "waiting",
      content,
    };
    await signoffs().setJSON(ownerKey(uid, id), rec);
    await signoffs().setJSON(tokenKey(hash), { userId: uid, id });
    return json({ item: ownerView(rec), token }, 201);
  }

  if (body.action === "cancel") {
    const id = str(body.id, 40);
    const s = (await signoffs().get(ownerKey(uid, id), { type: "json" })) as Signoff | null;
    if (!s) return fail("That link wasn't found.", 404);
    if (s.status === "waiting") {
      await signoffs().setJSON(ownerKey(uid, id), { ...s, status: "cancelled" });
      await signoffs().delete(tokenKey(s.tokenHash));
    }
    return json({ ok: true });
  }

  if (body.action === "imported") {
    const ids = strs(body.ids, 40, 100);
    for (const id of ids) {
      const s = (await signoffs().get(ownerKey(uid, id), { type: "json" })) as Signoff | null;
      if (s && s.status === "signed" && !s.imported) await signoffs().setJSON(ownerKey(uid, id), { ...s, imported: true });
    }
    return json({ ok: true });
  }

  return fail("Unknown action.");
};

export const config: Config = { path: "/api/signoffs" };

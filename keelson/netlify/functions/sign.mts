import type { Config } from "@netlify/functions";
import { guard, json, fail, readJson } from "../lib/server.mts";
import { signoffs, byToken, ownerKey, crewView, expired } from "../lib/signoff.mts";

// Public: the crew member's side of a sign-off link. The token in the link is
// the credential, so nothing here needs an account.
export default async (req: Request) => {
  const bad = guard(req, ["GET", "POST"]);
  if (bad) return bad;
  const token = new URL(req.url).searchParams.get("t") || "";
  const s = await byToken(token);
  if (!s || s.status === "cancelled") return fail("This sign-off link isn't valid any more. Ask your skipper for a new one.", 404);

  if (req.method === "GET") return json(crewView(s));

  if (s.status === "signed") return fail("This has already been signed.", 409);
  if (expired(s)) return fail("This link has expired. Ask your skipper for a new one.", 410);

  const body = await readJson<{ name?: unknown; items?: unknown; note?: unknown; signature?: unknown }>(req, 60_000);
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (name.length < 2) return fail("Please type your full name to sign.");
  const ticked = Array.isArray(body?.items) ? body!.items.filter((x): x is string => typeof x === "string") : [];
  const items = s.content.items.map((label) => ({ label, ok: ticked.includes(label) }));
  if (items.some((i) => !i.ok)) return fail("Please tick every item before you sign. If something wasn't covered, ask your skipper first.");
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 1000) : "";

  const sig = body?.signature as { d?: unknown } | undefined;
  // Only path commands and numbers: nothing else gets stored or drawn.
  const d = typeof sig?.d === "string" && sig.d.length >= 12 && sig.d.length <= 40_000 && /^[MQLl0-9 .-]+$/.test(sig.d) ? sig.d : "";
  if (!d) return fail("Please draw your signature in the box.");
  const signed = { name, at: new Date().toISOString(), items, note, signature: { d, w: 600, h: 200 } };
  await signoffs().setJSON(ownerKey(s.userId, s.id), { ...s, status: "signed", signed });
  // The token stays readable so the crew member can reload and see it's done.
  return json({ ok: true, signed: { name, at: signed.at } });
};

export const config: Config = { path: "/api/sign" };

import type { Config } from "@netlify/functions";
import { listFor, signoffs, ownerKey, tokenKey } from "../lib/signoff.mts";
import { cancelSubscription } from "../lib/billing.mts";
import { guard, json, fail, currentUser, readJson, users, data, misc, photos, publicAccount, sendVerification, checkPassword, clearCookie, sha256 } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["PATCH", "POST", "DELETE"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  if (!cur) return fail("Please sign in again.", 401);
  const user = cur.user;

  // Change settings
  if (req.method === "PATCH") {
    const body = await readJson<{ reminders?: boolean }>(req);
    if (typeof body?.reminders === "boolean") user.reminders = body.reminders;
    await users().setJSON(`user/${user.id}`, user);
    return json({ account: publicAccount(user) });
  }

  // Resend the confirmation email
  if (req.method === "POST") {
    if (user.verified) return json({ account: publicAccount(user) });
    const sent = await sendVerification(user).catch(() => false);
    if (!sent) return fail("Email isn't switched on yet, so the confirmation can't be sent.", 503);
    return json({ ok: true });
  }

  // Delete the account and everything in it
  const body = await readJson<{ password?: string }>(req);
  if (!body?.password || !(await checkPassword(body.password, user))) return fail("That password isn't right.", 401);
  // Stop the subscription first, so a deleted account is never charged again.
  try {
    await cancelSubscription(user);
  } catch {
    return fail("Couldn't cancel your subscription with Stripe just now, so nothing was deleted. Try again in a minute.", 502);
  }
  for (const h of user.sessions) await misc().delete(`session/${h}`);
  await data().delete(`state/${user.id}`);
  for (const so of await listFor(user.id)) {
    await signoffs().delete(tokenKey(so.tokenHash));
    await signoffs().delete(ownerKey(user.id, so.id));
  }
  const { blobs } = await photos().list({ prefix: `u/${user.id}/` });
  for (const b of blobs) await photos().delete(b.key);
  // Checkouts they started. Stripe keeps its own record of any payment.
  const { blobs: checkouts } = await misc().list({ prefix: "checkout/" });
  for (const b of checkouts) {
    const c = (await misc().get(b.key, { type: "json" })) as { userId?: string } | null;
    if (c?.userId === user.id) await misc().delete(b.key);
  }
  await users().delete(`email/${sha256(user.email)}`);
  await users().delete(`user/${user.id}`);
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
};

export const config: Config = { path: "/api/account" };

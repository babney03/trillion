import type { Config } from "@netlify/functions";
import { guard, readJson, fail, json, misc, users, sha256, hashPassword, createSession, sessionCookie, publicAccount, User } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["POST"]);
  if (bad) return bad;
  const body = await readJson<{ token?: string; password?: string }>(req);
  const password = body?.password ?? "";
  if (password.length < 8) return fail("Use at least 8 characters for your password.");
  const key = `reset/${sha256(body?.token ?? "")}`;
  const rec = (await misc().get(key, { type: "json" })) as { userId: string; expires: number } | null;
  if (!rec || rec.expires < Date.now()) return fail("That reset link has expired. Please ask for a new one.", 400);
  const user = (await users().get(`user/${rec.userId}`, { type: "json" })) as User | null;
  if (!user) return fail("That reset link has expired. Please ask for a new one.", 400);
  // New password signs out every other device.
  for (const h of user.sessions) await misc().delete(`session/${h}`);
  Object.assign(user, await hashPassword(password), { sessions: [], verified: true });
  await misc().delete(key);
  const token = await createSession(user);
  return json({ account: publicAccount(user) }, 200, { "Set-Cookie": sessionCookie(token) });
};

export const config: Config = { path: "/api/reset" };

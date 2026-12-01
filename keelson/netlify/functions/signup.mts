import type { Config } from "@netlify/functions";
import { guard, readJson, fail, json, normEmail, validEmail, userByEmail, hashPassword, newId, users, createSession, sessionCookie, publicAccount, sendVerification, sha256, User } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["POST"]);
  if (bad) return bad;
  const body = await readJson<{ email?: string; password?: string; reminders?: boolean }>(req);
  const email = normEmail(body?.email ?? "");
  const password = body?.password ?? "";
  if (!validEmail(email)) return fail("Please enter a valid email address.");
  if (password.length < 8) return fail("Use at least 8 characters for your password.");
  if (password.length > 200) return fail("That password is too long.");
  if (await userByEmail(email)) return fail("There's already an account with that email. Try signing in instead.", 409);

  const { salt, hash } = await hashPassword(password);
  const user: User = { id: newId(), email, salt, hash, created: new Date().toISOString(), verified: false, reminders: body?.reminders !== false, sessions: [] };
  await users().setJSON(`user/${user.id}`, user);
  await users().set(`email/${sha256(email)}`, user.id);
  const token = await createSession(user);
  await sendVerification(user).catch(() => false);
  return json({ account: publicAccount(user) }, 201, { "Set-Cookie": sessionCookie(token) });
};

export const config: Config = { path: "/api/signup" };

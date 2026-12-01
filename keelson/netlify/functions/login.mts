import type { Config } from "@netlify/functions";
import { guard, readJson, fail, json, normEmail, userByEmail, checkPassword, createSession, sessionCookie, publicAccount, tooManyAttempts, recordFailure, clearFailures } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["POST"]);
  if (bad) return bad;
  const body = await readJson<{ email?: string; password?: string }>(req);
  const email = normEmail(body?.email ?? "");
  const password = body?.password ?? "";
  if (!email || !password) return fail("Enter your email and password.");
  if (await tooManyAttempts(email)) return fail("Too many tries. Please wait 15 minutes and try again.", 429);
  const user = await userByEmail(email);
  if (!user || !(await checkPassword(password, user))) {
    await recordFailure(email);
    return fail("That email and password don't match.", 401);
  }
  await clearFailures(email);
  const token = await createSession(user);
  return json({ account: publicAccount(user) }, 200, { "Set-Cookie": sessionCookie(token) });
};

export const config: Config = { path: "/api/login" };

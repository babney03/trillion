import type { Config } from "@netlify/functions";
import { guard, json, currentUser, misc, users, clearCookie } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["POST"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  if (cur) {
    await misc().delete(`session/${cur.tokenHash}`);
    cur.user.sessions = cur.user.sessions.filter((h) => h !== cur.tokenHash);
    await users().setJSON(`user/${cur.user.id}`, cur.user);
  }
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
};

export const config: Config = { path: "/api/logout" };

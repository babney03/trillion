import type { Config } from "@netlify/functions";
import { guard, json, currentUser, publicAccount } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["GET"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  return json({ account: cur ? publicAccount(cur.user) : null });
};

export const config: Config = { path: "/api/me" };

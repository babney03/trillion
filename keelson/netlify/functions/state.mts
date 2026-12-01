import type { Config } from "@netlify/functions";
import { guard, json, fail, currentUser, readJson, data } from "../lib/server.mts";

const MAX = 3_000_000; // about 3 MB of records per account

export default async (req: Request) => {
  const bad = guard(req, ["GET", "PUT"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  if (!cur) return fail("Please sign in again.", 401);
  const key = `state/${cur.user.id}`;

  if (req.method === "GET") {
    const saved = (await data().get(key, { type: "json" })) as { state: unknown; updatedAt: number } | null;
    return json(saved ?? { state: null, updatedAt: 0 });
  }

  const body = await readJson<{ state?: { version?: number; vessels?: unknown[] }; updatedAt?: number }>(req, MAX);
  if (!body?.state || body.state.version !== 1 || !Array.isArray(body.state.vessels)) return fail("That data couldn't be saved.");
  const updatedAt = typeof body.updatedAt === "number" && body.updatedAt > 0 ? Math.min(body.updatedAt, Date.now() + 60_000) : Date.now();
  await data().setJSON(key, { state: body.state, updatedAt });
  return json({ updatedAt });
};

export const config: Config = { path: "/api/state" };

import type { Config } from "@netlify/functions";
import { users, sign, User } from "../lib/server.mts";

const page = (msg: string) =>
  new Response(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Keelson</title><body style="font-family:Arial,sans-serif;max-width:520px;margin:48px auto;padding:0 18px;color:#111416"><p style="font-weight:800;letter-spacing:.06em">KEELSON</p><p style="font-size:18px;line-height:1.5">${msg}</p><p><a href="/app/#boat">Open Keelson</a></p></body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );

export default async (req: Request) => {
  const url = new URL(req.url);
  const id = url.searchParams.get("u") || "";
  const t = url.searchParams.get("t") || "";
  const user = (await users().get(`user/${id}`, { type: "json" })) as User | null;
  if (!user || t !== sign("unsub:" + user.id)) return page("That link didn't work. You can turn reminders off in the app under Boat → Account.");
  user.reminders = false;
  await users().setJSON(`user/${user.id}`, user);
  return page("Done. You won't get reminder emails any more. You can turn them back on in the app under Boat → Account.");
};

export const config: Config = { path: "/api/unsubscribe" };

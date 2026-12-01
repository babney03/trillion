import type { Config } from "@netlify/functions";
import { users, sign, siteUrl, User } from "../lib/server.mts";

export default async (req: Request) => {
  const url = new URL(req.url);
  const id = url.searchParams.get("u") || "";
  const t = url.searchParams.get("t") || "";
  const user = (await users().get(`user/${id}`, { type: "json" })) as User | null;
  if (user && t === sign("verify:" + user.id + ":" + user.email)) {
    user.verified = true;
    await users().setJSON(`user/${user.id}`, user);
    return Response.redirect(`${siteUrl()}/app/?verified=1#boat`, 302);
  }
  return Response.redirect(`${siteUrl()}/app/?verified=0#boat`, 302);
};

export const config: Config = { path: "/api/verify" };

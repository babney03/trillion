import type { Config } from "@netlify/functions";
import { randomBytes } from "node:crypto";
import { guard, readJson, fail, json, normEmail, userByEmail, misc, sha256, sendEmail, emailReady, emailShell, siteUrl } from "../lib/server.mts";

export default async (req: Request) => {
  const bad = guard(req, ["POST"]);
  if (bad) return bad;
  if (!emailReady()) return fail("Password reset by email isn't switched on yet. Please contact Keelson support.", 503);
  const body = await readJson<{ email?: string }>(req);
  const email = normEmail(body?.email ?? "");
  const user = email ? await userByEmail(email) : null;
  if (user) {
    const token = randomBytes(32).toString("base64url");
    await misc().setJSON(`reset/${sha256(token)}`, { userId: user.id, expires: Date.now() + 60 * 60_000 });
    const link = `${siteUrl()}/app/?reset=${token}#boat`;
    await sendEmail(
      user.email,
      "Reset your Keelson password",
      `Hi,\n\nSomeone asked to reset the password for your Keelson account. If it was you, use this link within the next hour:\n\n${link}\n\nIf it wasn't you, you can ignore this email. Your password won't change.\n\nKeelson · Calgary, Alberta`,
      emailShell(
        "Reset your password",
        `<p style="line-height:1.55">Someone asked to reset the password for your Keelson account. If it was you, use this button within the next hour.</p>
<p><a href="${link}" style="display:inline-block;background:#111416;color:#fff;padding:12px 18px;border-radius:4px;text-decoration:none;font-weight:700">Choose a new password</a></p>
<p style="font-size:13px;color:#59626a">If it wasn't you, ignore this email. Your password won't change.</p>`,
        "Keelson · Calgary, Alberta",
      ),
    ).catch(() => false);
  }
  // Same answer either way, so nobody can test which emails have accounts.
  return json({ ok: true });
};

export const config: Config = { path: "/api/forgot" };

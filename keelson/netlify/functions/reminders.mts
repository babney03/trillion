// Daily reminder emails. Runs at 15:30 UTC (8:30 am Mountain, 7:30 am Pacific).
import type { Config } from "@netlify/functions";
import { users, data, emailReady, sendEmail, unsubscribeLink, siteUrl, User } from "../lib/server.mts";
import { composeReminder } from "../lib/reminders.mts";
import { planActive } from "../lib/billing.mts";
import type { KeelsonState } from "../../lib/store.ts";

export default async () => {
  if (!emailReady()) {
    console.log("Reminders skipped: email is not configured (RESEND_API_KEY, KEELSON_FROM_EMAIL).");
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  let sent = 0;
  let checked = 0;
  const { blobs } = await users().list({ prefix: "user/" });
  for (const b of blobs) {
    const user = (await users().get(b.key, { type: "json" })) as User | null;
    if (!user || !user.verified || !user.reminders || !planActive(user) || user.lastReminder === today) continue;
    checked++;
    const saved = (await data().get(`state/${user.id}`, { type: "json" })) as { state: KeelsonState } | null;
    if (!saved?.state) continue;
    const r = composeReminder(saved.state, today, unsubscribeLink(user), `${siteUrl()}/app/`);
    if (!r) continue;
    if (await sendEmail(user.email, r.subject, r.text, r.html)) {
      user.lastReminder = today;
      await users().setJSON(`user/${user.id}`, user);
      sent++;
    }
  }
  console.log(`Reminders: checked ${checked} accounts, sent ${sent}.`);
};

export const config: Config = { schedule: "30 15 * * *" };

// Decides what goes in a skipper's reminder email. Pure: no storage or network.

import { dueItems, formatDate, type KeelsonState, type DueItem } from "../../lib/store.ts";
import { allClients, asState } from "../../lib/clients.ts";
import { esc, emailShell } from "./server.mts";

const dayDiff = (iso: string, today: string) =>
  Math.round((new Date(iso + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime()) / 86_400_000);

export interface Reminder {
  subject: string;
  text: string;
  html: string;
}

// Sends on the day an item is 14 days out, 1 day out and due, plus a Monday
// round-up of everything overdue or due within 30 days. Quiet otherwise.
export function composeReminder(state: KeelsonState, today: string, unsubscribe: string, appUrl: string): Reminder | null {
  if (!state || state.sample || !Array.isArray(state.vessels)) return null;
  const monday = new Date(today + "T12:00:00Z").getUTCDay() === 1;
  const sections: { vessel: string; items: (DueItem & { days: number })[] }[] = [];
  let trigger = false;

  // With client files, every client's vessels are checked, labelled by client.
  const files = allClients(state);
  const many = files.length > 1;
  for (const f of files)
  for (const v of f.data.vessels) {
    const items = dueItems(asState(state, f.data), v, new Date(today + "T12:00:00Z"))
      .filter((i) => i.due && i.level !== "ok")
      .map((i) => ({ ...i, days: dayDiff(i.due!, today) }));
    if (items.some((i) => i.days === 14 || i.days === 1 || i.days === 0)) trigger = true;
    if (monday && items.length) trigger = true;
    const name = v.name || "Your vessel";
    if (items.length) sections.push({ vessel: many ? `${f.label}: ${name}` : name, items: items.sort((a, b) => a.days - b.days) });
  }
  if (!trigger || sections.length === 0) return null;

  const total = sections.reduce((n, s) => n + s.items.length, 0);
  const overdue = sections.reduce((n, s) => n + s.items.filter((i) => i.days < 0).length, 0);
  const subject = overdue ? `Keelson: ${overdue} overdue, ${total - overdue} coming up` : `Keelson: ${total} thing${total === 1 ? "" : "s"} coming up`;
  const when = (d: number) => (d < 0 ? `overdue by ${-d} day${d === -1 ? "" : "s"}` : d === 0 ? "due today" : d === 1 ? "due tomorrow" : `due in ${d} days`);

  const text = [
    "Hi,",
    "",
    `Here's what's coming due on your boat${sections.length > 1 ? "s" : ""}:`,
    "",
    ...sections.flatMap((s) => [s.vessel.toUpperCase(), ...s.items.map((i) => `- ${i.title}: ${when(i.days)} (${formatDate(i.due!)})`), ""]),
    `Open Keelson to log what's done: ${appUrl}`,
    "",
    "You're getting this because reminders are on for your Keelson account.",
    `Turn them off: ${unsubscribe}`,
    "Keelson · Calgary, Alberta",
  ].join("\n");

  const rows = sections
    .map(
      (s) => `<h2 style="font-size:15px;margin:18px 0 6px">${esc(s.vessel)}</h2>
<table style="width:100%;border-collapse:collapse">${s.items
        .map(
          (i) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e3e6e3"><b>${esc(i.title)}</b><br><span style="color:${i.days < 0 ? "#c41e1c" : "#3a4145"};font-size:14px">${esc(when(i.days))} · ${esc(formatDate(i.due!))}</span></td></tr>`,
        )
        .join("")}</table>`,
    )
    .join("");

  const html = emailShell(
    "Here's what's coming due",
    `${rows}<p style="margin-top:20px"><a href="${appUrl}" style="display:inline-block;background:#111416;color:#fff;padding:12px 18px;border-radius:4px;text-decoration:none;font-weight:700">Open Keelson</a></p>`,
    `You're getting this because reminders are on for your Keelson account. <a href="${unsubscribe}" style="color:#59626a">Turn them off</a>.<br>Keelson · Calgary, Alberta`,
  );
  return { subject, text, html };
}

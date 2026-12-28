import type { Config, Context } from "@netlify/functions";
import { guard, json, fail, readJson, misc, currentUser, sendEmail, emailShell, esc, normEmail, validEmail, sha256, newId } from "../lib/server.mts";

// The help centre's contact form.
// POST (anyone): leave a message. It's stored, and emailed to
//   KEELSON_SUPPORT_EMAIL once email sending is set up.
// GET, and POST with an action (owner only): the inbox at /help/inbox/.
//   The owner is the signed-in account whose email is KEELSON_OWNER_EMAIL.

const TOPICS = ["The app isn't working", "My account or signing in", "Plans and billing", "Partnering (schools, trainers, consultants)", "Something else"] as const;

interface Message {
  id: string;
  at: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  page: string;
  done: boolean;
}

const PER_HOUR = 5;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isOwner = async (req: Request) => {
  const owner = normEmail(process.env.KEELSON_OWNER_EMAIL || "");
  const cur = await currentUser(req);
  return !!owner && !!cur && normEmail(cur.user.email) === owner;
};

export default async (req: Request, context: Context) => {
  const bad = guard(req, ["GET", "POST"]);
  if (bad) return bad;

  if (req.method === "GET") {
    if (!(await isOwner(req))) return fail("Not found.", 404);
    const { blobs } = await misc().list({ prefix: "contact/" });
    const all = (await Promise.all(blobs.map((b) => misc().get(b.key, { type: "json" }) as Promise<Message | null>))).filter(Boolean) as Message[];
    all.sort((a, b) => b.at.localeCompare(a.at));
    return json({ items: all.slice(0, 300) });
  }

  const body = await readJson<Record<string, unknown>>(req, 12_000);
  if (!body) return fail("That message couldn't be read. Please try again.");

  // Owner actions on the inbox.
  if (body.action === "done" || body.action === "delete") {
    if (!(await isOwner(req))) return fail("Not found.", 404);
    const id = str(body.id, 40);
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return fail("Not found.", 404);
    const key = `contact/${id}`;
    if (body.action === "delete") {
      await misc().delete(key);
      return json({ ok: true });
    }
    const m = (await misc().get(key, { type: "json" })) as Message | null;
    if (!m) return fail("Not found.", 404);
    await misc().setJSON(key, { ...m, done: body.done !== false });
    return json({ ok: true });
  }

  // A visitor's message. The hidden "website" field catches bots.
  if (str(body.website, 200)) return json({ ok: true }, 201);
  const name = str(body.name, 120);
  const email = normEmail(str(body.email, 254));
  const topic = (TOPICS as readonly string[]).includes(str(body.topic, 80)) ? str(body.topic, 80) : "Something else";
  const message = str(body.message, 5000);
  const page = str(body.page, 200);
  if (!validEmail(email)) return fail("Please enter your email so we can reply.");
  if (message.length < 10) return fail("Please tell us a little more, so we can help.");

  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "unknown";
  const rateKey = `contact-rate/${sha256(ip)}`;
  const rate = (await misc().get(rateKey, { type: "json" })) as { n: number; first: number } | null;
  const fresh = !rate || Date.now() - rate.first > 3600_000;
  if (!fresh && rate!.n >= PER_HOUR) return fail("You've sent a few messages already. Please try again in an hour.", 429);
  await misc().setJSON(rateKey, fresh ? { n: 1, first: Date.now() } : { n: rate!.n + 1, first: rate!.first });

  // Newest first when listed: the key starts with a time that sorts backwards.
  const id = `${(9_999_999_999_999 - Date.now()).toString(36)}-${newId().slice(0, 8)}`;
  const m: Message = { id, at: new Date().toISOString(), name, email, topic, message, page, done: false };
  await misc().setJSON(`contact/${id}`, m);

  const to = process.env.KEELSON_SUPPORT_EMAIL;
  if (to) {
    const text = `${topic}\n\nFrom: ${name || "(no name)"} <${email}>\nPage: ${page || "help centre"}\n\n${message}\n\nReply to this email to answer them. All messages: ${new URL(req.url).origin}/help/inbox/`;
    await sendEmail(
      to,
      `Keelson help: ${topic}`,
      text,
      emailShell(
        topic,
        `<p><b>${esc(name || "(no name)")}</b> &lt;${esc(email)}&gt;<br><span style="color:#59626a">${esc(page || "help centre")}</span></p><p style="white-space:pre-wrap;line-height:1.55">${esc(message)}</p>`,
        "Reply to this email to answer them.",
      ),
      email,
    ).catch(() => false);
  }
  return json({ ok: true }, 201);
};

export const config: Config = { path: "/api/contact" };

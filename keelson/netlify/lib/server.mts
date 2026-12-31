// Shared server code for Keelson's account API: storage, passwords, sessions,
// request checks and email. Runs in Netlify Functions; data in Netlify Blobs.

import { store } from "./kv.mts";
import { publicPlan, billingReady } from "./billing.mts";
import type { Plan, Payment } from "./billing.mts";
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash, createHmac } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export interface User {
  id: string;
  email: string;
  salt: string;
  hash: string;
  created: string;
  verified: boolean;
  reminders: boolean;
  sessions: string[]; // hashes of live session tokens
  lastReminder?: string; // ISO date of the last reminder email
  plan?: Plan; // the paid plan, if they've ever paid
  payments?: Payment[]; // newest first
}

export const users = () => store("keelson-users");
export const data = () => store("keelson-data");
export const misc = () => store("keelson-misc");
// Photos on records, one per key, private to the account that took them.
export const photos = () => store("keelson-photos");

export const SESSION_DAYS = 60;
const COOKIE = "keelson_session";

export const siteUrl = () => (process.env.KEELSON_SITE_URL || process.env.URL || "https://keelson-sms.netlify.app").replace(/\/$/, "");

function secret(): string {
  const s = process.env.KEELSON_SECRET;
  if (!s || s.length < 32) throw new Error("KEELSON_SECRET is not set");
  return s;
}

export const normEmail = (e: string) => e.trim().toLowerCase();
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const sign = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");
export const newId = () => randomBytes(12).toString("base64url");

export async function hashPassword(pw: string, saltHex?: string) {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return { salt: salt.toString("hex"), hash: key.toString("hex") };
}

export async function checkPassword(pw: string, user: User) {
  const { hash } = await hashPassword(pw, user.salt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(user.hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

export const fail = (error: string, status = 400) => json({ error }, status);

// State-changing requests must come from the app itself (custom header +
// same-site cookie), which blocks cross-site form posts.
export function guard(req: Request, methods: string[]): Response | null {
  if (!methods.includes(req.method)) return fail("Method not allowed.", 405);
  if (req.method !== "GET" && req.headers.get("x-keelson") !== "1") return fail("Bad request.", 400);
  return null;
}

export async function readJson<T>(req: Request, maxBytes = 16_000): Promise<T | null> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function cookieValue(req: Request): string | null {
  const raw = req.headers.get("cookie") || "";
  const m = raw.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : null;
}

export function sessionCookie(token: string) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function createSession(user: User): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const h = sha256(token);
  await misc().setJSON(`session/${h}`, { userId: user.id, expires: Date.now() + SESSION_DAYS * 86400_000 });
  user.sessions = [h, ...(user.sessions || [])].slice(0, 10);
  await users().setJSON(`user/${user.id}`, user);
  return token;
}

export async function currentUser(req: Request): Promise<{ user: User; tokenHash: string } | null> {
  const token = cookieValue(req);
  if (!token) return null;
  const h = sha256(token);
  const s = (await misc().get(`session/${h}`, { type: "json" })) as { userId: string; expires: number } | null;
  if (!s || s.expires < Date.now()) return null;
  const user = (await users().get(`user/${s.userId}`, { type: "json" })) as User | null;
  if (!user || !user.sessions?.includes(h)) return null;
  return { user, tokenHash: h };
}

export async function userByEmail(email: string): Promise<User | null> {
  const id = (await users().get(`email/${sha256(normEmail(email))}`, { type: "text" })) as string | null;
  if (!id) return null;
  return (await users().get(`user/${id}`, { type: "json" })) as User | null;
}

// Simple lockout: 10 failed sign-ins per email in 15 minutes.
export async function tooManyAttempts(email: string): Promise<boolean> {
  const rec = (await misc().get(`attempts/${sha256(normEmail(email))}`, { type: "json" })) as { n: number; first: number } | null;
  return !!rec && rec.n >= 10 && Date.now() - rec.first < 15 * 60_000;
}

export async function recordFailure(email: string) {
  const key = `attempts/${sha256(normEmail(email))}`;
  const rec = (await misc().get(key, { type: "json" })) as { n: number; first: number } | null;
  const fresh = !rec || Date.now() - rec.first > 15 * 60_000;
  await misc().setJSON(key, fresh ? { n: 1, first: Date.now() } : { n: rec!.n + 1, first: rec!.first });
}

export const clearFailures = (email: string) => misc().delete(`attempts/${sha256(normEmail(email))}`);

export const publicAccount = (u: User) => ({
  email: u.email,
  verified: u.verified,
  reminders: u.reminders,
  emailReady: emailReady(),
  plan: publicPlan(u),
  billingReady: billingReady(),
});

// ── Email (Resend) ──────────────────────────────────────────────────
export const emailReady = () => !!(process.env.RESEND_API_KEY && process.env.KEELSON_FROM_EMAIL);

export async function sendEmail(to: string, subject: string, text: string, html: string, replyTo?: string): Promise<boolean> {
  if (!emailReady()) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.KEELSON_FROM_EMAIL, to: [to], subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  return res.ok;
}

export const verifyLink = (u: User) => `${siteUrl()}/api/verify?u=${u.id}&t=${sign("verify:" + u.id + ":" + u.email)}`;
export const unsubscribeLink = (u: User) => `${siteUrl()}/api/unsubscribe?u=${u.id}&t=${sign("unsub:" + u.id)}`;

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailShell(title: string, bodyHtml: string, footerHtml: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f5f2;font-family:Arial,Helvetica,sans-serif;color:#111416">
<div style="max-width:560px;margin:0 auto;padding:24px 18px">
<p style="font-weight:800;letter-spacing:.06em;margin:0 0 18px">KEELSON</p>
<div style="background:#fff;border:2px solid #111416;border-radius:4px;padding:22px">
<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
${bodyHtml}
</div>
<p style="font-size:12px;color:#59626a;line-height:1.5;margin-top:16px">${footerHtml}</p>
</div></body></html>`;
}

export async function sendVerification(u: User): Promise<boolean> {
  const link = verifyLink(u);
  return sendEmail(
    u.email,
    "Confirm your email for Keelson",
    `Hi,\n\nPlease confirm this is your email so Keelson can send you reminders about what's coming due on your boat:\n\n${link}\n\nIf you didn't sign up for Keelson, you can ignore this email.\n\nKeelson · Calgary, Alberta`,
    emailShell(
      "Confirm your email",
      `<p style="line-height:1.55">Please confirm this is your email so Keelson can send you reminders about what's coming due on your boat.</p>
<p><a href="${link}" style="display:inline-block;background:#111416;color:#fff;padding:12px 18px;border-radius:4px;text-decoration:none;font-weight:700">Confirm my email</a></p>
<p style="font-size:13px;color:#59626a">If you didn't sign up for Keelson, you can ignore this email.</p>`,
      "Keelson · Calgary, Alberta",
    ),
  );
}

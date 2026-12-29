// Paid plans and Square checkout.
//
// How a payment works:
// 1. The signed-in operator picks a plan and a number of vessels.
//    POST /api/billing asks Square for a one-time payment link. The amount
//    is always worked out here, never taken from the browser.
// 2. They pay on Square's page, and Square sends them back to the app.
// 3. The plan turns on when Keelson sees the payment is complete. That
//    happens either when the app asks (/api/billing "confirm"), or when
//    Square's webhook arrives (/api/billing/webhook), whichever comes first.
//    Both paths check with Square itself, and a payment only counts once.
//
// Plans don't renew on their own: near the end of a term the app offers
// "Renew", which is another payment link.
//
// Environment:
//   KEELSON_SQUARE_TOKEN        access token (production or sandbox)
//   KEELSON_SQUARE_ENV          "production" (default) or "sandbox"
//   KEELSON_SQUARE_LOCATION_ID  optional; default is the first active CAD location
//   KEELSON_SQUARE_WEBHOOK_KEY  the webhook subscription's signature key
//   KEELSON_SQUARE_WEBHOOK_URL  optional; default is <site>/api/billing/webhook
//   KEELSON_SQUARE_BASE         tests only: point the API at a fake Square

import { createHmac, timingSafeEqual } from "node:crypto";
import { misc, users, siteUrl, newId } from "./server.mts";
import type { User } from "./server.mts";

export type PlanKind = "keeper-year" | "keeper-month" | "fleet5-year" | "fleet-year";

export interface Plan {
  kind: PlanKind;
  vessels: number; // vessels covered
  paidUntil: string; // ISO time the plan runs out
  since: string; // ISO time of the first payment
}

export interface Payment {
  paymentId: string;
  checkoutId: string;
  kind: PlanKind;
  vessels: number;
  amount: number; // cents, CAD
  at: string;
  from: string;
  until: string;
}

export interface Checkout {
  id: string;
  userId: string;
  kind: PlanKind;
  vessels: number;
  amount: number; // cents, CAD
  renew: boolean;
  orderId: string;
  linkId: string;
  url: string;
  created: string;
  status: "open" | "paid";
  paymentId?: string;
}

export const PLAN_NAMES: Record<PlanKind, string> = {
  "keeper-year": "Keeper, yearly",
  "keeper-month": "Keeper, monthly",
  "fleet5-year": "Fleet of 5",
  "fleet-year": "Fleet of 10",
};

export const isKind = (k: unknown): k is PlanKind => k === "keeper-year" || k === "keeper-month" || k === "fleet5-year" || k === "fleet-year";

// Prices in cents. Keep these in step with lib/plan.ts and the pricing page.
export function price(kind: PlanKind, vessels: number): number {
  const n = Math.max(1, Math.floor(vessels));
  if (kind === "keeper-year") return 30000 * n;
  if (kind === "keeper-month") return 3000 * n;
  if (kind === "fleet5-year") return 120000;
  return 200000 + 20000 * Math.max(0, n - 10);
}

// Fleet of 5 covers exactly 5; Fleet of 10 covers 10 or more.
export function covered(kind: PlanKind, vessels: number): number {
  const n = Math.max(1, Math.floor(vessels));
  if (kind === "fleet5-year") return 5;
  if (kind === "fleet-year") return Math.max(10, n);
  return n;
}

export const MAX_VESSELS = 200;

export const planActive = (u: Pick<User, "plan">, now = Date.now()) => !!u.plan && Date.parse(u.plan.paidUntil) > now;

// When an active plan can be renewed: the last 60 days of a year, or the last 10 days of a month.
export function canRenew(p: Plan, now = Date.now()) {
  const left = Date.parse(p.paidUntil) - now;
  return left <= (p.kind === "keeper-month" ? 10 : 60) * 86400_000;
}

export function addTerm(fromMs: number, kind: PlanKind): number {
  const d = new Date(fromMs);
  if (kind === "keeper-month") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.getTime();
}

export const publicPlan = (u: User) =>
  u.plan
    ? {
        kind: u.plan.kind,
        name: PLAN_NAMES[u.plan.kind],
        vessels: u.plan.vessels,
        paidUntil: u.plan.paidUntil,
        active: planActive(u),
        canRenew: canRenew(u.plan),
      }
    : null;

// ── Square ──────────────────────────────────────────────────────────
export const squareReady = () => !!process.env.KEELSON_SQUARE_TOKEN;

const VERSION = "2026-12-16";

function base() {
  if (process.env.KEELSON_SQUARE_BASE) return process.env.KEELSON_SQUARE_BASE.replace(/\/$/, "");
  return process.env.KEELSON_SQUARE_ENV === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
}

export class SquareError extends Error {}

async function square<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(base() + path, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${process.env.KEELSON_SQUARE_TOKEN}`,
      "Square-Version": VERSION,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { errors?: { detail?: string; code?: string }[] };
  if (!res.ok) {
    const e = data.errors?.[0];
    console.log(`Square ${init.method ?? "GET"} ${path} failed: ${res.status} ${e?.code ?? ""} ${e?.detail ?? ""}`);
    throw new SquareError(e?.detail || `Square returned ${res.status}`);
  }
  return data;
}

async function locationId(): Promise<string> {
  if (process.env.KEELSON_SQUARE_LOCATION_ID) return process.env.KEELSON_SQUARE_LOCATION_ID;
  const cached = (await misc().get("billing/location", { type: "text" })) as string | null;
  if (cached) return cached;
  const r = await square<{ locations?: { id: string; status?: string; currency?: string }[] }>("/v2/locations");
  const loc = (r.locations || []).find((l) => l.status === "ACTIVE" && (!l.currency || l.currency === "CAD"));
  if (!loc) throw new SquareError("No active Canadian-dollar location in this Square account.");
  await misc().set("billing/location", loc.id);
  return loc.id;
}

const checkoutKey = (id: string) => `checkout/${id}`;
const orderKey = (orderId: string) => `checkout-order/${orderId}`;

export async function createCheckout(user: User, kind: PlanKind, vessels: number, renew: boolean): Promise<Checkout> {
  const n = covered(kind, vessels);
  const amount = price(kind, n);
  const id = newId().replace(/[^A-Za-z0-9]/g, "").slice(0, 16) || String(Date.now());
  const label = `Keelson ${PLAN_NAMES[kind]}, ${n} vessel${n === 1 ? "" : "s"}${kind === "keeper-month" ? ", 1 month" : ", 1 year"}`;
  const r = await square<{ payment_link: { id: string; url: string; order_id: string } }>("/v2/online-checkout/payment-links", {
    method: "POST",
    body: {
      idempotency_key: `keelson-${id}`,
      quick_pay: { name: label, price_money: { amount, currency: "CAD" }, location_id: await locationId() },
      checkout_options: { redirect_url: `${siteUrl()}/app/?paid=${id}#boat`, ask_for_shipping_address: false },
      pre_populated_data: { buyer_email: user.email },
      payment_note: `Keelson checkout ${id}`,
    },
  });
  const c: Checkout = {
    id,
    userId: user.id,
    kind,
    vessels: n,
    amount,
    renew,
    orderId: r.payment_link.order_id,
    linkId: r.payment_link.id,
    url: r.payment_link.url,
    created: new Date().toISOString(),
    status: "open",
  };
  await misc().setJSON(checkoutKey(id), c);
  await misc().set(orderKey(c.orderId), id);
  return c;
}

export const getCheckout = async (id: string) => (/^[A-Za-z0-9]{6,32}$/.test(id) ? ((await misc().get(checkoutKey(id), { type: "json" })) as Checkout | null) : null);

export async function checkoutForOrder(orderId: string): Promise<Checkout | null> {
  const id = (await misc().get(orderKey(orderId), { type: "text" })) as string | null;
  return id ? getCheckout(id) : null;
}

interface SqPayment {
  id: string;
  status: string;
  order_id?: string;
  amount_money?: { amount: number; currency: string };
  total_money?: { amount: number; currency: string };
}

// Ask Square whether this checkout's order has a completed payment for the full amount.
async function completedPayment(c: Checkout): Promise<SqPayment | null> {
  const r = await square<{ order?: { tenders?: { id: string; payment_id?: string }[] } }>(`/v2/orders/${encodeURIComponent(c.orderId)}`);
  for (const t of r.order?.tenders || []) {
    const pid = t.payment_id || t.id;
    const p = await square<{ payment?: SqPayment }>(`/v2/payments/${encodeURIComponent(pid)}`);
    if (good(p.payment, c)) return p.payment!;
  }
  return null;
}

const good = (p: SqPayment | undefined, c: Checkout) => {
  const money = p?.amount_money ?? p?.total_money;
  return !!p && p.status === "COMPLETED" && p.order_id === c.orderId && !!money && money.currency === "CAD" && money.amount >= c.amount;
};

// Turn the plan on for a paid checkout. Safe to call more than once.
async function activate(c: Checkout, p: SqPayment): Promise<User | null> {
  const user = (await users().get(`user/${c.userId}`, { type: "json" })) as User | null;
  if (!user) return null;
  if ((user.payments || []).some((x) => x.paymentId === p.id) || c.status === "paid") {
    if (c.status !== "paid") await misc().setJSON(checkoutKey(c.id), { ...c, status: "paid", paymentId: p.id });
    return user;
  }
  const now = Date.now();
  // A renewal starts when the current term ends; anything else starts today.
  const start = c.renew && user.plan && planActive(user, now) ? Date.parse(user.plan.paidUntil) : now;
  const until = addTerm(start, c.kind);
  user.plan = {
    kind: c.kind,
    vessels: c.vessels,
    paidUntil: new Date(until).toISOString(),
    since: user.plan?.since ?? new Date(now).toISOString(),
  };
  const pay: Payment = {
    paymentId: p.id,
    checkoutId: c.id,
    kind: c.kind,
    vessels: c.vessels,
    amount: c.amount,
    at: new Date(now).toISOString(),
    from: new Date(start).toISOString(),
    until: user.plan.paidUntil,
  };
  user.payments = [pay, ...(user.payments || [])].slice(0, 100);
  await users().setJSON(`user/${user.id}`, user);
  await misc().setJSON(checkoutKey(c.id), { ...c, status: "paid", paymentId: p.id });
  console.log(`Plan on: user ${user.id}, ${c.kind} x${c.vessels}, until ${user.plan.paidUntil}`);
  return user;
}

// The app asks after Square sends the buyer back.
export async function confirmCheckout(c: Checkout): Promise<{ paid: boolean; user: User | null }> {
  if (c.status === "paid") return { paid: true, user: (await users().get(`user/${c.userId}`, { type: "json" })) as User | null };
  const p = await completedPayment(c);
  if (!p) return { paid: false, user: null };
  return { paid: true, user: await activate(c, p) };
}

// ── Webhook ─────────────────────────────────────────────────────────
export const webhookUrl = () => process.env.KEELSON_SQUARE_WEBHOOK_URL || `${siteUrl()}/api/billing/webhook`;

export function validSignature(rawBody: string, header: string | null): boolean {
  const key = process.env.KEELSON_SQUARE_WEBHOOK_KEY;
  if (!key || !header) return false;
  const expected = createHmac("sha256", key).update(webhookUrl() + rawBody).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

// A payment event from Square. Only payments we started count, and only after
// checking with Square directly.
export async function handlePaymentEvent(payment: SqPayment | undefined): Promise<string> {
  if (!payment?.order_id) return "no order";
  if (payment.status !== "COMPLETED") return `status ${payment.status}`;
  const c = await checkoutForOrder(payment.order_id);
  if (!c) return "not a Keelson checkout";
  if (c.status === "paid") return "already on";
  const p = await square<{ payment?: SqPayment }>(`/v2/payments/${encodeURIComponent(payment.id)}`);
  if (!good(p.payment, c)) return "payment not complete";
  await activate(c, p.payment!);
  return "plan on";
}

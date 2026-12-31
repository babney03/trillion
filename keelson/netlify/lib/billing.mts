// Paid plans, paid by card through Stripe.
//
// How it works:
// 1. The signed-in operator picks a plan and a number of vessels.
//    POST /api/billing asks Stripe for a Checkout page. The price is always
//    worked out here, never taken from the browser.
// 2. They pay on Stripe's page, and Stripe sends them back to the app.
// 3. The plan turns on once Keelson has checked with Stripe that the
//    checkout is paid. That happens when the app asks (/api/billing
//    "confirm") or when Stripe's webhook arrives, whichever comes first.
//    A payment only counts once.
// 4. Every plan is a subscription. It renews on its own each month or year
//    until the operator cancels in Stripe's billing page ("Manage billing").
//    Renewals and cancellations reach Keelson by webhook, and each one is
//    checked with Stripe before it changes the plan.
//
// Environment:
//   KEELSON_STRIPE_KEY             secret key (sk_live_… / sk_test_…) or a restricted key
//   KEELSON_STRIPE_WEBHOOK_SECRET  the webhook endpoint's signing secret (whsec_…)
//   KEELSON_STRIPE_BASE            tests only: point the API at a fake Stripe

import { createHmac, timingSafeEqual } from "node:crypto";
import { misc, users, siteUrl, newId } from "./server.mts";
import type { User } from "./server.mts";

export type PlanKind = "keeper-year" | "keeper-month" | "fleet5-year" | "fleet-year";

export interface Plan {
  kind: PlanKind;
  vessels: number; // vessels covered
  paidUntil: string; // ISO time the current paid period ends
  since: string; // ISO time of the first payment
  customerId?: string; // Stripe customer
  subscriptionId?: string; // Stripe subscription
  status?: string; // Stripe subscription status
  cancelAtPeriodEnd?: boolean;
}

export interface Payment {
  paymentId: string; // Stripe invoice id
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
  sessionId: string;
  url: string;
  created: string;
  status: "open" | "paid";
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

// Stripe charges the renewal at the end of the period, and the webhook can take
// a little while, so a running subscription gets a few days' grace.
const GRACE = 3 * 86400_000;
const RUNNING = new Set(["active", "trialing", "past_due"]);

export const planActive = (u: Pick<User, "plan">, now = Date.now()) => {
  const p = u.plan;
  if (!p) return false;
  const end = Date.parse(p.paidUntil) + (RUNNING.has(p.status ?? "") && !p.cancelAtPeriodEnd ? GRACE : 0);
  return end > now;
};

export const publicPlan = (u: User) =>
  u.plan
    ? {
        kind: u.plan.kind,
        name: PLAN_NAMES[u.plan.kind],
        vessels: u.plan.vessels,
        paidUntil: u.plan.paidUntil,
        active: planActive(u),
        renews: !!u.plan.subscriptionId && RUNNING.has(u.plan.status ?? "") && !u.plan.cancelAtPeriodEnd,
        pastDue: u.plan.status === "past_due",
        manage: !!u.plan.customerId,
      }
    : null;

// ── Stripe ──────────────────────────────────────────────────────────
export const billingReady = () => !!process.env.KEELSON_STRIPE_KEY;

const base = () => (process.env.KEELSON_STRIPE_BASE || "https://api.stripe.com").replace(/\/$/, "");

export class BillingError extends Error {}

// Stripe takes form-encoded bodies with bracketed keys: a[b][0][c]=1.
function form(obj: Record<string, unknown>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === "object" ? form(x as Record<string, unknown>, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe<T>(path: string, init: { method?: string; body?: Record<string, unknown>; idempotency?: string } = {}): Promise<T> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { Authorization: `Bearer ${process.env.KEELSON_STRIPE_KEY}` };
  if (init.body) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (init.idempotency) headers["Idempotency-Key"] = init.idempotency;
  const res = await fetch(base() + path, { method, headers, body: init.body ? form(init.body).toString() : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: string; type?: string } };
  if (!res.ok) {
    console.log(`Stripe ${method} ${path.split("?")[0]} failed: ${res.status} ${data.error?.type ?? ""} ${data.error?.code ?? ""} ${data.error?.message ?? ""}`);
    throw new BillingError(data.error?.message || `Stripe returned ${res.status}`);
  }
  return data;
}

interface StripeSub {
  id: string;
  status: string;
  customer: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  current_period_start?: number;
  ended_at?: number | null;
  metadata?: Record<string, string>;
  items?: { data?: { current_period_end?: number; current_period_start?: number }[] };
}

interface StripeSession {
  id: string;
  status?: string;
  payment_status?: string;
  client_reference_id?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  customer?: string | null;
  subscription?: string | StripeSub | null;
  invoice?: string | null;
  metadata?: Record<string, string>;
  url?: string;
}

// Newer Stripe API versions keep the period on the subscription item.
const periodEnd = (s: StripeSub) => s.current_period_end ?? s.items?.data?.[0]?.current_period_end ?? 0;
const periodStart = (s: StripeSub) => s.current_period_start ?? s.items?.data?.[0]?.current_period_start ?? 0;

const checkoutKey = (id: string) => `checkout/${id}`;
const iso = (sec: number) => new Date(sec * 1000).toISOString();

export async function createCheckout(user: User, kind: PlanKind, vessels: number): Promise<Checkout> {
  const n = covered(kind, vessels);
  const amount = price(kind, n);
  const id = newId().replace(/[^A-Za-z0-9]/g, "").slice(0, 16) || String(Date.now());
  const label = `Keelson ${PLAN_NAMES[kind]}, ${n} vessel${n === 1 ? "" : "s"}`;
  const meta = { keelson_checkout: id, keelson_user: user.id, kind, vessels: String(n) };
  const s = await stripe<StripeSession>("/v1/checkout/sessions", {
    method: "POST",
    idempotency: `keelson-${id}`,
    body: {
      mode: "subscription",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "cad",
            unit_amount: amount,
            recurring: { interval: kind === "keeper-month" ? "month" : "year" },
            product_data: { name: label },
          },
        },
      ],
      ...(user.plan?.customerId ? { customer: user.plan.customerId } : { customer_email: user.email }),
      client_reference_id: user.id,
      metadata: meta,
      subscription_data: { metadata: meta },
      success_url: `${siteUrl()}/app/?paid=${id}#boat`,
      cancel_url: `${siteUrl()}/app/#boat`,
    },
  });
  const c: Checkout = { id, userId: user.id, kind, vessels: n, amount, sessionId: s.id, url: s.url || "", created: new Date().toISOString(), status: "open" };
  await misc().setJSON(checkoutKey(id), c);
  return c;
}

export const getCheckout = async (id: string) => (/^[A-Za-z0-9]{6,32}$/.test(id) ? ((await misc().get(checkoutKey(id), { type: "json" })) as Checkout | null) : null);

const getUser = async (id: string) => (await users().get(`user/${id}`, { type: "json" })) as User | null;

// Ask Stripe whether this checkout is paid, for the right account and amount.
async function paidSession(c: Checkout): Promise<{ s: StripeSession; sub: StripeSub } | null> {
  const s = await stripe<StripeSession>(`/v1/checkout/sessions/${encodeURIComponent(c.sessionId)}?expand[]=subscription`);
  const paid = s.status === "complete" && (s.payment_status === "paid" || s.payment_status === "no_payment_required");
  const right = s.client_reference_id === c.userId && s.currency === "cad" && (s.amount_total ?? 0) >= c.amount;
  if (!paid || !right || !s.subscription) return null;
  const sub = typeof s.subscription === "string" ? await stripe<StripeSub>(`/v1/subscriptions/${encodeURIComponent(s.subscription)}`) : s.subscription;
  return { s, sub };
}

// Turn the plan on for a paid checkout. Safe to call more than once.
async function activate(c: Checkout, s: StripeSession, sub: StripeSub): Promise<User | null> {
  const user = await getUser(c.userId);
  if (!user) return null;
  if (c.status === "paid" || user.plan?.subscriptionId === sub.id) {
    if (c.status !== "paid") await misc().setJSON(checkoutKey(c.id), { ...c, status: "paid" });
    return user;
  }
  const now = new Date().toISOString();
  const end = periodEnd(sub);
  user.plan = {
    kind: c.kind,
    vessels: c.vessels,
    paidUntil: end ? iso(end) : now,
    since: user.plan?.since ?? now,
    customerId: typeof s.customer === "string" ? s.customer : sub.customer,
    subscriptionId: sub.id,
    status: sub.status,
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
  };
  const pay: Payment = {
    paymentId: s.invoice || s.id,
    checkoutId: c.id,
    kind: c.kind,
    vessels: c.vessels,
    amount: s.amount_total ?? c.amount,
    at: now,
    from: periodStart(sub) ? iso(periodStart(sub)) : now,
    until: user.plan.paidUntil,
  };
  user.payments = [pay, ...(user.payments || []).filter((p) => p.paymentId !== pay.paymentId)].slice(0, 100);
  await users().setJSON(`user/${user.id}`, user);
  await misc().setJSON(checkoutKey(c.id), { ...c, status: "paid" });
  console.log(`Plan on: user ${user.id}, ${c.kind} x${c.vessels}, until ${user.plan.paidUntil}`);
  return user;
}

// The app asks after Stripe sends the buyer back.
export async function confirmCheckout(c: Checkout): Promise<{ paid: boolean; user: User | null }> {
  if (c.status === "paid") return { paid: true, user: await getUser(c.userId) };
  const r = await paidSession(c);
  if (!r) return { paid: false, user: null };
  return { paid: true, user: await activate(c, r.s, r.sub) };
}

// Stripe's own page to update the card, see invoices, or cancel.
export async function portalUrl(user: User): Promise<string> {
  if (!user.plan?.customerId) throw new BillingError("No billing account yet.");
  const r = await stripe<{ url: string }>("/v1/billing_portal/sessions", {
    method: "POST",
    body: { customer: user.plan.customerId, return_url: `${siteUrl()}/app/#boat` },
  });
  return r.url;
}

// When an account is deleted, stop its subscription so it isn't charged again.
export async function cancelSubscription(user: User): Promise<void> {
  const id = user.plan?.subscriptionId;
  if (!id || !billingReady() || user.plan?.status === "canceled") return;
  await stripe(`/v1/subscriptions/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// Bring a plan in line with its subscription, as Stripe has it now.
async function syncSubscription(subId: string, invoice?: { id: string; amount_paid?: number; currency?: string }): Promise<string> {
  const sub = await stripe<StripeSub>(`/v1/subscriptions/${encodeURIComponent(subId)}`);
  const userId = sub.metadata?.keelson_user;
  if (!userId) return "not a Keelson subscription";
  const user = await getUser(userId);
  if (!user) return "no such account";
  if (!user.plan || user.plan.subscriptionId !== sub.id) {
    // The checkout hasn't been seen yet: turn it on from there instead.
    const c = sub.metadata?.keelson_checkout ? await getCheckout(sub.metadata.keelson_checkout) : null;
    if (!c || c.userId !== user.id) return "unknown checkout";
    const r = await confirmCheckout(c);
    return r.paid ? "plan on" : "not paid yet";
  }
  const end = sub.status === "canceled" && sub.ended_at ? sub.ended_at : periodEnd(sub);
  user.plan = { ...user.plan, paidUntil: end ? iso(end) : user.plan.paidUntil, status: sub.status, cancelAtPeriodEnd: !!sub.cancel_at_period_end };
  if (invoice && invoice.currency === "cad" && !(user.payments || []).some((p) => p.paymentId === invoice.id)) {
    user.payments = [
      {
        paymentId: invoice.id,
        checkoutId: sub.metadata?.keelson_checkout ?? "",
        kind: user.plan.kind,
        vessels: user.plan.vessels,
        amount: invoice.amount_paid ?? 0,
        at: new Date().toISOString(),
        from: periodStart(sub) ? iso(periodStart(sub)) : new Date().toISOString(),
        until: user.plan.paidUntil,
      },
      ...(user.payments || []),
    ].slice(0, 100);
  }
  await users().setJSON(`user/${user.id}`, user);
  return `plan ${sub.status}, until ${user.plan.paidUntil}`;
}

// ── Webhook ─────────────────────────────────────────────────────────
// Stripe-Signature: t=<unix time>,v1=<hex HMAC-SHA256 of "t.body">
export function validSignature(rawBody: string, header: string | null, now = Date.now()): boolean {
  const secret = process.env.KEELSON_STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex"));
  return sigs.some((s) => {
    const b = Buffer.from(s ?? "");
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
}

export interface StripeEvent {
  type?: string;
  data?: {
    object?: {
      id?: string;
      subscription?: string | null;
      metadata?: Record<string, string>;
      parent?: { subscription_details?: { subscription?: string } };
    };
  };
}

// Every event is checked against Stripe before it changes anything.
export async function handleEvent(e: StripeEvent): Promise<string> {
  const o = e.data?.object;
  if (!o?.id) return "no object";
  if (e.type === "checkout.session.completed") {
    const c = o.metadata?.keelson_checkout ? await getCheckout(o.metadata.keelson_checkout) : null;
    if (!c || c.sessionId !== o.id) return "not a Keelson checkout";
    const r = await confirmCheckout(c);
    return r.paid ? "plan on" : "not paid yet";
  }
  if (e.type === "customer.subscription.updated" || e.type === "customer.subscription.deleted") return syncSubscription(o.id);
  if (e.type === "invoice.paid") {
    const subId = o.subscription || o.parent?.subscription_details?.subscription;
    if (!subId) return "no subscription";
    const inv = await stripe<{ id: string; status?: string; amount_paid?: number; currency?: string }>(`/v1/invoices/${encodeURIComponent(o.id)}`);
    if (inv.status !== "paid") return "invoice not paid";
    return syncSubscription(subId, inv);
  }
  return "ignored";
}

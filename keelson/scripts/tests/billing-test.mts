// Run: start moto_server on :5055 with bucket keelson-test, bundle with esbuild, then node the bundle. See DEPLOY.md.
// End-to-end test of Keelson billing against a fake Stripe and S3 storage (moto).
import http from "node:http";
import { createHmac } from "node:crypto";

process.env.KEELSON_S3_ENDPOINT = "http://127.0.0.1:5055";
process.env.KEELSON_S3_BUCKET = "keelson-test";
process.env.KEELSON_S3_KEY = "t";
process.env.KEELSON_S3_SECRET = "t";
process.env.KEELSON_SECRET = "test-secret-0123456789-0123456789-abc";
process.env.KEELSON_SITE_URL = "https://k.test";
process.env.KEELSON_STRIPE_KEY = "sk_test_fake";
process.env.KEELSON_STRIPE_BASE = "http://127.0.0.1:5066";
process.env.KEELSON_STRIPE_WEBHOOK_SECRET = "whsec_test";

// ── Fake Stripe ──
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const sessions: Record<string, any> = {};
const subs: Record<string, any> = {};
const invoices: Record<string, any> = {};
const created: { params: URLSearchParams; idem?: string }[] = [];
const deleted: string[] = [];
let portalCustomer = "";
let n = 0;
let badAuth = 0;
const st = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.headers.authorization !== "Bearer sk_test_fake") badAuth++;
    const send = (code: number, o: unknown) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(o));
    };
    const url = new URL(req.url!, "http://x");
    const p = url.pathname;
    if (p === "/v1/checkout/sessions" && req.method === "POST") {
      n++;
      const f = new URLSearchParams(body);
      created.push({ params: f, idem: req.headers["idempotency-key"] as string });
      const meta: Record<string, string> = {};
      for (const [k, v] of f) {
        const m = k.match(/^metadata\[(.+)\]$/);
        if (m) meta[m[1]] = v;
      }
      const s = { id: "cs_" + n, url: "https://checkout.stripe.test/c/" + n, status: "open", payment_status: "unpaid", client_reference_id: f.get("client_reference_id"), amount_total: Number(f.get("line_items[0][price_data][unit_amount]")), currency: "cad", customer: f.get("customer"), subscription: null, invoice: null, metadata: meta, interval: f.get("line_items[0][price_data][recurring][interval]") };
      sessions[s.id] = s;
      return send(200, s);
    }
    let m = p.match(/^\/v1\/checkout\/sessions\/(cs_\d+)$/);
    if (m) {
      const s = sessions[m[1]];
      if (!s) return send(404, { error: { message: "No such session" } });
      const expand = url.searchParams.getAll("expand[]").includes("subscription");
      return send(200, { ...s, subscription: expand && s.subscription ? subs[s.subscription] : s.subscription });
    }
    m = p.match(/^\/v1\/subscriptions\/(sub_\w+)$/);
    if (m) {
      const sub = subs[m[1]];
      if (!sub) return send(404, { error: { message: "No such subscription" } });
      if (req.method === "DELETE") {
        deleted.push(sub.id);
        Object.assign(sub, { status: "canceled", ended_at: now() });
      }
      return send(200, sub);
    }
    m = p.match(/^\/v1\/invoices\/(in_\w+)$/);
    if (m) return invoices[m[1]] ? send(200, invoices[m[1]]) : send(404, { error: { message: "No such invoice" } });
    if (p === "/v1/billing_portal/sessions" && req.method === "POST") {
      portalCustomer = new URLSearchParams(body).get("customer") ?? "";
      return send(200, { url: "https://billing.stripe.test/p/1" });
    }
    send(404, { error: { message: "unknown " + p } });
  });
});
await new Promise<void>((r) => st.listen(5066, "127.0.0.1", r));

// Pay a session on the fake Stripe: newer API shape, period on the item.
const pay = (sid: string, amount?: number) => {
  const s = sessions[sid];
  const subId = "sub_" + sid.slice(3);
  const len = s.interval === "month" ? 30 * DAY : 365 * DAY;
  subs[subId] = { id: subId, status: "active", customer: s.customer || "cus_1", cancel_at_period_end: false, metadata: s.metadata, items: { data: [{ current_period_start: now(), current_period_end: now() + len }] } };
  invoices["in_" + sid.slice(3)] = { id: "in_" + sid.slice(3), status: "paid", amount_paid: amount ?? s.amount_total, currency: "cad" };
  Object.assign(s, { status: "complete", payment_status: "paid", customer: s.customer || "cus_1", subscription: subId, invoice: "in_" + sid.slice(3), amount_total: amount ?? s.amount_total });
  return subId;
};

const signup = (await import("/home/user/trillion/keelson/netlify/functions/signup.mts")).default;
const billing = (await import("/home/user/trillion/keelson/netlify/functions/billing.mts")).default;
const webhook = (await import("/home/user/trillion/keelson/netlify/functions/billing-webhook.mts")).default;
const signoffs = (await import("/home/user/trillion/keelson/netlify/functions/signoffs.mts")).default;
const photo = (await import("/home/user/trillion/keelson/netlify/functions/photo.mts")).default;
const account = (await import("/home/user/trillion/keelson/netlify/functions/account.mts")).default;
const { store } = await import("/home/user/trillion/keelson/netlify/lib/kv.mts");

const wipe = async () => {
  for (const s of ["keelson-users", "keelson-data", "keelson-misc", "keelson-signoffs", "keelson-photos"]) {
    const { blobs } = await store(s).list({ prefix: "" });
    for (const b of blobs) await store(s).delete(b.key);
  }
};
await wipe();

let cookie = "";
const call = async (h: any, path: string, method = "GET", body?: any, raw?: BodyInit, headers: Record<string, string> = {}) => {
  const res: Response = await h(
    new Request("https://k.test" + path, { method, headers: { "x-keelson": "1", cookie, ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }),
    { ip: "1.2.3.4" } as any,
  );
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const text = await res.text();
  let j: any = text;
  try {
    j = JSON.parse(text);
  } catch {}
  return { status: res.status, body: j };
};
let fails = 0;
const ok = (l: string, c: boolean, extra?: unknown) => {
  if (!c) fails++;
  console.log(c ? "PASS" : "FAIL", l, c ? "" : JSON.stringify(extra ?? ""));
};
const hook = (type: string, object: any, opts: { secret?: string; t?: number } = {}) => {
  const raw = JSON.stringify({ id: "evt_" + Math.random(), type, data: { object } });
  const t = opts.t ?? now();
  const sig = createHmac("sha256", opts.secret ?? "whsec_test").update(`${t}.${raw}`).digest("hex");
  return call(webhook, "/api/billing/webhook", "POST", undefined, raw, { "stripe-signature": `t=${t},v1=${sig}` });
};
const plan = async () => (await call(billing, "/api/billing")).body.account.plan;
const checkout = (kind: string, vessels: number, extra: object = {}) => call(billing, "/api/billing", "POST", { action: "checkout", kind, vessels, ...extra });
const last = () => created[created.length - 1].params;

ok("signed out can't use billing", (await call(billing, "/api/billing")).status === 401);
await call(signup, "/api/signup", "POST", { email: "skipper@example.com", password: "testpass123" });
const g = await call(billing, "/api/billing");
ok("billing switched on, no plan yet", g.status === 200 && g.body.account.billingReady === true && g.body.account.plan === null, g.body);

// Locks
ok("crew sign-off needs a plan (402)", (await call(signoffs, "/api/signoffs", "POST", { action: "create" })).status === 402);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
ok("photo upload needs a plan (402)", (await call(photo, "/api/photo?id=abcdefgh12", "PUT", undefined, jpeg)).status === 402);

// Bad input
ok("unknown plan -> 400", (await checkout("gold", 1)).status === 400);
ok("0 vessels -> 400", (await checkout("keeper-year", 0)).status === 400);
ok("201 vessels -> 400", (await checkout("keeper-year", 201)).status === 400);
ok("Fleet of 5 for 7 vessels -> 400", (await checkout("fleet5-year", 7)).status === 400 && created.length === 0);
ok("manage with no billing account -> 400", (await call(billing, "/api/billing", "POST", { action: "manage" })).status === 400);

// Checkout and prices
const c1 = await checkout("keeper-year", 2, { amount: 1 });
let f = last();
ok("checkout returns the Stripe page", c1.status === 200 && c1.body.url === "https://checkout.stripe.test/c/1", c1.body);
ok("2 vessels yearly = $600, browser can't set the price", f.get("line_items[0][price_data][unit_amount]") === "60000" && c1.body.amount === 60000);
ok("subscription, yearly, CAD", f.get("mode") === "subscription" && f.get("line_items[0][price_data][recurring][interval]") === "year" && f.get("line_items[0][price_data][currency]") === "cad");
ok("tied to the account, email pre-filled", !!f.get("client_reference_id") && f.get("customer_email") === "skipper@example.com" && f.get("subscription_data[metadata][keelson_user]") === f.get("client_reference_id"));
ok("comes back to the app", f.get("success_url") === `https://k.test/app/?paid=${c1.body.id}#boat` && f.get("cancel_url") === "https://k.test/app/#boat");
ok("idempotency key set", created[0].idem === `keelson-${c1.body.id}`);
await checkout("fleet-year", 3);
ok("Fleet of 10 for 3 vessels = $2,000, covers 10", last().get("line_items[0][price_data][unit_amount]") === "200000" && last().get("line_items[0][price_data][product_data][name]")!.includes("10 vessels"));
await checkout("fleet-year", 12);
ok("Fleet of 10 for 12 vessels = $2,400", last().get("line_items[0][price_data][unit_amount]") === "240000");
await checkout("fleet5-year", 3);
ok("Fleet of 5 for 3 vessels = $1,200, covers 5", last().get("line_items[0][price_data][unit_amount]") === "120000" && last().get("line_items[0][price_data][product_data][name]")!.includes("5 vessels"));
await checkout("keeper-month", 3);
ok("monthly for 3 vessels = $90 a month", last().get("line_items[0][price_data][unit_amount]") === "9000" && last().get("line_items[0][price_data][recurring][interval]") === "month");

// Confirm
const confirm = (id: string) => call(billing, "/api/billing", "POST", { action: "confirm", id });
let r = await confirm(c1.body.id);
ok("unpaid checkout stays off", r.status === 200 && r.body.paid === false && r.body.account.plan === null, r.body);
ok("unknown checkout -> 404", (await confirm("nosuchcheckout1")).status === 404);
pay("cs_1", 100);
r = await confirm(c1.body.id);
ok("underpaid checkout stays off", r.body.paid === false && r.body.account.plan === null, r.body);
sessions.cs_1.client_reference_id = "someone-else";
sessions.cs_1.amount_total = 60000;
r = await confirm(c1.body.id);
ok("checkout paid by another account stays off", r.body.paid === false, r.body);
sessions.cs_1.client_reference_id = f.get("client_reference_id");
r = await confirm(c1.body.id);
let p = r.body.account?.plan;
ok("paid checkout turns the plan on", r.body.paid === true && p?.active === true && p.kind === "keeper-year" && p.vessels === 2, r.body);
ok("renews, and shows the period end", p.renews === true && p.manage === true && Math.abs(Date.parse(p.paidUntil) / 1000 - (now() + 365 * DAY)) < 60, p);
r = await confirm(c1.body.id);
ok("confirming twice is fine", r.body.paid === true);
r = await hook("checkout.session.completed", { id: "cs_1", object: "checkout.session", metadata: sessions.cs_1.metadata });
ok("webhook after confirm doesn't double up", r.status === 200 && (await call(billing, "/api/billing")).body.payments.length === 1, r.body);
ok("crew sign-off unlocked", (await call(signoffs, "/api/signoffs", "POST", { action: "create" })).status !== 402);
ok("photo upload unlocked", (await call(photo, "/api/photo?id=abcdefgh12", "PUT", undefined, jpeg)).status !== 402);
ok("no second plan while one runs (409)", (await checkout("keeper-year", 1)).status === 409);

// Billing page
r = await call(billing, "/api/billing", "POST", { action: "manage" });
ok("Manage billing opens Stripe's page for this customer", r.status === 200 && r.body.url === "https://billing.stripe.test/p/1" && portalCustomer === "cus_1", r.body);

// Renewal by webhook
const sub1 = subs.sub_1;
const oldEnd = sub1.items.data[0].current_period_end;
sub1.items.data[0] = { current_period_start: oldEnd, current_period_end: oldEnd + 365 * DAY };
invoices.in_r1 = { id: "in_r1", status: "paid", amount_paid: 60000, currency: "cad" };
r = await hook("invoice.paid", { id: "in_r1", object: "invoice", parent: { subscription_details: { subscription: "sub_1" } } });
p = await plan();
ok("renewal moves the end date a year on", r.status === 200 && Math.abs(Date.parse(p.paidUntil) / 1000 - (oldEnd + 365 * DAY)) < 2, { r: r.body, p });
await hook("invoice.paid", { id: "in_r1", object: "invoice", subscription: "sub_1" });
ok("the same renewal only counts once", (await call(billing, "/api/billing")).body.payments.length === 2);
invoices.in_open = { id: "in_open", status: "open", amount_paid: 0, currency: "cad" };
r = await hook("invoice.paid", { id: "in_open", object: "invoice", subscription: "sub_1" });
ok("an invoice Stripe says isn't paid is ignored", r.body === "invoice not paid" && (await call(billing, "/api/billing")).body.payments.length === 2, r.body);

// Signatures
r = await hook("customer.subscription.deleted", { id: "sub_1" }, { secret: "whsec_wrong" });
ok("bad signature -> 400", r.status === 400 && (await plan()).active === true);
r = await hook("customer.subscription.deleted", { id: "sub_1" }, { t: now() - 3600 });
ok("old signature -> 400", r.status === 400);

// Past due, then cancelling
sub1.status = "past_due";
await hook("customer.subscription.updated", { id: "sub_1" });
p = await plan();
ok("failed renewal: still on, shows past due", p.active === true && p.pastDue === true, p);
sub1.status = "active";
sub1.cancel_at_period_end = true;
await hook("customer.subscription.updated", { id: "sub_1" });
p = await plan();
ok("cancelled: stays on to the end, won't renew", p.active === true && p.renews === false, p);
Object.assign(sub1, { status: "canceled", ended_at: now() - 10 });
await hook("customer.subscription.deleted", { id: "sub_1" });
p = await plan();
ok("subscription ended: plan off", p.active === false && p.renews === false, p);
ok("locked again after it ends", (await call(photo, "/api/photo?id=abcdefgh13", "PUT", undefined, jpeg)).status === 402);

// Other webhooks
subs.sub_x = { id: "sub_x", status: "active", customer: "cus_x", metadata: {}, items: { data: [{ current_period_end: now() + DAY }] } };
r = await hook("customer.subscription.updated", { id: "sub_x" });
ok("someone else's Stripe subscription is ignored", r.status === 200 && r.body === "not a Keelson subscription", r.body);
r = await hook("checkout.session.completed", { id: "cs_99", metadata: { keelson_checkout: "nosuchcheckout1" } });
ok("unknown checkout in a webhook is ignored", r.status === 200 && r.body === "not a Keelson checkout", r.body);
r = await hook("customer.created", { id: "cus_9" });
ok("other event types are ignored", r.status === 200 && r.body === "ignored");

// Starting again after it ends: same Stripe customer
const c2 = await checkout("keeper-month", 1);
ok("can subscribe again after it ends, same customer", c2.status === 200 && last().get("customer") === "cus_1" && !last().get("customer_email"), c2.body);
const sid2 = "cs_" + n;
pay(sid2);
r = await hook("checkout.session.completed", { id: sid2, metadata: sessions[sid2].metadata });
p = await plan();
ok("webhook alone turns a plan on", r.body === "plan on" && p.active === true && p.kind === "keeper-month", { r: r.body, p });

// Another account can't use this checkout
const mine = cookie;
cookie = "";
await call(signup, "/api/signup", "POST", { email: "other@example.com", password: "testpass123" });
ok("another account can't confirm my checkout", (await confirm(c2.body.id)).status === 404);
await call(account, "/api/account", "DELETE", { password: "testpass123" });
cookie = mine;

// Payments off
delete process.env.KEELSON_STRIPE_KEY;
const off = await call(billing, "/api/billing");
ok("payments off: billingReady false, checkout 503", off.body.account.billingReady === false && (await checkout("keeper-year", 1)).status === 503);
process.env.KEELSON_STRIPE_KEY = "sk_test_fake";

// Deleting the account cancels the subscription
const subId2 = sessions[sid2].subscription;
r = await call(account, "/api/account", "DELETE", { password: "testpass123" });
ok("account delete cancels the subscription", r.status === 200 && deleted.includes(subId2), { r: r.body, deleted });
const { blobs: left } = await store("keelson-misc").list({ prefix: "checkout/" });
ok("its checkouts are removed", left.length === 0, left.map((b: any) => b.key));
ok("every Stripe call had the key", badAuth === 0, badAuth);

await wipe();
st.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);

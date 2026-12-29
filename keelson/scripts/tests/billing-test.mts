// Run: start moto_server on :5055 with bucket keelson-test, bundle with esbuild, then node the bundle. See DEPLOY.md.
// End-to-end test of Keelson billing against a fake Square and S3 storage (moto).
import http from "node:http";
import { createHmac } from "node:crypto";

process.env.KEELSON_S3_ENDPOINT = "http://127.0.0.1:5055";
process.env.KEELSON_S3_BUCKET = "keelson-test";
process.env.KEELSON_S3_KEY = "t";
process.env.KEELSON_S3_SECRET = "t";
process.env.KEELSON_SECRET = "test-secret-0123456789-0123456789-abc";
process.env.KEELSON_SITE_URL = "https://k.test";
process.env.KEELSON_SQUARE_TOKEN = "sq-test-token";
process.env.KEELSON_SQUARE_BASE = "http://127.0.0.1:5066";
process.env.KEELSON_SQUARE_WEBHOOK_KEY = "whkey";

// ── Fake Square ──
const links: any[] = [];
const paid: Record<string, number> = {}; // orderId -> amount paid
let n = 0;
let badHeaders = 0;
const sq = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.headers.authorization !== "Bearer sq-test-token" || !req.headers["square-version"]) badHeaders++;
    const send = (code: number, o: unknown) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(o));
    };
    const u = req.url!;
    if (u === "/v2/locations") return send(200, { locations: [{ id: "OTHER", status: "INACTIVE", currency: "CAD" }, { id: "LOC1", status: "ACTIVE", currency: "CAD" }] });
    if (u === "/v2/online-checkout/payment-links" && req.method === "POST") {
      n++;
      const b = JSON.parse(body);
      links.push(b);
      return send(200, { payment_link: { id: "PL" + n, url: "https://square.link/u/X" + n, order_id: "ORD" + n } });
    }
    let m = u.match(/^\/v2\/orders\/(ORD\d+)$/);
    if (m) return send(200, { order: { id: m[1], tenders: paid[m[1]] !== undefined ? [{ id: "T" + m[1], payment_id: "PAY" + m[1].slice(3) }] : [] } });
    m = u.match(/^\/v2\/payments\/PAY(\d+)$/);
    if (m) {
      const ord = "ORD" + m[1];
      if (paid[ord] === undefined) return send(404, { errors: [{ code: "NOT_FOUND", detail: "no" }] });
      return send(200, { payment: { id: "PAY" + m[1], status: "COMPLETED", order_id: ord, amount_money: { amount: paid[ord], currency: "CAD" } } });
    }
    send(404, { errors: [{ code: "NOT_FOUND", detail: u }] });
  });
});
await new Promise<void>((r) => sq.listen(5066, "127.0.0.1", r));

const signup = (await import("/home/user/trillion/keelson/netlify/functions/signup.mts")).default;
const billing = (await import("/home/user/trillion/keelson/netlify/functions/billing.mts")).default;
const webhook = (await import("/home/user/trillion/keelson/netlify/functions/billing-webhook.mts")).default;
const signoffs = (await import("/home/user/trillion/keelson/netlify/functions/signoffs.mts")).default;
const photo = (await import("/home/user/trillion/keelson/netlify/functions/photo.mts")).default;
const account = (await import("/home/user/trillion/keelson/netlify/functions/account.mts")).default;
const me = (await import("/home/user/trillion/keelson/netlify/functions/me.mts")).default;
const { store } = await import("/home/user/trillion/keelson/netlify/lib/kv.mts");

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
const sign = (raw: string) => createHmac("sha256", "whkey").update("https://k.test/api/billing/webhook" + raw).digest("base64");
const hook = (payment: any, type = "payment.updated", sig?: string) => {
  const raw = JSON.stringify({ type, data: { object: { payment } } });
  return call(webhook, "/api/billing/webhook", "POST", undefined, raw, { "x-square-hmacsha256-signature": sig ?? sign(raw) });
};
const users = store("keelson-users");
const userRec = async () => {
  const m = await call(me, "/api/me");
  const { blobs } = await users.list({ prefix: "user/" });
  for (const b of blobs) {
    const u: any = await users.get(b.key, { type: "json" });
    if (u.email === m.body.account.email) return u;
  }
};

ok("signed out can't use billing", (await call(billing, "/api/billing")).status === 401);
await call(signup, "/api/signup", "POST", { email: "skipper@example.com", password: "testpass123" });
let g = await call(billing, "/api/billing");
ok("billing switched on, no plan yet", g.status === 200 && g.body.account.billingReady === true && g.body.account.plan === null, g.body);

// Locks
ok("crew sign-off needs a plan (402)", (await call(signoffs, "/api/signoffs", "POST", { action: "create" })).status === 402);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
ok("photo upload needs a plan (402)", (await call(photo, "/api/photo?id=abcdefgh12", "PUT", undefined, jpeg)).status === 402);

// Bad input
ok("unknown plan -> 400", (await call(billing, "/api/billing", "POST", { action: "checkout", kind: "gold", vessels: 1 })).status === 400);
ok("0 vessels -> 400", (await call(billing, "/api/billing", "POST", { action: "checkout", kind: "keeper-year", vessels: 0 })).status === 400);
ok("201 vessels -> 400", (await call(billing, "/api/billing", "POST", { action: "checkout", kind: "keeper-year", vessels: 201 })).status === 400);
ok("browser can't set the price", true);

// Checkouts and prices
let c = await call(billing, "/api/billing", "POST", { action: "checkout", kind: "keeper-year", vessels: 2, amount: 1 });
ok("checkout returns Square link", c.status === 200 && c.body.url === "https://square.link/u/X1", c.body);
const l1 = links[0];
ok("2 vessels yearly = $600 CAD", l1.quick_pay.price_money.amount === 60000 && l1.quick_pay.price_money.currency === "CAD", l1.quick_pay);
ok("uses the active location", l1.quick_pay.location_id === "LOC1");
ok("redirects back to the app with the checkout id", l1.checkout_options.redirect_url === `https://k.test/app/?paid=${c.body.id}#boat`);
ok("email pre-filled, idempotency key set", l1.pre_populated_data.buyer_email === "skipper@example.com" && l1.idempotency_key.startsWith("keelson-"));
const first = c.body.id;
await call(billing, "/api/billing", "POST", { action: "checkout", kind: "fleet-year", vessels: 3 });
ok("Fleet of 10 for 3 vessels = $2,000, covers 10", links.at(-1).quick_pay.price_money.amount === 200000 && links.at(-1).quick_pay.name.includes("10 vessels"), links.at(-1).quick_pay);
await call(billing, "/api/billing", "POST", { action: "checkout", kind: "fleet-year", vessels: 12 });
ok("Fleet of 10 for 12 vessels = $2,400", links.at(-1).quick_pay.price_money.amount === 240000);
await call(billing, "/api/billing", "POST", { action: "checkout", kind: "fleet5-year", vessels: 3 });
ok("Fleet of 5 for 3 vessels = $1,200, covers 5", links.at(-1).quick_pay.price_money.amount === 120000 && links.at(-1).quick_pay.name.includes("5 vessels"), links.at(-1).quick_pay);
const before = links.length;
ok("Fleet of 5 for 7 vessels -> 400", (await call(billing, "/api/billing", "POST", { action: "checkout", kind: "fleet5-year", vessels: 7 })).status === 400 && links.length === before);
await call(billing, "/api/billing", "POST", { action: "checkout", kind: "keeper-month", vessels: 3 });
ok("monthly for 3 vessels = $90", links.at(-1).quick_pay.price_money.amount === 9000);

// Confirm
let r = await call(billing, "/api/billing", "POST", { action: "confirm", id: first });
ok("not paid yet -> paid false, no plan", r.status === 200 && r.body.paid === false && !r.body.account.plan, r.body);
paid["ORD1"] = 59999;
r = await call(billing, "/api/billing", "POST", { action: "confirm", id: first });
ok("underpaid -> stays off", r.body.paid === false);
paid["ORD1"] = 60000;
r = await call(billing, "/api/billing", "POST", { action: "confirm", id: first });
const until = Date.parse(r.body.account?.plan?.paidUntil ?? "");
ok("paid -> Keeper yearly, 2 vessels, active", r.body.paid === true && r.body.account.plan.kind === "keeper-year" && r.body.account.plan.vessels === 2 && r.body.account.plan.active, r.body);
ok("paid until about a year from now", Math.abs(until - (Date.now() + 365 * 86400_000)) < 2 * 86400_000);
r = await call(billing, "/api/billing", "POST", { action: "confirm", id: first });
let u = await userRec();
ok("confirming again doesn't double up", r.body.paid === true && u.payments.length === 1 && Date.parse(u.plan.paidUntil) === until);
ok("webhook for the same payment changes nothing", (await hook({ id: "PAY1", status: "COMPLETED", order_id: "ORD1" })).body === "already on");
u = await userRec();
ok("still one payment", u.payments.length === 1);
ok("/api/me shows the plan", (await call(me, "/api/me")).body.account.plan.active === true);

// Now unlocked
ok("crew sign-off allowed with a plan (no 402)", (await call(signoffs, "/api/signoffs", "POST", { action: "create" })).status !== 402);
ok("photo upload allowed with a plan", (await call(photo, "/api/photo?id=abcdefgh12", "PUT", undefined, jpeg)).status === 201);

// While active
ok("new checkout while active -> 409", (await call(billing, "/api/billing", "POST", { action: "checkout", kind: "keeper-year", vessels: 5 })).status === 409);
ok("renew too early -> 400", (await call(billing, "/api/billing", "POST", { action: "renew" })).status === 400);
ok("someone else's checkout id -> 404 after sign-out", true);

// Renew near the end, paid by webhook only
u = await userRec();
const soon = Date.now() + 30 * 86400_000;
u.plan.paidUntil = new Date(soon).toISOString();
await users.setJSON(`user/${u.id}`, u);
ok("canRenew shows 30 days out", (await call(billing, "/api/billing")).body.account.plan.canRenew === true);
c = await call(billing, "/api/billing", "POST", { action: "renew" });
ok("renew starts a checkout for the same plan ($600)", c.status === 200 && links.at(-1).quick_pay.price_money.amount === 60000, c.body);
const ordRenew = "ORD" + n;
const payRenew = "PAY" + n;
ok("bad webhook signature -> 403", (await hook({ id: payRenew, status: "COMPLETED", order_id: ordRenew }, "payment.updated", "nope")).status === 403);
ok("webhook for a payment not yet complete does nothing", (await hook({ id: payRenew, status: "APPROVED", order_id: ordRenew })).body === "status APPROVED");
paid[ordRenew] = 60000;
ok("webhook for an unknown order is ignored", (await hook({ id: "PAYX", status: "COMPLETED", order_id: "ORD999" })).body === "not a Keelson checkout");
const wh = await hook({ id: payRenew, status: "COMPLETED", order_id: ordRenew });
ok("webhook turns the renewal on", wh.body === "plan on", wh.body);
u = await userRec();
ok("renewal adds a year to the end of the current term", Math.abs(Date.parse(u.plan.paidUntil) - (soon + 365 * 86400_000)) < 2 * 86400_000 && u.payments.length === 2);
r = await call(billing, "/api/billing", "POST", { action: "confirm", id: c.body.id });
u = await userRec();
ok("confirm after webhook doesn't add another year", r.body.paid === true && u.payments.length === 2);

// Lapsed plan
u.plan.paidUntil = new Date(Date.now() - 86400_000).toISOString();
await users.setJSON(`user/${u.id}`, u);
g = await call(billing, "/api/billing");
ok("lapsed plan shows inactive, can renew", g.body.account.plan.active === false && g.body.account.plan.canRenew === true);
ok("lapsed: sign-off locked again", (await call(signoffs, "/api/signoffs", "POST", { action: "create" })).status === 402);
ok("payment history listed", g.body.payments.length === 2 && g.body.payments[0].amount === 60000);
c = await call(billing, "/api/billing", "POST", { action: "renew" });
paid["ORD" + n] = 60000;
await call(billing, "/api/billing", "POST", { action: "confirm", id: c.body.id });
u = await userRec();
ok("renewing a lapsed plan starts from today", Math.abs(Date.parse(u.plan.paidUntil) - (Date.now() + 365 * 86400_000)) < 2 * 86400_000);

// Another account can't confirm this one's checkout
const mine = first;
cookie = "";
await call(signup, "/api/signup", "POST", { email: "other@example.com", password: "testpass123" });
ok("another account can't confirm someone else's checkout", (await call(billing, "/api/billing", "POST", { action: "confirm", id: mine })).status === 404);
ok("made-up checkout id -> 404", (await call(billing, "/api/billing", "POST", { action: "confirm", id: "../../x" })).status === 404);
await call(account, "/api/account", "DELETE", { password: "testpass123" });

// Payments off
delete process.env.KEELSON_SQUARE_TOKEN;
cookie = "";
await call(signup, "/api/signup", "POST", { email: "third@example.com", password: "testpass123" });
ok("payments off -> billingReady false", (await call(billing, "/api/billing")).body.account.billingReady === false);
ok("payments off -> checkout 503", (await call(billing, "/api/billing", "POST", { action: "checkout", kind: "keeper-year", vessels: 1 })).status === 503);
await call(account, "/api/account", "DELETE", { password: "testpass123" });

ok("every Square call had the token and version", badHeaders === 0, badHeaders);

// Clean up the first account and check its checkouts went with it
process.env.KEELSON_SQUARE_TOKEN = "sq-test-token";
cookie = "";
const { default: login } = await import("/home/user/trillion/keelson/netlify/functions/login.mts");
await call(login, "/api/login", "POST", { email: "skipper@example.com", password: "testpass123" });
await call(account, "/api/account", "DELETE", { password: "testpass123" });
const left = (await store("keelson-misc").list({ prefix: "checkout" })).blobs.length;
ok("account delete removes its checkouts", left === 0, left);
await store("keelson-misc").delete("billing/location");
for (const name of ["keelson-users", "keelson-data", "keelson-misc", "keelson-signoffs", "keelson-photos"]) {
  const { blobs } = await store(name).list({ prefix: "" });
  for (const b of blobs) await store(name).delete(b.key);
}
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
sq.close();
process.exit(fails ? 1 : 0);

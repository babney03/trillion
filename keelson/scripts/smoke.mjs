// Checks a deployed copy of Keelson: pages load, and the server works end to
// end with a throwaway account that is deleted at the end.
// Usage: node scripts/smoke.mjs https://<deploy>--keelson-sms.netlify.app
const B = (process.argv[2] || "").replace(/\/$/, "");
if (!B) {
  console.error("Usage: node scripts/smoke.mjs <site url>");
  process.exit(2);
}
let cookie = "";
let failed = 0;
const ok = (label, cond) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) failed++;
};
const call = async (path, method = "GET", body, raw, ct) => {
  const headers = { "x-keelson": "1", cookie };
  if (ct) headers["content-type"] = ct;
  const r = await fetch(B + path, { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const sc = r.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const type = r.headers.get("content-type") || "";
  return { status: r.status, type, body: type.includes("json") ? await r.json() : type.includes("text") ? await r.text() : await r.arrayBuffer() };
};

// Pages
for (const [path, text] of [
  ["/", "$300"],
  ["/", "$2,000"],
  ["/", "$1,200"],
  ["/app/", "Keelson"],
  ["/help/", "How can we help?"],
  ["/help/crew-signoff/", "Crew sign-off on their own phones"],
  ["/help/pricing/", "$2,000 per year for up to 10 vessels"],
  ["/sign/", "Keelson"],
]) {
  const r = await call(path);
  ok(`page ${path} has "${text}"`, r.status === 200 && String(r.body).includes(text));
}

// Server, with a throwaway account
const email = `smoke-${Date.now()}@example.com`;
const pw = "smoke-test-" + Math.random().toString(36).slice(2);
try {
  ok("sign up", (await call("/api/signup", "POST", { email, password: pw, reminders: false })).status === 201);
  ok("save records", (await call("/api/state", "PUT", { state: { version: 1, vessels: [{ id: "v1", name: "Smoke" }] }, updatedAt: 7 })).status === 200);
  ok("read records back", (await call("/api/state")).body?.state?.vessels?.[0]?.name === "Smoke");
  const jpg = new Uint8Array(1200);
  jpg.set([0xff, 0xd8, 0xff, 0xe0]);
  ok("photo upload locked without a plan", (await call("/api/photo?id=smoketest01", "PUT", undefined, jpg, "image/jpeg")).status === 402);
  const bill = await call("/api/billing");
  ok("billing answers, no plan on a new account", bill.status === 200 && bill.body?.account?.plan === null);
  console.log(`   card payments switched on: ${bill.body?.account?.billingReady ? "yes" : "no"}`);
  ok("crew sign-off locked without a plan", (await call("/api/signoffs", "POST", { action: "create" })).status === 402);
  ok("contact form checks input", (await call("/api/contact", "POST", { email: "not-an-email", message: "smoke test, not stored" })).status === 400);
  ok("inbox closed to non-owners", (await call("/api/contact")).status === 404);
} finally {
  ok("delete throwaway account", (await call("/api/account", "DELETE", { password: pw })).status === 200);
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);

import type { Config } from "@netlify/functions";
import { guard, json, fail, currentUser, readJson, publicAccount } from "../lib/server.mts";
import { createCheckout, confirmCheckout, getCheckout, isKind, planActive, canRenew, covered, MAX_VESSELS, squareReady, SquareError, price, PLAN_NAMES } from "../lib/billing.mts";

// GET: the account's plan and payments.
// POST { action: "checkout", kind, vessels }  start paying for a plan
// POST { action: "renew" }                      pay for the next term of the current plan
// POST { action: "confirm", id }                check a checkout after Square sends the buyer back
export default async (req: Request) => {
  const bad = guard(req, ["GET", "POST"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  if (!cur) return fail("Please sign in first.", 401);
  const user = cur.user;

  if (req.method === "GET") {
    return json({
      account: publicAccount(user),
      payments: (user.payments || []).map((p) => ({ at: p.at, name: PLAN_NAMES[p.kind], vessels: p.vessels, amount: p.amount, from: p.from, until: p.until })),
    });
  }

  const body = await readJson<{ action?: string; kind?: unknown; vessels?: unknown; id?: unknown }>(req);
  if (!body) return fail("That request couldn't be read.");

  if (body.action === "confirm") {
    const c = await getCheckout(String(body.id ?? ""));
    if (!c || c.userId !== user.id) return fail("That payment wasn't found.", 404);
    try {
      const { paid, user: after } = await confirmCheckout(c);
      return json({ paid, account: publicAccount(after ?? user) });
    } catch (e) {
      if (e instanceof SquareError) return fail("Couldn't check with Square just now. Try again in a minute.", 502);
      throw e;
    }
  }

  if (body.action !== "checkout" && body.action !== "renew") return fail("That request couldn't be read.");
  if (!squareReady()) return fail("Card payments aren't switched on yet. Use the help centre to ask about paying.", 503);

  let kind, vessels, renew;
  if (body.action === "renew") {
    if (!user.plan) return fail("There's no plan to renew yet.");
    if (planActive(user) && !canRenew(user.plan)) return fail("Your plan isn't due for renewal yet.");
    ({ kind, vessels } = user.plan);
    renew = planActive(user);
  } else {
    if (!isKind(body.kind)) return fail("Choose a plan.");
    const n = Number(body.vessels);
    if (!Number.isInteger(n) || n < 1 || n > MAX_VESSELS) return fail(`Choose between 1 and ${MAX_VESSELS} vessels.`);
    if (body.kind === "fleet5-year" && n > 5) return fail("Fleet of 5 covers up to 5 vessels. Choose Fleet of 10 for more.");
    if (planActive(user)) return fail("You already have a plan running. To change it or add boats, use the help centre and we'll sort it out.", 409);
    kind = body.kind;
    vessels = covered(kind, n);
    renew = false;
  }
  try {
    const c = await createCheckout(user, kind, vessels, renew);
    return json({ url: c.url, id: c.id, amount: price(kind, vessels) });
  } catch (e) {
    if (e instanceof SquareError) return fail("Square couldn't start the payment just now. Try again in a minute.", 502);
    throw e;
  }
};

export const config: Config = { path: "/api/billing" };

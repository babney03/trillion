import type { Config } from "@netlify/functions";
import { validSignature, handleEvent, type StripeEvent } from "../lib/billing.mts";

// Stripe's webhook. Send it checkout.session.completed, invoice.paid,
// customer.subscription.updated and customer.subscription.deleted.
// No session or app header here: Stripe signs each request instead.
export default async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();
  if (raw.length > 500_000) return new Response("Too big", { status: 413 });
  if (!validSignature(raw, req.headers.get("stripe-signature"))) {
    console.log("Stripe webhook: bad signature");
    return new Response("Bad signature", { status: 400 });
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad body", { status: 400 });
  }
  try {
    const result = await handleEvent(event);
    console.log(`Stripe webhook ${event.type}: ${result}`);
    return new Response(result, { status: 200 });
  } catch (e) {
    // A 500 makes Stripe try again later.
    console.log(`Stripe webhook error: ${(e as Error).message}`);
    return new Response("error", { status: 500 });
  }
};

export const config: Config = { path: "/api/billing/webhook" };

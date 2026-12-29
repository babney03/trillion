import type { Config } from "@netlify/functions";
import { validSignature, handlePaymentEvent } from "../lib/billing.mts";

// Square's webhook. Subscribe it to payment.created and payment.updated.
// No session or app header here: Square signs each request instead.
export default async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();
  if (raw.length > 200_000) return new Response("Too big", { status: 413 });
  if (!validSignature(raw, req.headers.get("x-square-hmacsha256-signature"))) {
    console.log("Square webhook: bad signature");
    return new Response("Bad signature", { status: 403 });
  }
  let event: { type?: string; data?: { object?: { payment?: Parameters<typeof handlePaymentEvent>[0] } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad body", { status: 400 });
  }
  if (event.type !== "payment.created" && event.type !== "payment.updated") return new Response("ignored", { status: 200 });
  try {
    const result = await handlePaymentEvent(event.data?.object?.payment);
    console.log(`Square webhook ${event.type}: ${result}`);
    return new Response(result, { status: 200 });
  } catch (e) {
    // A 500 makes Square try again later.
    console.log(`Square webhook error: ${(e as Error).message}`);
    return new Response("error", { status: 500 });
  }
};

export const config: Config = { path: "/api/billing/webhook" };

import type { Config } from "@netlify/functions";
import { guard, fail, json, currentUser, photos } from "../lib/server.mts";
import { planActive } from "../lib/billing.mts";

const MAX_BYTES = 2_500_000;
const MAX_PHOTOS = 3000;

function isImage(b: Uint8Array) {
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const webp = b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return jpeg ? "image/jpeg" : png ? "image/png" : webp ? "image/webp" : null;
}

export default async (req: Request) => {
  const bad = guard(req, ["GET", "PUT", "DELETE"]);
  if (bad) return bad;
  const cur = await currentUser(req);
  if (!cur) return fail("Please sign in again.", 401);
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[a-z0-9]{8,32}$/.test(id)) return fail("That photo wasn't found.", 404);
  const key = `u/${cur.user.id}/${id}`;

  if (req.method === "GET") {
    const res = await photos().getWithMetadata(key, { type: "arrayBuffer" });
    if (!res) return fail("That photo wasn't found.", 404);
    return new Response(res.data, {
      headers: {
        "Content-Type": String(res.metadata?.type || "image/jpeg"),
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (req.method === "DELETE") {
    await photos().delete(key);
    return json({ ok: true });
  }

  if (!planActive(cur.user)) return fail("Keeping photos online is part of Keeper.", 402);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_BYTES) return fail("That photo is too big.", 413);
  const type = isImage(buf);
  if (!type) return fail("That isn't a photo Keelson can keep.", 415);
  const existing = await photos().getMetadata(key);
  if (!existing) {
    const { blobs } = await photos().list({ prefix: `u/${cur.user.id}/` });
    if (blobs.length >= MAX_PHOTOS) return fail("This account has reached its photo limit.", 507);
  }
  await photos().set(key, buf, { metadata: { type, size: buf.length } });
  return json({ ok: true }, 201);
};

export const config: Config = { path: "/api/photo" };

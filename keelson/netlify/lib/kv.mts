// Where Keelson's server keeps its data.
//
// By default: Netlify Blobs (stored in the United States).
// To keep data in Canada, set these environment variables on the site, and
// every store moves to an S3-compatible bucket in a Canadian region, such as
// AWS ca-central-1 (Montreal) or ca-west-1 (Calgary):
//
//   KEELSON_S3_ENDPOINT  e.g. https://s3.ca-central-1.amazonaws.com
//   KEELSON_S3_REGION    e.g. ca-central-1
//   KEELSON_S3_BUCKET    the bucket's name
//   KEELSON_S3_KEY       access key id   (an IAM user limited to this bucket)
//   KEELSON_S3_SECRET    secret access key
//
// Both kinds of store offer the same few calls the functions use.

import { getStore } from "@netlify/blobs";
import { AwsClient } from "aws4fetch";

type GetType = "json" | "text" | "arrayBuffer";
type Meta = Record<string, unknown>;

export interface KV {
  get(key: string, opts: { type: "json" }): Promise<unknown>;
  get(key: string, opts: { type: "text" }): Promise<string | null>;
  get(key: string, opts: { type: "arrayBuffer" }): Promise<ArrayBuffer | null>;
  getWithMetadata(key: string, opts: { type: "arrayBuffer" }): Promise<{ data: ArrayBuffer; metadata: Meta } | null>;
  getMetadata(key: string): Promise<{ metadata: Meta } | null>;
  set(key: string, value: string | ArrayBuffer | Uint8Array, opts?: { metadata?: Meta }): Promise<unknown>;
  setJSON(key: string, value: unknown): Promise<unknown>;
  delete(key: string): Promise<unknown>;
  list(opts: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
}

export const canadian = () =>
  !!(process.env.KEELSON_S3_ENDPOINT && process.env.KEELSON_S3_BUCKET && process.env.KEELSON_S3_KEY && process.env.KEELSON_S3_SECRET);

const enc = (k: string) => k.split("/").map(encodeURIComponent).join("/");
const metaHeader = "x-amz-meta-keelson";
const packMeta = (m: Meta) => Buffer.from(JSON.stringify(m)).toString("base64url");
const unpackMeta = (h: string | null): Meta => {
  if (!h) return {};
  try {
    return JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
  } catch {
    return {};
  }
};
const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

let client: AwsClient | null = null;
const aws = () =>
  (client ??= new AwsClient({
    accessKeyId: process.env.KEELSON_S3_KEY!,
    secretAccessKey: process.env.KEELSON_S3_SECRET!,
    region: process.env.KEELSON_S3_REGION || "ca-central-1",
    service: "s3",
  }));

function s3Store(name: string): KV {
  const base = `${process.env.KEELSON_S3_ENDPOINT!.replace(/\/$/, "")}/${process.env.KEELSON_S3_BUCKET}`;
  const url = (key: string) => `${base}/${enc(`${name}/${key}`)}`;
  const req = async (u: string, init: RequestInit = {}) => {
    const res = await aws().fetch(u, init);
    if (!res.ok && res.status !== 404) throw new Error(`Storage ${init.method || "GET"} failed: ${res.status}`);
    return res;
  };
  const read = async (key: string, type: GetType) => {
    const res = await req(url(key));
    if (res.status === 404) return { res, value: null };
    const value = type === "json" ? await res.json() : type === "text" ? await res.text() : await res.arrayBuffer();
    return { res, value };
  };
  return {
    get: (async (key: string, opts: { type: GetType }) => (await read(key, opts.type)).value) as KV["get"],
    async getWithMetadata(key) {
      const { res, value } = await read(key, "arrayBuffer");
      return value === null ? null : { data: value as ArrayBuffer, metadata: unpackMeta(res.headers.get(metaHeader)) };
    },
    async getMetadata(key) {
      const res = await req(url(key), { method: "HEAD" });
      return res.status === 404 ? null : { metadata: unpackMeta(res.headers.get(metaHeader)) };
    },
    async set(key, value, opts) {
      const headers: Record<string, string> = { "content-type": typeof value === "string" ? "text/plain; charset=utf-8" : "application/octet-stream" };
      if (opts?.metadata) headers[metaHeader] = packMeta(opts.metadata);
      return req(url(key), { method: "PUT", body: value as BodyInit, headers });
    },
    setJSON(key, value) {
      return req(url(key), { method: "PUT", body: JSON.stringify(value), headers: { "content-type": "application/json" } });
    },
    delete(key) {
      return req(url(key), { method: "DELETE" });
    },
    async list({ prefix }) {
      const blobs: { key: string }[] = [];
      let token = "";
      for (;;) {
        const q = new URLSearchParams({ "list-type": "2", prefix: `${name}/${prefix}` });
        if (token) q.set("continuation-token", token);
        const xml = await (await req(`${base}?${q}`)).text();
        for (const m of xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)) blobs.push({ key: unxml(m[1]).slice(name.length + 1) });
        const next = /<IsTruncated>true<\/IsTruncated>/.test(xml) && xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
        if (!next) break;
        token = unxml(next[1]);
      }
      return { blobs };
    },
  };
}

export function store(name: string): KV {
  return canadian() ? s3Store(name) : (getStore({ name, consistency: "strong" }) as unknown as KV);
}

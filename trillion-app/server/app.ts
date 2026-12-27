import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

export type Handler = (req: Request) => Response | Promise<Response>

const MAX_BODY = 6 * 1024 * 1024
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
const zip = promisify(gzip)

/**
 * Only the private address (Tailscale's *.ts.net) or this machine itself. This stops another website
 * from reaching Trillion by pointing its own name at it.
 */
export const hostAllowed = (host: string | undefined) => /^(localhost|127\.0\.0\.1|[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net)(:\d+)?$/i.test(host ?? '')

/** A change must come from Trillion's own page, not from another site open in the same browser. */
export function sameSite(h: IncomingMessage['headers']): boolean {
  if (h['sec-fetch-site'] && !['same-origin', 'none'].includes(String(h['sec-fetch-site']))) return false
  if (!h.origin) return true
  try {
    return new URL(h.origin).host === h.host
  } catch {
    return false
  }
}

async function body(req: IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of req) {
    n += (c as Buffer).length
    if (n > MAX_BODY) return null
    parts.push(c as Buffer)
  }
  return Buffer.concat(parts)
}

async function send(req: IncomingMessage, res: ServerResponse, status: number, headers: Record<string, string>, data: Buffer) {
  const h: Record<string, string> = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', ...headers }
  if (data.length > 1024 && /text|json|javascript|svg/.test(h['content-type'] ?? '') && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    data = await zip(data)
    h['content-encoding'] = 'gzip'
    h.vary = 'accept-encoding'
  }
  h['content-length'] = String(data.length)
  res.writeHead(status, h).end(req.method === 'HEAD' ? undefined : data)
}

const say = (req: IncomingMessage, res: ServerResponse, status: number, error: string) =>
  send(req, res, status, { 'content-type': 'application/json', 'cache-control': 'no-store' }, Buffer.from(JSON.stringify({ error })))

/** The website and its API, exactly as the app expects them, from one process. */
export function makeListener(dist: string, api: Record<string, Handler>) {
  const root = normalize(dist)
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!hostAllowed(req.headers.host)) return await say(req, res, 403, 'Not available at this address.')
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
      const reading = req.method === 'GET' || req.method === 'HEAD'
      if (url.pathname.startsWith('/api/')) {
        const handler = Object.hasOwn(api, url.pathname) ? api[url.pathname] : null
        if (!handler) return await say(req, res, 404, 'No such address.')
        if (!reading && !sameSite(req.headers)) return await say(req, res, 403, 'Changes must come from Trillion itself.')
        const data = reading ? undefined : await body(req)
        if (data === null) {
          res.setHeader('connection', 'close')
          return await say(req, res, 413, 'That is too large to send at once.')
        }
        const headers = new Headers()
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
        const r = await handler(new Request(url, { method: reading ? 'GET' : req.method, headers, body: data?.length ? new Uint8Array(data) : undefined }))
        return await send(req, res, r.status, Object.fromEntries(r.headers), Buffer.from(await r.arrayBuffer()))
      }
      if (!reading) return await say(req, res, 405, 'Use GET.')
      let path: string
      try {
        path = decodeURIComponent(url.pathname)
      } catch {
        return await say(req, res, 400, 'Bad address.')
      }
      const file = normalize(join(root, path === '/' ? 'index.html' : path))
      if (!file.startsWith(root + sep) || path.includes('\0')) return await say(req, res, 404, 'Not found.')
      const data = await readFile(file).catch(() => null)
      if (!data) return await say(req, res, 404, 'Not found.')
      const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
      return await send(req, res, 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': cache }, data)
    } catch (e) {
      console.error('request failed', req.method, String(req.url).split('?')[0], e)
      if (res.headersSent) res.destroy()
      else await say(req, res, 500, 'Something went wrong on the server.')
    }
  }
}

/** Talks to the server. Offline is its own kind of failure, because nothing is wrong then. */
export class Offline extends Error {}
export class Refused extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api/${path}`, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Offline('You’re offline.')
  }
  const d = await r.json().catch(() => null)
  if (!d) throw new Offline('The server isn’t answering.')
  if (!r.ok) throw new Refused(d.error ?? 'That didn’t work.', r.status)
  return d
}

import type { Config } from '@netlify/functions'
import { store } from '../lib/cycle'
import { connectVault, disconnectVault, NOTES_PREFIX, syncVault, vaultConfig, vaultStatus } from '../lib/vault'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const SESSIONS = `${NOTES_PREFIX}Research/Sessions/`

/**
 * GET: Obsidian sync status, plus what the research agents are doing (their agenda and latest session
 * notes; never the journal or reviews). POST: sync now (needs the Trillion PIN).
 */
export default async (req: Request) => {
  if (req.method === 'GET') {
    const s = store()
    const [st, cfg, agenda, list] = await Promise.all([
      vaultStatus(),
      vaultConfig(),
      s.get(`${NOTES_PREFIX}Research/Agenda.md`, { type: 'text' }).catch(() => null),
      s.list({ prefix: SESSIONS }).catch(() => ({ blobs: [] as { key: string }[] })),
    ])
    const latest = list.blobs.map((b) => b.key).sort().reverse().slice(0, 6)
    const sessions = await Promise.all(latest.map(async (k) => ({ name: k.slice(SESSIONS.length, -3), text: ((await s.get(k, { type: 'text' }).catch(() => '')) ?? '').slice(0, 6000) })))
    return json({ connected: cfg.from !== 'none', via: cfg.from, repo: cfg.repo ?? null, status: st, agenda, sessions })
  }
  if (req.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
  const pin = process.env.TRILLION_PIN
  if (!pin || req.headers.get('x-trillion-pin') !== pin) return json({ error: pin ? 'Wrong PIN.' : 'Set a TRILLION_PIN first.' }, 401)
  const body = (await req.json().catch(() => ({}))) as { action?: string; force?: boolean; token?: string; repo?: string }
  if (body.action === 'connect') {
    if (typeof body.token !== 'string' || typeof body.repo !== 'string') return json({ error: 'Token and repository are both needed.' }, 400)
    const r = await connectVault(body.token, body.repo)
    return json(r, r.ok ? 200 : 400)
  }
  if (body.action === 'disconnect') {
    const cfg = await vaultConfig()
    if (cfg.from === 'env') return json({ error: 'This connection is set in the Netlify site settings; remove it there.' }, 400)
    await disconnectVault()
    return json({ ok: true })
  }
  return json({ status: await syncVault({ force: !!body.force }) })
}

export const config: Config = { path: '/api/vault' }

import type { Config } from '@netlify/functions'
import { store } from '../lib/cycle'
import { connectVault, disconnectVault, NOTES_PREFIX, syncVault, vaultConfig, vaultStatus } from '../lib/vault'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const SESSIONS = `${NOTES_PREFIX}Research/Sessions/`
/** One living note per live strategy, kept by its study bot. */
const STUDIES = `${NOTES_PREFIX}Studies/`

/**
 * GET: Obsidian sync status, plus what the research agents are doing (their agenda, latest session
 * notes and strategy studies; never the journal or reviews). POST: sync now (needs the Trillion PIN).
 */
export default async (req: Request) => {
  if (req.method === 'GET') {
    const s = store()
    const none = () => ({ blobs: [] as { key: string }[] })
    const [st, cfg, agenda, list, studyList] = await Promise.all([
      vaultStatus(),
      vaultConfig(),
      s.get(`${NOTES_PREFIX}Research/Agenda.md`, { type: 'text' }).catch(() => null),
      s.list({ prefix: SESSIONS }).catch(none),
      s.list({ prefix: STUDIES }).catch(none),
    ])
    const latest = list.blobs.map((b) => b.key).sort().reverse().slice(0, 6)
    const read = (keys: string[], prefix: string) => Promise.all(keys.map(async (k) => ({ name: k.slice(prefix.length, -3), text: ((await s.get(k, { type: 'text' }).catch(() => '')) ?? '').slice(0, 6000) })))
    const [sessions, studies] = await Promise.all([read(latest, SESSIONS), read(studyList.blobs.map((b) => b.key).sort().slice(0, 6), STUDIES)])
    return json({ connected: cfg.from !== 'none', via: cfg.from, repo: cfg.repo ?? null, status: st, agenda, sessions, studies })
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
    if (cfg.from === 'env') return json({ error: 'This connection is set in the server settings; remove it there.' }, 400)
    await disconnectVault()
    return json({ ok: true })
  }
  return json({ status: await syncVault({ force: !!body.force }) })
}

export const config: Config = { path: '/api/vault' }

import type { Config } from '@netlify/functions'
import { syncVault, vaultStatus } from '../lib/vault'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Obsidian sync status, and "sync now" (needs the Trillion PIN). */
export default async (req: Request) => {
  if (req.method === 'GET') {
    const st = await vaultStatus()
    return json({ connected: !!(process.env.GITHUB_VAULT_TOKEN && process.env.VAULT_REPO), status: st })
  }
  if (req.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
  const pin = process.env.TRILLION_PIN
  if (!pin || req.headers.get('x-trillion-pin') !== pin) return json({ error: pin ? 'Wrong PIN.' : 'Set a TRILLION_PIN first.' }, 401)
  const body = (await req.json().catch(() => ({}))) as { force?: boolean }
  return json({ status: await syncVault({ force: !!body.force }) })
}

export const config: Config = { path: '/api/vault' }

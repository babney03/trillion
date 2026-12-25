import type { Config } from '@netlify/functions'
import { initState } from '../../src/meme/core'
import { store } from '../lib/cycle'
import { loadMeme, loadMissed, MEME_STATE, MEME_TRADES, memeCycle } from '../lib/meme'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Read the meme bot. POST kick restarts a stalled clock; POST reset (PIN) starts the paper accounts over. */
export default async (req: Request) => {
  try {
    const s = store()
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { action?: string; pin?: string }
      if (body.action === 'kick') {
        const { state } = await loadMeme(s)
        if (Date.now() - state.lastTickAt < 9 * 60_000) return json({ ok: false, reason: 'cycle ran recently' })
        const r = await memeCycle()
        return json({ ok: true, closed: r.closed.length })
      }
      const pin = process.env.TRILLION_PIN
      if (!pin || body.pin !== pin) return json({ ok: false, reason: pin ? 'wrong PIN' : 'controls are not enabled' }, 403)
      if (body.action === 'reset') {
        await Promise.all([s.setJSON(MEME_STATE, initState(Date.now())), s.setJSON(MEME_TRADES, [])])
        return json({ ok: true })
      }
      return json({ ok: false, reason: 'unknown action' }, 400)
    }
    if (new URL(req.url).searchParams.get('view') === 'missed') {
      const { startedAt, open, done, tally, lost } = await loadMissed(s)
      return json({ now: Date.now(), startedAt, following: open.length, done, tally, lost })
    }
    const { state, trades } = await loadMeme(s)
    // The rug cache is internal and large; the screen only needs recent verdicts, which are in the log.
    return json({ now: Date.now(), state: { ...state, rug: {} }, trades: trades.slice(-1500) })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
}

export const config: Config = { path: '/api/meme' }

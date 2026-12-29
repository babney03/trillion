import type { Config } from '@netlify/functions'
import { memeCycle, missedCycle } from '../lib/meme'

/** The meme-coin paper bot: scan, rug check, size, trade, log. Two minutes after each 5-minute mark, clear of the main bot. */
export default async () => {
  const t0 = Date.now()
  try {
    const { state, closed } = await memeCycle()
    const l = state.last!
    console.log(`meme ok: ${l.scanned} pools, ${l.checked} checked, ${l.entered} in, ${closed.length} out, ${l.ms}ms${l.errors.length ? `, errors: ${l.errors.join(' | ')}` : ''}`)
    // Trading is saved by now, so trouble here cannot touch it. Skipped if the cycle ran long.
    if (Date.now() - t0 < 15_000) {
      const m = await missedCycle(state).catch((e) => (console.error('missed movers failed', e), null))
      if (m) console.log(`missed ok: ${m.open.length} followed, ${m.tally.all?.n ?? 0} finished, ${m.lost} lost, ${Date.now() - t0}ms in all`)
    }
  } catch (e) {
    console.error('meme tick failed', e)
  }
  return new Response('ok')
}

export const config: Config = { schedule: '2-59/5 * * * *' }

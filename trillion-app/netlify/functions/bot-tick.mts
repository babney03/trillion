import type { Config } from '@netlify/functions'
import { cycle } from '../lib/cycle'
import { updateResults } from '../lib/results'
import { tickTilt } from '../lib/tilt'

/** The paper-trading bot, then the news results. Netlify runs this on every 5-minute bar close. */
export default async () => {
  try {
    const r = await cycle({ retune: true })
    console.log(`tick ok: ${r.bars} bars, ${r.trades} closed, equity ${r.equity.toFixed(2)}, ${r.ms}ms`)
  } catch (e) {
    // Nothing is saved on failure, so the next cycle simply replays these bars.
    console.error('tick failed', e)
  }
  // Big US news results ride on the same tick: the number, the lean and the reaction.
  try {
    const n = await updateResults()
    if (n) console.log(`news results: sent ${n}`)
  } catch (e) {
    console.error('news results failed', e)
  }
  // "The wait is over" after a loss, when it is.
  await tickTilt().catch((e) => console.error('tilt tick failed', e))
  return new Response('ok')
}

export const config: Config = { schedule: '*/5 * * * *' }

import type { Config } from '@netlify/functions'
import { memeCycle } from '../lib/meme'

/** The meme-coin paper bot: scan, rug check, size, trade, log. Two minutes after each 5-minute mark, clear of the main bot. */
export default async () => {
  try {
    const { state, closed } = await memeCycle()
    const l = state.last!
    console.log(`meme ok: ${l.scanned} pools, ${l.checked} checked, ${l.entered} in, ${closed.length} out, ${l.ms}ms${l.errors.length ? `, errors: ${l.errors.join(' | ')}` : ''}`)
  } catch (e) {
    console.error('meme tick failed', e)
  }
  return new Response('ok')
}

export const config: Config = { schedule: '2-59/5 * * * *' }

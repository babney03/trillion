import type { Config } from '@netlify/functions'
import { archiveNow } from '../lib/vault'

/** Every hour, keeps a copy of the day's news, calendar, IPOs, trends and daily prices for the vault. */
export default async () => {
  try {
    console.log(`vault archive: ${(await archiveNow()).join(', ')}`)
  } catch (e) {
    console.error('vault archive failed', e)
  }
  return new Response('ok')
}

export const config: Config = { schedule: '7 * * * *' }

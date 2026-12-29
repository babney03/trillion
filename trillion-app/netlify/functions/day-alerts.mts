import type { Config } from '@netlify/functions'
import { sendDayAlerts } from '../lib/day'

/** Every 15 minutes: the morning brief and the end-of-session reminder, when one is due on a device. */
export default async () => {
  try {
    const n = await sendDayAlerts()
    if (n) console.log(`day alerts: sent ${n}`)
  } catch (e) {
    console.error('day alerts failed', e)
  }
  return new Response('ok')
}

export const config: Config = { schedule: '*/15 * * * *' }

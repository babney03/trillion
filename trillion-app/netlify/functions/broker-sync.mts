import type { Config } from '@netlify/functions'
import { syncTradeLocker } from '../lib/brokers'

/** Every hour, adds newly closed TradeLocker trades to the journal. Does nothing until TradeLocker is connected. */
export default async () => {
  try {
    const st = await syncTradeLocker({ deadline: Date.now() + 20_000 })
    if (st.connected) console.log(`broker sync: ${st.ok ? 'ok' : 'failed'}: ${st.msg ?? ''}`)
  } catch (e) {
    console.error('broker sync failed', e)
  }
  return new Response('ok')
}

export const config: Config = { schedule: '22 * * * *' }

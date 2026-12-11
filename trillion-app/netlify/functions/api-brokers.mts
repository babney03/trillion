import type { Config } from '@netlify/functions'
import { brokerStatus, connectTradeLocker, disconnectTradeLocker, syncTradeLocker } from '../lib/brokers'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/**
 * Broker connections (TradeLocker). Everything here needs the Trillion PIN. Tokens never leave the server;
 * GET returns only the connection's status.
 */
export default async (req: Request) => {
  const pin = process.env.TRILLION_PIN
  if (!pin || req.headers.get('x-trillion-pin') !== pin) return json({ error: pin ? 'Wrong PIN.' : 'Set a TRILLION_PIN first.' }, 401)
  if (req.method === 'GET') return json(await brokerStatus())
  if (req.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const tz = typeof body.tzOffsetMin === 'number' ? body.tzOffsetMin : undefined
  switch (body.action) {
    case 'connect': {
      const { email, password, server } = body
      if (typeof email !== 'string' || typeof password !== 'string' || typeof server !== 'string') return json({ error: 'Email, password and server are all needed.' }, 400)
      const r = await connectTradeLocker({ email, password, server, env: body.env === 'live' ? 'live' : 'demo', tzOffsetMin: tz ?? 0 })
      return json(r, r.ok ? 200 : 400)
    }
    case 'sync':
      return json({ tradelocker: await syncTradeLocker({ deadline: Date.now() + 7000, tzOffsetMin: tz }) })
    case 'disconnect':
      return json({ tradelocker: await disconnectTradeLocker() })
    default:
      return json({ error: 'Unknown action.' }, 400)
  }
}

export const config: Config = { path: '/api/brokers' }

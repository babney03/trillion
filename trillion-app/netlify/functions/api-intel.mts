import type { Config } from '@netlify/functions'
import { getIntel } from '../lib/intel'
import { readResults } from '../lib/results'

export default async () => {
  const [intel, results] = await Promise.all([getIntel(), readResults().catch(() => [])])
  // Results update every 5 minutes on the bot tick; they aren't part of the 10-minute intel cache.
  const sections = { ...intel, results: { t: Date.now(), data: results } }
  return new Response(JSON.stringify({ now: Date.now(), sections }), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=60',
      'netlify-cdn-cache-control': 'public, s-maxage=300, stale-while-revalidate=900',
    },
  })
}

export const config: Config = { path: '/api/intel' }

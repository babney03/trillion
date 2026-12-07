import type { Config } from '@netlify/functions'
import { getIntel } from '../lib/intel'

export default async () => {
  const sections = await getIntel()
  return new Response(JSON.stringify({ now: Date.now(), sections }), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=60',
      'netlify-cdn-cache-control': 'public, s-maxage=300, stale-while-revalidate=900',
    },
  })
}

export const config: Config = { path: '/api/intel' }

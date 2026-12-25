import type { Config } from '@netlify/functions'
import { newsHistory } from '../lib/newshistory'

/** Past high-impact US releases, for the news stats on My trading. Public calendar data only. */
export default async () => {
  try {
    const h = await newsHistory()
    return new Response(JSON.stringify({ from: h.from, releases: h.releases }), {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600', 'netlify-cdn-cache-control': 'public, s-maxage=3600' },
    })
  } catch (e) {
    return new Response(JSON.stringify({ error: `The calendar history is unavailable (${e instanceof Error ? e.message : String(e)}).` }), { status: 502, headers: { 'content-type': 'application/json' } })
  }
}

export const config: Config = { path: '/api/news-history' }

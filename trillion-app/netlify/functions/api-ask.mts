import Anthropic from '@anthropic-ai/sdk'
import type { Config } from '@netlify/functions'
import type { JournalData } from '../../src/journal/model'
import { standingBrief } from '../../src/journal/standing'
import { addUsage, apiErrorText, ASK_MODEL, ASK_SYSTEM, askKey, askMessages, askUsage, cleanAsk, clearAskKey, DAILY_LIMIT, saveAskKey } from '../lib/ask'
import { store } from '../lib/cycle'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Web search is dropped for the rest of this instance's life if the account refuses it. */
let searchRefused = false

/**
 * The talking bot's open questions, answered by Claude from the live snapshot the app sends, your
 * plan and evaluation status, and the web when needed. Everything needs the Trillion PIN. The answer
 * streams back as one JSON event per line: text, status, source, error, done.
 */
export default async (req: Request) => {
  const pin = process.env.TRILLION_PIN
  if (!pin || req.headers.get('x-trillion-pin') !== pin) return json({ error: pin ? 'Wrong PIN.' : 'Set a TRILLION_PIN first.' }, 401)
  const { key, from } = await askKey()
  if (req.method === 'GET') return json({ connected: !!key, via: from, model: ASK_MODEL, limit: DAILY_LIMIT, usage: await askUsage() })
  if (req.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)

  const body = (await req.json().catch(() => null)) as any
  if (body?.action === 'setKey') {
    const r = await saveAskKey(body.key)
    return json(r, r.ok ? 200 : 400)
  }
  if (body?.action === 'clearKey') {
    await clearAskKey()
    return json({ ok: true, msg: 'Key removed. The talking bot is back to its fixed answers.' })
  }

  if (!key) return json({ error: 'Add an Anthropic API key in Settings to get full answers.', code: 'nokey' }, 503)
  const input = cleanAsk(body)
  if (typeof input === 'string') return json({ error: input }, 400)
  const used = await askUsage()
  if (used.questions >= DAILY_LIMIT) return json({ error: `That's ${DAILY_LIMIT} questions today, the daily limit. It resets at 4 pm your time (midnight UTC).`, code: 'limit' }, 429)

  const now = Date.now()
  const journal = (await store().get('journal/v1', { type: 'json' }).catch(() => null)) as JournalData | null
  const standing = journal && Array.isArray(journal.trades) ? standingBrief(journal, now, input.tz) : null
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 55_000 })
  const enc = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(ctl) {
      const send = (e: object) => ctl.enqueue(enc.encode(JSON.stringify(e) + '\n'))
      const messages = askMessages(input, standing)
      const sources = new Map<string, string>()
      const usage = { input: 0, output: 0, cacheRead: 0, searches: 0, question: true }
      let wrote = false
      let search = !searchRefused
      let container: string | undefined
      let dropped = false
      try {
        // One request, plus one resume if the server pauses a long search, plus one retry without search.
        for (let round = 0; round < 3; round++) {
          let msg: Anthropic.Beta.BetaMessage
          try {
            const s = client.beta.messages.stream(
              {
                model: ASK_MODEL,
                max_tokens: 8000,
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                output_config: { effort: 'low' },
                system: ASK_SYSTEM,
                messages,
                ...(search ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }] } : {}),
                ...(container ? { container } : {}),
              },
              { signal: req.signal },
            )
            for await (const ev of s) {
              if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use' && ev.content_block.name === 'web_search') send({ t: 'status', v: 'Searching the web…' })
              else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
                wrote = true
                send({ t: 'text', v: ev.delta.text })
              } else if (ev.type === 'content_block_delta' && ev.delta.type === 'citations_delta') {
                const c = ev.delta.citation
                if (c.type === 'web_search_result_location' && c.url && !sources.has(c.url)) sources.set(c.url, c.title ?? c.url)
              }
            }
            msg = await s.finalMessage()
          } catch (e) {
            // An account that can't use web search gets a 400; ask again without it.
            if (search && !wrote && e instanceof Anthropic.BadRequestError && !/credit balance/i.test(apiErrorText(e))) {
              search = false
              dropped = true
              continue
            }
            throw e
          }
          if (dropped) searchRefused = true
          usage.input += msg.usage.input_tokens
          usage.output += msg.usage.output_tokens
          usage.cacheRead += msg.usage.cache_read_input_tokens ?? 0
          usage.searches += msg.usage.server_tool_use?.web_search_requests ?? 0
          if (msg.container?.id) container = msg.container.id
          if (msg.stop_reason === 'pause_turn' && round < 2) {
            messages.push({ role: 'assistant', content: msg.content })
            continue
          }
          if (msg.stop_reason === 'refusal') send({ t: 'text', v: wrote ? ' I have to stop there.' : "I can't help with that one." })
          else if (msg.stop_reason === 'max_tokens') send({ t: 'text', v: '…' })
          break
        }
        for (const [url, title] of [...sources].slice(0, 4)) send({ t: 'source', url, title })
        send({ t: 'done' })
      } catch (e) {
        if (!req.signal.aborted) send({ t: 'error', v: apiErrorText(e) })
      } finally {
        await addUsage(usage).catch(() => {})
        try {
          ctl.close()
        } catch {
          /* the browser went away */
        }
      }
    },
  })
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
}

export const config: Config = { path: '/api/ask' }

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initState } from '../src/bot/core'
import { APEX_25K_TRADOVATE, type EvalRules } from '../src/journal/eval'
import type { JournalData, JTrade } from '../src/journal/model'
import { DEFAULT_PLAN } from '../src/journal/plan'
import { standingBrief } from '../src/journal/standing'
import type { Snapshot } from '../src/ui/assistant'
import { forSpeech, liveBrief, readEvents, sessionsNow, span, takeSentences, wantsClaude, type AskEvent } from '../src/ui/ask'

// Made-up data only. 15 Dec 2026 is a Tuesday; New York is UTC-5 in December.
const NOW = Date.UTC(2026, 11, 15, 17, 12) // 12:12 pm New York

describe('which questions go to Claude', () => {
  it('sends open questions and keeps quick commands local', () => {
    for (const q of ['How will the news affect the market?', 'how the news will affect the market', 'Why is gold down today', 'Am I clear to trade?', 'What matters today?', 'what does a hot CPI mean for the Nasdaq'])
      expect(wantsClaude(q), q).toBe(true)
    for (const q of ['Price of gold', "what's the price of oil", 'open the bot tab', 'How is the bot doing?', 'market brief', 'next news event', 'help', 'trending coins'])
      expect(wantsClaude(q), q).toBe(false)
  })
  it('sends long questions even without a cue word', () => {
    expect(wantsClaude('tell me everything going on with oil and the dollar this week please')).toBe(true)
  })
})

describe('market sessions', () => {
  it('reads the US session and CME futures from New York time', () => {
    expect(sessionsNow(NOW)).toBe('US stocks: regular session open; it closes at 4 pm New York, in 3 h 48 min. CME futures (NQ, ES, gold, oil): open.')
    expect(sessionsNow(Date.UTC(2026, 11, 19, 15))).toMatch(/closed for the weekend.*futures.*closed/)
    expect(sessionsNow(Date.UTC(2026, 11, 18, 22, 30))).toMatch(/after-hours.*futures.*closed/) // Friday 5:30 pm
    expect(sessionsNow(Date.UTC(2026, 11, 14, 22, 30))).toMatch(/futures.*closed/) // Monday's daily break
    expect(sessionsNow(Date.UTC(2026, 11, 13, 23, 30))).toMatch(/weekend.*futures.*: open/) // Sunday 6:30 pm
    expect(sessionsNow(Date.UTC(2026, 11, 15, 13))).toMatch(/pre-market; the regular session opens at 9:30 am New York, in 1 h 30 min/)
  })
  it('spans read naturally', () => {
    expect(span(45 * 60_000)).toBe('45 min')
    expect(span(3 * 3_600_000)).toBe('3 h')
    expect(span(3 * 86_400_000)).toBe('3 days')
  })
})

describe('live snapshot for Claude', () => {
  const state = initState(NOW)
  state.equity = 10_130
  state.lastTickAt = NOW - 120_000
  const snap: Snapshot = {
    now: NOW,
    quotes: { NAS100: { px: 21_450.5, prev: 21_300, chg: 0.71, volume: 1e8, funding: 0, t: NOW }, GOLD: { px: 3920.7, prev: 3984.4, chg: -1.6, volume: 1e8, funding: 0, t: NOW } },
    bot: { now: NOW, state, journal: [], config: {} as never },
    intel: {
      now: NOW,
      sections: {
        calendar: { t: NOW, data: [
          { title: 'Old event', currency: 'USD', t: NOW - 3 * 86_400_000, impact: 'High', forecast: '', previous: '' },
          { title: 'Core CPI m/m', currency: 'USD', t: NOW - 3 * 3_600_000, impact: 'High', forecast: '0.3%', previous: '0.2%' },
          { title: 'FOMC Statement', currency: 'USD', t: NOW + 26 * 3_600_000, impact: 'High', forecast: '', previous: '' },
          { title: 'Minor thing', currency: 'EUR', t: NOW + 3_600_000, impact: 'Low', forecast: '', previous: '' },
        ] },
        markets: { t: NOW, data: [{ title: 'Stocks  rise\nafter CPI', link: 'https://x', t: NOW - 25 * 60_000, source: 'Example Wire' }] },
      },
    },
    trends: null,
    movers: [{ coin: 'xyz:NVDA', name: 'NVDA', group: 'stocks', px: 200, chg: 7.2, volume: 5e8 }],
  }
  const text = liveBrief(snap, 'America/New_York')

  it('has the time, sessions and prices', () => {
    expect(text).toContain('Snapshot taken Tuesday, Dec 15, 2026, 12:12 pm (America/New_York); 12:12 pm in New York.')
    expect(text).toContain('US stocks: regular session open')
    expect(text).toContain('- Nasdaq 100: 21,450.5, +0.71%')
    expect(text).toContain('- Gold: 3,920.7, −1.60%')
    expect(text).toContain('- Crude oil (WTI): no live price')
    expect(text).toContain('Biggest 24-hour movers: NVDA +7.2%.')
  })
  it('lists released and upcoming events, skipping old and low-impact ones', () => {
    expect(text).toContain('- Tue 9:12 am USD Core CPI m/m [High] forecast 0.3%, previous 0.2%; released 3 h ago')
    expect(text).toContain('- Wed 2:12 pm USD FOMC Statement [High]; in 26 h')
    expect(text).not.toContain('Old event')
    expect(text).not.toContain('Minor thing')
  })
  it('describes the paper bot and flattens headlines to one line', () => {
    expect(text).toContain('- Equity $10,130.00 (started at $10,000.00, +1.30%), today +130.00 dollars; running, last cycle 2 min ago.')
    expect(text).toContain('- No open positions.')
    expect(text).toContain('- Stocks rise after CPI (Example Wire, 25 min ago)')
  })
})

describe('speaking a streamed answer', () => {
  it('releases whole sentences and keeps the tail', () => {
    const a = takeSentences('Gold is down 1.6 percent today. The dollar is firmer after CPI. Next')
    expect(a.done).toEqual(['Gold is down 1.6 percent today.', 'The dollar is firmer after CPI.'])
    expect(a.rest).toBe(' Next')
    expect(takeSentences('Hi. ').done).toEqual([]) // too short to speak alone
    expect(takeSentences('Hi. That is all for now, thanks.', true).done).toEqual(['Hi. That is all for now, thanks.'])
  })
  it('strips links and markdown before speaking', () => {
    expect(forSpeech('**Yes**, see https://example.com/a for _more_.')).toBe('Yes, see for more.')
  })
  it('reads events split across chunks', async () => {
    const enc = new TextEncoder()
    const parts = ['{"t":"text","v":"Hel', 'lo"}\n{"t":"sta', 'tus","v":"Searching"}\n\nnot json\n{"t":"done"}']
    const body = new ReadableStream<Uint8Array>({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close() } })
    const got: AskEvent[] = []
    await readEvents(body, (e) => got.push(e))
    expect(got).toEqual([{ t: 'text', v: 'Hello' }, { t: 'status', v: 'Searching' }, { t: 'done' }])
  })
})

const TZ = 'Etc/GMT+7'
const ACC = 'Tradovate DEMO-1'
const trade = (x: Partial<JTrade>): JTrade => ({ id: Math.random().toString(36).slice(2), date: '2026-12-15', time: '07:40', exitTime: '07:45', market: 'NQ', side: 'long', pnl: -120, size: 1, tags: [], account: ACC, source: 'tradovate', createdAt: 1, updatedAt: 1, ...x })
const ev: EvalRules = { ...APEX_25K_TRADOVATE, id: 'ev', account: ACC, start: '2026-12-14', tz: TZ, snapshot: null, createdAt: 0, updatedAt: 0 }

describe('plan and evaluation summary', () => {
  const at = Date.UTC(2026, 11, 15, 16) // 9 am at UTC-7
  it('says when the plan says stop, with recent sessions and the evaluation', () => {
    const data: JournalData = { trades: [trade({}), trade({ date: '2026-12-14', pnl: 300 })], days: {}, plan: { ...DEFAULT_PLAN, since: 0, updatedAt: 0 }, evals: [ev] }
    const t = standingBrief(data, at, TZ)
    expect(t).toContain('Their plan: at most 1 trade and 1 loss per futures session, and a 15-minute wait after a loss.')
    expect(t).toContain('This futures session (2026-12-15): 1 trade, 1 loss. The plan says stop for this session.')
    expect(t).toContain('Recent sessions, P&L before fees: 2026-12-15 −$120, 2026-12-14 $300.')
    expect(t).toMatch(/Evaluation "Apex 25K evaluation" \(on track\): balance \$25,17\d, \$1,32\d to go to the \$1,500 target/)
    expect(t).toContain('left under the daily loss limit')
    expect(t).not.toContain(ACC)
  })
  it('says when there is no plan yet', () => {
    expect(standingBrief({ trades: [], days: {} }, at, TZ)).toBe('They have not saved a trading plan in the app yet.')
  })
})

// ---- /api/ask, against a fake Claude and a fake store ----

const fake = vi.hoisted(() => {
  const blobs = new Map<string, unknown>()
  const calls: any[] = []
  const plan: { events: any[]; final: any; fail?: unknown }[] = []
  class APIError extends Error {
    status?: number
    error?: unknown
    constructor(status?: number, error?: unknown) {
      super(`status ${status}`)
      this.status = status
      this.error = error
    }
  }
  class BadRequestError extends APIError {}
  class AuthenticationError extends APIError {}
  class PermissionDeniedError extends APIError {}
  class RateLimitError extends APIError {}
  let keyOk = true
  class Anthropic {
    static APIError = APIError
    static BadRequestError = BadRequestError
    static AuthenticationError = AuthenticationError
    static PermissionDeniedError = PermissionDeniedError
    static RateLimitError = RateLimitError
    models = { retrieve: async () => { if (!keyOk) throw new AuthenticationError(401); return { id: 'x' } } }
    beta = {
      messages: {
        stream: (params: any) => {
          calls.push(structuredClone(params))
          const step = plan.shift()!
          return {
            async *[Symbol.asyncIterator]() {
              if (step.fail) throw step.fail
              for (const e of step.events) yield e
            },
            finalMessage: async () => step.final,
          }
        },
      },
    }
  }
  return { blobs, calls, plan, Anthropic, BadRequestError, setKeyOk: (v: boolean) => (keyOk = v) }
})

vi.mock('@anthropic-ai/sdk', () => ({ default: fake.Anthropic }))
vi.mock('../netlify/lib/cycle', () => ({
  store: () => ({
    get: async (k: string) => fake.blobs.get(k) ?? null,
    setJSON: async (k: string, v: unknown) => void fake.blobs.set(k, structuredClone(v)),
    delete: async (k: string) => void fake.blobs.delete(k),
  }),
}))

const { default: handler } = await import('../netlify/functions/api-ask.mjs')

const PIN = '1111'
const post = (body: object, pin = PIN) => handler(new Request('https://t/api/ask', { method: 'POST', headers: { 'x-trillion-pin': pin, 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const lines = async (r: Response) => (await r.text()).trim().split('\n').map((l) => JSON.parse(l))
const final = (stop = 'end_turn') => ({ stop_reason: stop, content: [], container: null, usage: { input_tokens: 5000, output_tokens: 200, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: 1 } } })
const textEvents = (...parts: string[]) => parts.map((text) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }))

describe('/api/ask', () => {
  beforeEach(() => {
    process.env.TRILLION_PIN = PIN
    delete process.env.ANTHROPIC_API_KEY
    fake.blobs.clear()
    fake.calls.length = 0
    fake.plan.length = 0
    fake.setKeyOk(true)
  })

  it('needs the PIN and a key', async () => {
    expect((await post({ question: 'hi' }, '0000')).status).toBe(401)
    const r = await post({ question: 'How will CPI move gold?' })
    expect(r.status).toBe(503)
    expect(await r.json()).toMatchObject({ code: 'nokey' })
  })

  it('checks a key before keeping it', async () => {
    fake.setKeyOk(false)
    const bad = await post({ action: 'setKey', key: 'sk-ant-made-up-key-000000000000' })
    expect(bad.status).toBe(400)
    expect((await bad.json()).msg).toMatch(/did not accept/)
    expect(fake.blobs.has('secrets/anthropic')).toBe(false)
    fake.setKeyOk(true)
    expect((await post({ action: 'setKey', key: 'sk-ant-made-up-key-000000000000' })).status).toBe(200)
    const info = await (await handler(new Request('https://t/api/ask', { headers: { 'x-trillion-pin': PIN } }))).json()
    expect(info).toMatchObject({ connected: true, via: 'app', model: 'claude-opus-5-5' })
    expect(JSON.stringify(info)).not.toContain('sk-ant')
  })

  it('streams the answer with sources, from the snapshot and the plan summary', async () => {
    fake.blobs.set('secrets/anthropic', { key: 'sk-ant-made-up-key-000000000000' })
    fake.blobs.set('journal/v1', { trades: [trade({})], days: {}, plan: { ...DEFAULT_PLAN, since: 0, updatedAt: 0 } })
    fake.plan.push({
      events: [
        { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} } },
        ...textEvents('A hotter CPI ', 'usually lifts yields.'),
        { type: 'content_block_delta', index: 1, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', url: 'https://news.example/cpi', title: 'CPI preview', cited_text: '', encrypted_index: '' } } },
      ],
      final: final(),
    })
    const r = await post({ question: 'How will CPI affect the Nasdaq?', history: [{ q: 'price of gold', a: 'Gold is at 3,920.' }], context: 'Prices: made up', tz: TZ })
    expect(r.headers.get('content-type')).toContain('ndjson')
    expect(await lines(r)).toEqual([
      { t: 'status', v: 'Searching the web…' },
      { t: 'text', v: 'A hotter CPI ' },
      { t: 'text', v: 'usually lifts yields.' },
      { t: 'source', url: 'https://news.example/cpi', title: 'CPI preview' },
      { t: 'done' },
    ])
    const p = fake.calls[0]
    expect(p).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'], output_config: { effort: 'low' } })
    expect(p.tools).toEqual([{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }])
    expect(p.messages.slice(0, 2)).toEqual([{ role: 'user', content: 'price of gold' }, { role: 'assistant', content: 'Gold is at 3,920.' }])
    const last = p.messages[2].content.map((b: any) => b.text).join('\n')
    expect(last).toContain('<live_snapshot>\nPrices: made up\n</live_snapshot>')
    expect(last).toContain('<their_plan_and_evaluation>')
    expect(last.endsWith('How will CPI affect the Nasdaq?')).toBe(true)
    expect(fake.blobs.get('ask/usage')).toMatchObject({ questions: 1, inputTokens: 5000, outputTokens: 200, searches: 1, cost: 0.034 })
  })

  it('asks again without web search when the account refuses it', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-made-up-env-key-0000000000'
    fake.plan.push({ events: [], final: null, fail: new fake.BadRequestError(400, { error: { message: 'web search is not enabled' } }) })
    fake.plan.push({ events: textEvents('Without search, here is the answer.'), final: final() })
    const out = await lines(await post({ question: 'Why did oil jump?' }))
    expect(out).toEqual([{ t: 'text', v: 'Without search, here is the answer.' }, { t: 'done' }])
    expect(fake.calls[0].tools).toBeDefined()
    expect(fake.calls[1].tools).toBeUndefined()
  })

  it('stops at the daily limit', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-made-up-env-key-0000000000'
    fake.blobs.set('ask/usage', { date: new Date().toISOString().slice(0, 10), questions: 100, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, searches: 0, cost: 0 })
    const r = await post({ question: 'Why did oil jump?' })
    expect(r.status).toBe(429)
    expect(fake.calls).toHaveLength(0)
  })
})

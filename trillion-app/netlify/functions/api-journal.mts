import type { Config } from '@netlify/functions'
import { cleanEval, evalStatus, sessionOf } from '../../src/journal/eval'
import { mergeImported } from '../../src/journal/imports'
import { cleanGoal, tick, upsertGoal } from '../../src/journal/goals'
import { cleanTrade, isDate, type JDay, type JournalData, type JTrade } from '../../src/journal/model'
import { cleanCheck, cleanPlan, DEFAULT_PLAN } from '../../src/journal/plan'
import { store } from '../lib/cycle'
import { checkEvals } from '../lib/push'
import { checkTilt } from '../lib/tilt'

const KEY = 'journal/v1'
const BACKUP = 'journal/v1.bak'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Your own trading journal. Every request needs the Trillion PIN, so it stays private even on a public site. */
export default async (req: Request) => {
  const pin = process.env.TRILLION_PIN
  if (!pin) return json({ error: 'The journal is locked until a TRILLION_PIN is set on the site.' }, 403)
  if (req.headers.get('x-trillion-pin') !== pin) return json({ error: 'Wrong PIN.' }, 401)

  const s = store()
  const raw = (await s.get(KEY, { type: 'json' }).catch(() => null)) as JournalData | null
  const data: JournalData = raw && Array.isArray(raw.trades) && raw.days ? raw : { trades: [], days: {} }
  if (req.method === 'GET') return json(data)
  if (req.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)

  const body = (await req.json().catch(() => null)) as any
  const now = Date.now()
  let saved: JTrade | JDay | null = null
  let imported: { added: number; updated: number; unchanged: number; full: number } | undefined
  switch (body?.action) {
    case 'import': {
      // Trades read from a broker's CSV file in the browser. Matching ids update; your tags and notes are kept.
      if (!Array.isArray(body.trades) || body.trades.length > 3000) return json({ error: 'Send up to 3,000 trades at a time.' }, 400)
      const clean = body.trades.map((t: unknown) => cleanTrade(t, now)).filter((t: JTrade | null): t is JTrade => !!t && !!t.source)
      if (!clean.length) return json({ error: 'None of those trades could be read.' }, 400)
      const r = mergeImported(data, clean, now)
      data.trades = r.data.trades
      imported = { added: r.added, updated: r.updated, unchanged: r.unchanged, full: r.full }
      if (!r.added && !r.updated) return json({ ok: true, imported, data })
      // A warning on the phone if an evaluation is now close to failing, or has passed.
      await checkEvals(data, now).catch((e) => console.error('eval check failed', e))
      break
    }
    case 'saveEval': {
      // A prop firm evaluation to track against the imported trades of one account.
      const r = cleanEval(body.eval, now)
      if (typeof r === 'string') return json({ error: r }, 400)
      const evals = data.evals ?? []
      const i = evals.findIndex((x) => x.id === r.id)
      if (i < 0 && evals.length >= 10) return json({ error: 'Up to 10 evaluations.' }, 400)
      // Starts from the level it is at now, so saving never sends a warning you are already looking at.
      r.alerted = evalStatus(r, data.trades, sessionOf(now)).level
      if (i >= 0) evals[i] = { ...r, createdAt: evals[i].createdAt }
      else evals.push(r)
      data.evals = evals
      break
    }
    case 'deleteEval': {
      const before = data.evals?.length ?? 0
      data.evals = (data.evals ?? []).filter((x) => x.id !== body.id)
      if (data.evals.length === before) return json({ error: 'No evaluation with that id.' }, 404)
      break
    }
    case 'savePlan': {
      // Your trading plan: trades and losses per session, the wait after a loss, the checklist.
      data.plan = cleanPlan(body.plan, now, data.plan)
      break
    }
    case 'saveCheck': {
      // The checklist run before a trade, or its result marked afterwards.
      const c = cleanCheck(body.check, now)
      if (typeof c === 'string') return json({ error: c }, 400)
      const checks = data.checks ?? []
      const i = checks.findIndex((x) => x.id === c.id)
      if (i >= 0) checks[i] = { ...c, at: checks[i].at, closedAt: c.result ? (checks[i].closedAt ?? c.closedAt) : undefined }
      else checks.push(c)
      // The first checklist starts the plan, so trades from then on are expected to have one.
      data.plan ??= cleanPlan(DEFAULT_PLAN, now)
      data.checks = checks.sort((a, b) => a.at - b.at).slice(-1000)
      break
    }
    case 'deleteCheck': {
      const before = data.checks?.length ?? 0
      data.checks = (data.checks ?? []).filter((x) => x.id !== body.id)
      if (data.checks.length === before) return json({ error: 'No checklist with that id.' }, 404)
      break
    }
    case 'saveTrade': {
      const t = cleanTrade(body.trade, now)
      if (!t) return json({ error: 'That trade is missing its date, market or side.' }, 400)
      const i = data.trades.findIndex((x) => x.id === t.id)
      if (i >= 0) data.trades[i] = { ...t, createdAt: data.trades[i].createdAt }
      else if (data.trades.length >= 5000) return json({ error: 'The journal is full (5,000 trades).' }, 400)
      else data.trades.push(t)
      saved = i >= 0 ? data.trades[i] : t
      break
    }
    case 'deleteImported': {
      // Undo an import: removes the trades that came from one account. Trades you typed in are never touched.
      if (typeof body.account !== 'string' || !body.account) return json({ error: 'Which account?' }, 400)
      const before = data.trades.length
      data.trades = data.trades.filter((x) => !(x.source && x.account === body.account))
      if (data.trades.length === before) return json({ error: 'No imported trades from that account.' }, 404)
      break
    }
    case 'deleteTrade': {
      const before = data.trades.length
      data.trades = data.trades.filter((x) => x.id !== body.id)
      if (data.trades.length === before) return json({ error: 'No trade with that id.' }, 404)
      break
    }
    case 'saveGoal': {
      // A long term, short term or daily goal.
      const g = cleanGoal(body.goal, now)
      if (typeof g === 'string') return json({ error: g }, 400)
      const r = upsertGoal(data.goals ?? [], g)
      if (typeof r === 'string') return json({ error: r }, 400)
      data.goals = r
      break
    }
    case 'deleteGoal': {
      const before = data.goals?.length ?? 0
      data.goals = (data.goals ?? []).filter((x) => x.id !== body.id)
      if (data.goals.length === before) return json({ error: 'No goal with that id.' }, 404)
      for (const d of Object.keys(data.goalTicks ?? {})) data.goalTicks = tick(data.goalTicks!, d, body.id, false)
      break
    }
    case 'tickGoal': {
      // A daily goal ticked off (or unticked) on a day.
      if (!isDate(body.date) || typeof body.id !== 'string') return json({ error: 'A tick needs a date and a goal.' }, 400)
      if (!(data.goals ?? []).some((g) => g.id === body.id && g.horizon === 'daily')) return json({ error: 'No daily goal with that id.' }, 404)
      data.goalTicks = tick(data.goalTicks ?? {}, body.date, body.id, body.done !== false)
      break
    }
    case 'saveDay': {
      if (!isDate(body.date) || typeof body.notes !== 'string') return json({ error: 'A day needs a date and notes.' }, 400)
      const notes = body.notes.slice(0, 20_000)
      if (notes.trim()) data.days[body.date] = saved = { notes, updatedAt: now }
      else delete data.days[body.date]
      break
    }
    default:
      return json({ error: 'Unknown action.' }, 400)
  }
  // A loss or new trades: the phone says so if the plan now says stop or wait.
  if (['saveCheck', 'import', 'saveTrade'].includes(body.action)) await checkTilt(data, now, body.tz).catch((e) => console.error('tilt check failed', e))
  if (raw) await s.setJSON(BACKUP, raw)
  await s.setJSON(KEY, data)
  return json({ ok: true, saved, imported, data })
}

export const config: Config = { path: '/api/journal' }

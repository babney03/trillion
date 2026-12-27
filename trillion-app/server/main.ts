import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as alerts from '../netlify/functions/api-alerts.mjs'
import * as bot from '../netlify/functions/api-bot.mjs'
import * as brokers from '../netlify/functions/api-brokers.mjs'
import * as history from '../netlify/functions/api-history.mjs'
import * as intel from '../netlify/functions/api-intel.mjs'
import * as journal from '../netlify/functions/api-journal.mjs'
import * as meme from '../netlify/functions/api-meme.mjs'
import * as newsHistory from '../netlify/functions/api-news-history.mjs'
import * as trends from '../netlify/functions/api-trends.mjs'
import * as vault from '../netlify/functions/api-vault.mjs'
import * as botTick from '../netlify/functions/bot-tick.mjs'
import * as brokerSync from '../netlify/functions/broker-sync.mjs'
import * as dayAlerts from '../netlify/functions/day-alerts.mjs'
import * as memeTick from '../netlify/functions/meme-tick.mjs'
import * as vaultArchive from '../netlify/functions/vault-archive.mjs'
import * as vaultSync from '../netlify/functions/vault-sync.mjs'
import { store } from '../netlify/lib/store'
import { makeListener, type Handler } from './app'
import { cronMatches } from './cron'

// Trillion as one private program: the website, its API and the scheduled jobs. Data stays in TRILLION_DATA.
if (!process.env.TRILLION_DATA) {
  console.error('TRILLION_DATA is not set, so there is nowhere to keep the data.')
  process.exit(1)
}

const APIS = [alerts, bot, brokers, history, intel, journal, meme, newsHistory, trends, vault]
const JOBS = Object.entries({ 'bot-tick': botTick, 'broker-sync': brokerSync, 'day-alerts': dayAlerts, 'meme-tick': memeTick, 'vault-archive': vaultArchive, 'vault-sync': vaultSync }).map(([name, m]) => ({
  name,
  run: m.default as () => Promise<unknown>,
  schedule: (m.config as { schedule: string }).schedule,
  running: 0,
  lastRun: 0,
}))
/** A job stuck this long means a wedged connection: restart clean instead of letting it save late over newer data. */
const STUCK = 10 * 60_000
const startedAt = Date.now()

const api: Record<string, Handler> = Object.fromEntries(APIS.map((m) => [(m.config as { path: string }).path, m.default as Handler]))
api['/api/health'] = async () => {
  // Reads the disk, so a full or broken one shows up here.
  await store().list({ prefix: 'bot/' })
  return Response.json({ ok: true, version: process.env.TRILLION_VERSION ?? 'dev', startedAt, jobs: JOBS.map(({ name, schedule, lastRun }) => ({ name, schedule, lastRun })) }, { headers: { 'cache-control': 'no-store' } })
}

const dist = process.env.TRILLION_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const port = Number(process.env.PORT ?? 4173)
const server = createServer(makeListener(dist, api))
// This machine only. Tailscale puts it on the owner's devices; nothing listens on the public internet.
server.listen(port, '127.0.0.1', () => console.log(`Trillion is running on port ${port}`))

function minute() {
  const now = new Date()
  for (const j of JOBS) {
    if (j.running && now.getTime() - j.running > STUCK) {
      console.error(`${j.name} has been stuck for 10 minutes; restarting`)
      process.exit(1)
    }
    if (j.running || !cronMatches(j.schedule, now)) continue
    j.running = now.getTime()
    j.run()
      .catch((e) => console.error(`${j.name} failed`, e))
      .finally(() => {
        j.running = 0
        j.lastRun = Date.now()
      })
  }
  next()
}
// A little past the minute, so the candle that just closed has been published. Never twice in one minute.
const next = () => setTimeout(minute, 60_000 - (Date.now() % 60_000) + 1500)
if (process.env.TRILLION_JOBS !== 'off') next()

// Let a running job save before stopping.
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.on(sig, () => {
    server.close()
    const t0 = Date.now()
    const wait = () => (JOBS.some((j) => j.running) && Date.now() - t0 < 25_000 ? setTimeout(wait, 200) : process.exit(0))
    wait()
  })

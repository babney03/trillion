/**
 * Puts Empire live on Cloudflare: npm run deploy
 * Makes the database and the keys the first time, and leaves them alone after that.
 * The first passcode's private link is written to the file named in SETUP_LINK_FILE, never printed.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes, webcrypto } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'

const api = async (path) => {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } })
  const d = await r.json()
  if (!d.success) throw new Error(`Cloudflare: ${JSON.stringify(d.errors)}`)
  return d.result
}
const accounts = process.env.CLOUDFLARE_ACCOUNT_ID ? [{ id: process.env.CLOUDFLARE_ACCOUNT_ID }] : await api('/accounts')
if (accounts.length !== 1) throw new Error('Set CLOUDFLARE_ACCOUNT_ID: this token reaches more than one account.')
const account = accounts[0].id
const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false' }
const CONFIG = 'wrangler.live.json'
const wrangler = (args, input) => execFileSync('npx', ['wrangler', ...args, '-c', CONFIG], { env, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'] })

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''))
const workers = await api(`/accounts/${account}/workers/scripts`)
const live = workers.some((w) => w.id === config.name)
const find = async () => (await api(`/accounts/${account}/d1/database?name=${config.name}`)).find((d) => d.name === config.name)
let db = await find()
// A worker with this name but no database was made by something else. Never write over it.
if (live && !db) throw new Error(`There is already a worker called "${config.name}" that this app did not make.`)
try {
  writeFileSync(CONFIG, JSON.stringify(config))
  if (!db) {
    wrangler(['d1', 'create', config.name])
    db = await find()
  }
  config.d1_databases[0].database_id = db.uuid
  writeFileSync(CONFIG, JSON.stringify(config))
  wrangler(['d1', 'execute', config.name, '--remote', '--yes', '--file', 'worker/schema.sql'])
  wrangler(['deploy'])

  const have = new Set((await api(`/accounts/${account}/workers/scripts/${config.name}/secrets`)).map((s) => s.name))
  const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const { kty, crv, x, y, d } = await webcrypto.subtle.exportKey('jwk', keys.privateKey)
  const fresh = { PEPPER: randomBytes(32).toString('base64url'), SETUP_CODE: randomBytes(24).toString('base64url'), VAPID_KEY: JSON.stringify({ kty, crv, x, y, d }) }
  const missing = Object.fromEntries(Object.entries(fresh).filter(([k]) => !have.has(k)))
  if (Object.keys(missing).length) wrangler(['secret', 'bulk'], JSON.stringify(missing))
  const { subdomain } = await api(`/accounts/${account}/workers/subdomain`)
  const url = `https://${config.name}.${subdomain}.workers.dev`
  if (missing.SETUP_CODE && process.env.SETUP_LINK_FILE) writeFileSync(process.env.SETUP_LINK_FILE, `${url}/#setup=${missing.SETUP_CODE}\n`, { mode: 0o600 })
  console.log(`Live at ${url}`)
} finally {
  rmSync(CONFIG, { force: true })
}

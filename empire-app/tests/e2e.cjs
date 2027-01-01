/**
 * The whole app, end to end: the real worker and database running locally, used from a laptop and an iPhone-sized browser.
 *   node tests/e2e.cjs [folder for pictures]      after npm run build
 */
const { spawn, execFileSync } = require('node:child_process')
const { createServer } = require('node:http')
const { webcrypto } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { chromium, devices } = require('playwright')

const ROOT = path.join(__dirname, '..')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-'))
const SHOTS = process.argv[2]
const PORT = 8799
const SITE = `http://localhost:${PORT}`
const CODE = 'test-setup-code-123456'
const PASS = 'rome-wasnt-built'
let failed = 0
const t0 = Date.now()
const ok = (name, pass, more) => {
  if (!pass) failed++
  console.log(`${pass ? '  ok ' : 'FAIL '} ${name}${pass || more === undefined ? '' : ` -> ${JSON.stringify(more).slice(0, 400)}`}`)
}
const until = async (f, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 120))) {
    const v = await f().catch(() => null)
    if (v) return v
  }
  return null
}
const post = (p, body, h = {}) => fetch(`${SITE}/api/${p}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: SITE, ...h } })
const wrangler = (args) => execFileSync('npx', ['wrangler', ...args, '--persist-to', TMP], { cwd: ROOT, stdio: 'pipe', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }).toString()

/** A film of one barcode for the browser's pretend camera. */
async function film(browser, code) {
  const p = await browser.newPage({ viewport: { width: 640, height: 480 } })
  const gray = await p.evaluate((code) => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
    const P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
    const inv = (s) => [...s].map((c) => (c === '1' ? '0' : '1')).join('')
    const rev = (s) => [...s].reverse().join('')
    const d = [...code].map(Number)
    const bits = `101${d.slice(1, 7).map((n, i) => (P[d[0]][i] === 'L' ? L[n] : rev(inv(L[n])))).join('')}01010${d.slice(7).map((n) => inv(L[n])).join('')}101`
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
    const g = c.getContext('2d')
    g.fillStyle = '#ddd'
    g.fillRect(0, 0, 640, 480)
    g.fillStyle = '#111';
    [...bits].forEach((b, i) => b === '1' && g.fillRect(130 + i * 4, 170, 4, 130))
    return [...g.getImageData(0, 0, 640, 480).data].filter((_, i) => i % 4 === 0)
  }, code)
  await p.close()
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Buffer.from(gray), Buffer.alloc(640 * 480 / 2, 128)])
  const file = path.join(TMP, 'barcode.y4m')
  fs.writeFileSync(file, Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg\n'), frame, frame]))
  return file
}

async function main() {
  const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const vars = { PEPPER: 'test-pepper', SETUP_CODE: CODE, VAPID_KEY: JSON.stringify(await webcrypto.subtle.exportKey('jwk', keys.privateKey)) }
  const envFile = path.join(TMP, 'vars')
  fs.writeFileSync(envFile, Object.entries(vars).map(([k, v]) => `${k}='${v}'`).join('\n'))
  wrangler(['d1', 'execute', 'empire', '--local', '--file', 'worker/schema.sql'])
  const server = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '0', '--persist-to', TMP, '--env-file', envFile, '--test-scheduled', '--show-interactive-dev-session=false'], { cwd: ROOT, detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
  let log = ''
  server.stdout.on('data', (d) => (log += d))
  server.stderr.on('data', (d) => (log += d))
  const pushed = []
  const phoneService = createServer((q, r) => {
    const parts = []
    q.on('data', (d) => parts.push(d)).on('end', () => {
      pushed.push({ url: q.url, auth: q.headers.authorization, enc: q.headers['content-encoding'], size: Buffer.concat(parts).length })
      r.writeHead(q.url === '/gone' ? 410 : pushed.length <= 2 ? 503 : 201).end()
    })
  }).listen(8798)
  let browser
  const pages = []
  const problems = []
  try {
    if (!(await until(async () => (await fetch(`${SITE}/api/me`)).ok, 40_000))) throw new Error(`the server did not start\n${log}`)

    console.log('\nServer')
    ok('a new app asks for setup', (await (await fetch(`${SITE}/api/me`)).json()).ready === false)
    ok('nothing is readable without signing in', (await post('sync', { since: 0 })).status === 401)
    ok('another site cannot act for the owner', (await post('login', { passcode: PASS }, { origin: 'https://evil.test' })).status === 403)
    ok('a wrong setup code is refused', (await post('setup', { code: 'nope', passcode: PASS })).status === 401)
    ok('a short passcode is refused', (await post('setup', { code: CODE, passcode: '123' })).status === 400)
    ok('a guessed calendar link finds nothing', (await fetch(`${SITE}/cal/aaaaaaaaaaaaaaaaaaaaaaaa.ics`)).status === 404)
    const page = await fetch(SITE)
    ok('pages carry the security rules', /frame-ancestors 'none'/.test(page.headers.get('content-security-policy') ?? '') && page.headers.get('x-robots-tag')?.includes('noindex'))

    const first = await chromium.launch()
    const clip = await film(first, '0068100084245')
    await first.close()
    browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip}`] })
    const open = async (o) => {
      const c = await browser.newContext({ baseURL: SITE, locale: 'en-CA', timezoneId: 'America/Toronto', permissions: ['camera'], ...o })
      const p = await c.newPage()
      p.setDefaultTimeout(7000)
      pages.push(p)
      p.on('pageerror', (e) => problems.push(String(e)))
      p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && problems.push(m.text()))
      return p
    }
    const part = async (name, f) => {
      console.log(`\n${name}`)
      await f().catch((e) => ok(`${name} ran to the end`, false, String(e).slice(0, 380)))
    }
    const tab = (p, name) => p.getByRole('tab', { name }).click()
    const shot = (p, name) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`) })
    const settle = (p) => p.waitForTimeout(700)

    console.log('\nLaptop: first time')
    const lap = await open({ viewport: { width: 1440, height: 900 } })
    await lap.goto(`/#setup=${CODE}`)
    await lap.getByLabel('Passcode', { exact: true }).fill(PASS)
    await lap.getByLabel('Type it again').fill(PASS)
    await shot(lap, 'setup')
    await lap.getByRole('button', { name: 'Set passcode' }).click()
    await lap.getByLabel('Name for the welcome').fill('Sam')
    await lap.getByLabel('Calories').fill('2800')
    await lap.getByLabel('Protein').fill('180')
    ok('carbs, fat and sugar are worked out', (await lap.getByLabel('Carbs').getAttribute('placeholder')) === '311', await lap.getByLabel('Carbs').getAttribute('placeholder'))
    await shot(lap, 'goals')
    await lap.getByRole('button', { name: 'Save and continue' }).click()
    await lap.getByRole('button', { name: 'Open Empire' }).waitFor()
    await shot(lap, 'device')
    await lap.getByRole('button', { name: 'Open Empire' }).click()
    ok('the welcome uses the name', await until(() => lap.locator('.welcome', { hasText: 'Sam' }).isVisible()))
    ok('the setup link is gone from the address', !lap.url().includes('setup'))
    await lap.locator('.welcome').waitFor({ state: 'detached' })

    console.log('\nLaptop: a day')
    const quick = lap.getByLabel('Add to your schedule')
    const add = async (t) => {
      await quick.fill(t)
      await quick.press('Enter')
    }
    const soon = new Date(Date.now() + 14 * 60_000).toLocaleTimeString('en-US', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '').toLowerCase()
    await add(`call supplier ${soon}`)
    await add('study trading every weekday 7pm for 2h')
    await add('dentist jan 20 at 2:30pm remind me 1 day before')
    await add('gym tomorrow 6am')
    ok('a day picked by adding shows in the schedule', await until(() => lap.locator('.event', { hasText: 'Gym' }).isVisible()))
    await lap.getByRole('checkbox', { name: 'Gym' }).click()
    await lap.getByRole('checkbox', { name: 'Stretch' }).click()
    await tab(lap, /Food/)
    await lap.getByRole('button', { name: '500 ml' }).click()
    await lap.getByRole('button', { name: '250 ml' }).click()
    await lap.getByRole('button', { name: 'Undo' }).click()
    ok('undo takes a drink back', await until(async () => /0\.5 of 3 L/.test(await lap.locator('.water').innerText())), await lap.locator('.water').innerText())
    await lap.getByRole('button', { name: 'Type it in' }).click()
    await lap.getByLabel('Name').fill('Chicken and rice')
    for (const [k, v] of [['Calories', '640'], ['Protein', '52'], ['Carbs', '70'], ['Fat', '14'], ['Sugar', '3']]) await lap.getByLabel(k).fill(v)
    await settle(lap)
    await shot(lap, 'type')
    await lap.getByRole('button', { name: 'Add', exact: true }).last().click()
    await lap.locator('.scroller').getByRole('button', { name: 'Chicken and rice' }).click()
    ok('a saved meal is one tap', await until(async () => /1,280/.test(await lap.locator('.kcal').innerText())), await lap.locator('.kcal').innerText())

    console.log('\nBarcode')
    await lap.getByRole('button', { name: 'Scan' }).click()
    await lap.waitForTimeout(150)
    const read = await until(async () => (await lap.locator('dl.result').isVisible()) || (await lap.getByLabel('Serving size').isVisible()), 20_000)
    ok('the camera reads a barcode', read, await lap.locator('dialog').innerText().catch(() => ''))
    const scanned = await lap.locator('dialog').innerText()
    ok('the food list knows it', /1 serving is/.test(scanned), scanned)
    if (/1 serving is/.test(scanned)) {
      await lap.getByLabel('Servings').fill('2')
      await settle(lap)
      await shot(lap, 'scanned')
      await lap.getByRole('button', { name: 'Add', exact: true }).last().click()
      ok('two servings are logged', await until(async () => /1,4[56]0/.test(await lap.locator('.kcal').innerText())), await lap.locator('.kcal').innerText())
    } else await lap.keyboard.press('Escape')

    console.log('\nPhone')
    const phone = await open({ ...devices['iPhone 15'], defaultBrowserType: undefined })
    await phone.goto('/')
    await phone.getByLabel('Passcode').fill('wrong-one')
    await phone.getByRole('button', { name: 'Open', exact: true }).click()
    ok('a wrong passcode is refused', await until(() => phone.getByText('That’s not the passcode.').isVisible()))
    await shot(phone, 'p-lock')
    await phone.getByLabel('Passcode').fill(PASS)
    await phone.getByRole('button', { name: 'Open', exact: true }).click()
    await phone.getByText('Put Empire on your Home Screen first').waitFor()
    ok('an iPhone is told how to get notifications', true)
    await shot(phone, 'p-device')
    await phone.getByRole('button', { name: 'Open Empire' }).click()
    await phone.locator('.welcome').waitFor({ state: 'detached' })
    await tab(phone, /Food/)
    ok('the phone shows what the laptop logged', await until(async () => /1,4[56]0/.test(await phone.locator('.kcal').innerText())), await phone.locator('.kcal').innerText())
    await phone.getByRole('button', { name: '500 ml' }).click()
    await until(async () => (await (await phone.request.get('/api/me')).json()).signedIn)
    await phone.waitForTimeout(900)
    await lap.evaluate(() => dispatchEvent(new Event('online')))
    ok('a drink on the phone reaches the laptop, and both count', await until(async () => /1 of 3 L/.test(await lap.locator('.water').innerText())), await lap.locator('.water').innerText())

    console.log('\nOffline')
    await phone.evaluate(() => navigator.serviceWorker.ready)
    await until(async () => phone.evaluate(async () => (await (await caches.open((await caches.keys()).find((k) => k !== 'empire-files'))).keys()).length > 6))
    await phone.reload()
    await phone.locator('.welcome').waitFor({ state: 'detached' })
    await phone.context().setOffline(true)
    await phone.reload()
    await phone.locator('.welcome').waitFor({ state: 'detached' })
    await tab(phone, /Food/)
    ok('it opens without internet', await until(async () => /1 of 3 L/.test(await phone.locator('.water').innerText())))
    await phone.getByRole('button', { name: '250 ml' }).click()
    ok('it says it is offline', await until(() => phone.locator('.head .gear[aria-label*="Not synced"]').isVisible()))
    await phone.context().setOffline(false)
    await phone.evaluate(() => dispatchEvent(new Event('online')))
    await phone.waitForTimeout(600)
    await lap.evaluate(() => dispatchEvent(new Event('online')))
    ok('what was added offline arrives later', await until(async () => /1\.25 of 3 L/.test(await lap.locator('.water').innerText())), await lap.locator('.water').innerText())

    console.log('\nFace ID or Touch ID')
    const cdp = await lap.context().newCDPSession(lap)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
    await lap.locator('.nav .gear').click()
    await lap.locator('.options > div', { hasText: 'Open with' }).getByRole('button', { name: 'Turn on' }).click()
    ok('it can be switched on', await until(() => lap.getByText('On. Your passcode still works too.').isVisible()), await lap.locator('.options').innerText())
    await settle(lap)
    await shot(lap, 'settings')
    await lap.getByRole('button', { name: 'Get the private link' }).click()
    const link = await until(() => lap.getByLabel('Private calendar link').inputValue())
    const ics = await (await fetch(link)).text()
    ok('the iPhone calendar link lists the schedule', /SUMMARY:Gym/.test(ics) && /RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR/.test(ics), ics)
    await lap.getByRole('button', { name: 'Make a new one' }).click()
    ok('a new link switches the old one off', await until(async () => (await fetch(link)).status === 404))
    await lap.getByRole('button', { name: 'Lock now' }).click()
    await lap.context().clearCookies()
    await lap.getByRole('button', { name: /Open with/ }).click()
    ok('a face opens the app, and the server agrees', await until(async () => (await lap.locator('.head').isVisible()) && (await (await lap.request.get('/api/me')).json()).signedIn), await lap.locator('body').innerText())
    await lap.locator('.welcome').waitFor({ state: 'detached' })

    console.log('\nReminders')
    wrangler(['d1', 'execute', 'empire', '--local', '--command', `INSERT INTO push_subs VALUES ('http://localhost:8798/phone', '${Buffer.from(await webcrypto.subtle.exportKey('raw', (await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])).publicKey)).toString('base64url')}', '${Buffer.alloc(16, 7).toString('base64url')}', 0), ('http://localhost:8798/gone', '${Buffer.from(await webcrypto.subtle.exportKey('raw', (await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])).publicKey)).toString('base64url')}', '${Buffer.alloc(16, 7).toString('base64url')}', 0)`])
    const minute = async (n) => {
      await fetch(`${SITE}/__scheduled?cron=*+*+*+*+*`)
      await until(async () => pushed.length >= n, 2500)
    }
    await minute(2)
    ok('a phone that is gone is forgotten', !/gone/.test(wrangler(['d1', 'execute', 'empire', '--local', '--json', '--command', 'SELECT endpoint FROM push_subs'])))
    await minute(3)
    await minute(4)
    const calls = pushed.filter((p) => p.url === '/phone')
    ok('the call in 14 minutes is sent again after a failure, then never twice', calls.length === 2 && /^vapid t=/.test(calls[0].auth) && calls[0].enc === 'aes128gcm', { calls, log: log.slice(-600) })

    await part('Calendar', async () => {
    await lap.goto('/#calendar')
    await lap.locator('.month').waitFor()
    await lap.getByLabel('Earlier month').click()
    await lap.getByLabel('Later month').click()
    await lap.getByLabel('Later month').click()
    const study = lap.locator('.grid > button', { hasText: 'Study trading' })
    const before = await study.count()
    await study.nth(1).click()
    await lap.locator('.event', { hasText: 'Study trading' }).getByRole('button').click()
    await settle(lap)
    await shot(lap, 'event')
    await lap.getByLabel('What', { exact: true }).fill('Study trading, short')
    await lap.getByLabel('Starts', { exact: true }).fill('18:00')
    ok('moving the start keeps the length', (await lap.getByLabel('Ends', { exact: true }).inputValue()) === '20:00', await lap.getByLabel('Ends', { exact: true }).inputValue())
    await lap.getByRole('button', { name: 'Save' }).click()
    ok('one day of a repeating event changes alone', (await until(() => lap.locator('.event', { hasText: 'Study trading, short' }).isVisible())) && (await study.count()) === before, await study.count())
    await lap.getByRole('button', { name: 'Undo' }).click()
    ok('undo puts it back', await until(async () => (await lap.locator('.event', { hasText: 'short' }).count()) === 0 && (await lap.locator('.event', { hasText: 'Study trading' }).count()) === 1))
    await lap.locator('.event', { hasText: 'Study trading' }).getByRole('button').click()
    await lap.getByRole('radio', { name: 'Every time' }).click()
    await lap.getByRole('button', { name: 'Delete' }).click()
    ok('every time removes them all', await until(async () => (await study.count()) === 0))
    await lap.getByRole('button', { name: 'Undo' }).click()
    await settle(lap)
    await shot(lap, 'calendar')
    await tab(lap, /Coming up/)
    await settle(lap)
    await shot(lap, 'ahead')

    })
    await part('Health', async () => {
    await lap.goto('/#health')
    await lap.locator('.bars button').nth(4).click()
    await lap.locator('.scroller').getByRole('button', { name: 'Chicken and rice' }).click()
    ok('a day that was missed can be filled in', await until(async () => /640/.test(await lap.locator('.bars button').nth(4).innerText())))
    await lap.getByRole('button', { name: 'Back to today' }).click()
    await settle(lap)
    await shot(lap, 'health')
    await tab(lap, /Habits/)
    await lap.getByRole('checkbox', { name: /^Gym/ }).nth(5).click()
    ok('a streak counts', await until(async () => (await lap.locator('.habits tbody tr', { hasText: 'Gym' }).locator('td').last().innerText()) === '2'))
    await settle(lap)
    await shot(lap, 'habits')
    await tab(lap, /Water/)
    await settle(lap)
    await shot(lap, 'water')
    await tab(lap, /Goals/)
    await settle(lap)
    await shot(lap, 'aims')
    await lap.goto('/#')
    await settle(lap)
    await shot(lap, 'today')

    })
    await part('Phone sizes', async () => {
    await lap.evaluate(() => localStorage.setItem('empire.sky', 'day'))
    for (const [w, h] of [[1100, 760], [820, 1100]]) {
      await lap.setViewportSize({ width: w, height: h })
      for (const a of ['', 'health', 'calendar']) {
        await lap.goto(`/#${a}`)
        await lap.reload()
        await lap.locator('.welcome').click()
        await lap.locator('.welcome').waitFor({ state: 'detached' })
        await settle(lap)
        await shot(lap, `w${w}-${a || 'today'}`)
        const over = await lap.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        ok(`${w} wide, ${a || 'today'}: nothing runs off the side`, over <= 0, over)
      }
    }
    for (const [n, a] of [['p-today', ''], ['p-health', 'health'], ['p-calendar', 'calendar']]) {
      await phone.goto(`/#${a}`)
      await settle(phone)
      await shot(phone, n)
      const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      ok(`${n}: nothing runs off the side`, wide <= 0, wide)
    }
    await phone.goto('/#')
    await tab(phone, /Food/)
    const tank = phone.locator('.water')
    await tank.getByRole('button').first().focus()
    ok('the water tank cannot be scrolled out of place', (await tank.evaluate((e) => (e.scrollTo(0, 99), e.scrollTop))) === 0)
    await phone.goto('/#health')
    await tab(phone, /Week/)
    await settle(phone)
    await shot(phone, 'p-week')
    await tab(phone, /Habits/)
    await settle(phone)
    await shot(phone, 'p-habits')
    await phone.goto('/#calendar')
    await phone.getByRole('button', { name: 'Add to this day' }).click()
    await settle(phone)
    await shot(phone, 'p-event')
    await phone.getByRole('button', { name: 'Close' }).click()
    await phone.goto('/#')
    await phone.locator('.head .gear').click()
    await settle(phone)
    await shot(phone, 'p-settings')
    await phone.getByRole('button', { name: 'Close' }).click()
    await tab(phone, /Food/)
    await phone.getByRole('button', { name: 'Scan' }).click()
    await phone.waitForTimeout(200)
    await shot(phone, 'p-scan')
    await phone.keyboard.press('Escape')

    })
    console.log('\nWrong guesses')
    const codes = []
    for (let i = 0; i < 8; i++) codes.push((await post('login', { passcode: `guess-${i}` })).status)
    ok('guessing is stopped', codes.slice(-2).every((c) => c === 429), codes)
    ok('no errors in the browser', problems.length === 0, problems)
  } catch (e) {
    failed++
    console.error(e, problems)
    for (const [i, p] of pages.entries()) if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `stopped-${i}.png`) }).catch(() => {})
  } finally {
    await browser?.close()
    phoneService.close()
    try { process.kill(-server.pid) } catch {}
    fs.rmSync(TMP, { recursive: true, force: true })
  }
  console.log(`\n${failed ? `${failed} failed` : 'All good'} in ${Math.round((Date.now() - t0) / 1000)} s`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})

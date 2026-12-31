// Checks a built site the way visitors use it. Run through make.sh, or: node check.cjs <dist> desk|phone|calm
const http = require('http'), fs = require('fs'), path = require('path');
let pw; try { pw = require('playwright'); } catch { pw = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright')); }
const { chromium } = pw;
const [dir, kind] = process.argv.slice(2);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.css': 'text/css' };
const S = process.env.SHOTS || dir, ok = (n, v, x = '') => { if (!v) process.exitCode = 1; console.log(v ? 'PASS' : 'FAIL', kind, n, x); };
http.createServer((q, r) => { const u = q.url.split('?')[0]; fs.readFile(path.join(dir, u === '/' ? 'index.html' : decodeURIComponent(u)), (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(u)] || (u === '/' ? 'text/html' : 'application/octet-stream')); r.end(b); }); }).listen(0, async function () {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const phone = kind === 'phone';
  const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1000, height: 640 }, hasTouch: phone, isMobile: phone, reducedMotion: kind === 'calm' ? 'reduce' : 'no-preference' });
  const p = await c.newPage(), bad = [];
  p.on('pageerror', (e) => bad.push(e.message)); p.on('console', (m) => m.type() === 'error' && bad.push(m.text())); p.on('response', (r) => r.status() > 399 && bad.push(r.status() + r.url()));
  await p.goto(`http://localhost:${this.address().port}/?3d`); await p.waitForFunction(() => window.house, null, { timeout: 60000 });
  await p.waitForTimeout(600); if (kind !== 'calm') await p.screenshot({ path: `${S}/${kind}-1-open.png` });
  const settle = () => p.evaluate(() => { for (let i = 0; i < 26; i++) house.tick(performance.now() + i * 60); });
  const to = (s, k = 0) => p.evaluate(([s, k]) => { document.documentElement.style.scrollBehavior = 'auto'; const e = document.querySelector(s); scrollTo(0, e.getBoundingClientRect().top + scrollY + e.offsetHeight * k); }, [s, k]);
  if (kind === 'calm') {
    const beats = await p.locator('.beat').count(); const e = [];
    for (const f of [1.05, 1.5, 1.9]) { await p.evaluate((f) => { const i = Math.floor(f), e = document.querySelectorAll('.beat')[i]; scrollTo(0, e.getBoundingClientRect().top + scrollY + (f - i) * e.offsetHeight); }, f); await p.waitForTimeout(400); e.push(await p.evaluate(() => house.state.open)); }
    ok('has every scene', beats === (JSON.parse(await p.locator('#site-data').textContent()).scenes), beats); ok('front is either shut or open, never mid-swing', e.every((v) => v === 0 || v === 1), JSON.stringify(e));
  } else {
    await to('.explore', .2); await p.waitForTimeout(300); await settle();
    await p.waitForTimeout(400); await p.screenshot({ path: `${S}/${kind}-2-look.png` });
    const yaw = () => p.evaluate(() => house.free.yaw), y0 = await yaw(), box = await p.locator('.explore .pad, .pad').first().boundingBox();
    const cx = (box?.x ?? 0) + (box?.width ?? 800) * .5, cy = 300;
    if (!phone) { await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + 140, cy + 10, { steps: 6 }); await p.mouse.up(); }
    else { const cdp = await c.newCDPSession(p); const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); await t('touchStart', 120, cy); for (let i = 1; i < 8; i++) await t('touchMove', 120 + i * 20, cy); await t('touchEnd'); await p.waitForTimeout(200); const yt = await yaw(); ok('touch drag turns the house', Math.abs(yt - y0) > 8, `${y0.toFixed(1)} -> ${yt.toFixed(1)}`);
      const s0 = await p.evaluate(() => scrollY); await t('touchStart', 200, 420); for (let i = 1; i < 9; i++) await t('touchMove', 200, 420 - i * 25); await t('touchEnd'); await p.waitForTimeout(400); ok('swiping up still scrolls the page', (await p.evaluate(() => scrollY)) - s0 > 60); await to('.explore', .2); }
    if (phone) { const cdp = await c.newCDPSession(p), t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); await settle(); const y2 = await yaw(); await t('touchStart', 230, 235); for (let i = 1; i < 8; i++) await t('touchMove', 230 - i * 16, 236); await t('touchEnd'); await p.waitForTimeout(250); const y3 = await yaw(); ok('touch drag from empty stage', Math.abs(y3 - y2) > 8, `${y2.toFixed(1)} -> ${y3.toFixed(1)}`);
      await p.evaluate(() => { house.free.yaw = 0; }); await settle(); const pin = await p.locator('.pins button.is-on').first().boundingBox(); await p.touchscreen.tap(pin.x + pin.width / 2, pin.y + pin.height / 2); await p.waitForTimeout(300); ok('tapping a marker opens its card', await p.locator('.card [data-ask]').isVisible()); await p.locator('.back').click(); await p.waitForTimeout(300); }
    await p.waitForTimeout(200); const y1 = await yaw(); if (!phone) ok('drag turns the house', Math.abs(y1 - y0) > 8, `${y0.toFixed(1)} -> ${y1.toFixed(1)}`);
    for (const [k, f] of [['night', () => house.free.day], ['pipes', () => house.free.xray], ['open', () => house.free.open]]) {
      const a = await p.evaluate(f); await p.locator(`[data-tool="${k}"]`).click(); const z = await p.evaluate(f), pr = await p.locator(`[data-tool="${k}"]`).getAttribute('aria-pressed'); ok(`${k} button`, a !== z, `${a} -> ${z} pressed=${pr}`);
      if (k === 'night') { await settle(); await p.waitForTimeout(400); await p.screenshot({ path: `${S}/${kind}-3-evening.png` }); }
      await p.locator(`[data-tool="${k}"]`).click();
    }
    await p.locator('.picks [data-id]').first().click(); await p.waitForTimeout(300); const ask = p.locator('.card [data-ask]'); const id = await ask.getAttribute('data-ask'); await settle(); await ask.click(); await p.waitForTimeout(900);
    ok('"Ask about this" fills the form', (await p.locator('#f-service').inputValue()) !== '', `${id} -> ${await p.locator('#f-service').inputValue()}`);
    const btn = p.locator('form button[type="submit"], form button').last(); await btn.click(); ok('empty form is refused', await p.evaluate(() => !document.querySelector('form').checkValidity()));
    if (await p.locator('form[data-done]').count()) {                    // answered here, so the owner gets no test request
      let got = '', good = false; const to = await p.locator('form[data-done]').getAttribute('action'), status = p.locator('[data-form-status]');
      await p.route(to, (r) => { got = r.request().postData() || ''; return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: { success: good } }); });
      await p.locator('#f-name').fill('Dana'); await p.locator('#f-phone').fill('2505550188'); await btn.click();
      await p.waitForFunction(() => /didn’t send/.test(document.querySelector('[data-form-status]').innerText), null, { timeout: 5000 }).catch(() => {});
      ok('says so when a request fails, and keeps what was typed', /didn’t send/.test(await status.innerText()) && (await p.locator('#f-name').inputValue()) === 'Dana', await status.innerText());
      good = true; await btn.click(); await p.waitForFunction(() => /got it/.test(document.querySelector('[data-form-status]').innerText), null, { timeout: 5000 }).catch(() => {});
      ok('sends the request', /got it/.test(await status.innerText()) && got.includes('2505550188') && !got.includes('thanks.html'), await status.innerText());
    }
    else {
      await p.locator('#f-name').fill('Test Person'); await p.locator('#f-phone').fill('555 010 0199'); await btn.click(); await p.waitForTimeout(300);
      ok('sample form says nothing was sent', /nothing was sent/.test(await p.locator('[data-form-status]').innerText()));
    }
  }
  if (kind === 'desk') for (const [w, h] of [[700, 850], [760, 850], [900, 850], [1024, 768]]) {   // half-size windows and tablets
    await p.setViewportSize({ width: w, height: h }); await to('.explore', .2); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ tall: Math.max(...[...document.querySelectorAll('.tools button')].map((b) => b.offsetHeight)), wide: document.documentElement.scrollWidth - innerWidth })); ok(`the house buttons keep their shape at ${w} by ${h}`, r.tall > 30 && r.tall < 70 && r.wide <= 0, JSON.stringify(r)); }
  ok('no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok('no errors', !bad.length, bad.slice(0, 3).join(' | '));
  await b.close(); process.exit();
});

// Renders the still pictures a client's site needs: the first image visitors see while the 3D
// loads, the fallbacks for browsers without WebGL, and the photos lower down the page.
//   node templates/home-services/model/stills.mjs clients/demo-plumber/dist <output dir> [name ...]
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }

const [dist, out, ...only] = process.argv.slice(2), root = resolve(dist);
const type = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.css': 'text/css' };
const server = createServer(async (q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]); if (p === '/blank') { r.setHeader('content-type', 'text/html'); return r.end('<body style="margin:0"><canvas></canvas>'); }
  try { const f = await readFile(join(root, p)); r.setHeader('content-type', type[extname(p)] || 'application/octet-stream'); r.end(f); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const port = await new Promise((k) => server.on('listening', () => k(server.address().port)));
const data = JSON.parse((await readFile(join(root, 'index.html'), 'utf8')).match(/id="site-data">([^]*?)<\/script>/)[1]);
const JOBS = {
  dusk: [1600, 1000, 0.34], street: [1600, 1000, 1.03], heater: [1600, 1000, 2.34], kitchen: [1600, 1000, 3.34], heating: [1600, 1000, 4.34], bathroom: [1600, 1000, 5.34], drains: [1600, 1000, 6.34], morning: [1600, 1000, 7.34],
  whole: [1600, 1000, { shot: 'whole', open: 1, day: 1 }], valve: [1200, 1200, { shot: 'valve', open: 1, day: 0 }], van: [1920, 920, { shot: 'van', open: 0, day: 1 }], night: [1600, 1000, { shot: 'night', open: 0, day: 0 }],
  sink: [1600, 1000, { shot: 'sink', open: 1, day: 0 }], back: [1600, 1000, { shot: 'whole', open: 1, day: 1, yaw: 150, pitch: 12 }],
};
await mkdir(out, { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1200 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.text().slice(0, 400))); page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto(`http://localhost:${port}/blank`);
await page.evaluate(async (d) => {
  const { scene } = await import('/scene.js');
  window.S = await scene(document.querySelector('canvas'), { ...d, steps: ['dusk', 'street', 'heater', 'kitchen', 'heating', 'bathroom', 'drains', 'morning'], capture: true, dpr: 1, small: false });
}, data.house);
for (const [name, [w, h, what]] of Object.entries(JOBS)) {
  if (only.length ? !only.includes(name) : name === 'back') continue;
  const b64 = await page.evaluate(async ({ w, h, what, over }) => {
    const c = document.querySelector('canvas'); c.style.cssText = `width:${w}px;height:${h}px`; S.size();
    if (typeof what === 'number') S.film(what); else { Object.assign(S.free, { yaw: 0, pitch: 0, zoom: 1, xray: 0 }, what); S.explore(); }
    let n = 9000; for (let i = 0; i < 3; i++) S.tick(n += 900);
    const k = document.createElement('canvas'); k.width = w; k.height = h; const x = k.getContext('2d'), g = x.createLinearGradient(0, 0, 0, h);
    (S.state.day > .5 ? [[0, '#a9c6d4'], [.48, '#d3e2e6'], [1, '#f0efe8']] : [[0, '#122531'], [.46, '#28475a'], [.78, '#6f7f86'], [1, '#c08a69']]).forEach((s) => g.addColorStop(...s));
    x.fillStyle = g; x.fillRect(0, 0, w, h); x.drawImage(c, 0, 0, w, h);
    return k.toDataURL('image/webp', .84).split(',')[1];
  }, { w, h, what });
  await writeFile(join(out, `still-${name}.webp`), Buffer.from(b64, 'base64')); console.log(name);
}
console.log(await page.evaluate(() => S.stats()));
await browser.close(); server.close();

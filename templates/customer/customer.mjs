// The steps for one customer. Their details live in a separate private folder, never in this repository.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, cpSync, rmSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes, createHmac } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { site as draftSite, line as draftLine, e164, host } from './draft.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..'), wrangler = join(root, 'templates/missed-call/node_modules/.bin/wrangler');
const home = resolve(process.env.CUSTOMERS || join(root, '../trades-customers')), OURS = 'trades-line.workers.dev';
const stop = (t) => { console.error(t); process.exit(1); };
const [cmd, who, ...rest] = process.argv.slice(2), flag = (k) => rest.includes(`--${k}`), val = (k) => { const i = rest.indexOf(`--${k}`); return i < 0 ? '' : rest[i + 1] || ''; };
if (!relative(root, home).startsWith('..')) stop('Customer details can’t be kept inside this public repository.');
if (!existsSync(join(home, 'me.json'))) stop(`No private customer folder at ${home}. Clone it there, or set CUSTOMERS.`);
const load = (f) => JSON.parse(readFileSync(f, 'utf8')), save = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);
const slug = (t) => String(t || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const dir = join(home, 'customers', slug(who) || '-'), file = join(dir, 'customer.json'), today = new Date().toISOString().slice(0, 10);
const mark = (k) => { const c = load(file); c.done[k] = today; save(file, c); };                    // read again first: another step may have just finished
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Cloudflare
async function cf(path, { method = 'GET', body, raw } = {}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, { method, body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body), headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, ...(body && !(body instanceof Uint8Array) && { 'Content-Type': 'application/json' }) } });
  if (raw) return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  const d = await r.json(); if (!d.success) throw new Error(`Cloudflare: ${d.errors?.map((e) => e.message).join(', ') || r.status}`); return d.result;
}
const account = async () => { const own = load(join(home, 'me.json')).cloudflare; if (own) return own; const l = await cf('/accounts'); return l.length === 1 ? l[0].id : stop('Several Cloudflare accounts are open to us. Put ours in me.json as "cloudflare".'); };
const store = async (make) => { const a = await account(), l = await cf(`/accounts/${a}/storage/kv/namespaces?per_page=100`); const n = l.find((x) => x.title === 'customer-form') || (make && await cf(`/accounts/${a}/storage/kv/namespaces`, { method: 'POST', body: { title: 'customer-form' } })); return n ? { id: n.id, at: `/accounts/${a}/storage/kv/namespaces/${n.id}` } : stop('The customer form isn’t online yet. Run: customer.sh form'); };
/** Runs wrangler beside the files, never inside them: it leaves its own notes, with the account's name, where it runs. */
function run(args, { input, cwd = mkdtempSync(join(tmpdir(), 'cf-')), env = {} } = {}) {
  const r = spawnSync(wrangler, args, { cwd, input, encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', ...env } });
  if (r.status) stop(`Cloudflare refused: ${(r.stderr + r.stdout).split('\n').filter((l) => /error|\[code/i.test(l)).slice(0, 4).join(' ') || 'no reason given'}`); return r.stdout;
}
const publish = (name, from, more, env) => {
  const work = mkdtempSync(join(tmpdir(), 'site-')); cpSync(from, join(work, 'pages'), { recursive: true });
  if (more.review) writeFileSync(join(work, 'pages/_headers'), '/*\n  X-Robots-Tag: noindex\n  X-Content-Type-Options: nosniff\n'); else writeFileSync(join(work, 'pages/_headers'), '/*\n  X-Content-Type-Options: nosniff\n');
  if (readdirSync(join(work, 'pages'), { recursive: true }).some((f) => /(^|\/)\./.test(f))) stop('Hidden files would be published.');
  const { review, ...conf } = more; save(join(work, 'wrangler.json'), { name, compatibility_date: '2026-09-01', preview_urls: false, assets: { directory: './pages' }, ...conf }); run(['deploy'], { cwd: work, env }); rmSync(work, { recursive: true });
};
const answers = async (url, test) => { for (let i = 0; i < 20; i++) { const r = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } }).catch(() => null); if (r?.ok && test(await r.text(), r)) return true; await sleep(2500); } return false; };

const steps = {
  /** Puts the customer form online. Once, and again after changing it. */
  async form() {
    const { id } = await store(true), work = mkdtempSync(join(tmpdir(), 'form-')); cpSync(join(here, 'form'), work, { recursive: true });
    const conf = JSON.parse(readFileSync(join(work, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')); rmSync(join(work, 'wrangler.jsonc')); save(join(work, 'wrangler.json'), { ...conf, kv_namespaces: [{ binding: 'INTAKE', id }] });
    run(['deploy'], { cwd: work }); console.log(`Customer form is online at customer-form.${OURS}. Each customer gets their own link from "new".`);
  },
  /** customer.sh new "Company" --contact "Name" --us|--ca --site --assistant */
  async new() {
    const buys = ['site', 'assistant'].filter(flag); if (!slug(who) || !buys.length || flag('us') === flag('ca')) stop('Use: customer.sh new "Company" --contact "Name" --us (or --ca) --site --assistant');
    if (existsSync(file)) stop(`${dir} is already there.`);
    const c = { name: who, contact: val('contact'), country: flag('ca') ? 'ca' : 'us', buys, token: randomBytes(18).toString('base64url'), done: { started: today } }, { at } = await store();
    await cf(`${at}/values/c:${c.token}?expiration_ttl=${90 * 86400}`, { method: 'PUT', body: new TextEncoder().encode(JSON.stringify({ name: c.name, buys })) });
    mkdirSync(dir, { recursive: true }); save(file, c); await steps.agreement();
    console.log(`Form link to send them: https://customer-form.${OURS}/${c.token}`);
  },
  /** Fills in the agreement and saves it as a PDF. */
  async agreement() {
    const c = load(file), me = load(join(home, 'me.json')), usd = c.country === 'us', fill = { ...me, ...me.prices, business: c.name, contact: c.contact || '', money: usd ? 'US dollars' : 'Canadian dollars', date: new Date().toLocaleDateString('en-US', { dateStyle: 'long' }) };
    const esc = (t) => String(t).replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
    const page = readFileSync(join(home, 'agreement.html'), 'utf8').replace(/<!--if (\w+)-->([\s\S]*?)<!--end-->/g, (_, k, t) => (c.buys.includes(k) ? t : '')).replace(/\{\{(\w+)\}\}/g, (_, k) => (fill[k] === undefined ? stop(`agreement.html asks for ${k}, which isn’t in me.json.`) : esc(fill[k])));
    const { chromium } = createRequire(import.meta.url)('playwright'), b = await chromium.launch(), p = await b.newPage(); await p.setContent(page, { waitUntil: 'load' });
    await p.pdf({ path: join(dir, 'agreement.pdf'), format: 'Letter', printBackground: true, preferCSSPageSize: true }); await b.close(); console.log(`Agreement to send them: ${join(dir, 'agreement.pdf')}`);
    const pay = me.pay?.[c.country]; for (const [k, what] of [['site', 'Website, half now and half before it goes live'], ['assistant', 'Assistant, monthly']]) if (pay?.[k] && c.buys.includes(k)) console.log(`${what}: ${pay[k]}`);
  },
  /** Brings in what they sent and drafts their site and assistant settings. */
  async pull() {
    const c = load(file), { at } = await store(), get = (k) => cf(`${at}/values/${encodeURIComponent(k)}`, { raw: true }), got = await get(`a:${c.token}`);
    if (!got) stop(`${c.name} hasn’t sent the form yet.`);
    const a = JSON.parse(new TextDecoder().decode(got)), pics = join(dir, 'photos'); mkdirSync(pics, { recursive: true });
    const fetchPic = (kind) => async (p, i) => { const b = /^[a-z0-9]{8}$/.test(p.id) && await get(`p:${c.token}:${p.id}`); if (!b) return null; const f = `${kind}${kind === 'logo' ? '' : `-${i + 1}`}.${b[0] === 0xff ? 'jpg' : 'png'}`; writeFileSync(join(pics, f), b); return { ...p, file: f }; };
    for (const k of ['logo', 'photos']) { const asked = (a[k] || []).slice(0, 12); a[k] = (await Promise.all(asked.map(fetchPic(k === 'logo' ? 'logo' : 'work')))).filter(Boolean); if (a[k].length < asked.length) console.log(`${asked.length - a[k].length} photo(s) didn’t arrive. Ask for them again.`); }
    save(join(dir, 'answers.json'), a); c.done.form = a.sent.slice(0, 10); if (c.buys.includes('assistant') && e164(a.line)) c.line = e164(a.line); if (host(a.domain)) c.domain ||= host(a.domain); save(file, c);
    const keep = (f, v) => { if (existsSync(join(dir, f)) && !flag('fresh')) return console.log(`${f} is already there and was left alone (--fresh replaces it).`); save(join(dir, f), v); }, need = [];
    if (c.buys.includes('site')) { const d = draftSite(load(join(root, 'clients/demo-plumber/site.json')), a, { assistant: c.buys.includes('assistant') }); keep('site.json', d.site); need.push(...d.missing); d.notes.forEach((n) => console.log(`- ${n}`)); }
    if (c.buys.includes('assistant')) { const d = draftLine(a, c.country, c.line); keep('clients.json', d.clients); need.push(...d.missing); }
    console.log(need.length ? `Still missing: ${need.join('; ')}.` : 'Nothing is missing.');
  },
  /** Builds and checks the site, then puts it at a private-ish review link; --live puts it on their own address. */
  async site() {
    const c = load(file), s = load(join(dir, 'site.json')), name = slug(who);
    if (!flag('live')) {
      const draft = !s.form.key; if (draft) { console.log('No key for quote requests yet: the review copy’s form won’t send.'); }
      const build = mkdtempSync(join(tmpdir(), 'build-')); save(join(build, 'site.json'), draft ? { ...s, url: s.url || `https://${name}.${OURS}/`, form: { action: 'https://form-not-ready.invalid/' } } : { ...s, url: s.url || `https://${name}.${OURS}/` }); if (existsSync(join(dir, 'photos'))) cpSync(join(dir, 'photos'), join(build, 'photos'), { recursive: true });
      try { execFileSync(join(root, 'templates/home-services/make.sh'), [build, join(dir, 'shots')], { stdio: 'inherit' }); } catch { stop('Fix what failed above first. Nothing was published.'); }
      rmSync(join(dir, 'dist'), { recursive: true, force: true }); cpSync(join(build, 'dist'), join(dir, 'dist'), { recursive: true });
      publish(`${name}-review`, join(dir, 'dist'), { workers_dev: true, review: true }); const url = `https://${name}-review.${OURS}`;
      if (!(await answers(url, (t, r) => t.includes('id="site-data"') && /noindex/.test(r.headers.get('x-robots-tag') || '')))) stop(`${url} isn’t answering yet. Check it in a minute.`);
      mark('review'); return console.log(`Review link to send them (hidden from search): ${url}`);
    }
    if (!s.form.key) stop('Not yet: quote requests have nowhere to go. Add form.key to site.json, then run "site" again.');
    if (!existsSync(join(dir, 'dist/index.html')) || !readFileSync(join(dir, 'dist/index.html'), 'utf8').includes(s.form.key)) stop('Run "site" without --live first, so the finished copy has been built and checked.');
    const d = host(s.url), zone = (await cf(`/zones?name=${d}`))[0]; if (!zone) stop(`We can’t see ${d} in Cloudflare. The owner adds it to their own free account and invites us (see README.md).`);
    if (zone.status !== 'active') stop(`${d} isn’t switched to Cloudflare yet (it’s ${zone.status}). The owner changes the nameservers where they bought it: ${zone.name_servers?.join(' and ')}`);
    const dns = await cf(`/zones/${zone.id}/dns_records?per_page=100`), web = dns.filter((r) => ['A', 'AAAA', 'CNAME'].includes(r.type) && [d, `www.${d}`].includes(r.name)), mail = dns.filter((r) => r.type === 'MX');
    console.log(mail.length ? `Their email settings are there (${mail.length}) and won’t be touched.` : `There are no email settings on ${d}. If they use email at this address, stop and add those first.`);
    if ((web.length || !mail.length) && !flag('yes')) stop(`${web.length ? `This replaces what ${d} shows now: ${web.map((r) => `${r.name} ${r.type} ${r.content}`).join(', ')}. ` : ''}Run again with --yes once that’s right.`);
    publish(name, join(dir, 'dist'), { workers_dev: false, routes: [d, `www.${d}`].map((pattern) => ({ pattern, custom_domain: true })) }, { CLOUDFLARE_ACCOUNT_ID: zone.account.id });
    if (!(await answers(`https://${d}`, (t, r) => t.includes(s.form.key) && !r.headers.get('x-robots-tag')))) stop(`Published, but https://${d} isn’t answering yet. New addresses can take a while, so check again soon.`);
    mark('live'); console.log(`Live at https://${d}. Send one real quote request and check the owner gets it.`);
  },
  /** Starts their own copy of the assistant. --connect joins it to their Twilio number once the keys are in. */
  async assistant() {
    const c = load(file), name = `missed-call-${slug(who)}`, url = `https://${name}.${OURS}`; if (val('line')) { c.line = e164(val('line')) || stop('That isn’t a full phone number.'); save(file, c); const a = load(join(dir, 'answers.json')); save(join(dir, 'clients.json'), draftLine(a, c.country, c.line).clients); }
    const clients = load(join(dir, 'clients.json')), [number, x] = Object.entries(clients)[0]; if (!e164(number)) stop('Their Twilio number isn’t known yet. Run again with --line "+1…" once they’ve bought it.'); if (!x.ownerMobile) stop('clients.json needs ownerMobile, the cell that gets the texts.');
    const secrets = (v) => run(['secret', 'bulk', '--name', name], { input: JSON.stringify(v) });
    if (!flag('connect')) {
      run(['deploy', '--name', name], { cwd: join(root, 'templates/missed-call') }); secrets({ CLIENTS: JSON.stringify(clients) }); const a = await account();
      return console.log(`Their assistant is ready for its keys. In their Twilio account, copy the Account SID and Auth Token, and add them here as secrets named TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN:\nhttps://dash.cloudflare.com/${a}/workers/services/view/${name}/production/settings\nThen run: customer.sh assistant "${c.name}" --connect`);
    }
    const key = randomBytes(32).toString('hex'), sign = createHmac('sha1', key).update('setup').digest('base64'); secrets({ CLIENTS: JSON.stringify(clients), SETUP_KEY: key }); let r;
    try { for (let i = 0; i < 15 && !r?.ok; i++) { await sleep(2000); r = await fetch(`${url}/setup`, { method: 'POST', headers: { 'X-Setup': sign } }).catch(() => null); } } finally { secrets({ SETUP_KEY: null }); }
    if (!r?.ok) stop('The assistant didn’t answer. Try again in a minute.'); const { lines } = await r.json(); lines.forEach((l) => console.log(`${l.ok ? 'OK ' : 'NOT YET '} ${l.text}`));
    if (lines.every((l) => l.ok)) { mark('connected'); console.log(`Now make the test calls to ${number} in README.md before their phone is forwarded.`); }
  },
  /** customer.sh done "Company" paid|signed|tested|forwarded */
  async done() { const c = load(file), k = rest[0]; if (!['signed', 'paid', 'tested', 'forwarded'].includes(k)) stop('Use one of: signed, paid, tested, forwarded'); mark(k); console.log(`${c.name}: ${k}.`); },
  /** Where everyone is. */
  async status() {
    const all = existsSync(join(home, 'customers')) ? readdirSync(join(home, 'customers')).filter((n) => existsSync(join(home, 'customers', n, 'customer.json'))) : []; if (!all.length) return console.log('No customers yet.'); const { at } = await store();
    for (const n of all) { const c = load(join(home, 'customers', n, 'customer.json')), sent = c.done.form || (c.token && await cf(`${at}/values/a:${c.token}`, { raw: true })), order = ['signed', 'paid', 'form', ...(c.buys.includes('site') ? ['review', 'live'] : []), ...(c.buys.includes('assistant') ? ['connected', 'tested', 'forwarded'] : [])]; const left = order.filter((k) => !c.done[k] && !(k === 'form' && sent)); console.log(`${c.name}: ${left.length ? `next is ${left[0]}${left[1] ? ` (then ${left.slice(1).join(', ')})` : ''}` : 'all done'}${sent && !c.done.form ? '. They’ve sent the form: run "pull".' : ''}`); }
  },
  /** Takes their form link, answers and review copy offline. Their folder stays. --assistant also switches that off. */
  async off() {
    const c = load(file), { at } = await store(), a = await account(), keys = [`c:${c.token}`, `a:${c.token}`, ...(await cf(`${at}/keys?prefix=${encodeURIComponent(`p:${c.token}:`)}`)).map((k) => k.name)];
    await cf(`${at}/bulk/delete`, { method: 'POST', body: keys }); const gone = [`${slug(who)}-review`, ...(flag('assistant') ? [`missed-call-${slug(who)}`] : [])], there = (await cf(`/accounts/${a}/workers/scripts`)).map((x) => x.id);
    for (const n of gone.filter((x) => there.includes(x))) await cf(`/accounts/${a}/workers/scripts/${n}?force=true`, { method: 'DELETE' }); console.log(`Offline: form link and answers, ${gone.join(', ')}. The folder is still in ${dir}.`);
  },
};
if (!steps[cmd]) stop(`Use: customer.sh ${Object.keys(steps).join(' | ')}`);
if (!['form', 'new', 'status'].includes(cmd) && !existsSync(file)) stop(`No customer called "${who}" in ${home}.`);
// everything of ours goes on our own account, even when the key can reach customers' accounts too
if (cmd !== 'agreement' && cmd !== 'done') process.env.CLOUDFLARE_ACCOUNT_ID = await account();
await steps[cmd]().catch((e) => stop(e.message));

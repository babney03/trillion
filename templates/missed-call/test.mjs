// Runs the real code in Cloudflare's own engine with a stand-in for the phone company. Nothing is sent or called.
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as flow from './flow.js';

let bad = 0, n = 0; const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)); } };
const TOKEN = 'test-token', LINE = '+12505550142', OWNER = '+12505550100', SHOP = '+12505550111', URL0 = 'https://missed-call.example.workers.dev';
const clients = { [LINE]: { business: 'Cedar Valley Plumbing & Heating', trade: 'plumbing', ownerMobile: OWNER, businessPhone: SHOP, language: 'en-CA' } }, c = clients[LINE];

// --- gas and danger: nothing doubtful may count as safe
for (const t of ['I smell gas', 'there’s a gas leak', 'it smells like rotten eggs', 'strong smell of gas in the basement', 'the stove is on fire', 'the carbon monoxide alarm is going off', 'gas smell in the kitchen']) ok('danger: ' + t, flow.danger(t) === 'yes', flow.danger(t));
for (const t of ['I don’t know I smell gas', 'my gas water heater is leaking', 'I don’t smell gas', 'the gas line is hissing', 'not sure if it’s a gas leak', 'install a carbon monoxide detector']) ok('asks: ' + t, flow.danger(t) === 'ask', flow.danger(t));
for (const t of ['burst pipe under the sink', 'my gas furnace won’t start', 'drain smells bad', 'need a quote for a gas fireplace']) ok('fine: ' + t, flow.danger(t) === '', flow.danger(t));
const talk = (lines, from = '+12505550188') => { let r = flow.start(c, from); for (const x of lines) r = flow.reply(c, r.state, ...[x].flat()); return r; };
for (const t of ['yes', 'I’m not sure', 'maybe', 'no but it smells funny', 'I don’t know', 'a little bit', 'what', 'I think so']) ok('gas answer is danger: ' + t, talk(['my gas water heater is leaking', t]).state.danger === true);
for (const t of ['no', 'nope', 'no I don’t', 'um no']) ok('gas answer is safe: ' + t, talk(['my gas water heater is leaking', t]).state.step === 'check');
ok('danger later in the call', talk(['clogged drain', 'no', 'Sam, and I smell gas']).state.danger === true);

// --- the conversation
const full = talk(['Burst pipe under the kitchen sink', 'no it’s still running', 'My name is Dana', 'yes', '12 Mill Road, Northfield', 'today please']);
ok('full call', full.end && flow.ownerText(c, full.state) === 'URGENT. Dana, (250) 555-0188. Burst pipe under the kitchen sink, water still running. 12 Mill Road, Northfield. When: today please.', flow.ownerText(c, full.state));
ok('won’t stop means running', talk(['leak', 'it won’t stop']).state.now === 'yes'); ok('stopped', talk(['leak', 'yes it stopped']).state.now === 'no'); ok('not sure is noted', talk(['leak', 'not sure']).state.note === 'not sure');
ok('typed number', talk(['leak', 'no', 'Sam', ['', '2505550177']]).state.phone === '+12505550177'); ok('short number asked again', talk(['leak', 'no', 'Sam', ['', '25055']]).state.retype === true);
ok('hidden number asks', talk(['leak', 'no', 'Sam'], 'anonymous').say.includes('best number to call you back')); ok('shop’s own number is not the caller', talk([], SHOP).state.phone === '');
const human = talk(['can I talk to a real person', 'yes']); ok('asks for a person', human.end && flow.urgent(human.state) && /Asked for a person/.test(flow.ownerText(c, human.state)));
ok('person asked after number is known', talk(['leak', 'no', 'Sam', 'yes', 'just let me speak to someone']).end);
ok('silence ends', talk(['', '']).state.outcome === 'silent'); let s = flow.start(c, '+12505550188'), k = 0; while (!s.end && k++ < 40) s = flow.reply(c, s.state, 'mumble mumble'); ok('always ends', s.end && k < 14, k);
for (const t of [flow.textBack(c), flow.textReply(c, 'hi'), flow.textReply(c, 'I smell gas')]) ok('plain letters, up to 2 texts', /^[\x20-\x7e]*$/.test(t) && t.length <= 306, [t.length, t]);

// --- the phone line
let sent = [], fail = () => false;
const engine = (more) => new Miniflare(convertV4MiniflareOptions({
  modules: ['worker.js', 'flow.js'].map((path) => ({ type: 'ESModule', path, contents: readFileSync(new URL(path, import.meta.url), 'utf8') })),
  compatibilityDate: '2026-09-01', durableObjects: { CALLS: { className: 'Call', useSQLite: true } },
  bindings: { TWILIO_ACCOUNT_SID: 'ACtest', RETRY_MS: 400, CLIENTS: JSON.stringify(clients), ...more },
  outboundService: async (q) => { if (/setup-/.test(q.headers.get('Authorization') && atob(q.headers.get('Authorization').slice(6)))) return twilioSetup(q); const f = Object.fromEntries(new URLSearchParams(await q.text())), kind = q.url.split('/').pop().replace('.json', ''); if (fail(kind, f)) return new Response('{}', { status: 400 }); sent.push({ kind, ...f }); return new Response('{}', { status: 201 }); },
}));
const mf = engine({ TWILIO_AUTH_TOKEN: TOKEN });
const sign = (u, f, t = TOKEN) => createHmac('sha1', t).update(u + Object.keys(f).sort().map((x) => x + f[x]).join('')).digest('base64');
const post = async (path, f, sig) => { const u = URL0 + path, r = await mf.dispatchFetch(u, { method: 'POST', body: new URLSearchParams(f).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': sig ?? sign(u, f) } }); return { status: r.status, text: await r.text() }; };
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms)), take = async () => { await wait(); const x = sent; sent = []; return x; };
const call = async (id, lines, from = '+12505550188') => { const b = { CallSid: id, From: from, To: LINE }; let r = await post('/voice', b); for (const x of lines) r = await post('/turn', { ...b, SpeechResult: x }); return r; };
const hang = (id) => post('/status', { CallSid: id, CallStatus: 'completed', To: LINE });

ok('matches Twilio’s published signature', sign('https://mycompany.com/myapp.php?foo=1&bar=2', { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' }, '12345') === 'RSOYDt4T1cUTdK1PDd93/VVr8B8=');
const empty = engine({}); for (const key of ['', 'undefined']) ok('no key saved yet: refuses everyone', (await empty.dispatchFetch(URL0 + '/voice', { method: 'POST', body: 'To=1', headers: { 'X-Twilio-Signature': createHmac('sha1', key).update(URL0 + '/voiceTo1').digest('base64') } })).status === 403); await empty.dispose();
ok('unsigned refused', (await post('/voice', { To: LINE }, '')).status === 403); ok('wrong signature refused', (await post('/voice', { To: LINE }, sign(URL0 + '/voice', { To: LINE }, 'x'))).status === 403);
let r = await post('/voice', { CallSid: 'A', From: '+12505550188', To: LINE }); ok('answers', r.text.includes('Cedar Valley Plumbing &#38; Heating') && r.text.includes('<Gather') && r.text.includes('en-CA'), r.text);
ok('own call back to us is rejected', (await post('/voice', { CallSid: 'B', From: LINE, To: LINE })).text.includes('<Reject/>')); ok('unknown line', (await post('/voice', { CallSid: 'C', From: '+12505550188', To: '+12505550999' })).text.includes('set up yet'));

r = await call('D', ['Burst pipe', 'yes', 'Dana', 'yes', '12 Mill Road', 'now']); await hang('D'); await hang('D'); let x = await take();
ok('urgent: one text and one ring', r.text.includes('<Hangup/>') && x.length === 2 && x[0].kind === 'Messages' && x[0].To === OWNER && x[1].kind === 'Calls' && x[1].To === OWNER, x);
await call('E', ['Tap drips', 'no', 'Sam', 'yes', '4 Oak St', 'next week']); await hang('E'); x = await take(); ok('not urgent: text only', x.length === 1 && x[0].kind === 'Messages' && x[0].Body.startsWith('Missed call. Sam'), x);
await call('F', ['Tap drips', 'no']); await hang('F'); x = await take(); ok('hung up midway: owner still told', x.length === 1 && x[0].Body.includes('Hung up before finishing'), x);
await call('G', [], '+12505550177'); await hang('G'); x = await take(); ok('hung up at once: owner told, caller texted', x.length === 2 && x[1].To === '+12505550177' && x[1].Body.includes('Reply STOP'), x);
await call('H', [], '+12505550177'); await hang('H'); x = await take(); ok('caller not texted twice', x.length === 1 && x[0].To === OWNER, x);
await call('I', [], SHOP); await hang('I'); x = await take(); ok('never texts the shop back', x.length === 1 && x[0].To === OWNER, x);
await call('J', ['I smell gas']); x = await take(); ok('gas: told before the caller even hangs up', x.length === 2 && x[0].Body.startsWith('URGENT, POSSIBLE GAS'), x);

fail = (kind) => kind === 'Messages'; await call('K', ['Tap drips', 'no', 'Sam', 'yes', '4 Oak St', 'next week']); x = await take(); ok('text refused: rings instead', x.length === 1 && x[0].kind === 'Calls' && x[0].Twiml.includes('Tap drips'), x); fail = () => false;
await call('L', ['Tap drips', 'no', 'Sam', 'yes', '4 Oak St', 'next week']); x = await take(); const cb = new URL(x[0].StatusCallback); const late = () => post(cb.pathname + cb.search, { MessageStatus: 'undelivered' }); await late(); await late(); x = await take(); ok('text blocked later: rings once', x.length === 1 && x[0].kind === 'Calls', x);

fail = () => true; await call('N', ['Tap drips', 'no', 'Sam', 'yes', '4 Oak St', 'next week']); await wait(); fail = () => false; const none = await take(); await wait(3500); x = await take(); ok('nothing got through: tries again until it does, once', none.length === 0 && x.length === 1 && x[0].kind === 'Messages' && x[0].Body.includes('Tap drips'), [none, x]);
await call('O', ['Tap drips', 'no', 'Sam', 'yes', '4 Oak St', 'next week']); const o = new URL((await take())[0].StatusCallback); fail = (kind) => kind === 'Calls'; await post(o.pathname + o.search, { MessageStatus: 'failed' }); await wait(1300); fail = () => false; x = await take(); ok('blocked late and ring failed: sent again', x.length === 1 && x[0].Body.includes('Tap drips'), x);

const text = (id, Body, more = {}) => post('/sms', { MessageSid: id, From: '+12505550166', To: LINE, Body, ...more });
r = await text('M1', 'Toilet <overflowing>', { NumMedia: '1', MediaUrl0: 'https://api.twilio.com/m/1' }); x = await take(); ok('text passed on with photo', x.length === 1 && x[0].To === OWNER && x[0].MediaUrl && x[0].Body.includes('(250) 555-0166: Toilet <overflowing>') && r.text.includes('<Message>'), [r.text, x]);
r = await text('M2', '12 Mill Road'); x = await take(); ok('thanked once, still passed on', x.length === 1 && !r.text.includes('<Message>'), [r.text, x]);
r = await text('M3', 'I smell gas'); x = await take(); ok('gas by text', x.length === 2 && r.text.includes('911'), [r.text, x]);
r = await text('M4', 'STOP'); x = await take(); ok('STOP is left alone', x.length === 0 && !r.text.includes('<Message>'));
r = await text('M5', 'on my way', { From: OWNER }); x = await take(); ok('owner texting the line', x.length === 0 && r.text.includes('own number'), r.text);
r = await text('M6', 'auto', { From: OWNER }); ok('no loop with an auto-reply', !r.text.includes('<Message>'));
r = await post('/turn', { CallSid: 'Z', From: '+12505550188', To: LINE, SpeechResult: 'hi' }); ok('unknown call starts over', r.text.includes('<Redirect'));
await mf.dispose();

// --- connecting a new customer's number
let acct, made = []; const key = createHmac('sha1', 'one-time').update('setup').digest('base64');
const twilioSetup = async (q) => {
  const u = new URL(q.url), p = u.pathname, body = q.method === 'POST' && Object.fromEntries(new URLSearchParams(await q.text())), j = (x) => Response.json(x);
  if (acct.refuse) return new Response('{}', { status: 401 });
  if (body) { made.push([p, body]); return j({}); }
  if (p.endsWith('/Usa2p')) return j({ compliance: acct.campaign ? [{ campaign_status: acct.campaign }] : [] });
  if (p.endsWith('/PhoneNumbers')) return j({ phone_numbers: [{ phone_number: LINE }] });
  if (p === '/v1/Services') return j({ services: acct.campaign ? [{ sid: 'MG1' }] : [] });
  if (p.endsWith('/IncomingPhoneNumbers.json')) return j({ incoming_phone_numbers: acct.none || u.searchParams.get('PhoneNumber') !== LINE ? [] : [{ sid: 'PN1', capabilities: { voice: true, sms: true } }] });
  return j({ status: 'active', type: acct.type || 'Full' });
};
const connect = async (a, more = {}, k = key) => { acct = a; made = []; const m = engine({ TWILIO_ACCOUNT_SID: 'ACsetup-', TWILIO_AUTH_TOKEN: TOKEN, SETUP_KEY: 'one-time', ...more }), q = await m.dispatchFetch(URL0 + '/setup', { method: 'POST', headers: { 'X-Setup': k } }), t = q.status === 200 ? (await q.json()).lines : []; await m.dispose(); return { status: q.status, t, bad: t.filter((l) => !l.ok).map((l) => l.text).join(' ') }; };
const good = await connect({ campaign: 'VERIFIED' }); ok('connects', good.t.length === 5 && !good.bad, good); const num = made.find(([p]) => p.includes('/IncomingPhoneNumbers/PN1'))?.[1] || {};
ok('sets every address', num.VoiceUrl === URL0 + '/voice' && num.StatusCallback === URL0 + '/status' && num.SmsUrl === URL0 + '/sms' && num.VoiceMethod === 'POST' && num.VoiceFallbackUrl.startsWith('https://twimlets.com/echo?Twiml=%3CResponse%3E'), num);
ok('texts reach us through a texting service', made.some(([p, b]) => p === '/v1/Services/MG1' && b.UseInboundWebhookOnNumber === 'true'), made.map((m) => m[0]));
ok('wrong setup key is refused', (await connect({}, {}, 'bm8=')).status === 404 && !made.length); ok('setup is shut without a key', (await connect({}, { SETUP_KEY: '' })).status === 404 && !made.length);
ok('says when keys are missing', /aren’t in Cloudflare/.test((await connect({}, { TWILIO_AUTH_TOKEN: '' })).bad)); ok('says when it’s a trial', /trial/.test((await connect({ type: 'Trial' })).bad));
ok('says when the number isn’t there', /isn’t a number/.test((await connect({ none: true })).bad) && !made.length); ok('says when keys are wrong', /didn’t accept/.test((await connect({ refuse: true })).bad));
ok('says texting is waiting', /in progress/.test((await connect({ campaign: 'IN_PROGRESS' })).bad));
console.log(bad ? `${bad} of ${n} failed` : `${n} checks passed`); process.exit(bad ? 1 : 0);

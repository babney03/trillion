// Answers forwarded calls and texts for one or more companies. Twilio is the phone
// company, Cloudflare runs this file, flow.js decides what is said.
import { DurableObject } from 'cloudflare:workers';
import * as flow from './flow.js';

const KEEP = 30 * 864e5;                                        // call notes are deleted after 30 days
const esc = (t) => String(t).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const xml = (body = '') => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, { headers: { 'Content-Type': 'text/xml' } });
const say = (c, t) => `<Say voice="${esc(c?.voice || 'Polly.Joanna-Neural')}">${esc(t)}</Say>`;
const answer = (c, r) => (r.end ? xml(say(c, r.say) + '<Hangup/>') : xml(
  `<Gather input="speech dtmf" action="/turn" method="POST" actionOnEmptyResult="true" timeout="6" speechTimeout="${['problem', 'phone', 'address', 'when'].includes(r.state.step) ? 2 : 'auto'}" language="${esc(c.language || 'en-US')}">${say(c, r.say)}</Gather>`));

/** Only Twilio knows the auth token, so only Twilio can sign a request. */
export async function signed(url, params, signature, token) {
  if (!token || !signature) return false;
  const e = new TextEncoder(), text = url + [...params].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => k + v).join('');
  try {
    const key = await crypto.subtle.importKey('raw', e.encode(token), { name: 'HMAC', hash: 'SHA-1' }, false, ['verify']);
    return await crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(signature || ''), (c) => c.charCodeAt(0)), e.encode(text));
  } catch { return false; }
}

async function twilio(env, what, form) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/${what}.json`, {
    method: 'POST', headers: { Authorization: 'Basic ' + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`) }, body: new URLSearchParams(form),
  });
  if (!r.ok) throw new Error(`Twilio ${what} ${r.status}`);
}

/** Points the customer's number at this copy and says, line by line, what is and isn't ready.
 *  Open only while customer.sh has put a one-time SETUP_KEY in place. */
async function setup(request, env, origin) {
  const lines = [], note = (ok, text) => lines.push({ ok, text }), done = () => Response.json({ lines });
  const same = await signed('setup', [], request.headers.get('X-Setup'), env.SETUP_KEY);
  if (!same) return new Response('Not found', { status: 404 });
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) { note(false, 'The two Twilio keys aren’t in Cloudflare yet.'); return done(); }
  const ask = async (url, form) => {
    const r = await fetch(url, { method: form ? 'POST' : 'GET', headers: { Authorization: 'Basic ' + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`) }, ...(form && { body: new URLSearchParams(form) }) });
    if (!r.ok) throw new Error(`Twilio answered ${r.status} for ${new URL(url).pathname.split('/').pop()}`);
    return r.json();
  };
  const home = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}`, texting = 'https://messaging.twilio.com/v1/Services';
  try {
    const a = await ask(`${home}.json`); note(a.status === 'active', `Twilio account is ${a.status}.`); note(a.type === 'Full', a.type === 'Full' ? 'It’s a paid account.' : 'It’s still a trial account, so it has to be upgraded.');
    const services = (await ask(`${texting}?PageSize=50`)).services || [];
    for (const [number, c] of Object.entries(JSON.parse(env.CLIENTS))) {
      const n = (await ask(`${home}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(number)}`)).incoming_phone_numbers?.[0];
      if (!n) { note(false, `${flow.pretty(number)} isn’t a number on this Twilio account.`); continue; }
      note(n.capabilities.voice && n.capabilities.sms, `${flow.pretty(number)} can take ${n.capabilities.voice ? 'calls' : 'no calls'} and ${n.capabilities.sms ? 'texts' : 'no texts'}.`);
      const sorry = `<Response>${say(c, `You’ve reached ${c.business}. Our phone assistant isn’t available right now. Please call back in a few minutes. If you smell gas or anyone is in danger, hang up, get out, and call 911.`)}</Response>`;
      await ask(`${home}/IncomingPhoneNumbers/${n.sid}.json`, { VoiceUrl: `${origin}/voice`, VoiceMethod: 'POST', StatusCallback: `${origin}/status`, StatusCallbackMethod: 'POST', SmsUrl: `${origin}/sms`, SmsMethod: 'POST', VoiceApplicationSid: '', SmsApplicationSid: '', TrunkSid: '', VoiceFallbackUrl: `https://twimlets.com/echo?Twiml=${encodeURIComponent(sorry)}`, VoiceFallbackMethod: 'GET' });
      note(true, 'Calls and texts to it now come to the assistant, with a spoken backup if it’s down.');
      let found = '';
      for (const s of services) {
        if (!(await ask(`${texting}/${s.sid}/PhoneNumbers?PageSize=100`)).phone_numbers?.some((p) => p.phone_number === number)) continue;
        await ask(`${texting}/${s.sid}`, { UseInboundWebhookOnNumber: 'true' });       // or texts to the number never reach us
        found = (await ask(`${texting}/${s.sid}/Compliance/Usa2p`)).compliance?.[0]?.campaign_status || found;
      }
      const us = c.language !== 'en-CA';
      note(found === 'VERIFIED' || (!us && !found), found === 'VERIFIED' ? 'Texting is approved.' : found ? `Texting registration is ${found.toLowerCase().replace('_', ' ')}. Until it’s approved, the assistant rings the owner instead.` : us ? 'Texting isn’t registered yet. Until it is, the assistant rings the owner instead.' : 'No US texting registration found. A Canadian owner’s texts can work without it, so check with a real text.');
    }
  } catch (e) { note(false, /40[13]/.test(e.message) ? 'Twilio didn’t accept the two keys. Copy them again.' : e.message); }
  return done();
}

/** Remembers one call (or one text) until the owner has it. */
export class Call extends DurableObject {
  get(k) { return this.ctx.storage.get(k); }
  put(k, v) { return this.ctx.storage.put(k, v); }

  async begin(c, call) {
    const r = flow.start(c, call.from);
    await this.put('call', { ...call, c, s: r.state }); await this.ctx.storage.setAlarm(Date.now() + KEEP);
    return r;
  }
  async turn(heard, digits) {
    const m = await this.get('call'); if (!m) return null;
    const r = flow.reply(m.c, m.s, heard, digits);
    await this.put('call', { ...m, s: r.state });
    return { ...r, c: m.c };
  }
  /** The call is over, finished or not. Runs once however many times it is asked. */
  async finish() {
    const m = await this.get('call'); if (!m || m.over) return;
    Object.assign(m, { over: true, text: flow.ownerText(m.c, m.s), urgent: flow.urgent(m.s) });
    await this.put('call', m); await this.deliver();
    if (m.s.problem || m.s.person || !flow.canText(m.from) || flow.own(m.c, m.from)) return;
    if (await this.env.CALLS.getByName(`${m.to} ${m.from}`).once('textback', 6)) await twilio(this.env, 'Messages', { To: m.from, From: m.to, Body: flow.textBack(m.c) }).catch((e) => console.error(e.message));
  }
  async relay(m) { await this.put('call', m); await this.ctx.storage.setAlarm(Date.now() + KEEP); await this.deliver(); }

  /** Text the owner. Ring them as well if it is urgent, or if the text can't be sent. */
  async deliver() {
    const m = await this.get('call'); let ok = m.texted;
    if (!ok) {
      const text = { To: m.c.ownerMobile, From: m.to, Body: m.text, StatusCallback: `${m.base}/sent?id=${encodeURIComponent(m.id)}` };
      ok = await twilio(this.env, 'Messages', m.media ? { ...text, MediaUrl: m.media } : text).then(() => true, (e) => console.error(e.message));
      if (!ok && m.media) ok = await twilio(this.env, 'Messages', { ...text, Body: `${m.text} (They sent a photo that couldn't be passed on.)` }).then(() => true, () => false);
      if (ok) await this.put('call', { ...(await this.get('call')), texted: true });
    }
    if (!ok || m.urgent) ok = (await this.ring()) || ok;
    if (!ok) await this.retry();
  }
  /** Neither got through: try again, waiting longer each time. */
  async retry() {
    const m = await this.get('call');
    const tries = (m.tries || 0) + 1;
    await this.put('call', { ...m, tries, texted: false });
    if (tries < 8) await this.ctx.storage.setAlarm(Date.now() + (this.env.RETRY_MS || 3e4) * 2 ** tries); else await this.ctx.storage.setAlarm(Date.now() + KEEP);
  }
  /** Phone companies can refuse a text minutes after accepting it. Twilio reports that here. */
  async refused() { if ((await this.get('call')) && !(await this.ring())) await this.retry(); }
  async ring() {
    const m = await this.get('call'); if (!m || m.rung) return !!m?.rung;
    await this.put('call', { ...m, rung: true });
    const line = say(m.c, `Message from your missed call assistant. ${m.text.replace(/\((\d{3})\) (\d{3})-(\d{4})/g, (_, a, b, d) => [a, b, d].map((x) => [...x].join(' ')).join(', '))}`);
    try { await twilio(this.env, 'Calls', { To: m.c.ownerMobile, From: m.to, Twiml: `<Response><Pause length="1"/>${line}<Pause length="1"/>${line}</Response>` }); return true; }
    catch (e) { console.error(e.message); await this.put('call', { ...(await this.get('call')), rung: false }); return false; }
  }
  /** True the first time, then not again for that many hours. */
  async once(what, hours) {
    if ((await this.get(what)) > Date.now()) return false;
    await this.put(what, Date.now() + hours * 36e5); await this.ctx.storage.setAlarm(Date.now() + KEEP);
    return true;
  }
  async alarm() {
    const m = await this.get('call');
    if (m?.tries && m.tries < 8 && !m.texted && !m.rung) { await this.ctx.storage.setAlarm(Date.now() + KEEP); return this.deliver(); }
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method !== 'POST') return new Response('Missed-call assistant is running.');
    if (url.pathname === '/setup') return setup(request, env, url.origin);
    const form = new URLSearchParams(await request.text());
    if (!(await signed(request.url, form, request.headers.get('X-Twilio-Signature'), env.TWILIO_AUTH_TOKEN))) return new Response('Not from Twilio', { status: 403 });

    const p = (k) => form.get(k) || '', memory = (id) => env.CALLS.getByName(id);
    const to = p('To'), from = p('From'), c = JSON.parse(env.CLIENTS)[to];
    try {
      if (url.pathname === '/sent') { if (['failed', 'undelivered'].includes(p('MessageStatus'))) await memory(url.searchParams.get('id')).refused(); return xml(); }
      if (url.pathname === '/status') { await memory(p('CallSid')).finish(); return xml(); }
      if (url.pathname === '/voice') {
        if (from === to) return xml('<Reject/>');                                     // our own call to the owner, forwarded back to us
        if (!c) return xml(say(null, 'This number isn’t set up yet. Goodbye.'));
        return answer(c, await memory(p('CallSid')).begin(c, { id: p('CallSid'), from, to, base: url.origin }));
      }
      if (url.pathname === '/turn') {
        const r = await memory(p('CallSid')).turn(p('SpeechResult'), p('Digits'));
        if (!r) return xml('<Redirect method="POST">/voice</Redirect>');
        if (r.end) ctx.waitUntil(memory(p('CallSid')).finish());
        return answer(r.c, r);
      }
      if (url.pathname === '/sms') {
        const body = p('Body').trim(), person = memory(`${to} ${from}`);
        if (!c || from === to || p('OptOutType') || /^(?:stop|stopall|unsubscribe|cancel|end|quit|start|unstop|help|info)$/i.test(body)) return xml();
        if (flow.own(c, from)) return xml((await person.once('owner', 24)) ? '<Message>This number passes your customers\' texts to you. To answer someone, text their own number.</Message>' : '');
        const risk = flow.danger(body) === 'yes', media = p('MediaUrl0');
        ctx.waitUntil(memory(p('MessageSid')).relay({ id: p('MessageSid'), c, to, base: url.origin, urgent: risk, media, text: `${risk ? 'URGENT, POSSIBLE GAS OR SAFETY DANGER. ' : ''}Text from ${flow.pretty(from)}: ${body.slice(0, 600) || '(photo)'}` }));
        return xml(risk || (await person.once('thanks', 12)) ? `<Message>${esc(flow.textReply(c, body))}</Message>` : '');
      }
      return new Response('Not found', { status: 404 });
    } catch (e) {
      console.error(url.pathname, e.message);
      if (url.pathname === '/turn') ctx.waitUntil(memory(p('CallSid')).finish());
      return ['/voice', '/turn'].includes(url.pathname) ? xml(say(c, 'Sorry, something went wrong on our side. Please call back in a minute.')) : xml();
    }
  },
};

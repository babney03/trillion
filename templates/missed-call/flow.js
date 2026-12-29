// What the assistant says, asks and passes on. There is no phone code here, so the
// real line, the tests and the demo page all run exactly the same conversation.

export const TRADES = {
  plumbing: { who: 'a plumber', ask: 'Is water still running or leaking right now?', yes: 'water still running', no: 'water stopped', advice: 'If you can reach it safely, turn the main water valve clockwise until it stops.' },
  electrical: { who: 'an electrician', ask: 'Is anything hot, buzzing or sparking right now?', yes: 'hot, buzzing or sparking now', no: 'nothing hot or sparking', advice: 'Keep everyone away from it, and if you can do it safely, switch that circuit off at the panel.' },
  general: { who: 'the team', ask: 'Is anything being damaged right now?', yes: 'damage happening now', no: 'no damage right now', advice: '' },
};
const trade = (c) => TRADES[c.trade] || TRADES.general;

const LEAVE = 'Please leave the building now, and call 911 or your gas company from outside. Don’t switch anything on or off on the way out.';
/** The company's own numbers: some phone companies show these instead of the caller's. */
export const own = (c, p) => [c.ownerMobile, c.businessPhone].includes(p);
const plain = (t) => String(t || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();   // plain letters keep a text message at the normal price
const tidy = (t, n = 160) => { const v = plain(t).replace(/[.\s]+$/, ''); return v.length > n ? v.slice(0, n - 3) + '...' : v; };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

export const canText = (p) => /^\+1[2-9]\d\d[2-9]\d{6}$/.test(p || '');
export const pretty = (p) => (canText(p) ? `(${p.slice(2, 5)}) ${p.slice(5, 8)}-${p.slice(8)}` : 'number hidden');
const aloud = (p) => p.slice(2).split('').join(' ').replace(/^(\S \S \S) (\S \S \S) /, '$1, $2, ');

/** 'yes' = treat as danger, 'ask' = check first, '' = fine. When in doubt it asks, it never assumes safe. */
export function danger(text) {
  const t = plain(text).toLowerCase();
  if (/\bon fire\b|\bflames\b|electrocuted|unconscious|passed out|can't breathe|\b(?:alarm|detector)\b.{0,30}\b(?:going off|beeping|sounding)\b/.test(t)) return 'yes';
  const smell = /smell\w*(?:\s\w+){0,3}\sgas\b|\bgas (?:(?:line|pipe) )?(?:is )?(?:leak|smell|odou?r)|rotten eggs?/.test(t);
  if (smell && !/\b(?:no|not|without)\b|n't\b/.test(t)) return 'yes';
  return smell || /carbon monoxide/.test(t) || (/\bgas\b/.test(t) && /leak|smell|odou?r|hiss/.test(t)) ? 'ask' : '';
}
const unsure = (t) => /\b(?:not sure|unsure|don't know|no idea|maybe|might|think|but|a (?:little|bit)|sometimes)\b/.test(t);
const safe = (text) => { const t = plain(text).toLowerCase(); return /^(?:(?:um|uh|oh|well|okay|ok)\W+)*(?:no|nope|nah|not (?:right now|anymore|at all)|i don't|there isn't|it's not)\b/.test(t) && !unsure(t); };
const wantsPerson = (t) => /\b(?:talk|speak|connect|transfer|put)\b.{0,20}\b(?:person|human|someone|somebody|representative|operator|owner|agent)\b|\breal person\b|^\W*(?:human|representative|operator|agent)\W*$/i.test(t);
function yesNo(text) {
  const t = plain(text).toLowerCase();
  if (/\b(?:not sure|unsure|don't know|no idea)\b/.test(t)) return '';
  if (/\b(?:won't|can't get it to) (?:stop|shut|turn)|\bstill (?:running|leaking|going|coming|dripping|on)\b/.test(t) && !/\bnot still\b/.test(t)) return 'yes';
  if (/\b(?:no|nope|nah|not|isn't|stopped|off)\b/.test(t)) return 'no';
  return /\b(?:yes|yeah|yep|yup|sure|correct|right|it is|ok|okay|running|leaking|buzzing|sparking|hot|burning)\b/.test(t) ? 'yes' : '';
}
function numberIn(text) { const d = String(text || '').replace(/\D/g, ''), n = d.length === 11 && d[0] === '1' ? d.slice(1) : d; return canText('+1' + n) ? '+1' + n : ''; }

const ORDER = ['problem', 'check', 'name', 'phone', 'address', 'when'];
function question(c, s) {
  return {
    problem: 'What’s going on?', gas: 'Do you smell gas or smoke, or is an alarm going off right now?', check: trade(c).ask, name: 'What’s your name?',
    phone: s.phone && !s.retype ? `Is ${aloud(s.phone)} the best number to call you back on? Say yes, or type a different number.` : 'What’s the best number to call you back on? You can type it on your keypad.',
    address: 'What’s the address, including the town?', when: 'And when do you need someone?',
  }[s.step];
}
const turn = (c, s, say = '') => ({ state: s, say: [say, s.step === 'done' ? '' : question(c, s)].filter(Boolean).join(' '), end: s.step === 'done' });
const bye = (c, s) => `Got it. I’m sending this to ${trade(c).who} now, and they’ll call you${s.phone ? ` at ${aloud(s.phone)}` : ' back'}. Thanks for calling ${c.business}.`;
function advance(c, s, say = '') {
  let i = ORDER.indexOf(s.step === 'gas' ? 'problem' : s.step) + 1;
  if (s.person) i = s.step === 'phone' ? ORDER.length : ORDER.indexOf('phone');                     // they asked for a person: just take the number
  const n = { ...s, tries: 0, step: ORDER[i] || 'done' };
  if (n.step === 'done') { n.outcome = 'complete'; return turn(c, n, [say, bye(c, n)].filter(Boolean).join(' ')); }
  return turn(c, n, say);
}

export function start(c, from) {
  return turn(c, { step: 'problem', from: from || '', phone: canText(from) && !own(c, from) ? from : '', tries: 0 },
    `Thanks for calling ${c.business}. The team can’t pick up right now, so you’ve got their automated assistant. If you smell gas or anyone is in danger, hang up, get out, and call 911. Otherwise, I’ll get your details to ${trade(c).who}.`);
}

export function reply(c, state, heard = '', digits = '') {
  const s = { ...state }, t = plain(heard);
  if (s.step === 'done') return turn(c, s, 'Thanks, goodbye.');
  if (!t && !(digits && s.step === 'phone')) {
    if (!s.tries) return turn(c, { ...s, tries: 1 }, 'Sorry, I didn’t catch that.');
    if (s.step !== 'problem') return advance(c, s, 'That’s okay.');
    return turn(c, { ...s, step: 'done', outcome: 'silent' }, canText(s.phone) ? 'I still can’t hear you, so I’ll send you a text you can reply to.' : 'I still can’t hear you. Please try calling again.');
  }
  const risk = s.step === 'gas' ? (safe(t) ? '' : 'yes') : danger(t);
  if (risk === 'yes') { if (!s.problem) s.problem = tidy(t); return turn(c, { ...s, step: 'done', danger: true, outcome: 'danger' }, `${LEAVE} I’m alerting ${c.business} now.`); }
  if (!s.person && wantsPerson(t)) {
    if (s.step === 'problem' && t.split(' ').length > 7) s.problem = tidy(t);
    const known = ORDER.indexOf(s.step) > ORDER.indexOf('phone');
    return advance(c, { ...s, person: true, step: known ? 'phone' : s.step === 'phone' ? 'name' : s.step }, 'Of course. I’ll have someone call you.');
  }

  if (s.step === 'problem') { s.problem = tidy(t); if (risk === 'ask') return turn(c, { ...s, step: 'gas', tries: 0 }); return advance(c, s, 'Okay, I’ve got that.'); }
  if (s.step === 'gas') return advance(c, s, 'Good.');
  if (s.step === 'check') { s.now = yesNo(t); if (!s.now) s.note = tidy(t, 80); return advance(c, s, s.now === 'yes' ? trade(c).advice : ''); }
  if (s.step === 'name') { s.name = cap(tidy(t.replace(/^(?:hi|hello|yeah|um|uh)\W+/i, '').replace(/^(?:my name is|my name's|the name is|it's|it is|this is|i'm|i am)\s+/i, ''), 40)); return advance(c, s, `Thanks, ${s.name}.`); }
  if (s.step === 'phone') {
    const n = numberIn(digits) || numberIn(t);
    if (n) s.phone = n;
    else if ((digits || !s.phone || yesNo(t) === 'no') && !s.retype) return turn(c, { ...s, retype: true, tries: 0 }, digits ? 'That number doesn’t look complete.' : '');
    return advance(c, s);
  }
  if (s.step === 'address') { s.address = tidy(t.replace(/^(?:it's|it is|i'm at|i am at|the address is)\s+/i, '')); return advance(c, s); }
  s.when = tidy(t, 80); return advance(c, s);
}

export const urgent = (s) => !!(s.danger || s.person || s.now === 'yes' || /emergency|burst|flood|sewage|no heat|no water|asap|right away|right now|immediately/i.test(`${s.problem || ''} ${s.note || ''} ${s.when || ''}`));

/** The text the owner gets. */
export function ownerText(c, s) {
  const bits = [s.danger ? 'URGENT, POSSIBLE GAS OR SAFETY DANGER. Told to leave and call 911' : urgent(s) ? 'URGENT' : 'Missed call', [s.name, pretty(s.phone)].filter(Boolean).join(', ')];
  if (s.problem) bits.push(cap(s.problem) + (s.now ? `, ${trade(c)[s.now]}` : s.note ? ` (${s.note})` : ''));
  if (s.address) bits.push(s.address);
  if (s.when) bits.push(`When: ${s.when}`);
  if (s.person) bits.push('Asked for a person');
  if (!s.outcome) bits.push(s.problem ? 'Hung up before finishing' : 'Hung up without leaving details');
  if (s.outcome === 'silent') bits.push('Did not say anything');
  return plain(bits.map((b) => b.replace(/[.\s]+$/, '')).join('. ') + '.');
}

/** Sent to a caller who hung up without saying what they need. */
export const textBack = (c) => plain(`Sorry we missed your call to ${c.business}. This is our automated assistant. What's going on, and what's the address? Reply here, with a photo if it helps, and we'll pass it on. If you smell gas, leave and call 911. Reply STOP to stop texts.`);
export const textReply = (c, body) => (danger(body) === 'yes' ? plain(`${LEAVE} We're alerting ${c.business} now.`) : plain(`Thanks, I've passed that to ${trade(c).who} at ${c.business}. They'll get back to you.`));

// Turns a customer's answers into a first draft of their site.json. Leaves out anything they
// didn't tick, so the site never claims something that isn't true.
const NOUN = { drains: 'drains', 'water-heaters': 'water heaters', heating: 'heating', bathrooms: ['toilets', 'showers'], kitchen: 'kitchen sinks', 'main-line': 'water lines' };
const join = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`), cap = (t) => t && t[0].toUpperCase() + t.slice(1);
export const e164 = (t) => { const d = String(t || '').replace(/\D/g, ''); return d.length === 10 ? `+1${d}` : d.length === 11 && d[0] === '1' ? `+${d}` : ''; };
export const pretty = (t) => { const p = e164(t); return p ? `(${p.slice(2, 5)}) ${p.slice(5, 8)}-${p.slice(8)}` : String(t || ''); };
export const host = (t) => String(t || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');
const list = (t) => [...new Set(String(t || '').split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean))];

export function site(sample, a, { assistant = false } = {}) {
  const s = structuredClone(sample), yes = (k) => (a.claims || []).includes(k), missing = [], want = (v, what) => { if (!v) missing.push(what); return v || ''; };
  const has = a.services?.length ? a.services : (missing.push('which services they offer'), Object.keys(NOUN)), city = a.city, web = host(a.domain);
  s.demo = false; s.url = want(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(web) && web, 'their web address') && `https://${web}/`;
  s.accent = /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : s.accent; Object.assign(s.house.colors, { frontdoor: s.accent, van_brand: s.accent });
  const words = a.name.split(/\s+(?=(?:plumbing|heating|mechanical)\b)/i);
  s.house.sign = [a.van1 || words[0], a.van2 || words.slice(1).join(' ') || 'Plumbing'];
  s.business = { ...s.business, name: a.name, phone: pretty(a.phone), email: a.email, city, state: a.region || '', license: a.license || '' };
  if (!e164(a.phone)) missing.push('a full phone number');
  s.services = s.services.filter((x) => has.includes(x.id));
  const text = (id, t) => { const x = s.services.find((v) => v.id === id); if (x) x.text = t; };
  if (!yes('haul_away')) text('water-heaters', 'Repairs and replacements for tank and tankless heaters.');
  if (!yes('camera')) text('drains', 'Slow sinks, backed-up tubs and main sewer lines.');
  const what = Object.keys(NOUN).filter((k) => has.includes(k)).flatMap((k) => NOUN[k]);
  s.description = `Plumbing repairs in ${city} and nearby towns. ${cap(join(what))}.`;
  s.film = s.film.filter((x) => !x.service || has.includes(x.service));
  s.film[0].text = `${cap(join(what))} for homes in ${city} and the towns around it.`;
  s.film.at(-1).text = yes('written_price') ? s.film.at(-1).text : 'You see the finished work before we go.';
  const v = s.visit.steps;
  if (!yes('after_hours')) v[0].title = 'You tell us what’s wrong';
  if (!yes('written_price')) v[1] = { title: 'We look at the job', text: 'The plumber finds the problem and explains your choices.' };
  const [nights, price, same, landlords] = s.faq;
  if (!assistant) nights.a = 'Yes. Call us for an emergency at any hour.';
  s.faq = [yes('after_hours') && nights, yes('written_price') && price, yes('same_day') && has.includes('water-heaters') && same, yes('landlords') && landlords].filter(Boolean);
  s.areas.towns = list(a.towns).length ? list(a.towns) : (missing.push('the towns they cover'), [city]);
  s.hours = [['Monday to Friday', a.hours_week], ['Saturday', a.hours_sat], ['Sunday', a.hours_sun], ['Emergencies', yes('after_hours') && 'Any time']].filter(([, t]) => t);
  if (!a.hours_week) missing.push('their hours');
  s.reviews = []; s.form = { action: '', key: want(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(a.key || '') && a.key, 'the key for quote requests') };
  s.photos = (a.photos || []).map((p) => ({ file: p.file, alt: p.alt || '' })); if (a.logo?.[0]) s.logo = a.logo[0].file;
  const notes = [a.other && `Other work to add: ${a.other}`, a.reviews && `Reviews to copy word for word: ${a.reviews}`, a.extra && `They asked for: ${a.extra}`, a.registrar && `Web address bought at: ${a.registrar}`].filter(Boolean);
  return { site: s, missing, notes };
}

/** The assistant's settings: which number is theirs, and who to tell. */
export function line(a, country, number) {
  const missing = [], entry = { business: a.name.replace(/&/g, 'and'), trade: 'plumbing', ownerMobile: e164(a.cell), businessPhone: e164(a.phone), language: country === 'ca' ? 'en-CA' : 'en-US' };
  if (!entry.ownerMobile) missing.push('the cell number for job texts'); if (!e164(number)) missing.push('their Twilio number');
  if (e164(number) && [entry.ownerMobile, entry.businessPhone].includes(e164(number))) missing.push('a Twilio number that isn’t their own phone');
  return { clients: { [e164(number) || '?']: entry }, missing };
}

// Checks that a customer's answers become a site that only says true things. Run: node test.mjs
import { readFileSync } from 'node:fs';
import { site, line, e164, host } from './draft.mjs';
let bad = 0, n = 0; const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', name, JSON.stringify(got)); } };
const sample = JSON.parse(readFileSync(new URL('../../clients/demo-plumber/site.json', import.meta.url), 'utf8')), KEY = '11111111-2222-3333-4444-555555555555';
const base = { name: 'Practice Plumbing', phone: '555-555-0199', email: 'a@b.example', city: 'Testville', services: ['drains', 'water-heaters'], claims: [], towns: 'Testville, Northfield', hours_week: '7 to 5', domain: 'https://www.Practice.example/x', key: KEY };
const plain = site(sample, base), all = site(sample, { ...base, claims: ['after_hours', 'written_price', 'haul_away', 'same_day', 'camera', 'landlords'] }, { assistant: true }), words = JSON.stringify(plain.site);
for (const t of ['camera', 'taken away', 'in writing', 'written price', 'after hours', 'same day', 'landlords', 'weekends', 'phone assistant', 'Any time', 'Cedar Valley', '555-0142', 'example.com']) ok(`doesn’t claim: ${t}`, !words.includes(t));
ok('claims what is true', all.site.faq.length === 4 && /camera/.test(JSON.stringify(all.site.services)) && all.site.hours.at(-1)[1] === 'Any time'); ok('no assistant, no mention of one', !/assistant/.test(JSON.stringify(site(sample, { ...base, claims: ['after_hours'] }).site)));
ok('only their services', plain.site.services.length === 2 && plain.site.film.every((f) => !f.service || base.services.includes(f.service))); ok('complete', !plain.missing.length && plain.site.demo === false && plain.site.url === 'https://practice.example/' && plain.site.form.key === KEY, plain.missing);
const thin = site(sample, { name: 'X', phone: '12', city: 'Y' }); ok('lists what is missing', thin.missing.length === 6, thin.missing); ok('the sample is untouched', sample.demo === true && sample.services.length === 6);
ok('numbers', e164('(250) 555-0142') === '+12505550142' && e164('+1 250 555 0142') === '+12505550142' && e164('555-0142') === '' && host('WWW.A.com/b') === 'a.com');
ok('assistant settings', line({ ...base, cell: '5555550177' }, 'ca', '5555550142').clients['+15555550142'].language === 'en-CA'); ok('own phone can’t be the line', line({ ...base, cell: '5555550177' }, 'us', '5555550199').missing.length === 1);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks passed`); process.exit(bad ? 1 : 0);

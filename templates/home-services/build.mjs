#!/usr/bin/env node
// Turns one client's site.json into a complete, single-file website.
//   node templates/home-services/build.mjs clients/demo-plumber/site.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shared = join(here, '../../shared');
const read = (...p) => readFileSync(join(...p), 'utf8');

const input = process.argv[2];
if (!input) { console.error('Usage: node build.mjs <client>/site.json'); process.exit(1); }
const s = JSON.parse(readFileSync(input, 'utf8'));

const missing = ['name', 'phone', 'email', 'city'].filter((k) => !s.business?.[k]);
if (missing.length) { console.error(`site.json is missing business: ${missing.join(', ')}`); process.exit(1); }
if (!s.demo && !s.form.action) { console.error('A live site needs form.action, or quote requests go nowhere.'); process.exit(1); }

// html`` escapes every value unless it is already html.
class Raw { constructor(v) { this.v = v; } toString() { return this.v; } }
const raw = (v) => new Raw(v);
const esc = (v) => Array.isArray(v) ? v.map(esc).join('') : v instanceof Raw ? v.v
  : v === false || v == null ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const html = (parts, ...vals) => raw(parts.reduce((out, p, i) => out + esc(vals[i - 1]) + p));

const b = s.business;
const p = s.palette;
const digits = b.phone.replace(/\D/g, '');
const tel = `tel:+${digits.length === 10 ? '1' : ''}${digits}`;
const place = [b.city, b.state].filter(Boolean).join(', ');
const css = [read(shared, 'css/tokens.css'), read(shared, 'css/base.css'), read(shared, 'css/components.css'), read(here, 'theme.css'),
  `:root{--brand-h:${p.hue};--brand-s:${p.saturation};--brand-l:${p.lightness};--accent:${p.accent}}`].join('\n');
const schema = JSON.stringify({
  '@context': 'https://schema.org', '@type': b.schemaType, name: b.name, description: s.description, url: s.url,
  telephone: b.phone, email: b.email,
  address: { '@type': 'PostalAddress', addressLocality: b.city, addressRegion: b.state },
  areaServed: s.areas.towns,
}).replace(/</g, '\\u003c');
const steps = (list) => html`<ol class="steps">${list.map((x) => html`<li><h3>${x.title}</h3><p>${x.text}</p></li>`)}</ol>`;
const links = [['#services', 'Services'], ['#emergency', 'Emergencies'], ['#areas', 'Service area'], ['#contact', 'Contact']];

const page = html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${b.name}</title>
${s.demo
  ? html`<meta name="claude:search" content="Sample website for a made-up plumbing and heating company. A blue page with a cutaway house whose labels jump to each service, emergency steps, service area, questions and a quote form in demo mode. A contractor landing page template."><meta name="robots" content="noindex">`
  : html`<link rel="canonical" href="${s.url}"><meta property="og:title" content="${b.name}"><meta property="og:description" content="${s.description}"><meta property="og:url" content="${s.url}"><script type="application/ld+json">${raw(schema)}</script>`}
<meta name="description" content="${s.description}">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Barlow:wght@400;600;700&display=swap">
<style>${raw(css)}</style>
</head>
<body id="top">
<a class="skip-link" href="#main">Skip to content</a>
${s.demo && html`<p class="demo">Sample website. The company, phone number and towns are made up.</p>`}
<header class="site-header" data-header><div class="shell">
  <nav class="nav" aria-label="Main">
    <a class="brandmark" href="#top">${b.name}</a>
    <div class="nav__links">${links.map(([h, t]) => html`<a href="${h}">${t}</a>`)}</div>
    <div class="nav__cta"><a class="btn btn--sm" href="${tel}">${b.phone}</a></div>
    <button class="nav__toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="drawer" aria-label="Open menu"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  </nav>
  <div class="nav__drawer" id="drawer" data-nav-drawer hidden>${links.map(([h, t]) => html`<a href="${h}">${t}</a>`)}</div>
</div></header>
<main id="main">
<section class="hero on-field"><div class="shell hero__grid">
  <div class="hero__copy">
    <h1>${s.hero.title}</h1>
    <p>${s.hero.text}</p>
    <div class="cluster hero__actions" data-hero-cta><a class="btn" href="${tel}">Call ${b.phone}</a><a class="btn btn--ghost" href="#contact">Request a quote</a></div>
    <p class="hero__note">${s.hero.note}</p>
  </div>
  <div class="house">${raw(read(here, 'house.svg'))}${s.services.filter((x) => x.at).map((x) => html`<a href="#${x.id}" style="left:${x.at[0]}%;top:${x.at[1]}%">${x.label}</a>`)}</div>
</div></section>
<section class="section" id="services"><div class="shell"><h2>What we fix</h2><div class="services">
  ${s.services.map((x) => html`<article id="${x.id}"><h3>${x.title}</h3><p>${x.text}</p><p class="sign"><b>Time to call:</b> ${x.signs}</p></article>`)}
</div></div></section>
<section class="section now" id="emergency"><div class="shell"><h2>${s.emergency.title}</h2>${steps(s.emergency.steps)}<a class="btn" href="${tel}">Call ${b.phone}</a></div></section>
<section class="section visit"><div class="shell"><h2>${s.visit.title}</h2>${steps(s.visit.steps)}
  ${s.demo && html`<p class="slot"><b>Your Google reviews go here.</b> We only use real reviews from your customers, so this sample leaves the space empty.</p>`}
</div></section>
${s.reviews.length > 0 && html`<section class="section" id="reviews"><div class="shell"><h2>What customers say</h2><div class="quotes">${s.reviews.map((r) => html`<blockquote><p>“${r.quote}”</p><footer>${r.name}, ${r.source}</footer></blockquote>`)}</div></div></section>`}
<section class="section" id="areas"><div class="shell split">
  <div><h2>${s.areas.title}</h2><p>${s.areas.text}</p><ul class="towns">${s.areas.towns.map((t) => html`<li>${t}</li>`)}</ul></div>
  <div><h2>Common questions</h2><div class="faq">${s.faq.map((f, i) => html`<details${i === 0 && raw(' open')}><summary>${f.q}</summary><div class="faq__body"><p>${f.a}</p></div></details>`)}</div></div>
</div></section>
<section class="section contact on-field" id="contact"><div class="shell split">
  <div><h2>Call, or send us the details</h2><p>For anything urgent, calling is fastest.</p><a class="bigphone" href="${tel}">${b.phone}</a>
    <table class="hours on-dark"><tbody>${s.hours.map(([d, t]) => html`<tr><td>${d}</td><td>${t}</td></tr>`)}</tbody></table></div>
  <div class="panel"><h3>Request a quote</h3>
    <form class="form" data-quote-form method="post"${s.form.action && html` action="${s.form.action}"`}>
      <div class="field"><label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" required></div>
      <div class="field"><label for="f-phone">Phone</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" required></div>
      <div class="field"><label for="f-service">What do you need?</label><select id="f-service" name="service">${s.services.map((x) => html`<option>${x.title}</option>`)}<option>Something else</option></select></div>
      <div class="field"><label for="f-msg">What’s going on? (optional)</label><textarea id="f-msg" name="message"></textarea></div>
      <button class="btn btn--block" type="submit">Request a quote</button>
      <p class="form__status" data-form-status hidden role="status"></p>
    </form></div>
</div></section>
</main>
<footer class="site-footer"><div class="shell"><span>© <span data-year></span> ${b.name}, ${place}</span><span>${b.license}</span><a href="mailto:${b.email}">${b.email}</a></div></footer>
<div class="callbar" data-callbar><a class="btn btn--ghost" href="#contact">Get a quote</a><a class="btn" href="${tel}">Call now</a></div>
<script>${raw(read(shared, 'js/site.js'))}</script>
</body>
</html>
`;

const out = join(dirname(resolve(input)), 'dist');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), page.toString());
console.log(`Built ${join(out, 'index.html')}`);

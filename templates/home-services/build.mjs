#!/usr/bin/env node
// Turns one client's site.json into a complete website folder.
//   node templates/home-services/build.mjs clients/demo-plumber/site.json
import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const input = process.argv[2];
if (!input) { console.error('Usage: node build.mjs <client>/site.json'); process.exit(1); }
const s = JSON.parse(readFileSync(input, 'utf8'));

const missing = ['name', 'phone', 'email', 'city'].filter((k) => !s.business?.[k]);
if (missing.length) { console.error(`site.json is missing business: ${missing.join(', ')}`); process.exit(1); }
// Quote requests go to the owner's email through their own free Web3Forms key, which is public by design.
const send = s.form.action || (s.form.key && 'https://api.web3forms.com/submit');
if (!s.demo && !send) { console.error('A live site needs form.key (or form.action), or quote requests go nowhere.'); process.exit(1); }

// html`` escapes every value unless it is already html.
class Raw { constructor(v) { this.v = v; } toString() { return this.v; } }
const raw = (v) => new Raw(v);
const esc = (v) => Array.isArray(v) ? v.map(esc).join('') : v instanceof Raw ? v.v
  : v === false || v == null ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const html = (parts, ...vals) => raw(parts.reduce((out, p, i) => out + esc(vals[i - 1]) + p));
const json = (v) => raw(JSON.stringify(v).replace(/</g, '\\u003c'));

const b = s.business;
const digits = b.phone.replace(/\D/g, '');
const tel = `tel:+${digits.length === 10 ? '1' : ''}${digits}`;
const place = [b.city, b.state].filter(Boolean).join(', ');
const schema = {
  '@context': 'https://schema.org', '@type': b.schemaType, name: b.name, description: s.description, url: s.url,
  telephone: b.phone, email: b.email, address: { '@type': 'PostalAddress', addressLocality: b.city, addressRegion: b.state }, areaServed: s.areas.towns,
};
const links = [['#look', 'Services'], ['#emergency', 'Emergencies'], ['#areas', 'Service area'], ['#contact', 'Contact']];
const service = (id) => s.services.find((x) => x.id === id);

// the 3D files a visitor downloads, so the loading bar can be honest
const assets = join(here, 'assets');
const size = (f) => statSync(join(assets, f)).size;
const files = existsSync(assets) ? readdirSync(assets) : [];
const bytes = files.filter((f) => f === 'model.json' || f.startsWith('tex-') || (f.startsWith('light-') && !f.includes('-s.'))).reduce((n, f) => n + size(f), 0);
const bytesSmall = files.filter((f) => f === 'model.json' || f.startsWith('tex-') || (f.startsWith('light-') && f.includes('-s.'))).reduce((n, f) => n + size(f), 0);

const beat = (x, i) => {
  const v = service(x.service), day = x.shot === 'morning';
  return html`<section class="beat${day && ' beat--day'}" data-shot="${x.shot}"><div class="beat__copy">
    ${i === 0 ? html`<h1>${x.title}</h1>` : html`<h2>${x.title}</h2>`}
    <p>${x.text}</p>
    ${v && html`<p class="sign"><b>Time to call</b> ${v.signs}</p><a class="beat__go" href="#contact" data-ask="${v.id}">Ask about ${v.ask || v.label.toLowerCase()}</a>`}
    ${i === 0 && html`<div class="actions" data-hero-cta><a class="btn" href="${tel}">Call ${b.phone}</a><a class="btn btn--quiet" href="#contact">Request a quote</a></div>`}
    ${x.cue && html`<p class="cue">${x.cue}</p>`}
    ${day && html`<div class="actions"><a class="btn" href="${tel}">Call ${b.phone}</a><a class="btn btn--quiet" href="#look">Look around the house</a></div>`}
  </div></section>`;
};

// the preview host reloads open pages when the sample changes; keep what someone typed
const KEEP_TYPED = String.raw`<script type="module">const h=self.claude?.hot,$=i=>document.getElementById(i),was={},t={};document.querySelectorAll('input,textarea,select').forEach(e=>{was[e.id]=e.value});addEventListener('input',e=>{t[e.target.id]=1;h?.snapshot(()=>Object.keys(t).map(i=>[i,was[i],$(i)?.value]))},true);h?.ready(d=>{Array.isArray(d)&&d.forEach(([i,a,b])=>{const e=$(i);if(e&&was[i]===a)e.value=b})})</script>`;

const page = html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${b.name}</title>
${s.demo
  ? html`<meta name="claude:search" content="Sample website for a made-up plumbing and heating company, built around a 3D house. Scrolling opens the front and follows the water from the street to every room; visitors can turn the house, switch day and night, show only the pipes and pick a problem to ask for a quote."><meta name="robots" content="noindex">`
  : html`<link rel="canonical" href="${s.url}"><meta property="og:title" content="${b.name}"><meta property="og:description" content="${s.description}"><meta property="og:url" content="${s.url}"><meta property="og:image" content="${s.url.replace(/\/$/, '')}/assets/still-dusk.webp"><script type="application/ld+json">${json(schema)}</script>`}
<meta name="description" content="${s.description}">
<meta name="theme-color" content="#10252d">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${s.accent}"/><path fill="#fff" d="M16 6 5 16h3v10h6v-7h4v7h6V16h3z"/></svg>`)}">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&display=swap">
<link rel="stylesheet" href="site.css">
<style>:root{--accent:${s.accent}}</style>
</head>
<body id="top">
<a class="skip-link" href="#main">Skip to content</a>
${s.demo && html`<p class="demo">Just a sample, for a made-up company. Anything can be changed.</p>`}
<header class="site-header" data-header>
  <nav class="bar" aria-label="Main">
    <a class="brandmark" href="#top">${s.logo ? html`<img src="assets/work/${s.logo}" alt="${b.name}">` : b.name}</a>
    <div class="nav__links">${links.map(([h, t]) => html`<a href="${h}">${t}</a>`)}</div>
    <a class="btn btn--sm" href="${tel}">${b.phone}</a>
    <button class="nav__toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="drawer" aria-label="Open menu"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg></button>
  </nav>
  <div class="nav__drawer" id="drawer" data-nav-drawer hidden>${links.map(([h, t]) => html`<a href="${h}">${t}</a>`)}</div>
</header>
<main id="main">
<div class="film">
  <div class="stage">
    <img class="still" src="assets/still-dusk.webp" alt="A two-storey house at dusk with its lights on." width="1600" height="1000" fetchpriority="high">
    <canvas aria-hidden="true"></canvas>
    <div class="stage__shade"><i></i></div>
    <p class="loading" aria-hidden="true">Loading the house <b>0%</b><i></i></p>
  </div>
  <div class="beats">
    ${s.film.map(beat)}
    <section class="explore" id="look"><div class="explore__in">
      <div class="pad" tabindex="0" role="group" aria-label="3D house. Use the arrow keys to turn it and plus or minus to zoom."></div>
      <div class="pins"></div>
      <div class="explore__side">
        <div class="explore__menu"><h2>${s.look.title}</h2><p class="explore__lead"><span class="needs-3d">${s.look.drag} </span>${s.look.text}</p>
          <ul class="picks">${s.services.map((x) => html`<li><button type="button" data-id="${x.id}">${x.title}</button></li>`)}</ul></div>
        <div class="card" hidden><h3 tabindex="-1"></h3><p class="what"></p><p class="sign"><b>Time to call</b> <span></span></p>
          <div class="actions"><a class="btn btn--sm" href="#contact" data-ask="">Ask about this</a><button class="btn btn--sm btn--quiet back" type="button">Whole house</button></div></div>
      </div>
      <div class="tools" role="group" aria-label="View"><button type="button" data-tool="open" aria-pressed="true">Open front</button><button type="button" data-tool="pipes" aria-pressed="false">Pipes only</button><button type="button" data-tool="night" aria-pressed="false">Evening</button><button class="zoom" type="button" data-tool="in" aria-label="Zoom in">+</button><button class="zoom" type="button" data-tool="out" aria-label="Zoom out">−</button></div>
    </div></section>
  </div>
</div>
<section class="now" id="emergency">
  <div class="now__pic"><img src="assets/still-valve.webp" alt="The red shutoff valve on the pipe where water enters the basement." width="1200" height="1200" loading="lazy"></div>
  <div class="now__copy"><h2>${s.emergency.title}</h2><ol>${s.emergency.steps.map((x) => html`<li><h3>${x.title}</h3><p>${x.text}</p></li>`)}</ol><a class="btn" href="${tel}">Call ${b.phone}</a></div>
</section>
<section class="section fixes" id="services"><h2>What we fix</h2>
  <ul>${s.services.map((x) => html`<li><h3>${x.title}</h3><p>${x.text}</p><p class="when"><b>Time to call</b> ${x.signs}</p></li>`)}</ul></section>
<section class="section visit"><h2>${s.visit.title}</h2>
  <ol class="visit__grid">${s.visit.steps.map((x) => html`<li><h3>${x.title}</h3><p>${x.text}</p></li>`)}</ol>
  <div class="wide"><img src="assets/still-van.webp" alt="A service van parked outside the house in the morning." width="1920" height="920" loading="lazy"></div>
  ${s.reviews.length > 0 && html`<div class="quotes" id="reviews">${s.reviews.map((r) => html`<blockquote><p>“${r.quote}”</p><footer>${r.name}, ${r.source}</footer></blockquote>`)}</div>`}
  ${s.demo && !s.reviews.length && html`<p class="slot"><b>Your Google reviews go here.</b> We only use real reviews from your customers, so this sample leaves the space empty.</p>`}
</section>
${s.photos?.length > 0 && html`<section class="section work" id="work"><h2>Recent work</h2>
  <ul class="work__grid">${s.photos.map((x) => html`<li><img src="assets/work/${x.file}" alt="${x.alt || `A job by ${b.name}`}" loading="lazy">${x.alt && html`<p>${x.alt}</p>`}</li>`)}</ul></section>`}
<section class="section areas" id="areas"><div class="areas__grid"><div><h2>${s.areas.title}</h2><p>${s.areas.text}</p></div><ul class="towns">${s.areas.towns.map((t) => html`<li>${t}</li>`)}</ul></div></section>
${s.faq.length > 0 && html`<section class="section faq"><div class="faq__grid"><h2>Common questions</h2><div>${s.faq.map((f, i) => html`<details${i === 0 && raw(' open')}><summary>${f.q}</summary><p>${f.a}</p></details>`)}</div></div></section>`}
<section class="section contact" id="contact"><img src="assets/still-night.webp" alt="" width="1600" height="1000" loading="lazy">
  <div class="contact__grid">
    <div><h2>Call, or send us the details.</h2><a class="bigphone" href="${tel}">${b.phone}</a>
      <dl class="hours">${s.hours.map(([d, t]) => html`<div><dt>${d}</dt><dd>${t}</dd></div>`)}</dl></div>
    <div class="panel"><h3>Request a quote</h3>
      <form class="form" data-quote-form method="post"${send && html` action="${send}" data-done="Thanks, we’ve got it. We’ll call you back." data-failed="That didn’t send. Please call ${b.phone} instead."`}>
        ${s.form.key && html`<input type="hidden" name="access_key" value="${s.form.key}"><input type="hidden" name="subject" value="New quote request from your website"><input type="hidden" name="from_name" value="${b.name} website"><input type="hidden" name="redirect" value="${s.url.replace(/\/$/, '')}/thanks.html"><input type="checkbox" name="botcheck" tabindex="-1" aria-hidden="true" hidden>`}
        <div class="field"><label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" required></div>
        <div class="field"><label for="f-phone">Phone</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" required></div>
        <div class="field"><label for="f-service">What do you need?</label><select id="f-service" name="service">${s.services.map((x) => html`<option>${x.title}</option>`)}<option>Something else</option></select></div>
        <div class="field"><label for="f-msg">What’s going on? (optional)</label><textarea id="f-msg" name="message"></textarea></div>
        <button class="btn" type="submit">Request a quote</button>
        <p class="form__status" data-form-status hidden role="status"></p>
      </form></div>
  </div></section>
</main>
${s.demo && html`<section class="section" id="sample"><div class="faq__grid"><h2>This is just a sample</h2><div><p>The company here is made up. Yours would have your name, colors, photos, services and towns. Any part of it can be changed until it meets your standards, and features you want can be added.</p></div></div></section>`}
<footer class="site-footer"><span>© <span data-year></span> ${b.name}, ${place}</span><span>${b.license}</span><a href="mailto:${b.email}">${b.email}</a></footer>
<div class="callbar" data-callbar><a class="btn btn--quiet" href="#contact">Get a quote</a><a class="btn" href="${tel}">Call now</a></div>
<script type="application/json" id="site-data">${json({ house: { ...s.house, bytes, bytesSmall }, services: s.services, scenes: s.film.length })}</script>
<script src="site.js" defer></script>
<script type="module" src="page.js"></script>
${s.demo && raw(KEEP_TYPED)}
</body>
</html>
`;

const out = join(dirname(resolve(input)), 'dist');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), page.toString());
cpSync(join(here, 'site'), out, { recursive: true });
cpSync(join(here, '../../shared/js/site.js'), join(out, 'site.js'));
if (files.length) cpSync(assets, join(out, 'assets'), { recursive: true });
// the customer's own logo and job photos sit beside site.json, in photos/
for (const f of [s.logo, ...(s.photos || []).map((x) => x.file)].filter(Boolean)) cpSync(join(dirname(resolve(input)), 'photos', f), join(out, 'assets/work', f));
if (s.form.key) writeFileSync(join(out, 'thanks.html'), html`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Thanks</title><link rel="stylesheet" href="site.css"></head><body><section class="section"><h1>Thanks, we’ve got it.</h1><p>We’ll call you back. If it’s urgent, call <a href="${tel}">${b.phone}</a>.</p><p><a href="./">Back to ${b.name}</a></p></section></body></html>`.toString());
console.log(`Built ${join(out, 'index.html')} with ${files.length} asset files, ${(bytes / 1048576).toFixed(1)} MB of 3D (${(bytesSmall / 1048576).toFixed(1)} MB on phones)`);

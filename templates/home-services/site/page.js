// Ties the page to the 3D house: scrolling runs the film, then the visitor takes over.
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const root = document.documentElement, body = document.body;
const data = JSON.parse($('#site-data').textContent);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const film = $('.film'), stage = $('.stage'), beats = $$('.beat'), copies = beats.map((b) => $('.beat__copy', b)), explore = $('.explore'), pic = $('.still');
const steps = beats.map((b) => b.dataset.shot);
let house = null, current = null, tops = [], heights = [], exTop = 0, filmEnd = 0, shown = '';

const measure = () => {
  const y = scrollY; tops = beats.map((b) => b.getBoundingClientRect().top + y); heights = beats.map((b) => b.offsetHeight);
  exTop = explore.getBoundingClientRect().top + y; filmEnd = film.getBoundingClientRect().bottom + y;
};
function onScroll() {
  const y = scrollY; let i = 0; while (i < tops.length - 1 && y >= tops[i + 1]) i++;
  const f = clamp((y - tops[i]) / heights[i], 0, .9999), looking = y > exTop - innerHeight * .35;
  copies.forEach((c, k) => {
    const d = k === i ? f : k === i + 1 ? f - 1 : 9;                    // 0 = this step is centred
    const o = d < 0 ? clamp((d + .3) / .16) : clamp((.6 - d) / .14); c.style.opacity = o; c.style.visibility = o < .02 ? 'hidden' : '';
  });
  body.classList.toggle('past-film', y > filmEnd - 72);
  if (house) { if (looking) house.explore(); else house.film(i + f); }
  else {                                                                // stills when 3D isn't available
    const want = looking ? current?.shot || 'whole' : steps[f > .8 ? Math.min(i + 1, steps.length - 1) : i];
    if (body.classList.contains('no-3d') && want !== shown) { shown = want; pic.src = `assets/still-${want}.webp`; const day = +(want === 'morning' || want === 'whole'); root.style.setProperty('--day', day); body.classList.toggle('is-day', day > .5); explore.classList.toggle('is-dark', !day); }
  }
}
measure(); onScroll();
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', () => { measure(); onScroll(); });
document.fonts?.ready.then(() => { measure(); onScroll(); });

// slow drift on the wide picture
const wide = $('.wide');
if (wide && !still) new IntersectionObserver(([e]) => { wide.on = e.isIntersecting; }).observe(wide), addEventListener('scroll', () => { if (wide.on) { const r = wide.getBoundingClientRect(); wide.style.setProperty('--slide', clamp((innerHeight - r.top) / (innerHeight + r.height))); } }, { passive: true });

// "Ask about this" fills in the form
const pickService = (id) => { const s = data.services.find((x) => x.id === id), sel = $('#f-service'); if (s && sel) sel.value = s.title; };
document.addEventListener('click', (e) => { const a = e.target.closest('[data-ask]'); if (a) pickService(a.dataset.ask); });

// ---------------------------------------------------------------- look around
const card = $('.card'), menu = $('.explore__menu'), pins = $('.pins'), pad = $('.pad');
const tool = Object.fromEntries($$('.tools [data-tool]').map((b) => [b.dataset.tool, b]));
const press = () => { const f = house?.free; if (!f) return; tool.open.setAttribute('aria-pressed', !!f.open); tool.pipes.setAttribute('aria-pressed', !!f.xray); tool.night.setAttribute('aria-pressed', !f.day); };
function choose(s) {
  current = s; card.hidden = !s; menu.hidden = !!s;
  if (s) { $('h3', card).textContent = s.title; $('.what', card).textContent = s.text; $('.sign span', card).textContent = s.signs; $('[data-ask]', card).dataset.ask = s.id; }
  if (house) { Object.assign(house.free, { shot: s ? s.shot : 'whole', yaw: 0, pitch: 0, zoom: 1, open: 1, xray: s && s.shot === 'drains' ? 1 : 0 }); press(); }
  if (!house) onScroll();
  if (s) $('h3', card).focus({ preventScroll: true });
}
$$('.picks button').forEach((b) => b.addEventListener('click', () => choose(data.services.find((s) => s.id === b.dataset.id))));
$('.back').addEventListener('click', () => { const id = current?.id; choose(null); $(`.picks [data-id="${id}"]`)?.focus({ preventScroll: true }); });
tool.open.addEventListener('click', () => { const f = house?.free; if (!f) return; f.open = f.open ? 0 : 1; if (!f.open) { f.xray = 0; if (current) { choose(null); f.open = 0; } } press(); });
tool.pipes.addEventListener('click', () => { const f = house?.free; if (!f) return; f.xray = f.xray ? 0 : 1; if (f.xray) f.open = 1; press(); });
tool.night.addEventListener('click', () => { const f = house?.free; if (!f) return; f.day = f.day ? 0 : 1; press(); });
const zoom = (k) => { const f = house?.free; if (f) f.zoom = clamp(f.zoom * k, .75, 3.2); };
tool.in.addEventListener('click', () => zoom(1.3)); tool.out.addEventListener('click', () => zoom(1 / 1.3));

const turn = (dx, dy) => { const f = house?.free; if (!f) return; f.yaw += dx; f.pitch = clamp(f.pitch + dy, -8, 55); if (current) f.yaw = clamp(f.yaw, -50, 50); };
let grab = null, spin = 0, moved = 0;
// a drag may start on a marker as well as on the empty stage
for (const el of [pad, pins]) {
  el.addEventListener('pointerdown', (e) => { grab = [e.clientX, e.clientY]; spin = moved = 0; if (el === pad) pad.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => { if (!grab) return; const dx = e.clientX - grab[0], dy = e.clientY - grab[1]; grab = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy); spin = -dx * .3; turn(spin, e.pointerType === 'mouse' ? dy * .22 : 0); });
}
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { grab = null; });
pad.addEventListener('keydown', (e) => { const k = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[e.key]; if (k) { e.preventDefault(); turn(...k); } else if (e.key === '+' || e.key === '=') zoom(1.3); else if (e.key === '-') zoom(1 / 1.3); });
addEventListener('pointermove', (e) => { if (house && !still && e.pointerType === 'mouse' && house.mode === 'film') house.look((e.clientX / innerWidth - .5) * -5, (e.clientY / innerHeight - .5) * 2.5); }, { passive: true });

for (const s of data.services) if (s.pin) { const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); b.innerHTML = '<i></i><span></span>'; b.lastChild.textContent = s.label; b.addEventListener('click', () => { if (moved < 8) choose(s); }); s.el = b; pins.append(b); }

let day = -1;
function onframe(S) {
  const d = S.day * (1 - S.xray);                                       // the pipes-only view is dark whatever the hour
  if (Math.abs(d - day) > .004 || (d !== day && (d === 0 || d === 1))) { day = d; root.style.setProperty('--day', d.toFixed(3)); body.classList.toggle('is-day', d > .5); explore.classList.toggle('is-dark', d <= .5); }
  const f = house?.free; if (!f) return;
  if (!grab && Math.abs(spin) > .02 && house.mode !== 'film') { turn(spin, 0); spin *= .93; }
  const a = ((f.yaw + -20) % 360 + 540) % 360 - 180, on = house.mode !== 'film' && !current && S.open > .9 && Math.abs(a) < 62;
  for (const s of data.services) if (s.el) { if (on) { const [x, y] = house.project(s.pin); s.el.style.transform = `translate(${x}px,${y}px)`; } s.el.classList.toggle('is-on', on); }
}

// ---------------------------------------------------------------- start 3D
const bar = $('.loading'), pct = $('.loading b');
const fail = (why) => { console.warn('3D view unavailable:', why); house = null; shown = ''; body.classList.remove('is-live'); body.classList.add('no-3d'); onScroll(); };
const gl = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();
if (!gl || !('DecompressionStream' in window)) fail('no WebGL 2');
else {
  try {
    await document.fonts?.load('800 40px Archivo').catch(() => {});
    const { scene } = await import('./scene.js');
    const h = await scene($('canvas', stage), { ...data.house, steps, onframe, onstop: fail, keep: location.search === '?3d', onload(k) { bar.style.setProperty('--got', k); pct.textContent = `${Math.round(k * 100)}%`; } });
    house = h; window.house = h; measure(); onScroll(); press();
    requestAnimationFrame(() => requestAnimationFrame(() => body.classList.add('is-live')));
  } catch (e) { fail(e); }
}

// The 3D house. Light is precalculated per lamp (see ../model) and mixed here, so it looks soft
// and real but runs on a phone. scene(canvas, options) returns the handles the page drives.
import * as T from './three.js';

const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
const span = (x, a, b) => ease((x - a) / (b - a));

// ---------------------------------------------------------------- surfaces
// colour, roughness, texture, metres per texture tile
const SURFACE = {
  siding: ['#c9d2cc', .75], trim: ['#f1eee6', .6], cut: ['#ece7dc', .9], shingle: ['#4a5259', .95, 'shingle', 2], slate: ['#3d454b', .9],
  brick: ['#a65a43', .95, 'brick', .9], stone: ['#b9b3a7', .95, 'concrete', 1.5], terracotta: ['#b96a49', .85], block: ['#aeaca4', .95, 'block', 1], concrete: ['#a9a69e', .95, 'concrete', 2.5],
  gravel: ['#7d766b', 1, 'soil', .6], boards: ['#b67d4c', .42, 'boards', 1.15], oak: ['#b98352', .5, 'wood', .9], timber: ['#cfa572', .8, 'wood', .9], timber_end: ['#c39a69', .85, 'wood', 1.2],
  ceiling: ['#f3eee3', .95], ceiling_b: ['#bda98c', .95, 'wood', 1.5], wall_kitchen: ['#eadfbd', .9], wall_living: ['#4d6a68', .9], wall_bath: ['#d3dedb', .8], wall_bed: ['#d2a08b', .9], wall_attic: ['#a98660', .95, 'wood', 1.4],
  linen: ['#efe6d4', .95, 'fabric', .25], curtain: ['#d9cdb8', .95, 'fabric', .25], shower_curtain: ['#f3f1ea', .7], wool: ['#e2b9a4', 1, 'soil', .3], card: ['#bb9468', .95], tape: ['#d9c4a0', .5], leather: ['#7a4a2c', .55],
  cabinet: ['#335c55', .5], cab_dark: ['#1f2b2b', .8], cab_in: ['#d8c6a4', .8], counter: ['#e9e4d9', .3, 'concrete', 2], tile: ['#f4efe3', .18], tile_bath: ['#f2efe6', .16], tile_cap: ['#33504f', .2], hextile: ['#eceae2', .3, 'hex', .85],
  enamel: ['#f4efe2', .25], iron: ['#25282a', .55], black_glass: ['#0d1012', .08], fridge: ['#efe5cc', .22], paper: ['#f7f3e8', .9], note: ['#efcf62', .9], ceramic: ['#f0ece2', .25], orange: ['#e2832f', .55], lemon: ['#ecc94b', .5], kettle: ['#c4472e', .22],
  chair: ['#2e2a27', .5], shade: ['#f7e6c4', .9], rug_a: ['#8f4a36', 1, 'fabric', .2], rug_b: ['#5e7774', 1, 'fabric', .2], rug_c: ['#d8c5a2', 1, 'fabric', .2], sofa: ['#b9623a', .95, 'fabric', .2], armchair: ['#d9cbb0', .95, 'fabric', .2],
  cushion_a: ['#e6d3ac', 1, 'fabric', .2], cushion_b: ['#3f6562', 1, 'fabric', .2], throw: ['#e9dcc3', 1, 'fabric', .15], book_a: ['#8c3b2b', .8], book_b: ['#2f5553', .8], book_c: ['#d5b172', .8], book_d: ['#3a3f52', .8], door_in: ['#ede8dc', .55],
  art_a: ['#c06a43', .9], art_b: ['#47706c', .9], porcelain: ['#fbf9f3', .12], seat: ['#b98352', .4], mat: ['#c9b48f', 1, 'fabric', .2], towel: ['#d98f6a', 1, 'fabric', .15], sheet: ['#f6f1e6', .95], duvet: ['#eee4d0', .95, 'fabric', .4], wardrobe: ['#6d8683', .6],
  heater: ['#f0efe9', .3], heater_band: ['#c9c8c2', .4], heater_panel: ['#30363a', .5], label: ['#e7c24e', .7], dial: ['#c9412b', .5], boiler: ['#6c868c', .4], boiler_dark: ['#39464b', .5], tank_red: ['#c4412c', .35], appliance: ['#f1f1ed', .25], sink_tub: ['#d6d6d0', .5],
  bottle_a: ['#3b7f8f', .3], bottle_b: ['#d9a441', .35], bottle_c: ['#7a9a55', .35], bucket: ['#3f7fa0', .4], paint_a: ['#c9d2cc', .5], paint_b: ['#b9623a', .5], paint_c: ['#4d6a68', .5], panel: ['#6e7477', .5], pvc: ['#e6e4dd', .4], pvc_nut: ['#c9c6bd', .5], radiator: ['#f3efe4', .35], valve: ['#cf3d24', .35],
  soil: ['#7a523a', 1, 'soil', 2.2], clay: ['#a4704d', 1, 'soil', 3], topsoil: ['#4a3426', 1, 'soil', 1.6], lawn: ['#76793f', 1, 'lawn', 2.2], hedge: ['#4f6138', 1, 'lawn', .7], bark: ['#6d5a4b', 1, 'soil', .8], sewer_dark: ['#17120e', 1], paving: ['#b8b1a3', .95, 'concrete', 2], asphalt: ['#50535a', .95, 'soil', 1.2], paint: ['#ece7da', .8],
  mailbox: ['#33504f', .4], frontdoor: ['#b5532a', .4], pumpkin: ['#d7792c', .6], van: ['#f2f0ea', .25], van_brand: ['#b5532a', .3], van_arch: ['#14181a', .9], headlight: ['#f5f3ea', .1], taillight: ['#a82318', .2], tyre: ['#1d1f21', .9],
};
const METAL = { copper: ['#d98a5f', .24], chrome: ['#e8ecee', .1], brass: ['#d9b066', .28], steel: ['#c8cccd', .28], galv: ['#aeb4b6', .42], mirror: ['#dfe6e8', .04], rim: ['#c9cdd0', .3] };
const GLOW = new Set(['bulb', 'globe', 'shade']);

// light colours for evening and morning
const TINT = { sky: [[.092, .135, .21], [.5, .6, .72]], sun: [[0, 0, 0], [1.16, .91, .64]] };
const LAMP = [1.0, .74, .47];

// where the camera goes: target, the width and height that must fit, turn and tilt in degrees
const SHOT = {
  dusk: { t: [0, 3.7, 1.5], w: 13.5, h: 11.5, yaw: -27, pitch: 9 },
  street: { t: [4.5, -1.15, 3.4], w: 3.4, h: 2.7, yaw: -24, pitch: 9, focus: 'basement' },
  heater: { t: [2.0, -1.2, 2.2], w: 3.2, h: 2.7, yaw: 13, pitch: 7, focus: 'basement' },
  kitchen: { t: [-2.55, 1.35, -1.2], w: 3.1, h: 2.5, yaw: 7, pitch: 9, focus: 'kitchen' },
  sink: { t: [-2.7, .98, -2.7], w: 1.5, h: 1.3, yaw: 8, pitch: 11, focus: 'kitchen' },
  heating: { t: [2.7, 1.5, -1.6], w: 3.5, h: 2.6, yaw: -11, pitch: 8, focus: 'living' },
  bathroom: { t: [-2.75, 4.35, -1.0], w: 2.9, h: 2.4, yaw: 12, pitch: 9, focus: 'bath' },
  drains: { t: [1.6, 2.6, 2.6], w: 13, h: 12.6, yaw: 16, pitch: 4, focus: 'pipes' },
  morning: { t: [0, 3.4, 2.4], w: 14, h: 11, yaw: 24, pitch: 10 },
  whole: { t: [0, 3.0, 1.0], w: 13.5, h: 12.8, yaw: -20, pitch: 10 },
  // stills only: these fill the picture instead of leaving room for words
  valve: { t: [3.85, -1.2, 3.45], w: 1.15, h: 1.0, yaw: -28, pitch: 12, focus: 'basement', full: 1 },
  van: { t: [-.6, 1.1, 6], w: 13.5, h: 5.4, yaw: 17, pitch: 6, full: 1 },
  night: { t: [2.2, 3.1, 0], w: 12, h: 8.4, yaw: -31, pitch: 5, full: 1, empty: 1 },
};
// what each step of the scroll film shows
const STEP = {
  dusk: { open: 0, day: 0 }, street: { open: 1, day: 0, flow: 1.15 }, heater: { open: 1, day: 0, flow: 2 }, kitchen: { open: 1, day: 0, flow: 3.4 }, heating: { open: 1, day: 0, flow: 3.6 },
  bathroom: { open: 1, day: 0, flow: 4.4 }, drains: { open: 1, day: 0, flow: 5, xray: 1 }, morning: { open: 0, day: 1, flow: 5, van: 1 },
};

export async function scene(canvas, opt = {}) {
  const small = opt.small ?? Math.min(innerWidth, innerHeight) < 700;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opt.capture });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.autoClear = false;
  const world = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, .5, 120);

  // ---- files, with real progress
  const base = opt.base || 'assets/';
  const man = await (await fetch(base + 'house.json')).json();
  const keys = Object.keys(man.light), sfx = small ? '-s' : '';
  let got = 0; const total = (small ? opt.bytesSmall : opt.bytes) || 6e6;
  const grab = async (u) => {
    const r = await fetch(base + u); if (!r.ok) throw new Error(u + ' ' + r.status);
    const parts = [], rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; opt.onload?.(clamp(got / total)); }
    return new Blob(parts);
  };
  const image = async (u) => createImageBitmap(await grab(u));
  const texKeys = ['boards', 'wood', 'brick', 'block', 'concrete', 'soil', 'lawn', 'shingle', 'fabric', 'hex'];
  const [bin, lights, tex] = await Promise.all([
    grab('model.json').then(async (b) => {
      const { z } = JSON.parse(await b.text()), s = atob(z), u = new Uint8Array(s.length); for (let i = 0; i < u.length; i++) u[i] = s.charCodeAt(i);
      return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    }),
    Promise.all(keys.map((k) => image(`light-${k}${sfx}.webp`))),
    Promise.all(texKeys.map((k) => image(`tex-${k}.webp`))),
  ]);

  // ---- light mixing: four lamps to a texture, then one blended lightmap per half of the house
  const px = lights[0].width, quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.Camera();
  quad.frustumCulled = false;
  const draw = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quad, flat); renderer.setRenderTarget(null); };
  const VS = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  const packMat = new T.ShaderMaterial({ uniforms: { t: { value: null }, m: { value: new T.Vector4() } }, vertexShader: VS, fragmentShader: 'uniform sampler2D t; uniform vec4 m; varying vec2 v; void main(){ gl_FragColor = texture2D(t, vec2(v.x, 1. - v.y)).r * m; }', blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor, depthTest: false, depthWrite: false });
  const atlas = {};
  for (const id of 'AB') {
    const mine = keys.filter((k) => k.endsWith(id)), packs = [];
    renderer.setClearColor(0, 0);
    for (let i = 0; i < 8; i += 4) { const r = new T.WebGLRenderTarget(px, px, { depthBuffer: false }); renderer.setRenderTarget(r); renderer.clear(); packs.push(r); }
    mine.forEach((k, i) => {
      const t = new T.Texture(lights[keys.indexOf(k)]); t.generateMipmaps = false; t.minFilter = T.LinearFilter; t.flipY = false; t.needsUpdate = true;
      packMat.uniforms.t.value = t; packMat.uniforms.m.value.set(...[0, 1, 2, 3].map((c) => +(c === i % 4)));
      draw(packMat, packs[i >> 2]); t.dispose(); lights[keys.indexOf(k)].close?.();
    });
    const out = new T.WebGLRenderTarget(px, px, { type: T.HalfFloatType, depthBuffer: false }); out.texture.channel = 1;
    const mat = new T.ShaderMaterial({ uniforms: { a: { value: packs[0].texture }, b: { value: packs[1].texture }, c: { value: mine.concat(Array(8 - mine.length).fill()).map(() => new T.Vector3()) } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D a, b; uniform vec3 c[8]; varying vec2 v; void main(){ vec4 p = texture2D(a, v), q = texture2D(b, v); p *= p; q *= q; gl_FragColor = vec4(p.r*c[0] + p.g*c[1] + p.b*c[2] + p.a*c[3] + q.r*c[4] + q.g*c[5] + q.b*c[6] + q.a*c[7], 1.); }' });
    atlas[id] = { mine, out, mat };
  }

  // ---- reflections for metal, glass and glazed surfaces
  const envScene = new T.Scene(), room = new T.Mesh(new T.BoxGeometry(20, 12, 20), new T.MeshBasicMaterial({ color: '#4c4a48', side: T.BackSide })); envScene.add(room);
  for (const [x, y, z, w, h, d, c, k] of [[0, 5.8, 0, 9, .1, 7, '#fff2dd', 5], [-9.8, 1, 2, .1, 6, 5, '#cfe4f2', 4], [9.8, 0, -3, .1, 7, 4, '#ffd9ad', 3], [0, 0, 9.8, 7, 5, .1, '#e6eef2', 2.4], [0, -5.9, 0, 20, .1, 20, '#5b4030', .7]]) {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); envScene.add(m);
  }
  const pm = new T.PMREMGenerator(renderer); world.environment = pm.fromScene(envScene, .02).texture; pm.dispose();

  // ---- materials
  const maps = Object.fromEntries(texKeys.map((k, i) => { const t = new T.Texture(tex[i]); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return [k, t]; }));
  const mats = {}, colors = opt.colors || {}, reflect = [];
  const material = (name, at) => mats[name + at] ||= (() => {
    if (GLOW.has(name)) { const m = new T.MeshBasicMaterial({ color: '#fff', side: T.DoubleSide }); m.userData.glow = name; return m; }
    if (name === 'glass' || name === 'van_glass') { const m = new T.MeshStandardMaterial({ color: name === 'glass' ? '#9fb6bd' : '#10191d', roughness: .04, metalness: .2, transparent: true, opacity: name === 'glass' ? .2 : 1, side: T.DoubleSide, envMapIntensity: .8, depthWrite: name !== 'glass', emissive: name === 'glass' ? '#ff8f2e' : '#000', emissiveIntensity: 0 }); reflect.push([m, .8]); return m; }
    if (METAL[name]) { const [c, r] = METAL[name], m = new T.MeshStandardMaterial({ color: c, roughness: r, metalness: 1 }); if (name === 'mirror') m.envMap = world.environment; reflect.push([m, name === 'mirror' ? .3 : 1]); return m; }
    if (name === 'leaf' || name === 'van_line') { const m = new T.MeshStandardMaterial({ color: name === 'leaf' ? '#4f7146' : '#8f8d86', roughness: .7, side: T.DoubleSide }); reflect.push([m, .55]); return m; }
    const [c, r, tx, size] = SURFACE[name] || ['#cfc9bd', .8];
    const m = new T.MeshStandardMaterial({ color: colors[name] || c, roughness: r, lightMap: at ? atlas[at].out.texture : null, lightMapIntensity: Math.PI, envMapIntensity: r < .35 ? 1 : .5, side: ['lawn', 'linen', 'curtain', 'shower_curtain', 'sewer_dark', 'van_arch', 'van_brand', 'trim'].includes(name) ? T.DoubleSide : T.FrontSide });
    if (tx) { m.map = maps[tx].clone(); m.map.repeat.setScalar(1 / 512 / size); m.map.needsUpdate = true; m.color.multiplyScalar(1.3); }
    // the light image already holds the soft light, so reflections only add shine, and only where light falls
    if (at) m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', T.ShaderChunk.lights_fragment_maps.replace(/iblIrradiance \+= [^;]+;/, '') + '\nradiance *= clamp(dot(irradiance, vec3(.33)) * .45, 0., 1.);'); };
    if (name === 'radiator') { m.emissive = new T.Color('#ff4a12'); m.emissiveIntensity = 0; }
    return m;
  })();

  // ---- geometry
  const part = {}, hinge = { left: [-4.56, 0, 3.74], right: [4.56, 0, 3.74] };
  const group = (k) => part[k] ||= (() => { const g = new T.Group(); g.position.set(...(hinge[k] || [0, 0, 0])); world.add(g); return g; })();
  // numbers are stored as differences, split into byte planes; put them back together
  const read = (A, at, n, from, to, bits) => {
    const o = new A(n * to), len = n * from;
    for (let c = 0; c < from; c++) for (let i = 0, v = 0, p = at + c * n; i < n; i++, p++) { let z = bin[p]; for (let b = 8, k = p + len; b < bits; b += 8, k += len) z |= bin[k] << b; z >>>= 0; v += z & 1 ? -((z + 1) / 2) : z / 2; o[i * to + c] = v; }
    return o;
  };
  for (const m of man.meshes) {
    const g = new T.BufferGeometry(), set = (k, A, o, from, to, norm, bits = 16) => g.setAttribute(k, new T.BufferAttribute(read(A, o, m.n, from, to, bits), to, norm));
    set('position', Uint16Array, m.p, 3, 4, true); set('normal', Int8Array, m.nr, 3, 4, true, 8); set('uv', Int16Array, m.u0, 2, 2, false); set('uv1', Uint16Array, m.u1, 2, 2, true);
    g.setIndex(new T.BufferAttribute(m.wide ? read(Uint32Array, m.ix, m.i, 1, 1, 32) : read(Uint16Array, m.ix, m.i, 1, 1, 16), 1));
    const o = new T.Mesh(g, material(m.mat, m.atlas)), h = hinge[m.part] || [0, 0, 0];
    o.scale.setScalar(man.span); o.position.set(man.lo[0] - h[0], man.lo[1] - h[1], man.lo[2] - h[2]);
    if (m.mat === 'glass') o.renderOrder = 2;
    group(m.part).add(o);
  }
  part.valve.position.set(4.05, -1.2, 3.53);

  // ---- the van's lettering, drawn from the business name
  {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 300; const x = c.getContext('2d');
    const [a, ...b] = (opt.sign || ['Your name']).filter(Boolean); x.fillStyle = colors.van_brand || '#b5532a'; x.textBaseline = 'alphabetic';
    const fit = (s, w, max, y, wt) => { let z = max; do x.font = `${wt} ${z}px Archivo, Arial, sans-serif`; while (x.measureText(s).width > w && z-- > 20); x.fillText(s, 20, y); return z; };
    const z = fit(a, 980, 118, 125, 800); x.fillStyle = '#22333a'; if (b[0]) fit(b[0], 980, 58, 125 + z * .3 + 48, 500); if (b[1]) fit(b[1], 980, 58, 276, 700);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    part.vanSign = new T.MeshBasicMaterial({ map: t, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [1, -1]) { const p = new T.Mesh(new T.PlaneGeometry(1.94, .57), part.vanSign); p.position.set(-1.14, 1.5, s * .985); p.rotation.set(s * -.05, s > 0 ? 0 : Math.PI, 0); part.van.add(p); }
    const sh = document.createElement('canvas'); sh.width = sh.height = 128; const q = sh.getContext('2d'), gr = q.createRadialGradient(64, 64, 20, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = gr; q.fillRect(0, 0, 128, 128);
    const p = new T.Mesh(new T.PlaneGeometry(6, 3), new T.MeshBasicMaterial({ map: new T.CanvasTexture(sh), transparent: true, depthWrite: false, opacity: .8 })); p.rotation.x = -Math.PI / 2; p.position.y = .012; part.van.add(p);
  }

  // ---- leaves: some on the trees, some on the grass
  const leafMat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  {
    let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, spots = [];
    for (const p of man.tips) if (rnd() < .62) for (let i = 0; i < 2; i++) spots.push([p[0] + (rnd() - .5) * .3, p[1] - rnd() * .16, p[2] + (rnd() - .5) * .3, 1]);
    for (let i = 0; i < (small ? 260 : 620); i++) { const x = (rnd() - .5) * 17, z = rnd() * 9 - 5.5; if (Math.abs(x) > 4.9 || z < -4) spots.push([x, .06, z, 0]); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, -1, .55, .12, 0, 0, 0, 1, -.55, .12, 0]), 3)); g.setIndex([0, 2, 1, 0, 3, 2]);
    const L = new T.InstancedMesh(g, leafMat, spots.length), d = new T.Object3D(), c = new T.Color(), tones = ['#b5532a', '#c97b34', '#9a4a26', '#d29a45', '#7f4a2a'];
    spots.forEach(([x, y, z, up], i) => { d.position.set(x, y, z); d.rotation.set(up ? rnd() * 6 : rnd() * .5 - .25, rnd() * 6, up ? rnd() * 6 : rnd() * .5 - .25); d.scale.setScalar(.055 + rnd() * .045); d.updateMatrix(); L.setMatrixAt(i, d.matrix); L.setColorAt(i, c.set(tones[Math.floor(rnd() * 5)])); });
    world.add(L);
  }

  // ---- water inside the pipes
  const flowScene = new T.Scene(), flowMats = [], HUE = { cold: '#58c4f5', hot: '#ff6a2b', heat: '#ffb03a', waste: '#c9a873' };
  for (const [name, p] of Object.entries(man.pipes)) {
    const pts = p.pts.map((q) => new T.Vector3(...q)), curve = new T.CurvePath();
    for (let i = 1; i < pts.length; i++) curve.add(new T.LineCurve3(pts[i - 1], pts[i]));
    const len = curve.getLength(), pos = [], along = [], nor = [], ix = [], n = 10, r = p.r * 1.2 + .004;
    let acc = 0, u = new T.Vector3(0, 0, 1);
    pts.forEach((q, i) => {
      const d = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
      if (Math.abs(u.dot(d)) > .9) u.set(d.y, d.z, d.x); u.addScaledVector(d, -u.dot(d)).normalize(); const w = d.clone().cross(u);
      if (i) acc += q.distanceTo(pts[i - 1]);
      for (let j = 0; j < n; j++) { const a = j / n * 6.2832, v = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)); nor.push(v.x, v.y, v.z); pos.push(q.x + v.x * r, q.y + v.y * r, q.z + v.z * r); along.push(acc); if (i) { const k = (j + 1) % n, a0 = (i - 1) * n, b0 = i * n; ix.push(a0 + j, a0 + k, b0 + k, a0 + j, b0 + k, b0 + j); } }
    });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('along', new T.Float32BufferAttribute(along, 1)); g.setIndex(ix);
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { hue: { value: new T.Color(HUE[p.kind]) }, head: { value: 0 }, t: { value: 0 }, k: { value: 1 }, solid: { value: 0 } },
      vertexShader: 'attribute float along; varying float a, f; void main(){ a = along; vec4 p = modelViewMatrix * vec4(position, 1.); f = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }',
      fragmentShader: `uniform vec3 hue; uniform float head, t, k, solid; varying float a, f;
       
        void main(){ if (a > head) discard; float w = fract(a * .9 - t); float s = smoothstep(0., .5, w) * smoothstep(1., .55, w);
        float tip = smoothstep(head - .5, head, a) * step(head, 900.); float core = mix(.35, 1., f * f);
        vec3 c = hue * (.75 + .7 * s + 1.4 * tip) + s * s * .22; gl_FragColor = vec4(c, k * core * mix(.42 + .5 * s + tip * .5, .82 + .18 * s, solid));
#include <colorspace_fragment>
}` });
    m.userData = { len, order: p.order, kind: p.kind, name }; flowMats.push(m); flowScene.add(new T.Mesh(g, m));
  }
  const dim = new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { k: { value: 0 } }, vertexShader: VS, fragmentShader: 'uniform float k; varying vec2 v; void main(){ gl_FragColor = vec4(vec3(.035, .07, .085) * k, k); }', premultipliedAlpha: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor });

  // ---- shower, drip, puddle, chimney steam
  const drops = (n, col) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 6), 3)); const m = new T.LineSegments(g, new T.LineBasicMaterial({ color: col, transparent: true, opacity: .6 })); m.frustumCulled = false; world.add(m); return m; };
  const N = 280, shower = drops(N, '#e8f5fb'), rose = [-2.97, 5.08, -.55];
  const drip = new T.Mesh(new T.SphereGeometry(.0095, 10, 8), new T.MeshBasicMaterial({ color: '#a9dcf5' })); world.add(drip);
  const puff = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c); return Array.from({ length: 14 }, () => { const s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0 })); world.add(s); return s; }); })();
  const halo = [['kitchen', -2.55, 2.0, .9, .9], ['living', .5, 1.72, -.8, .8], ['bath', -2.4, 5.47, .8, .7], ['bed', 2.2, 4.1, -2.95, .7], ['attic', 0, 8.22, 2, .6], ['basement', -1.9, -.42, 1.2, .8], ['basement', 2, -.14, 1, .7], ['street', -6.2, 3.45, 6.1, 2.6], ['street', 1.83, 1.76, 3.98, 1.1]].map(([k, x, y, z, s]) => { const m = new T.Sprite(new T.SpriteMaterial({ map: puff[0].material.map, color: '#ffc27a', transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0 })); m.position.set(x, y, z); m.scale.setScalar(s); m.userData = k; world.add(m); return m; });

  // ---------------------------------------------------------------- state
  const S = { open: 0, day: 0, xray: 0, flow: 0, van: 0, valve: 0, drip: 1, shower: 0, warm: 0, focus: {}, off: [0, 0] };
  const view = { t: new T.Vector3(), yaw: 0, pitch: 0, dist: 40, sx: 0, sy: 0 }, goal = { ...view, t: new T.Vector3() };
  const rooms = ['basement', 'kitchen', 'living', 'bath', 'bed', 'attic', 'street'];
  let W = 1, H = 1, last = 0, clock = 0, dirty = true, dpr = 1, slow = .016, frames = 0, lag = 0, primed = false;
  const size = () => { if (W === canvas.clientWidth && H === canvas.clientHeight) return; W = canvas.clientWidth; H = canvas.clientHeight; dpr = Math.min(devicePixelRatio, small ? 2 : 1.75, opt.dpr || 9); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); };
  const portrait = () => W / H <= 1.2;   // the same line the stylesheet draws
  // distance that fits a w x h subject into the part of the screen the words leave free
  const frame = (s, wide) => {
    const v = Math.tan(cam.fov * Math.PI / 360), a = W / H, p = portrait(), fw = wide || p ? .94 : .6, fh = p && !wide ? .5 : s.full ? 1 : .88;
    return Math.max(s.h / 2 / v / fh, s.w / 2 / v / a / fw) + 1;
  };
  const shift = (wide) => wide ? [0, 0] : portrait() ? [0, .4] : [.32, 0];
  const put = (g, s, wide, yaw = 0, pitch = 0, zoom = 1) => { g.t.set(...s.t); g.yaw = s.yaw + yaw; g.pitch = s.pitch + pitch; g.dist = frame(s, wide) / zoom; [g.sx, g.sy] = shift(wide); };
  const tmp = { ...view, t: new T.Vector3() }, tmp2 = { ...view, t: new T.Vector3() };
  const steps = opt.steps || [];
  let mode = 'film', film = 0, hold = 0;
  const free = { yaw: 0, pitch: 0, zoom: 1, shot: 'whole', open: 1, day: 1, xray: 0 };

  function direct() {                                                        // decide where everything should be
    const F = {}; let st;
    if (mode === 'film') {
      const i = clamp(Math.floor(film), 0, steps.length - 1), j = Math.min(i + 1, steps.length - 1), f = film - i, k = span(f, .58, 1);
      const a = SHOT[steps[i]], b = SHOT[steps[j]], drift = still ? 0 : (f - .3) * 7;
      put(tmp, a, false, drift); put(tmp2, b, false, (f - 1.3) * (still ? 0 : 7));
      goal.t.lerpVectors(tmp.t, tmp2.t, k); for (const q of ['yaw', 'pitch', 'sx', 'sy']) goal[q] = lerp(tmp[q], tmp2[q], k);
      goal.dist = Math.exp(lerp(Math.log(tmp.dist), Math.log(tmp2.dist), k)) * (1 + (a !== b && i > 0 && i < steps.length - 2 ? .32 * Math.sin(Math.PI * k) : 0));
      const A = STEP[steps[i]], B = STEP[steps[j]];
      const op = lerp(A.open, B.open, A.open < B.open ? span(f, .42, .95) : span(f, .6, 1));
      st = { open: op, day: lerp(A.day, B.day, k), xray: lerp(A.xray || 0, B.xray || 0, span(f, .6, .95)), flow: lerp(A.flow || 0, B.flow || 0, clamp((f - .1) / .9)), van: lerp(A.van || 0, B.van || 0, span(f, .8, 1)) };
      if (steps[i] === 'morning') st.van = 1;
      st.valve = steps[i] === 'street' ? span(f, .08, .3) * (1 - span(f, .5, .66)) : 0;
      st.drip = steps.indexOf('kitchen') < 0 || film < steps.indexOf('kitchen') + .32 ? 1 : 0;
      st.warm = span(film, steps.indexOf('heating') - .15, steps.indexOf('heating') + .35) * (1 - span(film, steps.indexOf('heating') + .9, steps.indexOf('heating') + 1.6) * .8);
      st.shower = steps[i] === 'bathroom' || (steps[j] === 'bathroom' && f > .8) ? 1 : 0;
      F[a.focus || 'all'] = (F[a.focus || 'all'] || 0) + 1 - k; F[b.focus || 'all'] = (F[b.focus || 'all'] || 0) + k;
    } else {
      const s = SHOT[free.shot], whole = free.shot === 'whole';
      put(goal, s, s.full || (whole && !portrait()), free.yaw, free.pitch, free.zoom); if (whole) { goal.sy = portrait() ? .16 : .04; goal.sx = portrait() ? 0 : .3; if (!portrait()) goal.dist *= Math.max(1, 1.55 * H / W); /* step back in squarer windows, so the list keeps its room */ }
      st = { open: free.open, day: free.day, xray: free.xray, flow: 9, van: s.empty ? 0 : 1, valve: 0, drip: free.shot === 'sink' ? 1 : 0, warm: free.shot === 'heating' ? 1 : .2, shower: free.shot === 'bathroom' ? 1 : 0 };
      F[s.focus || 'all'] = 1;
    }
    return [st, F];
  }

  function light() {
    const day = S.day;
    for (const id of 'AB') {
      const A = atlas[id];
      A.mine.forEach((k, i) => {
        const g = k.slice(0, -1), top = man.light[k], c = A.mat.uniforms.c.value[i];
        if (TINT[g]) c.set(...TINT[g][0].map((a, n) => lerp(a, TINT[g][1][n], day))).multiplyScalar(top);
        else { const f = S.focus[g] ?? 1, shut = 1 - S.open, w = 1.25 * f * (g === 'street' ? shut * lerp(2.1, .02, day) : lerp(1 + shut * 1.1, .22 + clamp((f - 1) / .35) * .5, day)) /* windows glow against the dusk */; c.set(LAMP[0] * w, LAMP[1] * w, LAMP[2] * w).multiplyScalar(top); }
      });
      draw(A.mat, A.out);
    }
    for (const m of Object.values(mats)) if (m.userData.glow) { const k = lerp(1, .55, day); m.color.setRGB(...(m.userData.glow === 'shade' ? [1.25 * k, .86 * k, .5 * k] : [3 * k, 2.3 * k, 1.5 * k])); }
    for (const [m, k] of reflect) m.envMapIntensity = k * lerp(.62, 1.05, day);
    part.vanSign.color.setScalar(lerp(.35, 1.05, day)); leafMat.color.setRGB(lerp(.3, 1.05, day), lerp(.34, .98, day), lerp(.42, .85, day));
    renderer.toneMappingExposure = lerp(1.12, .96, day);
  }

  const sig = [];
  function tick(now) {
    const gap = (now - last) / 1000, dt = clamp(gap, 0, .05); last = now; if (!still) clock += dt;
    const [st, F] = direct(), snap = !primed || opt.capture || still, q = (r) => snap ? 1 : 1 - Math.exp(-dt * r);
    primed = true;
    for (const k in st) S[k] = lerp(S[k], st[k], q(mode === 'film' ? 7 : 3.2));
    for (const r of rooms) S.focus[r] = lerp(S.focus[r] ?? 1, (F.all || 0) + (F[r] || 0) * 1.35 + (1 - (F.all || 0) - (F[r] || 0)) * .3, q(4));
    const c = q(mode === 'film' ? 6.5 : 4.2);
    view.t.lerp(goal.t, c); for (const k of ['yaw', 'pitch', 'dist', 'sx', 'sy']) view[k] = lerp(view[k], goal[k], c);
    const yaw = (view.yaw + S.off[0]) * Math.PI / 180, pit = clamp(view.pitch + S.off[1], -4, 72) * Math.PI / 180;
    cam.position.set(Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)).multiplyScalar(view.dist).add(view.t);
    cam.aspect = W / H; cam.near = Math.max(.2, view.dist * .08); cam.updateProjectionMatrix(); cam.lookAt(view.t); cam.projectionMatrix.elements[8] -= view.sx; cam.projectionMatrix.elements[9] -= view.sy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld();

    // the front garden sinks away, then the front opens like a doll's house
    const drop = span(S.open, 0, .5), swing = span(S.open, .22, .8), away = span(S.open, .66, 1);
    part.front.position.y = -11 * drop * drop; part.front.visible = drop < .985; part.van.visible = part.front.visible && S.van > .002;
    part.van.position.set(lerp(-15, -1.3, S.van), part.front.position.y - .1, 7.75); part.van.rotation.z = Math.sin(S.van * 3.14) * -.012;
    for (const [k, d] of [['left', -1], ['right', 1]]) { part[k].rotation.y = d * swing * 2.62; part[k].position.x = d * (4.56 + away * 2); part[k].position.y = -15 * away * away; part[k].visible = away < .985; }
    part.valve.rotation.z = -S.valve * 9.4;
    if (mats.radiatorA) mats.radiatorA.emissiveIntensity = S.warm * .16;

    const key = [S.day, S.open, ...rooms.map((r) => S.focus[r])].map((v) => v.toFixed(3)).join(); if (key !== sig[0]) { sig[0] = key; light(); }
    for (const m of flowMats) {
      const u = m.uniforms, o = m.userData; u.t.value = clock * (o.kind === 'waste' ? .9 : .7); u.head.value = S.flow > 8 ? 999 : clamp((S.flow - o.order * .8) / 1.1) * (o.len + .6) + (S.flow - o.order * .8 > 1.1 ? 999 : 0);
      u.solid.value = S.xray; u.k.value = (o.kind === 'waste' ? S.xray : 1) * (o.kind === 'cold' || o.kind === 'hot' ? 1 - S.valve * .93 : 1) * (S.open > .5 || S.xray > .02 ? 1 : 0);
    }
    const spray = shower.geometry.attributes.position; shower.visible = S.shower > .05; shower.material.opacity = .75 * S.shower;
    if (shower.visible) { for (let i = 0; i < N; i++) { const a = i * 2.4, r = .1 * Math.sqrt((i % 60) / 60), f = (i * .137 + clock * 1.5) % 1, x = rose[0] + Math.cos(a) * r * (1 + f * .7), z = rose[2] + Math.sin(a) * r * (1 + f * .7), y = rose[1] - f * 1.55; spray.setXYZ(i * 2, x, y, z); spray.setXYZ(i * 2 + 1, x, y - .13, z); } spray.needsUpdate = true; }
    const d = (clock * .8) % 1; drip.visible = S.drip > .5; drip.position.set(-2.7, .74 - Math.max(0, d - .35) ** 2 * .95, -2.9); drip.scale.set(1, 1 + Math.max(0, d - .35), 1).multiplyScalar(d < .35 ? d / .35 : 1);
    puff.forEach((s, i) => { const f = (clock * .07 + i / puff.length) % 1; s.position.set(4.86 + f * f * 1.6, 9 + f * 2.6, -.95 - (i % 2) * .4); s.scale.setScalar(.25 + f * 1.3); s.material.opacity = .3 * Math.sin(f * 3.14) * lerp(.55, .8, S.day); });
    for (const h of halo) h.material.opacity = (1 - S.day) * (h.userData === 'street' ? .55 * clamp(1 - S.open * 5) : .34 * (S.focus[h.userData] ?? 1) * clamp(S.open * 3 - 1.4));
    if (mats.glass) mats.glass.emissiveIntensity = 1.5 * (1 - S.day) * clamp(1 - S.open * 2);        // lit windows seen from outside

    renderer.setClearColor(0, 0); renderer.clear(); renderer.render(world, cam);
    if (S.xray > .01) { dim.uniforms.k.value = S.xray * .74; draw(dim, null); renderer.clearDepth(); const hid = world.children.filter((o) => o.visible && o !== part.pipes); hid.forEach((o) => { o.visible = false; }); if (S.xray > .5) renderer.render(world, cam); hid.forEach((o) => { o.visible = true; }); }
    renderer.render(flowScene, cam);
    opt.onframe?.(S);
    // keep it smooth: first draw fewer pixels, and on a machine with no graphics chip hand over to the stills
    if (!opt.capture && gap > 0 && gap < 1 && ++frames > 5) {
      slow = lerp(slow, gap, .05);
      if (slow > .03 && dpr > 1) { dpr = Math.max(1, dpr - .25); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); slow = .016; }
      lag = gap > .16 ? lag + 1 : Math.max(0, lag - 2); if (lag > 9 && !opt.keep) stop('too slow on this device');
    }
  }

  size(); addEventListener('resize', size);
  let on = true, dead = false; const loop = (n) => { if (dead) return; requestAnimationFrame(loop); if (on && !document.hidden) tick(n); };
  const stop = (why) => { if (dead) return; dead = true; removeEventListener('resize', size); opt.onstop?.(why); };
  canvas.addEventListener('webglcontextlost', () => stop('the graphics context was lost'));
  new IntersectionObserver((e) => { on = e[0].isIntersecting; }).observe(canvas);
  if (!opt.capture) requestAnimationFrame(loop);
  const v3 = new T.Vector3();
  return {
    free, state: S, tick, size,
    film(x) { film = still ? Math.min(Math.floor(x + .35), steps.length - 1) + .3 : x; mode = 'film'; }, explore() { mode = 'free'; }, get mode() { return mode; },
    look(x, y) { S.off[0] = lerp(S.off[0], x, .06); S.off[1] = lerp(S.off[1], y, .06); },
    project(p) { v3.set(...p).project(cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H, v3.z < 1]; },
    stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr }),
  };
}

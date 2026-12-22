import * as THREE from 'three';
import * as SH from './shaders.js';
import { makeSound } from './sound.js';
import D from '../data/world.json';

const $ = (s) => document.querySelector(s);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- данные ---------- */
const b64 = $('#bin').textContent.trim();
let bytes; if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(b64); else { const s = atob(b64); bytes = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); }
$('#bin').remove();
const view = (T, [o, n]) => new T(bytes.buffer, bytes.byteOffset + o, n);

const canvas = $('canvas');
const R3 = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
R3.autoClear = false; R3.outputColorSpace = THREE.LinearSRGBColorSpace;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 1, 260);
scene.matrixWorldAutoUpdate = true;

/* ---------- материалы ---------- */
const light = new THREE.DataTexture(view(Uint8Array, D.light), D.LM, D.LM, THREE.RGBAFormat); light.minFilter = light.magFilter = THREE.LinearFilter; light.needsUpdate = true;
const SM = 2048, shadowRT = new THREE.WebGLRenderTarget(SM, SM, { depthBuffer: true });
shadowRT.depthTexture = new THREE.DepthTexture(SM, SM, THREE.UnsignedIntType); shadowRT.depthTexture.compareFunction = THREE.LessEqualCompare; shadowRT.depthTexture.minFilter = shadowRT.depthTexture.magFilter = THREE.LinearFilter;
const u = (value) => ({ value });
const U = {
  uShadow: u(shadowRT.depthTexture), uShadowM: u(new THREE.Matrix4()), uShadowPx: u(1 / SM), uSun: u(V3(0, 1, 0)), uSunC: u(V3()), uSky: u(V3()), uGround: u(V3()), uCam: u(V3()), uHaze: u(V3()), uHazeK: u(0), uExp: u(1), uT: u(0), uNight: u(0),
  uL: u([0, 0, 0, 0, 0, 0, 0]), uHeadP: u(V3()), uHeadD: u(V3(1, 0, 0)), uHead: u(0), uR: u(D.R), uLight: u(light), uTop: u(V3()), uBot: u(V3()), uAsp: u(1), uPx: u(800), uFall: u(0), uDrift: u(0), uAmt: u(0), uFlake: u(V3(1, 1, 1)), uK: u(1),
};
const raw = (vertexShader, fragmentShader, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: { ...U, ...o.uniforms }, defines: o.defines || {}, ...o.p });
const geos = {};
const casters = [];
function geometry(name) {
  if (geos[name]) return geos[name];
  const m = D.meshes[name], g = new THREE.BufferGeometry(), A = (T, r, n) => new THREE.BufferAttribute(view(T, r), 4, n);
  g.setAttribute('position', A(Int16Array, m.pos, true)); g.setAttribute('aN', A(Int8Array, m.nor, true)); g.setAttribute('aC', A(Uint8Array, m.col, true)); g.setAttribute('aB', A(Uint8Array, m.bake, true));
  g.setIndex(new THREE.BufferAttribute(view(m.small ? Uint16Array : Uint32Array, m.idx), 1));
  return (geos[name] = g);
}
const mats = {};
function mesh(name, kind = 'MOVING', cast = true) {
  const s = { uScale: u(D.meshes[name].scale) }, key = kind + s.uScale.value, defines = kind ? { [kind]: 1 } : {};
  mats[key] ??= [raw(SH.worldVert, SH.worldFrag, { uniforms: s, defines, p: { side: name === 'wing' ? 2 : 0 } }), raw(SH.depthVert, SH.depthFrag, { uniforms: s, defines, p: { side: THREE.DoubleSide } })];
  const m = new THREE.Mesh(geometry(name), name === 'wing' ? raw(SH.worldVert, SH.worldFrag, { uniforms: s, defines, p: { side: 2 } }) : mats[key][0]);
  m.frustumCulled = false; if (cast) { m.userData.d = mats[key][1]; m.userData.c = m.material; casters.push(m); } return m;
}
const world = mesh('world', ''), terra = mesh('terra', 'TERRAIN'); scene.add(world, terra);
const bare = (arr, extra = {}) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3)); for (const k in extra) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(extra[k][0]), extra[k][1])); return g; };
const plain = (o, order) => { o.frustumCulled = false; o.renderOrder = order; scene.add(o); return o; };
plain(new THREE.Mesh(bare([-1, -1, 0, 3, -1, 0, -1, 3, 0]), raw(SH.backVert, SH.backFrag, { p: { depthWrite: false, depthTest: false } })), -10);
plain(new THREE.Mesh(bare([-60, -5.34, 60, 60, -5.34, 60, 60, -5.34, -60, -60, -5.34, 60, 60, -5.34, -60, -60, -5.34, -60]), raw(SH.tableVert, SH.tableFrag, { p: { transparent: true, depthWrite: false } })), -9);
const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
plain(new THREE.Points(bare(D.glows.flatMap((g) => g.slice(0, 3)), { aS: [D.glows.flatMap((g) => g.slice(3)), 2] }), raw(SH.pointVert, SH.pointFrag, { p: add })), 5);
const flakes = []; { let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 2600 * 3; i++) flakes.push(r()); }
const snow = plain(new THREE.Points(bare(flakes), raw(SH.snowVert, SH.snowFrag, { p: { transparent: true, depthWrite: false } })), 6);

/* вывески */
function board(w, h, draw, px = 200) {
  const c = document.createElement('canvas'); c.width = w * px; c.height = h * px; const x = c.getContext('2d'); draw(x, c.width, c.height);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; const s = 3;
  const g = new THREE.BufferGeometry(), q = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
  g.setAttribute('position', q([-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0].map((v) => v / s), 3)); g.setAttribute('uv', q([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setAttribute('aN', q([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setAttribute('aC', q(Array(4).fill([1, 1, 1, 0]).flat(), 4)); g.setAttribute('aB', q(Array(4).fill([1, 0, 0, 0]).flat(), 4)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const m = new THREE.Mesh(g, raw(SH.worldVert, SH.worldFrag, { uniforms: { uScale: u(s), uMap: u(t) }, defines: { MOVING: 1, MAPPED: 1 } })); m.frustumCulled = false; scene.add(m); return m;
}
function signs() {
  board(2.9, 0.46, (x, w, h) => { x.fillStyle = '#2f4a40'; x.fillRect(0, 0, w, h); x.strokeStyle = '#eae3d2'; x.lineWidth = 5; x.strokeRect(9, 9, w - 18, h - 18); x.fillStyle = '#f3ecdb'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `500 ${h * 0.56}px Commissioner, sans-serif`; x.letterSpacing = '9px'; x.fillText('ПОЛУСТАНОК', w / 2 + 4, h * 0.55); }).position.set(D.sign.x, D.sign.y, D.sign.z + 0.05);
  board(3.6, 0.44, (x, w, h) => { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#b99a5f'); g.addColorStop(0.5, '#d9c18a'); g.addColorStop(1, '#a98a50'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#2b2114'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `400 ${h * 0.6}px "Noto Serif Display", serif`; x.fillText('Полустанок, зима', w / 2, h * 0.53); }, 240).position.set(0, -4.98, 21.52);
}

/* ---------- поезд ---------- */
const NP = D.path.length / 2;
const at = (s, o) => { let i = ((s / D.LEN) % 1 + 1) % 1 * NP; const a = Math.floor(i) % NP, b = (a + 1) % NP, f = i - Math.floor(i); o.x = mix(D.path[a * 2], D.path[b * 2], f); o.z = mix(D.path[a * 2 + 1], D.path[b * 2 + 1], f); return o; };
const inTunnel = (s) => D.tunnel[Math.floor(((s / D.LEN) % 1 + 1) % 1 * NP) % NP] === '1';
const RY = D.RAIL + 0.12, train = { s: D.stop - 26, v: 2.6, wait: 0, cars: [], roll: 0 };
for (const [name, off, half] of [['loco', 0, 1.1], ['tender', 3.1, 0.6], ['coach', 6.6, 1.4], ['coach', 11.35, 1.4]]) { const m = mesh(name); scene.add(m); train.cars.push({ m, off, half }); }
const drives = [-0.65, 0.11, 0.87].map((x) => { const m = mesh('drive'); m.position.set(x, 0.36, 0); train.cars[0].m.add(m); return m; }); const rod = mesh('rod'); train.cars[0].m.add(rod);
const STOP = D.stop + 5, A = V3(), B = V3();
function moveTrain(dt) {
  const d = ((STOP - train.s) % D.LEN + D.LEN) % D.LEN;
  if (train.wait > 0) { train.wait -= dt; train.v = 0; if (train.wait <= 0) { snd.whistle(0.7); train.s += 0.06; } }
  else { const want = Math.min(3.1, Math.sqrt(1.1 * d) + 0.06); train.v += clamp(want - train.v, -1.6 * dt, 0.55 * dt); train.s += train.v * dt; if (d < 0.05) train.wait = 9; }
  for (const c of train.cars) { at(train.s - c.off + c.half, A); at(train.s - c.off - c.half, B); c.m.position.set((A.x + B.x) / 2, RY + (train.v > 0.4 ? Math.sin(train.s * 5.6 + c.off) * 0.006 : 0), (A.z + B.z) / 2); c.m.rotation.y = Math.atan2(-(A.z - B.z), A.x - B.x); }
  const before = Math.floor(train.roll / (Math.PI / 2)); train.roll += train.v * dt / 0.36; if (Math.floor(train.roll / (Math.PI / 2)) !== before) { snd.chuff(clamp(train.v / 3), near(train.cars[0].m.position)); puffLoco(); }
  for (const w of drives) w.rotation.z = -train.roll; rod.position.set(0.11 + Math.cos(train.roll) * 0.18, 0.36 - Math.sin(train.roll) * 0.18, 0);
}

/* ---------- дым ---------- */
const NPUFF = 110, puffs = [], pg = new THREE.InstancedBufferGeometry(); { const g = geometry('puff'); pg.index = g.index; for (const k in g.attributes) pg.setAttribute(k, g.attributes[k]); }
const iP = new THREE.InstancedBufferAttribute(new Float32Array(NPUFF * 4), 4); iP.setUsage(THREE.DynamicDrawUsage); pg.setAttribute('iP', iP); pg.instanceCount = 0;
const smoke = new THREE.Mesh(pg, raw(SH.worldVert, SH.worldFrag, { uniforms: { uScale: u(D.meshes.puff.scale) }, defines: { INSTANCED: 1 } })); smoke.frustumCulled = false; scene.add(smoke);
const puff = (p, v, size, life) => { if (puffs.length < NPUFF) puffs.push({ p: p.clone(), v, size, life, age: 0 }); };
const j = (k) => (Math.random() - 0.5) * k;
function puffLoco() { if (inTunnel(train.s) || inTunnel(train.s + 2)) return; train.cars[0].m.updateMatrixWorld(); const p = V3(1.62, 2.2, 0).applyMatrix4(train.cars[0].m.matrixWorld); puff(p, V3(j(0.2), 1.5, j(0.2)), 0.36, 2.6); }
const chim = Object.entries(D.smokeAt).map(([id, p]) => ({ id: +id, p: V3(...p), t: Math.random() }));
function moveSmoke(dt) {
  for (const c of chim) if ((c.t -= dt) < 0) { c.t = 0.55 + Math.random() * 0.3; puff(c.p, V3(j(0.1), 0.62, j(0.1)), 0.24, 4.6); }
  if (train.wait > 0 && Math.random() < dt * 2.4) puffLoco();
  const wind = S.wind;
  for (let i = puffs.length - 1; i >= 0; i--) { const q = puffs[i]; q.age += dt; if (q.age > q.life) { puffs.splice(i, 1); continue; } q.v.y *= 1 - 0.5 * dt; q.v.x += (0.28 + wind * 1.9 - q.v.x) * dt * 0.8; q.p.addScaledVector(q.v, dt); }
  puffs.forEach((q, i) => { const k = q.age / q.life; iP.setXYZW(i, q.p.x, q.p.y, q.p.z, q.size * (0.35 + 1.1 * Math.sqrt(k)) * smooth(1, 0.55, k)); }); pg.instanceCount = puffs.length; iP.needsUpdate = true;
}

/* ---------- живность ---------- */
const skaters = ['skaterA', 'skaterB'].map((n, i) => { const m = mesh(n); m.scale.setScalar(i ? 0.8 : 1); scene.add(m); return { m, ph: i * 2.4, k: i ? 0.62 : 0.5 }; });
const crows = [...Array(5)].map((_, i) => { const g = mesh('crow', 'MOVING'), l = mesh('wing', 'MOVING', false), r = mesh('wing', 'MOVING', false); r.scale.x = -1; g.add(l, r); scene.add(g); return { g, l, r, ph: i * 0.42 + (i % 2) * 0.2, h: 10.4 + (i % 3) * 0.7, r0: 8.5 + i * 0.6 }; });
const booms = D.barriers.map((b) => { const m = mesh('boom'); m.position.set(b.x, b.y, b.z); m.rotation.order = 'YXZ'; m.rotation.y = b.ry; m.scale.setScalar(1); scene.add(m); return m; }); let boom = 1.3;
const hands = ['hour', 'minute'].map((n, i) => { const m = mesh(n, 'MOVING', false); m.position.set(D.CLOCK[0], D.CLOCK[1], D.CLOCK[2] + 0.1 + i * 0.012); scene.add(m); return m; });
function moveLife(T, dt) {
  for (const s of skaters) { const a = T * s.k + s.ph, x = 8.3 + Math.sin(a) * 2.1, z = 12.3 + Math.sin(a * 2) * 0.95, dx = Math.cos(a) * 2.1, dz = Math.cos(a * 2) * 1.9; s.m.position.set(x, D.ICE, z); s.m.rotation.set(0, Math.atan2(dx, dz), Math.sin(T * 3.4 + s.ph) * 0.13, 'YXZ'); }
  const day = 1 - U.uNight.value; for (const c of crows) { c.g.visible = day > 0.35 && S.wind < 0.5; const a = T * 0.24 + c.ph; c.g.position.set(-1 + Math.cos(a) * c.r0, c.h + Math.sin(T * 0.7 + c.ph * 5) * 0.5, -5 + Math.sin(a) * c.r0 * 0.8); c.g.rotation.set(0, -a, 0.3, 'YXZ'); const f = Math.sin(T * 7 + c.ph * 9) * (0.25 + 0.45 * smooth(-0.2, 0.6, Math.sin(T * 0.6 + c.ph * 7))); c.l.rotation.z = f; c.r.rotation.z = -f; }
  const ahead = ((D.XS - train.s) % D.LEN + D.LEN) % D.LEN, past = D.LEN - ahead, shut = ahead < 11 || past < 15.5; boom += clamp((shut ? 0 : 1.3) - boom, -dt * 0.8, dt * 0.8); booms.forEach((m) => (m.rotation.z = boom));
  hands[0].rotation.z = -S.t / 12 * Math.PI * 2; hands[1].rotation.z = -(S.t % 1) * Math.PI * 2;
}

/* ---------- сутки ---------- */
const H = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => v / 255);
// час, фон сверху, фон снизу, свет неба, сила
const KEYS = [[0, 0x101a22, 0x22323d, 0x3b5d80, 0.3], [6.6, 0x121d26, 0x263742, 0x3f6184, 0.32], [7.7, 0x566a7a, 0xc99a80, 0x7f90a8, 0.5], [9, 0xaebcc2, 0xe6d6c2, 0xa9bdd2, 0.56], [12.5, 0xc3ced0, 0xe4e3dc, 0xb7cbe0, 0.6], [15.2, 0xb0b9bb, 0xe8d2b4, 0xb0bacb, 0.58], [16.6, 0x6b7f8c, 0xd99f78, 0x8597b2, 0.5], [17.4, 0x35495a, 0x8f7c78, 0x5a7ba3, 0.42], [18.4, 0x182631, 0x374a57, 0x44688f, 0.34], [21, 0x101a22, 0x22323d, 0x3b5d80, 0.3], [24, 0x101a22, 0x22323d, 0x3b5d80, 0.3]].map(([h, a, b, c, k]) => [h, H(a), H(b), H(c), k]);
const lin = (c) => c.map((v) => v ** 2.2), sunCam = new THREE.OrthographicCamera(-22.5, 22.5, 22.5, -22.5, 10, 95), BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const S = { t: 15.6, run: !calm, weather: 1, wind: 0, amt: 0.4, haze: 0, flip: {}, view: 'all' };
const lum = (c) => { const l = lin(c); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
const RISE = 7.7, SET = 17.1; let inkA = '', inkB = '';
function daylight(dt) {
  const t = S.t; let i = 0; while (KEYS[i + 1][0] < t) i++; const [h0, a0, b0, c0, k0] = KEYS[i], [h1, a1, b1, c1, k1] = KEYS[i + 1], f = smooth(0, 1, (t - h0) / (h1 - h0)), L = (p, q) => p.map((v, n) => mix(v, q[n], f));
  const top = L(a0, a1), bot = L(b0, b1), sky = lin(L(c0, c1)), k = mix(k0, k1, f), storm = S.haze;
  const grey = bot.map((v, n) => mix(v, top[n], 0.5)); const T2 = top.map((v, n) => mix(v, grey[n], storm)), B2 = bot.map((v, n) => mix(v, grey[n], storm));
  U.uTop.value.set(...T2); U.uBot.value.set(...B2); U.uHaze.value.set(...lin(grey)).multiplyScalar(0.8);
  U.uSky.value.set(...sky).multiplyScalar(k * 1.9); U.uGround.value.set(...lin(bot)).multiplyScalar(k * 0.75);
  const e = (t - RISE) / (SET - RISE), day = e > 0 && e < 1, dir = U.uSun.value; let el;
  if (day) { const a = e * Math.PI; el = Math.sin(a); dir.set(Math.cos(a) * 1.0, 0.1 + el * 0.72, 0.52); const w = smooth(0.02, 0.6, el), p = 1.75 * smooth(0, 0.22, el) * (1 - storm * 0.75); U.uSunC.value.set(1 * p, mix(0.5, 0.9, w) * p, mix(0.22, 0.76, w) * p); }
  else { const q = ((t - SET + 24) % 24) / (24 - SET + RISE); el = Math.sin(q * Math.PI); dir.set(-0.75 + q * 1.3, 0.75, 0.42); const p = 0.34 * smooth(0, 0.25, el) * (1 - storm * 0.6); U.uSunC.value.set(0.52 * p, 0.72 * p, 1 * p); el = 0; }
  dir.normalize(); const night = 1 - smooth(0, 0.42, el); U.uNight.value = night; U.uExp.value = mix(0.98, 1.32, night); U.uHazeK.value = storm * 0.5; U.uK.value = mix(0.55, 0.8, night); U.uFlake.value.setScalar(mix(1, 0.72, night));
  U.uHead.value = mix(0.12, 1, night);
  // свет зажигается по очереди
  const on = (a, b) => (a > b ? t > a || t < b : t > a && t < b), want = [0, on(16.15, 8.5), on(15.95, 23.6) || on(5.8, 9), on(16.7, 22.7) || on(6.6, 8.6), on(16.45, 23) || on(6.9, 8.9), on(16.3, 1.2) || on(6.5, 8.4), 1];
  U.uL.value.forEach((v, n) => { const g = (S.flip[n] ? !want[n] : want[n]) ? 1 : 0; U.uL.value[n] = v + (g - v) * (1 - Math.exp(-dt * (n === 1 ? 2.2 : 3))); });
  const A1 = lum(T2) > 0.19 ? '#1d211f' : '#f1efe8', A2 = lum(B2) > 0.19 ? '#1d211f' : '#f1efe8'; if (A1 !== inkA) document.documentElement.style.setProperty('--top', (inkA = A1)); if (A2 !== inkB) document.documentElement.style.setProperty('--ink', (inkB = A2));
}
const old = V3();
function shadows() {
  const d = U.uSun.value; sunCam.position.copy(d).multiplyScalar(50); sunCam.up.set(0, 1, 0); sunCam.lookAt(0, 0, 0); sunCam.updateMatrixWorld(); U.uShadowM.value.multiplyMatrices(BIAS, sunCam.projectionMatrix).multiply(sunCam.matrixWorldInverse);
  const hide = scene.children.filter((o) => o.visible && !o.userData.d); hide.forEach((o) => (o.visible = false)); casters.forEach((m) => (m.material = m.userData.d));
  const wings = crows.flatMap((c) => [c.l, c.r]); wings.forEach((w) => (w.visible = false));
  const sh = U.uShadow.value; U.uShadow.value = null; R3.setRenderTarget(shadowRT); R3.clear(); R3.render(scene, sunCam); R3.setRenderTarget(null); U.uShadow.value = sh;
  casters.forEach((m) => (m.material = m.userData.c)); hide.forEach((o) => (o.visible = true)); wings.forEach((w) => (w.visible = true));
}

/* ---------- камера ---------- */
const VIEWS = { all: { yaw: 0.42, pitch: 0.4, dist: 92, tg: [0, -1.9, 0] }, platform: { yaw: 0.36, pitch: 0.17, dist: 25, tg: [-0.8, 1.9, 3.6] }, tree: { yaw: -0.2, pitch: 0.24, dist: 20, tg: [-5, 2.3, -2] }, pond: { yaw: 0.5, pitch: 0.26, dist: 25, tg: [7.6, 0.4, 10.6] }, ride: { yaw: 0, pitch: 0.12, dist: 0, tg: [0, 0, 0] } };
const C = { yaw: 0.95, pitch: 0.62, dist: 130, tg: V3(0, 0, 0) }, G = { yaw: 0.42, pitch: 0.42, dist: 88, tg: V3(0, -0.9, 0) }; let idle = 0, rideK = 0; const look = { yaw: 0, pitch: 0 };
const near = (p) => clamp(1.25 - cam.position.distanceTo(p) / 110);
function go(v) { S.view = v; const q = VIEWS[v]; look.yaw = look.pitch = 0; if (v !== 'ride') { G.yaw = q.yaw + Math.round((C.yaw - q.yaw) / (Math.PI * 2)) * Math.PI * 2; G.pitch = q.pitch; G.dist = q.dist; G.tg.set(...q.tg); } document.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === v)); idle = v === 'all' ? 4 : -6; }
const fit = () => Math.max(1, 1.22 / cam.aspect);
const eye = V3(), aim = V3(); let closeUp = false;
function camera(dt) {
  const k = 1 - Math.exp(-dt * 3.2); idle += dt; if (!calm && S.view === 'all' && idle > 6) G.yaw += dt * 0.035;
  for (const n of ['yaw', 'pitch', 'dist']) C[n] += (G[n] - C[n]) * k; C.tg.lerp(G.tg, k);
  const d = C.dist * fit(), cp = Math.cos(C.pitch); eye.set(Math.sin(C.yaw) * cp, Math.sin(C.pitch), Math.cos(C.yaw) * cp).multiplyScalar(d).add(C.tg); aim.copy(C.tg);
  const ride = S.view === 'ride'; rideK = ride ? 1 : 0; let dark = 0;
  if (ride) { const m = train.cars[0].m; m.updateMatrixWorld(); const a = m.rotation.y; eye.set(-0.62, 2.0, -0.98).applyMatrix4(m.matrixWorld); const ya = -a - look.yaw, pi = -0.06 + look.pitch; aim.set(Math.cos(ya) * Math.cos(pi), Math.sin(pi), Math.sin(ya) * Math.cos(pi)).add(eye); dark = Math.max(smooth(1.5, 0, tunnelEdge(train.s - 0.62)), 0); cam.fov = 60; cam.near = 0.15; } else { cam.fov = 26; cam.near = clamp(d - 30, 0.8, 40); }
  cam.far = ride ? 90 : d + 75; if (!ride) eye.y = Math.max(eye.y, 0.9); cam.position.copy(eye); cam.lookAt(aim); cam.updateProjectionMatrix(); U.uCam.value.copy(eye); $('#dark').style.opacity = dark; const cl = ride || C.dist < 66; if (cl !== closeUp) document.body.classList.toggle('close', (closeUp = cl));
}
// расстояние до ближайшей точки внутри тоннеля; 0 — внутри
function tunnelEdge(s) { if (inTunnel(s)) return 0; for (let d = 0.2; d < 1.6; d += 0.2) if (inTunnel(s + d) || inTunnel(s - d)) return d; return 9; }

/* ---------- мышь, пальцы, предметы ---------- */
const HOT = [
  { p: V3(D.tree[0], D.tree[1] + 2.2, D.tree[2]), r: 1.7, l: 5, a: ['Погасить гирлянду', 'Зажечь гирлянду'] }, { p: V3(-0.6, 2.4, 1.7), r: 2.1, l: 2, a: ['Погасить окна вокзала', 'Зажечь окна вокзала'] },
  { p: V3(-2.2, 7.4, -12.1), r: 1.8, l: 3, a: ['Погасить свет в сторожке', 'Зажечь свет в сторожке'] }, { p: V3(-9.6, 2.2, 12.7), r: 2.2, l: 4, a: ['Погасить свет в доме', 'Зажечь свет в доме'] }, { p: V3(D.CLOCK[0], D.CLOCK[1], D.CLOCK[2]), r: 0.7, l: 1, a: ['Погасить фонари', 'Зажечь фонари'] },
  { p: train.cars[0].m.position, r: 2.1, horn: 1, a: ['Дать гудок', 'Дать гудок'] },
];
const rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), sph = new THREE.Sphere(), tip = $('#tip');
const pick = (x, y) => { ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); rc.setFromCamera(ndc, cam); let best = null, bd = 1e9; for (const h of HOT) { if (h.horn && (S.view === 'ride' || inTunnel(train.s))) continue; sph.center.copy(h.p); sph.radius = h.r; if (h.horn) sph.center.y += 1.2; const q = rc.ray.intersectSphere(sph, A); if (q) { const d = q.distanceTo(cam.position); if (d < bd) { bd = d; best = h; } } } return best; };
const label = (h) => h.a[h.l && U.uL.value[h.l] > 0.5 ? 0 : 1];
function press(h) { if (h.horn) { snd.whistle(1); for (let i = 0; i < 5; i++) puffLoco(); } else { S.flip[h.l] = !S.flip[h.l]; snd.tick(); } }
const ptr = new Map(); let moved = 0, pinch = 0;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; });
canvas.addEventListener('pointermove', (e) => {
  const q = ptr.get(e.pointerId);
  if (!q) { if (e.pointerType === 'mouse') { const h = pick(e.clientX, e.clientY); canvas.style.cursor = h ? 'pointer' : 'grab'; tip.hidden = !h; if (h) { tip.textContent = label(h); tip.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - 230)}px,${e.clientY + 18}px)`; } } return; }
  const dx = e.clientX - q[0], dy = e.clientY - q[1]; q[0] = e.clientX; q[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (moved > 6) { tip.hidden = true; idle = 0; canvas.style.cursor = 'grabbing'; $('#hint').classList.add('gone'); }
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; return; }
  if (S.view === 'ride') { look.yaw = clamp(look.yaw + dx * 0.004, -2.6, 2.6); look.pitch = clamp(look.pitch + dy * 0.003, -0.5, 0.6); } else { G.yaw -= dx * 0.006; G.pitch = clamp(G.pitch + dy * 0.005, 0.04, 1.45); }
});
const up = (e) => { if (ptr.delete(e.pointerId) && moved < 7 && e.type === 'pointerup') { const h = pick(e.clientX, e.clientY); if (h) { press(h); tip.hidden = true; } } pinch = 0; canvas.style.cursor = 'grab'; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', () => (tip.hidden = true));
const zoom = (k) => { if (S.view === 'ride') return; idle = 0; G.dist = clamp(G.dist * k, 11, 120); const all = VIEWS.all.tg; if (G.dist > 70) G.tg.lerp(aim.set(...all), 0.15); };
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (S.view !== 'ride' && e.deltaY < 0 && G.dist > 14) { const h = pickGround(e.clientX, e.clientY); if (h) G.tg.lerp(h, 0.12); } zoom(Math.exp(clamp(e.deltaY, -80, 80) * 0.0022)); }, { passive: false });
const pl = new THREE.Plane(V3(0, 1, 0), -1); const pickGround = (x, y) => { ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); rc.setFromCamera(ndc, cam); const q = rc.ray.intersectPlane(pl, B); return q && Math.hypot(q.x, q.z) < 18 ? q : null; };

/* ---------- приборы ---------- */
const snd = makeSound();
const range = $('#time'), clock = $('#clock'), say = $('#say');
const LINES = [[0, 'Дежурный пьёт чай и слушает ветер'], [4.5, 'Самый холодный час'], [6, 'В окнах вокзала снова свет'], [7.7, 'Солнце встаёт за лесом'], [9.2, 'Вороны проверяют, всё ли на месте'], [12, 'Полдень, снег слепит глаза'], [14.4, 'Тени становятся длиннее'], [15.9, 'На вокзале включили свет'], [16.15, 'Зажигают фонари'], [16.7, 'Солнце садится, ёлка горит'], [17.6, 'Синий час'], [19, 'Все дома, только поезд ходит'], [22.7, 'В сторожке легли спать'], [23.6, 'Вокзал закрыт до утра']];
let shown = '', lineI = -1;
function hud() {
  const m = Math.floor(S.t * 60) % 1440, s = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; if (s === shown) return; shown = s; clock.textContent = s; range.style.setProperty('--p', S.t / 24); if (document.activeElement !== range || S.run) range.value = S.t; range.setAttribute('aria-valuetext', s);
  let i = LINES.findLastIndex((l) => l[0] <= S.t); if (i !== lineI) { lineI = i; say.style.opacity = 0; setTimeout(() => { say.textContent = LINES[lineI][1]; say.style.opacity = 1; }, 450); }
}
range.addEventListener('input', () => { S.t = Math.min(+range.value, 23.999); S.flip = {}; hud(); });
const playB = $('#play'), setRun = (v) => { S.run = v; playB.textContent = v ? 'Остановить время' : 'Пустить время'; }; playB.onclick = () => setRun(!S.run); setRun(S.run);
document.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => go(b.dataset.v)));
document.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => { S.weather = +b.dataset.w; document.querySelectorAll('[data-w]').forEach((q) => q.setAttribute('aria-pressed', q === b)); }));
const sb = $('#sound'); sb.onclick = () => { const v = snd.toggle(); sb.setAttribute('aria-pressed', v); sb.textContent = v ? 'Звук включён' : 'Включить звук'; };
addEventListener('keydown', (e) => { if (e.target === document.body && e.code === 'Space') { e.preventDefault(); setRun(!S.run); } if (e.key === 'Escape') go('all'); });

/* ---------- кадр ---------- */
const MAXD = Math.min(devicePixelRatio || 1, 2), LV = [MAXD, Math.min(MAXD, 1.5), 1, 0.8, 0.65].filter((v, i, a) => v <= MAXD && a.indexOf(v) === i); let lv = 0, cost = [], frame = 0;
function size() { const w = innerWidth, h = innerHeight; R3.setPixelRatio(LV[lv]); R3.setSize(w, h, false); cam.aspect = w / h; U.uAsp.value = w / h; U.uPx.value = h * LV[lv] * 0.5; }
addEventListener('resize', size); size();
let last = 0, T = 0; const AMT = [0, 0.42, 1], WIND = [0, 0.06, 1], HAZE = [0, 0.12, 0.8];
function step(dt) {
  T += dt; U.uT.value = T; if (S.run) S.t = (S.t + dt * (S.t > 19.5 || S.t < 6 ? 0.24 : 0.085)) % 24;
  const w = S.weather, k = 1 - Math.exp(-dt * 0.9); S.amt += (AMT[w] - S.amt) * k; S.wind += (WIND[w] - S.wind) * k; S.haze += (HAZE[w] - S.haze) * k;
  U.uAmt.value = S.amt; snow.visible = S.amt > 0.01; U.uFall.value += dt * (0.055 + S.wind * 0.1); U.uDrift.value += dt * (0.012 + S.wind * 0.42);
  daylight(dt); moveTrain(dt); moveSmoke(dt); moveLife(T, dt); camera(dt); hud(); snd.air(S.wind, U.uNight.value);
  const m = train.cars[0].m; m.updateMatrixWorld(); U.uHeadP.value.set(2, 1.76, 0).applyMatrix4(m.matrixWorld); U.uHeadD.value.set(1, -0.16, 0).transformDirection(m.matrixWorld); if (inTunnel(train.s)) U.uHead.value = 0;
}
function draw() { if (frame++ % (lv > 1 ? 3 : 2) === 0) shadows(); R3.clear(); R3.render(scene, cam); }
function loop(now) {
  requestAnimationFrame(loop); const ms = now - last; last = now; if (ms <= 0) return; step(Math.min(ms / 1000, 0.05)); draw();
  // сами подбираем чёткость под видеокарту
  if (ms < 250) cost.push(ms); if (cost.length >= 45) { const med = cost.sort((a, b) => a - b)[22]; cost = []; if (med > 29 && lv < LV.length - 1) { lv++; size(); } }
}
window.diorama = { S, C, G, go, step, draw, train, info: () => ({ tris: R3.info.render.triangles, lv: LV[lv] }) };
Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(async () => { try { await Promise.all([document.fonts.load('500 20px Commissioner', 'П'), document.fonts.load('400 20px "Noto Serif Display"', 'П')]); } catch {} signs(); go('all'); idle = 0; document.body.classList.add('ready'); if (!location.hash.includes('still')) requestAnimationFrame((n) => { last = n; loop(n + 1); }); });

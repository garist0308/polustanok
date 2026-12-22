// Собирает мир полустанка, запекает в него свет трассировкой лучей и пишет data/world.json и data/world.bin
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import { Kit, rnd, rr, clamp, smooth, mix, noise, fbm, hex, SNOW } from './kit.mjs';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const R = 20, ICE = -0.42, RAIL = 0.62;
const GEO = process.argv.includes('--geo'), QUICK = GEO || process.argv.includes('--quick');
const ID = { lamp: 1, station: 2, cabin: 3, house: 4, tree: 5, train: 6, ice: 7 };

/* ---------- путь ---------- */
const ctrl = [[-9, 6.6], [-3, 6.9], [3, 6.9], [9, 6.2], [13.6, 3], [15, -2.2], [13, -7.6], [8, -10.8], [1, -11.6], [-6.5, -10.9], [-12, -7.6], [-14.8, -2.4], [-13.6, 3.4]];
const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => V3(x, 0, z)), true, 'centripetal');
curve.arcLengthDivisions = 3000;
const LEN = curve.getLength(), NP = 720;
const path = [...Array(NP)].map((_, i) => { const p = curve.getPointAt(i / NP), t = curve.getTangentAt(i / NP); return { x: p.x, z: p.z, tx: t.x, tz: t.z, tun: Math.abs(p.x - 0.6) < 6.9 && p.z < -5 }; });
const nearTrack = (x, z) => { let b = 1e9, bi = 0; for (let i = 0; i < NP; i += 6) { const d = (path[i].x - x) ** 2 + (path[i].z - z) ** 2; if (d < b) { b = d; bi = i; } } for (let k = -6; k <= 6; k++) { const i = (bi + k + NP) % NP, d = (path[i].x - x) ** 2 + (path[i].z - z) ** 2; if (d < b) { b = d; bi = i; } } return [Math.sqrt(b), path[bi], bi]; };
const nearestTo = (x, z) => nearTrack(x, z)[2] / NP * LEN;
const segDist = (pts, x, z) => { let b = 1e9; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)); b = Math.min(b, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return b; };

/* ---------- рельеф ---------- */
const stream = [[7.2, -5.4], [7.9, -2.5], [9.4, 0.2], [8.9, 3.2], [9.6, 6], [8.8, 9], [8, 11.5]];
const outflow = [[8, 12], [9.6, 15.5], [12, 19]];
const walks = [
  [[-0.4, 3.4], [-3.2, 2.6], [-6.2, 2], [-7.2, 5], [-7.3, 8.6], [-8.2, 10.6]],
  [[-6.2, 2], [-7, -1.5], [-5, -4.2], [-2.4, -5.8], [-3.8, -7.6], [-2, -9.2], [-2.6, -10.4]],
  [[-7.3, 8.6], [-3, 10.2], [2, 10.8], [4.6, 11.4]],
];
const pondD = (x, z) => Math.hypot((x - 7.2) / 4.3, (z - 12.6) / 3.1) + 0.12 * (noise(x * 0.8, z * 0.8) - 0.5);
const flat = (x, z, cx, cz, rx, rz) => 1 - smooth(0.75, 1.35, Math.hypot((x - cx) / rx, (z - cz) / rz));
function H(x, z) {
  let h = 0.55 + 0.9 * (fbm(x * 0.13 + 4, z * 0.13 + 8) - 0.45) + 0.16 * (fbm(x * 0.6, z * 0.6) - 0.5);
  const d = Math.hypot((x - 0.6) / 10.9, (z + 12.4) / 6.6);
  h += 6.1 * Math.exp(-(d ** 3)) * (0.86 + 0.3 * fbm(x * 0.24 + 30, z * 0.24)) + 1.1 * Math.exp(-(((x + 15) / 5) ** 2 + ((z + 9) / 6) ** 2));
  h = mix(h, 0.62, flat(x, z, -2.6, 1.8, 6.6, 3.2));
  h = mix(h, 0.6, flat(x, z, -8.6, 12.4, 3.6, 2.8));
  h = mix(h, 5.9, flat(x, z, -2.2, -11.9, 2.2, 1.7));
  const [td, tp] = nearTrack(x, z);
  if (!tp.tun) h = mix(RAIL - 0.14, h, smooth(1.0, 2.9, td));
  const sd = Math.min(segDist(stream, x, z), segDist(outflow, x, z));
  h = mix(-0.8, h, smooth(0.35, 2.5, sd));
  h = mix(-0.8, h, smooth(0.8, 1.5, pondD(x, z)));
  const wd = Math.min(...walks.map((w) => segDist(w, x, z)));
  if (h > 0) h -= 0.09 * (1 - smooth(0.3, 0.62, wd));
  return Math.max(h, ICE);
}
const Hn = (x, z, e = 0.12) => V3(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
const free = (x, z, m = 0) => Math.hypot(x, z) < R - 0.9 && nearTrack(x, z)[0] > 1.75 + m && segDist(stream, x, z) > 1.5 && segDist(outflow, x, z) > 1.5 && pondD(x, z) > 1.25 && Math.min(...walks.map((w) => segDist(w, x, z))) > 0.8 + m;

const terra = new Kit();
{
  const G = QUICK ? 120 : 210, P = [], N = [], C = [], I = [], idx = [];
  const rock = hex(0x6e6a66), soil = hex(0x77695a), snow = hex(SNOW), ice = hex(0x7d9aa3), tread = hex(0xc4bfb8), ballast = hex(0x8b8781);
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) {
    const u = (i / G) * 2 - 1, v = (j / G) * 2 - 1;
    const x = R * u * Math.sqrt(1 - v * v / 2), z = R * v * Math.sqrt(1 - u * u / 2);
    const y = H(x, z), n = Hn(x, z), [td, tp] = nearTrack(x, z);
    let c = snow.map((k) => k * (0.97 + 0.03 * noise(x * 3, z * 3)));
    const st = smooth(0.74, 0.52, n.y + 0.14 * (noise(x * 2.2, z * 2.2) - 0.5));
    c = c.map((k, q) => mix(k, mix(rock[q], soil[q], noise(x * 1.5, z * 1.5)) * (0.8 + 0.35 * noise(x * 5, z * 5)), st));
    const wd = Math.min(...walks.map((w) => segDist(w, x, z)));
    c = c.map((k, q) => mix(k, tread[q], 0.75 * (1 - smooth(0.2, 0.6, wd + 0.25 * (noise(x * 4, z * 4) - 0.5)))));
    if (!tp.tun) c = c.map((k, q) => mix(k, ballast[q], 0.7 * (1 - smooth(0.45, 1.05, td + 0.3 * (noise(x * 5, z * 5) - 0.5)))));
    const isIce = y <= ICE + 1e-4; if (isIce) c = ice;
    P.push(x, y, z); N.push(n.x, n.y, n.z); C.push(...c); I.push(isIce ? ID.ice : 0);
  }
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = j * (G + 1) + i, b = a + 1, c = a + G + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  Object.assign(terra, { p: P, n: N, c: C, id: I, index: idx });
}

/* ---------- всё, что стоит на земле ---------- */
const W = new Kit();
const glows = [], windows = [], lampsP = [], smokeAt = {};
const world = (k, x, y, z) => V3(x, y, z).applyMatrix4(k.m);

// срез земли и подставка
{
  const seg = 260, bands = [0, 0.16, 0.34, 0.6, 0.95, 1.35, 1.8, 2.3, 2.8, 3.4];
  const cs = [SNOW, 0xdfe3e4, 0x4c3d32, 0x59463a, 0x6f5744, 0x87694c, 0x94785a, 0x7f7467, 0x6c665f, 0x5f5a55].map(hex);
  const ring = (a) => { const x = Math.cos(a) * R, z = Math.sin(a) * R; return [x, z, H(x * 0.9995, z * 0.9995)]; };
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, A = ring(a0), B = ring(a1);
    const Y = (r, q, a) => { const t = bands[q]; const w = q > 1 ? 0.16 * (noise(a * 14, q * 3) - 0.5) : 0; return Math.max(mix(r[2], -3.4, t / 3.4) + w * (q < 9 ? 1 : 0), -3.4); };
    for (let q = 0; q < 9; q++) {
      const n0 = V3(Math.cos(a0), 0, Math.sin(a0)), n1 = V3(Math.cos(a1), 0, Math.sin(a1));
      const water = A[2] <= ICE + 0.01 && q < 3;
      const base = water ? hex([0xa9c3ca, 0x5f8791, 0x3f646e][q]) : cs[q], col = (v) => { const a = (Math.atan2(v.z, v.x) + 6.2832) % 6.2832, j = q < 2 ? 1 : 0.66 + 0.7 * fbm(Math.cos(a) * 9 + q * 7, Math.sin(a) * 9 + v.y * 2.5, 3); return base.map((k) => clamp(k * j)); };
      const p = [V3(A[0], Y(A, q, a0), A[1]), V3(B[0], Y(B, q, a1), B[1]), V3(A[0], Y(A, q + 1, a0), A[1]), V3(B[0], Y(B, q + 1, a1), B[1])];
      W.tri(p[0], p[1], p[2], n0, n1, n0, col, 0); W.tri(p[1], p[3], p[2], n1, n1, n0, col, 0);
    }
    // камни и корни в срезе
    if (rnd() < 0.34) { const y = rr(-3, -1); W.ball(Math.cos(a0) * (R - 0.05), y, Math.sin(a0) * (R - 0.05), rr(0.1, 0.32), 0x8d877e, { det: 1, s: [1, 0.7, 1], jit: 0.2 }); }
  }
  const prof = [[19.9, -3.4], [20.75, -3.4], [20.95, -3.5], [20.95, -3.85], [20.75, -3.98], [20.6, -4.1], [20.75, -4.3], [21.3, -4.55], [21.45, -4.75], [21.45, -5.2], [21.3, -5.32]].map(([x, y]) => new THREE.Vector2(x, y)).reverse();
  const save = W.max; W.max = 1.6;
  W.geo(new THREE.LatheGeometry(prof, 200), (p) => { const a = Math.atan2(p.z, p.x), g = fbm(a * 9, p.y * 9, 3) * 0.5 + 0.7; return [0.3 * g, 0.225 * g, 0.175 * g]; });
  W.max = save;
}

// рельсы, шпалы, мост
const along = (s) => { const i = ((s / LEN) % 1 + 1) % 1; const p = curve.getPointAt(i), t = curve.getTangentAt(i); return [p, t]; };
{
  for (let s = 0; s < LEN; s += 0.56) { const [p, t] = along(s); if (nearTrack(p.x, p.z)[1].tun) continue; W.box(p.x, RAIL - 0.07, p.z, 0.24, 0.12, 1.5, 0x55453a, { ry: Math.atan2(-t.z, t.x) + rr(-0.03, 0.03), jit: 0.2 }); }
  const n = Math.round(LEN / 0.4);
  for (const off of [-0.45, 0.45]) for (let i = 0; i < n; i++) {
    const [a, ta] = along(i / n * LEN), [b, tb] = along((i + 1) / n * LEN);
    const q = (p, t, o, y) => V3(p.x - t.z * o, RAIL + y, p.z + t.x * o), up = V3(0, 1, 0);
    const o1 = off - 0.04, o2 = off + 0.04, top = hex(0xa9adb0), side = hex(0x5d4a40);
    const A1 = q(a, ta, o1, 0.12), A2 = q(a, ta, o2, 0.12), B1 = q(b, tb, o1, 0.12), B2 = q(b, tb, o2, 0.12);
    W.tri(A1, A2, B1, up, up, up, top, 0); W.tri(A2, B2, B1, up, up, up, top, 0);
    for (const [o, sg, T, U] of [[o1, -1, A1, B1], [o2, 1, A2, B2]]) { const nn = V3(-ta.z * sg, 0, ta.x * sg), D = q(a, ta, o, -0.02), E = q(b, tb, o, -0.02); if (sg > 0) { W.tri(T, D, U, nn, nn, nn, side, 0); W.tri(U, D, E, nn, nn, nn, side, 0); } else { W.tri(T, U, D, nn, nn, nn, side, 0); W.tri(U, E, D, nn, nn, nn, side, 0); } }
  }
  // мост
  const sB = nearestTo(9.6, 6), [bp, bt] = along(sB);
  W.in(bp.x, 0, bp.z, Math.atan2(-bt.z, bt.x), 1, () => {
    W.box(0, RAIL - 0.24, 0, 5, 0.2, 1.9, 0x6a5442);
    for (const s of [-1, 1]) {
      W.box(0, RAIL - 0.3, s * 0.95, 5.2, 0.34, 0.12, 0x7c2f26);
      W.box(0, RAIL + 0.82, s * 1.12, 3.9, 0.1, 0.1, 0x7c2f26); W.soft(0, RAIL + 0.9, s * 1.12, 3.9, 0.09, 0.15, SNOW);
      for (let i = -2; i <= 2; i++) W.box(i * 0.96, RAIL + 0.34, s * 1.12, 0.09, 0.98, 0.09, 0x7c2f26);
      for (let i = -2; i < 2; i++) W.rod([i * 0.96, RAIL - 0.1, s * 1.12], [(i + 1) * 0.96, RAIL + 0.8, s * 1.12], 0.035, 0.035, 0x7c2f26);
      for (let i = 0; i < 7; i++) for (let k = 0; k < 3; k++) W.box(s * 2.25 + rr(-0.04, 0.04), RAIL - 0.5 - k * 0.3, -0.9 + (i % 4) * 0.6, 0.6, 0.27, 0.56, 0x8f8a83, { jit: 0.16 });
      W.box(s * 2.25, -0.1, 0, 0.5, 1, 2, 0x77726b);
    }
  });
}

// порталы тоннеля
for (const dir of [0, 1]) {
  const tun = path.map((p, i) => (p.tun ? i : -1)).filter((i) => i >= 0), i = dir ? tun[0] : tun[tun.length - 1], p = path[i];
  const ang = Math.atan2(-p.tz, p.tx) + (dir ? Math.PI : 0); // локальная +x смотрит наружу
  W.in(p.x, RAIL - 0.2, p.z, ang, 1, () => {
    const out = 0.55, hw = 1.25, spr = 1.7;
    const blocks = 11;
    for (const s of [-1, 1]) for (let r = 0; r < 6; r++) W.box(out - 0.2, 0.15 + r * 0.31, s * (hw + 0.24), 0.95, 0.29, 0.5, 0x9a938a, { jit: 0.13 });
    for (let b = 0; b < blocks; b++) { const a = (b + 0.5) / blocks * Math.PI; W.box(out - 0.16, spr + Math.sin(a) * (hw + 0.24), Math.cos(a) * (hw + 0.24), 1.05, 0.5, 0.4, b === 5 ? 0xb8b0a4 : 0xa29b91, { rx: Math.PI / 2 - a, jit: 0.12 }); }
    for (let r = 0; r < 13; r++) for (let q = -8; q <= 8; q++) { const y = 0.15 + r * 0.33, z = q * 0.44 + (r % 2) * 0.22; const inArch = y < spr ? Math.abs(z) < hw + 0.3 : Math.hypot(z, y - spr) < hw + 0.32; if (inArch || Math.abs(z) > 3.4 - r * 0.05) continue; W.box(out - 0.35 + rr(-0.03, 0.03), y, z, 0.7, 0.32, 0.43, 0x86807a, { jit: 0.16 }); }
    W.box(out - 0.25, 4.5, 0, 1, 0.2, 6.2, 0x9d968c); W.soft(out - 0.25, 4.68, 0, 1.1, 0.26, 6.3, SNOW);
    // тьма внутри
    const shape = new THREE.Shape(); shape.moveTo(-hw - 0.1, 0); shape.lineTo(-hw - 0.1, spr); shape.absarc(0, spr, hw + 0.1, Math.PI, 0, true); shape.lineTo(hw + 0.1, 0);
    const g = new THREE.ShapeGeometry(shape, 12); g.rotateY(Math.PI / 2); g.translate(-0.25, 0, 0); W.geo(g, 0x040404, { jit: 0 });
  });
}

/* дом из досок */
function house(o) {
  const { x, z, ry = 0, w, d, h, wall, roof, trim, id, y = H(x, z) - 0.05, pitch = 0.9, wins = [], door, chimney, snow = 0.2, over = 0.42 } = o;
  const save = W.max; W.max = 0.62;
  W.in(x, y, z, ry, 1, () => {
    W.box(0, 0.08, 0, w + 0.16, 0.42, d + 0.16, 0x7d7871);
    const y0 = 0.28, pl = 0.17, n = Math.round(h / pl);
    W.box(0, y0 + h / 2, 0, w - 0.1, h, d - 0.1, 0x2a221c);
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const yy = y0 + (i + 0.5) * pl; W.box(0, yy, s * (d / 2 - 0.03), w, pl - 0.012, 0.09, wall, { jit: 0.07, rx: s * 0.07, skip: [0, 1, s > 0 ? 5 : 4] }); W.box(s * (w / 2 - 0.03), yy, 0, 0.09, pl - 0.012, d, wall, { jit: 0.07, skip: [4, 5, s > 0 ? 1 : 0] }); }
    const top = y0 + n * pl, rise = (d / 2) * pitch;
    for (let i = 0; i < rise / pl; i++) { const t = (i + 0.5) * pl / rise, dd = d * (1 - t); if (dd > 0.1) for (const s of [-1, 1]) W.box(s * (w / 2 - 0.03), top + (i + 0.5) * pl, 0, 0.09, pl - 0.012, dd, wall, { jit: 0.08, skip: [4, 5, s > 0 ? 1 : 0] }); }
    W.box(0, top + rise * 0.3, 0, w - 0.12, rise * 0.55, d * 0.42, 0x2a221c);
    for (const a of [-1, 1]) for (const b of [-1, 1]) W.box(a * w / 2, y0 + n * pl / 2, b * d / 2, 0.15, n * pl, 0.15, trim);
    // крыша и подушка снега на ней
    const sl = Math.hypot(d / 2 + over, (d / 2 + over) * pitch), an = Math.atan(pitch);
    for (const s of [-1, 1]) {
      const cz = s * (d / 2 + over) / 2, cy = top + rise - (d / 2 + over) * pitch / 2 + 0.05;
      W.box(0, cy, cz, w + over * 2, 0.09, sl, roof, { rx: s * an });
      const k = snow / Math.cos(an) * 0.5 + 0.02; W.soft(0, cy + k, cz * 0.96, w + over * 2 - 0.08, snow, sl - 0.06, SNOW, { rx: s * an, r: snow * 0.48 });
      for (const e of [-1, 1]) W.box(e * (w / 2 + over - 0.02), cy - 0.04, cz, 0.06, 0.2, sl, trim, { rx: s * an });
      for (let i = 0; i < w * 3.2; i++) if (rnd() < 0.6) { const L = rr(0.08, 0.3); W.cyl(rr(-w / 2 - over + 0.1, w / 2 + over - 0.1), top + rise - (d / 2 + over) * pitch - L / 2 + 0.03, s * (d / 2 + over - 0.02), 0.022, 0.003, L, 0xcfdfe6, { seg: 5 }); }
    }
    W.soft(0, top + rise + 0.05 + snow * 0.9, 0, w + over * 2 - 0.1, snow * 1.1, 0.42, SNOW, { r: snow * 0.5 });
    for (const [face, u, v, ww, hh] of wins) {
      const F = { f: [u, d / 2, 0], b: [-u, -d / 2, Math.PI], r: [w / 2, -u, Math.PI / 2], l: [-w / 2, u, -Math.PI / 2] }[face];
      const [px, pz] = face === 'f' || face === 'b' ? [F[0], F[1]] : [F[0], F[1]];
      W.in(px, y0 + v, pz, F[2], 1, () => {
        W.box(0, 0, 0.05, ww + 0.2, hh + 0.2, 0.08, trim); W.box(0, 0, 0.095, ww, hh, 0.02, 0xffc36b, { id, jit: 0.1 });
        W.box(0, 0, 0.115, 0.04, hh, 0.03, trim); W.box(0, hh * 0.14, 0.115, ww, 0.04, 0.03, trim);
        W.box(0, hh / 2 + 0.14, 0.1, ww + 0.36, 0.08, 0.16, trim); W.soft(0, -hh / 2 - 0.08, 0.14, ww + 0.26, 0.08, 0.15, SNOW);
        for (const s of [-1, 1]) if (o.shut) W.box(s * (ww / 2 + 0.2), 0, 0.07, 0.2, hh + 0.12, 0.05, o.shut);
        windows.push({ m: W.at(0, 0, 0.16), w: ww, h: hh, id });
      });
    }
    if (door) W.in(door[0], y0, d / 2, 0, 1, () => { W.box(0, 0.62, 0.05, 0.86, 1.34, 0.1, trim); W.box(0, 0.6, 0.1, 0.66, 1.2, 0.05, door[1]); W.box(0, 0.98, 0.13, 0.4, 0.28, 0.02, 0xffc36b, { id }); W.box(0, -0.06, 0.4, 1.1, 0.12, 0.7, 0x8a7a68); W.box(0, -0.17, 0.62, 1.1, 0.12, 0.7, 0x8a7a68);
      W.box(0, 1.52, 0.38, 1.2, 0.06, 0.8, roof, { rx: 0.25 }); W.soft(0, 1.62, 0.38, 1.22, 0.15, 0.82, SNOW, { rx: 0.25 }); for (const s of [-1, 1]) W.rod([s * 0.52, 1, 0.08], [s * 0.52, 1.42, 0.66], 0.03, 0.03, trim); });
    if (chimney) { const [cx, cz] = chimney, cy = top + rise - Math.abs(cz) * pitch; for (let i = 0; i < 6; i++) W.box(cx, cy - 0.15 + i * 0.17, cz, 0.42, 0.16, 0.42, 0x8d4a38, { jit: 0.14 }); W.box(cx, cy + 0.86, cz, 0.54, 0.1, 0.54, 0x6d3a2d); W.soft(cx, cy + 0.94, cz + 0.02, 0.5, 0.1, 0.5, SNOW); smokeAt[id] = world(W, cx, cy + 1, cz).toArray(); }
  });
  W.max = save;
}

// вокзал
const ST = { x: -0.6, z: 1.7 };
house({ x: ST.x, z: ST.z, w: 6, d: 2.7, h: 2, wall: 0xc9973f, roof: 0x5a3a30, trim: 0xeae3d2, id: ID.station, door: [-0.1, 0x4a5f55], chimney: [1.7, -0.5], y: 0.5,
  wins: [['f', -2.2, 1, 0.62, 0.95], ['f', -1.2, 1, 0.62, 0.95], ['f', 1.1, 1, 0.62, 0.95], ['f', 2.2, 1, 0.62, 0.95], ['l', -0.6, 1, 0.6, 0.9], ['l', 0.6, 1, 0.6, 0.9], ['r', 0, 1, 0.7, 0.9], ['b', -1.8, 1, 0.6, 0.9], ['b', 0, 1, 0.6, 0.9], ['b', 1.8, 1, 0.6, 0.9], ['l', 0, 2.55, 0.42, 0.42], ['r', 0, 2.55, 0.42, 0.42]] });
// платформа
const PF = 0.98;
{
  for (let i = 0; i < 40; i++) W.box(-6 + i * 0.27, PF - 0.05, 4.95, 0.255, 0.1, 1.5, 0xa08a72, { jit: 0.13 });
  W.box(-0.7, PF - 0.2, 5.64, 10.8, 0.18, 0.1, 0x5d4d40); W.box(-0.7, PF - 0.2, 4.24, 10.8, 0.18, 0.1, 0x5d4d40);
  for (let i = 0; i < 12; i++) for (const z of [4.35, 5.55]) W.box(-5.9 + i * 0.95, 0.62, z, 0.14, 0.6, 0.14, 0x574839);
  W.box(-0.7, PF + 0.004, 5.52, 10.7, 0.012, 0.1, 0xe5dcc6);
  for (let i = 0; i < 16; i++) W.soft(rr(-5.8, 4.4), PF + 0.02, rr(4.3, 4.6), rr(0.6, 1.4), 0.09, rr(0.25, 0.45), SNOW);
  for (const x of [-5.6, 3.9]) for (let i = 0; i < 3; i++) W.box(x + 0.3, PF - 0.16 - i * 0.14, 4.1 - i * 0.24, 1, 0.1, 0.28, 0x8d7a66);
}
function lampPost(x, y, z, ht = 2.3, ry = 0) {
  W.in(x, y, z, ry, 1, () => { W.cyl(0, ht / 2, 0, 0.04, 0.06, ht, 0x2f3533, { seg: 8 }); W.cyl(0, 0.12, 0, 0.09, 0.12, 0.24, 0x2f3533, { seg: 8 }); W.rod([0, ht, 0], [0.34, ht + 0.12, 0], 0.03, 0.03, 0x2f3533); W.cyl(0.36, ht + 0.06, 0, 0.06, 0.22, 0.14, 0x3a413f, { seg: 12 }); W.soft(0.36, ht + 0.15, 0, 0.3, 0.09, 0.3, SNOW); W.ball(0.36, ht - 0.05, 0, 0.085, 0xffd08a, { id: ID.lamp, det: 1 });
    const p = world(W, 0.36, ht - 0.08, 0); lampsP.push(p); glows.push([...p.toArray(), 1.5, ID.lamp]); });
}
lampPost(-5.2, PF, 4.5, 2.2); lampPost(-1.35, PF, 4.5, 2.2, 0); lampPost(1.3, PF, 4.5, 2.2, Math.PI); lampPost(4, PF, 4.5, 2.2, Math.PI);
lampPost(-7.9, H(-7.9, 1.2), 1.2, 2.5, 0.3); lampPost(-6.3, H(-6.3, 9.2), 9.2, 2.4, 2.8); lampPost(-6.1, H(-6.1, -3.6), -3.6, 2.2, 0.8); lampPost(3.4, H(3.4, 10.2), 10.2, 2.4, -0.8);
// скамьи, багаж, часы на столбе, доска расписания
const bench = (x, y, z, ry) => W.in(x, y, z, ry, 1, () => { for (let i = 0; i < 3; i++) { W.box(0, 0.34, -0.12 + i * 0.13, 1.2, 0.04, 0.1, 0x7d5b3d); } for (let i = 0; i < 2; i++) W.box(0, 0.52 + i * 0.14, -0.22, 1.2, 0.09, 0.04, 0x7d5b3d); for (const s of [-1, 1]) { W.box(s * 0.5, 0.17, 0, 0.06, 0.34, 0.34, 0x33302c); W.box(s * 0.5, 0.5, -0.2, 0.06, 0.4, 0.05, 0x33302c); } });
bench(-3.6, PF, 4.5, 0); bench(2.6, PF, 4.5, 0); bench(-8.9, H(-8.9, -0.4), -0.4, 1.3);
W.box(0.35, PF + 0.17, 4.75, 0.5, 0.34, 0.24, 0x7a4a2c); W.box(0.42, PF + 0.44, 4.76, 0.36, 0.2, 0.2, 0x8e3b2e); W.box(0.35, PF + 0.17, 4.75, 0.52, 0.04, 0.26, 0xc9b27e);
const CLOCK = [-2.6, PF + 2.15, 4.62];
W.cyl(CLOCK[0], PF + 0.9, 4.62, 0.045, 0.07, 1.8, 0x2f3533, { seg: 8 }); W.cyl(CLOCK[0], CLOCK[1], 4.62, 0.4, 0.4, 0.16, 0x2f3533, { rx: Math.PI / 2, seg: 28 });
for (const s of [-1, 1]) { W.cyl(CLOCK[0], CLOCK[1], 4.62 + s * 0.082, 0.345, 0.345, 0.012, 0xf6ecd0, { rx: Math.PI / 2, seg: 28, id: ID.lamp }); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; W.box(CLOCK[0] + Math.sin(a) * 0.29, CLOCK[1] + Math.cos(a) * 0.29, 4.62 + s * 0.092, 0.022, i % 3 ? 0.05 : 0.09, 0.008, 0x1c1c1a, { rz: -a }); } }
W.soft(CLOCK[0], CLOCK[1] + 0.42, 4.62, 0.4, 0.12, 0.24, SNOW);

// водонапорная башня
W.in(5.2, H(5.2, 0.6) - 0.1, 0.4, 0.3, 1, () => {
  for (let r = 0; r < 15; r++) for (let i = 0; i < 14; i++) { const a = (i + (r % 2) / 2) / 14 * Math.PI * 2, rad = 1.05 - r * 0.014; W.box(Math.cos(a) * rad, 0.1 + r * 0.2, Math.sin(a) * rad, 0.2, 0.19, 0.47, 0x9b523d, { ry: -a, jit: 0.15 }); }
  W.cyl(0, 1.5, 0, 0.9, 1.05, 3, 0x54372e, { seg: 16 }); W.cyl(0, 3.12, 0, 1.36, 1.05, 0.24, 0x4c3a2e, { seg: 20 });
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; W.box(Math.cos(a) * 1.28, 4.05, Math.sin(a) * 1.28, 0.08, 1.65, 0.325, 0x7a6350, { ry: -a, jit: 0.14 }); }
  for (const y of [3.5, 4.05, 4.6]) W.cyl(0, y, 0, 1.335, 1.335, 0.07, 0x393330, { seg: 28, open: true });
  W.geo(new THREE.ConeGeometry(1.62, 0.95, 24), 0x5a3a30, { m: W.at(0, 5.3, 0) }); W.geo(new THREE.ConeGeometry(1.56, 1, 24), SNOW, { jit: 0, m: W.at(0, 5.43, 0) }); W.ball(0, 5.9, 0, 0.16, SNOW);
  W.box(0, 0.78, 1.1, 0.8, 1.42, 0.16, 0xd9cfba); W.box(0, 0.74, 1.17, 0.62, 1.28, 0.08, 0x4a5f55); W.rod([0.9, 3.2, 1], [1.5, 2.6, 2], 0.08, 0.08, 0x39413f, { seg: 8 });
  W.in(1.0, 2.1, 0, Math.PI / 2, 1, () => { W.box(0, 0, 0.05, 0.5, 0.66, 0.08, 0xeae3d2); W.box(0, 0, 0.1, 0.34, 0.5, 0.02, 0xffc36b, { id: ID.station }); windows.push({ m: W.at(0, 0, 0.16), w: 0.34, h: 0.5, id: ID.station }); });
});

house({ x: -2.2, z: -12.1, ry: 0.25, w: 2.8, d: 2, h: 1.35, wall: 0x7a5538, roof: 0x3f4c48, trim: 0xd9cfba, id: ID.cabin, door: [0.75, 0x7c2f26], chimney: [-0.7, -0.35], pitch: 1.1, wins: [['f', -0.6, 0.75, 0.6, 0.6], ['r', 0, 0.75, 0.55, 0.6], ['l', 0, 0.75, 0.55, 0.6], ['r', 0, 1.75, 0.34, 0.34]] });
house({ x: -9.6, z: 12.7, ry: 0.5, w: 3.6, d: 2.5, h: 1.6, wall: 0x5f7f86, roof: 0x57413a, trim: 0xf0eadb, id: ID.house, door: [1.05, 0x6b4a34], chimney: [-0.8, 0.4], pitch: 1.05, shut: 0xe6dfcd, wins: [['f', -0.95, 0.85, 0.62, 0.8], ['f', 0.05, 0.85, 0.5, 0.8], ['r', 0, 0.85, 0.6, 0.8], ['l', 0, 0.85, 0.6, 0.8], ['b', 0, 0.85, 0.6, 0.8], ['r', 0, 2, 0.4, 0.4]] });

/* деревья */
function spruce(x, z, h, y = H(x, z) - 0.1, decor = false) {
  const tiers = Math.round(4 + h * 0.9), lean = rr(-0.03, 0.03), rot = rnd() * 6, base = hex([0x2c4a3c, 0x35543f, 0x274438][Math.floor(rnd() * 3)]), sn = hex(SNOW);
  W.in(x, y, z, rot, 1, () => {
    const M = W.m, NM = new THREE.Matrix3().getNormalMatrix(M), q = (p) => p.clone().applyMatrix4(M), w = (n) => n.clone().applyMatrix3(NM), TR = (a, b, c, na, nb, nc, col, id) => W.tri(q(a), q(b), q(c), w(na), w(nb), w(nc), col, id);
    W.cyl(0, h * 0.09, 0, h * 0.022, h * 0.032, h * 0.22, 0x4b3a2e, { seg: 6 });
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers, y0 = h * (0.12 + f * 0.76), r = h * 0.27 * (1 - f) ** 0.85 + h * 0.03, th = h * 0.3 * (1 - f * 0.45), n = 9, off = rnd() * 6, cov = decor ? 0.35 : rr(0.55, 0.95);
      const top = V3(0, y0 + th, 0), hub = V3(0, y0 + th * 0.2, 0);
      const pt = (i, k) => { const a = (i % (2 * n)) / (2 * n) * Math.PI * 2 + off, j = i % 2 ? 0.72 : 1 + 0.12 * Math.sin(i * 7 + off); return V3(Math.cos(a) * r * k * mix(1, j, k), y0 + th * (1 - k) ** 1.25 - (i % 2 ? -0.02 : 0.05) * h * k * k * 0.6, Math.sin(a) * r * k * mix(1, j, k)); };
      const nr = (p) => V3(p.x, r * 0.75, p.z).normalize(), dn = V3(0, -1, 0);
      const cT = base.map((v, q) => mix(v, sn[q], cov)), cM = base.map((v, q) => mix(v, sn[q], cov * 0.8)), cE = base.map((v) => v * rr(0.9, 1.2)), cU = base.map((v) => v * 0.55);
      for (let i = 0; i < 2 * n; i++) {
        const a = pt(i, 0.62), b = pt(i + 1, 0.62), c = pt(i, 1), d = pt(i + 1, 1), up = V3(0, 1, 0);
        TR(top, b, a, up, nr(b), nr(a), cT, 0); TR(a, b, c, nr(a), nr(b), nr(c), i % 2 ? cE : cM, 0); TR(b, d, c, nr(b), nr(d), nr(c), i % 2 ? cM : cE, 0); TR(c, d, hub, dn, dn, dn, cU, 0);
      }
    }
    if (decor) {
      const cols = [0xffc877, 0xff7b52, 0xffe2ae, 0xd8493a];
      for (let i = 0; i < 120; i++) { const f = i / 120, yy = h * (0.17 + f * 0.8), rad = (h * 0.262 * (1 - f) ** 0.95 + 0.04) * (1 + 0.04 * Math.sin(i)), a = i * 0.72; W.ball(Math.cos(a) * rad, yy, Math.sin(a) * rad, 0.045, cols[i % 4], { id: ID.tree, det: 0, jit: 0 }); }
      W.ball(0, h * 1.17, 0, 0.13, 0xffd27a, { id: ID.tree, det: 1 }); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; W.geo(new THREE.ConeGeometry(0.07, 0.3, 4), 0xffd27a, { id: ID.tree, m: W.at(Math.sin(a) * 0.17, h * 1.17 + Math.cos(a) * 0.17, 0, 0, 1, 0, -a) }); }
      glows.push([...world(W, 0, h * 1.17, 0).toArray(), 1.5, ID.tree], [...world(W, 0, h * 0.5, 0).toArray(), 4.6, ID.tree]);
    }
  });
}
const YOLKA = [-6.9, -0.4 + 0.2, 4.1];
W.max = 0.6; spruce(YOLKA[0] + 2, YOLKA[1] - 2.6, YOLKA[2], undefined, true); const YP = [YOLKA[0] + 2, YOLKA[1] - 2.6]; W.max = 0.9;
const taken = [[ST.x, ST.z, 4.6], [5.2, 0.4, 2.2], [-2.2, -12.1, 2.5], [-9.6, 12.7, 3.1], [...YP, 2.3], [-7.6, 0.6, 2.6]];
const put = (x, z, r) => { if (taken.some(([a, b, q]) => Math.hypot(a - x, b - z) < q + r)) return false; taken.push([x, z, r]); return true; };
let nT = 0;
for (let k = 0; k < 5000 && nT < 104; k++) {
  const a = rnd() * 6.283, q = R * Math.sqrt(rnd()) * 0.97, x = Math.cos(a) * q, z = Math.sin(a) * q;
  const back = smooth(4, -8, z), side = smooth(9, 16, Math.hypot(x, z)), den = clamp(back * 0.95 + side * 0.4 * (z > 9 ? 0.3 : 1));
  if (rnd() > den || !free(x, z, 0.5) || (Math.abs(x + 2) < 2.4 && z > -12 && z < -8.5) || Math.abs(x - 0.6) > 6 && Math.abs(x - 0.6) < 10 && Math.abs(z + 11) < 2.6) continue;
  const h = rr(1.9, 4.4) * (z > 6 ? 0.8 : 1); if (put(x, z, h * 0.17)) { spruce(x, z, h); nT++; }
}
function birch(x, z, h) {
  const y = H(x, z) - 0.05; let p = V3(x, y, z), dir = V3(rr(-0.08, 0.08), 1, rr(-0.08, 0.08)).normalize();
  const n = 9; for (let i = 0; i < n; i++) {
    const q = p.clone().addScaledVector(dir, h / n), r = h * 0.02 * (1 - i / n) + 0.015; W.rod(p.toArray(), q.toArray(), r + 0.008, r, 0xe9e5dc, { seg: 7 });
    if (i < 7 && rnd() < 0.85) W.rod(p.toArray(), p.clone().addScaledVector(dir, 0.045).toArray(), r + 0.014, r + 0.013, 0x2b2724, { seg: 7 });
    if (i > 2) for (let b = 0; b < 4; b++) { const a = rnd() * 6.28, L = h * 0.26 * (1 - i / n * 0.6) * rr(0.7, 1.2), s = p.clone().lerp(q, rnd()), m = s.clone().add(V3(Math.cos(a) * L * 0.55, L * 0.6, Math.sin(a) * L * 0.55)); W.rod(s.toArray(), m.toArray(), 0.02, 0.012, 0x6d5a52, { seg: 3 }); for (let c = 0; c < 4; c++) { const t = s.clone().lerp(m, rr(0.45, 1)); W.rod(t.toArray(), t.clone().add(V3(Math.cos(a + rr(-1, 1)) * L * 0.4, rr(-0.25, 0.25) * L, Math.sin(a + rr(-1, 1)) * L * 0.4)).toArray(), 0.01, 0.005, 0x7a655c, { seg: 3 }); } }
    p = q; dir.add(V3(rr(-0.07, 0.07), 0, rr(-0.07, 0.07))).normalize();
  }
}
for (const [x, z, h] of [[-12.2, 8.7, 4.4], [-13.2, 9.8, 5], [-12.9, 11.6, 4.2], [-5.4, 13.8, 4.6], [-4.3, 15, 4], [-2.6, 16.6, 4.7], [12.7, 9.4, 4.8], [13.8, 10.6, 4.1], [14.8, 8.2, 4.5], [11.4, 1.2, 4.4], [11.8, -1, 3.9], [-10.4, 3.6, 4.4], [-17, 4, 4.6], [-16.5, 6, 3.9], [17.2, 4.3, 4.3], [6.4, -3, 4]]) if (put(x, z, 0.35)) birch(x, z, h);

// столбы с проводами
{
  const pts = []; for (let i = 0; i < 17; i++) { const [p, t] = along(i / 17 * LEN + 2.2), q = nearTrack(p.x, p.z)[1]; if (q.tun || p.z < -9.2) { pts.push(null); continue; } const x = p.x + t.z * 2.05 * (p.z > 5 ? -1 : 1) , z = p.z - t.x * 2.05 * (p.z > 5 ? -1 : 1); if (Math.hypot(x, z) > R - 0.4 || H(x, z) < 0) { pts.push(null); continue; } pts.push([x, H(x, z), z, Math.atan2(-t.z, t.x)]); }
  for (const p of pts) if (p) W.in(p[0], p[1], p[2], p[3], 1, () => { W.cyl(0, 1.6, 0, 0.05, 0.075, 3.5, 0x5c4a3d, { seg: 7 }); W.box(0, 3.05, 0, 0.08, 0.08, 0.9, 0x5c4a3d); W.soft(0, 3.12, 0, 0.1, 0.06, 0.9, SNOW); for (const s of [-1, 1]) W.cyl(0, 3.16, s * 0.38, 0.035, 0.045, 0.12, 0xdfe6e2, { seg: 6 }); });
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if (!a || !b) continue; for (const s of [-0.38, 0.38]) { const e = (p) => V3(p[0] + Math.sin(p[3]) * s, p[1] + 3.2, p[2] + Math.cos(p[3]) * s), A = e(a), B = e(b); let q = A; for (let k = 1; k <= 8; k++) { const t = k / 8, w = A.clone().lerp(B, t); w.y -= 0.45 * 4 * t * (1 - t); W.rod(q.toArray(), w.toArray(), 0.012, 0.012, 0x37322e, { seg: 3 }); q = w; } } }
}

/* заборы, дрова, люди, звери */
const fence = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.26), ry = Math.atan2(-(bz - az), bx - ax); for (let k = 0; k <= n; k++) { const x = mix(ax, bx, k / n), z = mix(az, bz, k / n), y = H(x, z); W.box(x, y + 0.27, z, 0.1, 0.64, 0.035, 0xbdb3a2, { ry, jit: 0.12, rz: rr(-0.05, 0.05) }); if (rnd() < 0.7) W.ball(x, y + 0.61, z, 0.065, SNOW, { det: 1, s: [1, 0.6, 0.8] }); if (k < n) for (const q of [0.14, 0.4]) { const x2 = mix(ax, bx, (k + 1) / n), z2 = mix(az, bz, (k + 1) / n); W.rod([x, y + q, z], [x2, H(x2, z2) + q, z2], 0.022, 0.022, 0x9c917f, { seg: 4 }); } } } };
fence([[-6.7, 10.7], [-6.1, 13.6], [-7.6, 16.2], [-10.5, 15.9]]); fence([[-9.2, 10.1], [-12, 10.6], [-12.6, 13.4]]); fence([[-4.4, -10.8], [-4.6, -13.1], [-2.6, -14.2], [-0.2, -13.4]]);
const wood = (x, z, ry) => W.in(x, H(x, z), z, ry, 1, () => { for (let r = 0; r < 4; r++) for (let i = 0; i < 7 - r; i++) { W.cyl(-0.6 + i * 0.2 + r * 0.1, 0.1 + r * 0.175, 0, 0.095, 0.095, 0.7, 0x6a4d38, { rx: Math.PI / 2, seg: 8, jit: 0.18 }); W.cyl(-0.6 + i * 0.2 + r * 0.1, 0.1 + r * 0.175, 0, 0.075, 0.075, 0.715, 0xc6a47c, { rx: Math.PI / 2, seg: 8, jit: 0.12 }); } W.soft(0, 0.82, 0, 1.1, 0.16, 0.74, SNOW); });
wood(-12.1, 12.2, 0.5 + Math.PI / 2); wood(0.2, -12.6, 1.4); wood(3.4, 0.9, Math.PI / 2);
function man(K, coat, hat, { pose = 0, scarf = 0x8e3b2e, legs = 0x2f3036 } = {}) {
  for (const s of [-1, 1]) { K.cyl(s * 0.075, 0.16, pose === 2 ? s * 0.12 : 0, 0.055, 0.06, 0.34, legs, { seg: 7, rx: pose === 2 ? -s * 0.4 : 0 }); K.box(s * 0.075, 0.03, 0.03 + (pose === 2 ? s * 0.18 : 0), 0.1, 0.06, 0.2, 0x3b2a20); }
  K.cyl(0, 0.48, 0, 0.115, 0.19, 0.46, coat, { seg: 10 }); K.ball(0, 0.71, 0, 0.12, coat, { det: 1, s: [1.05, 0.6, 0.9] });
  K.cyl(0, 0.765, 0, 0.1, 0.105, 0.07, scarf, { seg: 9 }); K.ball(0, 0.88, 0, 0.105, 0xe2b394, { det: 2, jit: 0 }); K.ball(0, 0.935, -0.012, 0.115, hat, { det: 1, s: [1, 0.72, 1] });
  const arm = (s, to) => K.rod([s * 0.13, 0.68, 0], to, 0.05, 0.042, coat, { seg: 6 });
  if (pose === 1) { arm(-1, [-0.36, 0.98, 0.06]); arm(1, [0.2, 0.4, 0.05]); } else if (pose === 2) { arm(-1, [-0.34, 0.56, -0.16]); arm(1, [0.32, 0.56, 0.2]); } else if (pose === 3) { arm(-1, [-0.1, 0.5, 0.26]); arm(1, [0.1, 0.5, 0.26]); } else { arm(-1, [-0.21, 0.4, 0.03]); arm(1, [0.21, 0.4, 0.03]); }
}
const stand = (x, z, ry, coat, hat, o = {}, y = H(x, z)) => W.in(x, y, z, ry, o.s || 1, () => man(W, coat, hat, o));
stand(-1.35, 4.98, 0.4, 0x3d4f63, 0x2a2a2c, { scarf: 0xd6c9a8 }, PF); stand(-0.05, 5, -0.2, 0x8e3b2e, 0xe9e1d0, { pose: 1, scarf: 0xe9e1d0 }, PF); stand(3.2, 5, 0.1, 0x4a5f55, 0x6b4a34, {}, PF); stand(3.55, 5.02, -0.3, 0xc58a3c, 0x7c2f26, { s: 0.68 }, PF);
stand(YP[0] - 1.5, YP[1] + 1.8, 2.4, 0x6a4a5a, 0xd9cfba); stand(YP[0] - 0.9, YP[1] + 2.05, 2.8, 0x36627a, 0xc23b2b, { s: 0.66, pose: 1 }); stand(-6.6, 11.2, 0.9, 0x5a4636, 0x3a3230, { pose: 1 });
W.in(5.3, ICE, 13.4, 0.8, 1, () => { W.box(0, 0.16, -0.06, 0.34, 0.3, 0.3, 0x6b5138); W.in(0, 0.1, 0, 0, 1, () => man(W, 0x40513f, 0x4b3a2c, { pose: 3 })); W.rod([0, 0.62, 0.26], [0, 0.72, 0.85], 0.014, 0.008, 0x9b7a50); W.rod([0, 0.72, 0.85], [0, 0.02, 0.88], 0.004, 0.004, 0x222222, { seg: 3 }); W.cyl(0, 0.012, 0.88, 0.17, 0.17, 0.02, 0x0f2229, { seg: 16 }); W.cyl(0.42, 0.12, 0.1, 0.1, 0.08, 0.24, 0x7f8b8b, { seg: 10 });
  W.box(-0.45, 0.12, 0.3, 0.12, 0.2, 0.12, 0xffc36b, { id: ID.lamp }); W.box(-0.45, 0.25, 0.3, 0.16, 0.05, 0.16, 0x2f3533); const p = world(W, -0.45, 0.4, 0.3); lampsP.push(p); glows.push([...world(W, -0.45, 0.14, 0.3).toArray(), 1, ID.lamp]); });
W.in(-9.4, H(-9.4, 1.6), 1.6, 1, 1, () => { W.ball(0, 0.32, 0, 0.4, SNOW); W.ball(0, 0.86, 0, 0.28, SNOW); W.ball(0, 1.26, 0, 0.2, SNOW); W.geo(new THREE.ConeGeometry(0.035, 0.22, 7), 0xd9702b, { m: W.at(0, 1.27, 0.28, 0, 1, Math.PI / 2) }); for (const s of [-1, 1]) { W.ball(s * 0.07, 1.33, 0.17, 0.024, 0x1c1c1c, { det: 1 }); W.rod([s * 0.24, 0.92, 0], [s * 0.66, 1.2, 0.05], 0.02, 0.012, 0x4b3a2e); } W.cyl(0, 1.06, 0, 0.19, 0.2, 0.09, 0x8e3b2e, { seg: 12 }); W.cyl(0, 1.5, 0, 0.13, 0.17, 0.24, 0x6d7478, { seg: 12 }); });
const deer = (x, z, ry, s, horns) => W.in(x, H(x, z), z, ry, s, () => { const c = 0x8a6447; for (const a of [-1, 1]) for (const b of [-1, 1]) W.rod([a * 0.09, 0, b * 0.28], [a * 0.09, 0.5, b * 0.25], 0.022, 0.04, 0x5f4431); W.ball(0, 0.62, 0, 0.2, c, { s: [0.8, 0.9, 1.9] }); W.rod([0, 0.68, 0.28], [0, 1.05, 0.46], 0.1, 0.06, c, { seg: 7 }); W.ball(0, 1.1, 0.54, 0.085, c, { s: [0.8, 0.85, 1.6] }); W.ball(0, 0.7, -0.38, 0.06, 0xf0ebe0, { det: 1 }); if (horns) for (const a of [-1, 1]) { W.rod([a * 0.04, 1.16, 0.46], [a * 0.2, 1.46, 0.36], 0.016, 0.012, 0xcbb595); W.rod([a * 0.2, 1.46, 0.36], [a * 0.17, 1.68, 0.46], 0.012, 0.005, 0xcbb595); W.rod([a * 0.13, 1.33, 0.4], [a * 0.19, 1.46, 0.56], 0.01, 0.004, 0xcbb595); } else for (const a of [-1, 1]) W.ball(a * 0.09, 1.18, 0.47, 0.04, c, { det: 1, s: [1.4, 0.7, 0.5] }); });
deer(13.4, 6.9, -2.2, 1, true); deer(14.7, 6.1, -1.5, 0.82, false);
for (let i = 0; i < 46; i++) { const a = rnd() * 6.28, q = R * Math.sqrt(rnd()) * 0.95, x = Math.cos(a) * q, z = Math.sin(a) * q; if (!free(x, z, -0.4) || !put(x, z, 0.3)) continue; const r = rr(0.14, 0.42); W.ball(x, H(x, z) + r * 0.15, z, r, 0x7f7a74, { det: 1, s: [1, 0.7, 0.9], ry: rnd() * 6, jit: 0.15 }); W.ball(x, H(x, z) + r * 0.42, z, r * 0.86, SNOW, { det: 2, s: [1, 0.5, 0.9] }); }
// будка у переезда
const XS = nearestTo(-7.25, 6.6), [xp, xt] = along(XS), xAng = Math.atan2(-xt.z, xt.x);
W.in(xp.x, RAIL, xp.z, xAng, 1, () => { for (let i = -3; i <= 3; i++) W.box(0, 0.07, i * 0.13 + 0, 1.5, 0.08, 0.11, 0x8a7560, { jit: 0.14 }); for (const s of [-1, 1]) W.box(0, 0.05, s * 0.85, 1.5, 0.1, 0.6, 0x8a7560, { rx: s * 0.12 }); });
const barriers = [-1, 1].map((s) => { const x = xp.x - xt.z * 1.6 * s + xt.x * s, z = xp.z + xt.x * 1.6 * s + xt.z * s, y = H(x, z); W.box(x, y + 0.4, z, 0.2, 0.9, 0.2, 0xe8e2d3); W.soft(x, y + 0.88, z, 0.24, 0.1, 0.24, SNOW); return { x, y: y + 0.72, z, ry: xAng + (s > 0 ? Math.PI : 0) }; });

/* ---------- подвижные части ---------- */
const parts = {};
const part = (name, fn, max = 0.6) => { const k = new Kit(); k.max = max; fn(k); parts[name] = k; };
const wheel = (K, x, y, z, r, c = 0x9c3527) => { K.cyl(x, y, z, r, r, 0.07, 0x3a3a3a, { rx: Math.PI / 2, seg: 20, open: true }); K.cyl(x, y, z, r * 0.92, r * 0.92, 0.06, c, { rx: Math.PI / 2, seg: 20 }); };
part('loco', (K) => { // едет в сторону +x, y=0 на головке рельса
  const bl = 0x23292a, red = 0x9c3527, br = 0xb8924c;
  K.box(0, 0.5, 0, 3.7, 0.16, 0.86, red); K.box(1.9, 0.5, 0, 0.12, 0.28, 1.2, red); for (const s of [-1, 1]) K.cyl(2.02, 0.52, s * 0.4, 0.1, 0.07, 0.16, 0x444444, { rz: Math.PI / 2 });
  for (let i = -3; i <= 3; i++) K.rod([1.95, 0.4, i * 0.12], [2.2, 0.08, i * 0.12], 0.025, 0.025, red);
  K.cyl(0.5, 1.12, 0, 0.5, 0.5, 2.3, bl, { rz: Math.PI / 2, seg: 24 }); K.cyl(1.68, 1.12, 0, 0.53, 0.53, 0.36, 0x1a1d1e, { rz: Math.PI / 2, seg: 24 }); K.cyl(1.87, 1.12, 0, 0.38, 0.44, 0.05, 0x3a4142, { rz: -Math.PI / 2, seg: 20 }); K.ball(1.9, 1.12, 0, 0.09, br, { det: 1 });
  for (const x of [-0.4, 0.25, 0.9]) K.cyl(x, 1.12, 0, 0.515, 0.515, 0.05, br, { rz: Math.PI / 2, seg: 24, open: true });
  K.cyl(1.62, 1.82, 0, 0.17, 0.14, 0.52, bl, { seg: 14 }); K.cyl(1.62, 2.08, 0, 0.22, 0.18, 0.1, 0x1a1d1e, { seg: 14 }); K.ball(0.75, 1.62, 0, 0.23, br, { s: [1, 1, 1] }); K.ball(0.02, 1.62, 0, 0.2, bl);
  K.cyl(1.78, 1.76, 0, 0.13, 0.13, 0.2, 0x3a4142, { rz: Math.PI / 2 }); K.cyl(1.89, 1.76, 0, 0.1, 0.1, 0.02, 0xffe3ac, { rz: Math.PI / 2, id: ID.train });
  K.box(-1.2, 1.22, 0, 1.05, 1.3, 1.2, 0x2e4640); K.box(-1.2, 1.06, 0, 1.07, 0.06, 1.22, br); { const g2 = new THREE.CylinderGeometry(0.72, 0.72, 1.4, 24); g2.rotateZ(Math.PI / 2); g2.scale(1, 0.42, 1); K.geo(g2, 0x23292a, { m: K.at(-1.25, 1.88, 0) }); } K.soft(-1.25, 2.17, 0, 1.32, 0.14, 0.9, SNOW, { r: 0.065 });
  for (const s of [-1, 1]) { K.box(-1.2, 1.5, s * 0.605, 0.56, 0.46, 0.02, 0xffc36b, { id: ID.train }); K.box(-1.2, 1.5, s * 0.615, 0.04, 0.46, 0.03, br); K.box(0.55, 0.66, s * 0.62, 3, 0.05, 0.24, red); K.cyl(1.35, 0.42, s * 0.56, 0.17, 0.17, 0.6, bl, { rz: Math.PI / 2 }); K.rod([-0.5, 1.36, s * 0.52], [1.5, 1.36, s * 0.55], 0.018, 0.018, br); for (const x of [1.35, 1.75]) wheel(K, x + 0.1, 0.17, s * 0.45, 0.17); }
});
part('drive', (K) => { for (const s of [-1, 1]) { K.cyl(0, 0, s * 0.45, 0.36, 0.36, 0.08, 0x3a3a3a, { rx: Math.PI / 2, seg: 24, open: true }); const r = new THREE.TorusGeometry(0.33, 0.035, 6, 24); K.geo(r, 0x9c3527, { m: K.at(0, 0, s * 0.45) }); for (let i = 0; i < 9; i++) K.box(0, 0, s * 0.45, 0.035, 0.64, 0.04, 0x9c3527, { rz: i / 9 * Math.PI }); K.cyl(0, 0, s * 0.47, 0.08, 0.08, 0.1, 0x9c3527, { rx: Math.PI / 2 }); K.cyl(0.18, 0, s * 0.5, 0.04, 0.04, 0.12, 0xc9ccd0, { rx: Math.PI / 2 }); } });
part('rod', (K) => { for (const s of [-1, 1]) { K.box(0, 0, s * 0.57, 1.72, 0.07, 0.04, 0xc9ccd0); } });
part('tender', (K) => { K.box(0, 0.5, 0, 1.9, 0.16, 0.9, 0x9c3527); K.box(0, 0.98, 0, 1.85, 0.85, 1.14, 0x2e4640); K.box(0, 1.2, 0, 1.87, 0.05, 1.16, 0xb8924c); for (let i = 0; i < 60; i++) K.ball(rr(-0.8, 0.8), 1.42 + rr(0, 0.16), rr(-0.45, 0.45), rr(0.07, 0.14), 0x1b1b1c, { det: 0, jit: 0.4 }); for (const x of [-0.6, 0.6]) for (const s of [-1, 1]) wheel(K, x, 0.21, s * 0.45, 0.21); });
part('coach', (K) => {
  const g = 0x35543f; K.box(0, 0.48, 0, 4.3, 0.14, 1, 0x2c2c2c); K.box(0, 0.85, 0, 4.4, 0.66, 1.26, g); K.box(0, 1.42, 0, 4.34, 0.56, 1.16, 0x2a221c); K.box(0, 1.76, 0, 4.4, 0.18, 1.26, g); K.box(0, 1.16, 0, 4.43, 0.05, 1.29, 0xd9b45f); K.box(0, 0.6, 0, 4.42, 0.03, 1.28, 0xd9b45f);
  for (const s of [-1, 1]) { for (let i = 0; i < 8; i++) K.box(-1.93 + i * 0.551, 1.42, s * 0.59, 0.16, 0.56, 0.08, g); for (let i = 0; i < 7; i++) { K.box(-1.65 + i * 0.551, 1.42, s * 0.59, 0.4, 0.5, 0.02, 0xffc877, { id: ID.train, jit: 0.12 }); if (i % 3 === 1) { K.ball(-1.65 + i * 0.551 + 0.05, 1.36, s * 0.605, 0.1, 0x3a2b24, { det: 1, s: [0.8, 1, 0.12] }); K.box(-1.65 + i * 0.551 + 0.05, 1.21, s * 0.605, 0.22, 0.12, 0.012, 0x3a2b24); } } }
  { const g2 = new THREE.CylinderGeometry(0.7, 0.7, 4.52, 28); g2.rotateZ(Math.PI / 2); g2.scale(1, 0.44, 1); K.geo(g2, 0x59605f, { m: K.at(0, 1.84, 0) }); } K.soft(0, 2.13, 0, 4.4, 0.14, 0.92, SNOW, { r: 0.065 });
  for (const x of [-1.5, 0, 1.5]) K.cyl(x, 2.26, 0, 0.09, 0.07, 0.16, 0x3a3f3f, { seg: 8 });
  for (const x of [-1.75, -1.05, 1.05, 1.75]) for (const s of [-1, 1]) wheel(K, x, 0.21, s * 0.45, 0.21, 0x3b3f40); K.box(2.35, 0.5, 0, 0.36, 0.08, 0.1, 0x333333);
});
part('boom', (K) => { for (let i = 0; i < 9; i++) K.box(0.16 + i * 0.27, 0, 0, 0.27, 0.075, 0.06, i % 2 ? 0xf0eadb : 0xb23a2b); K.box(-0.2, 0, 0, 0.3, 0.2, 0.14, 0x3a3f3f); });
part('skaterA', (K) => man(K, 0x8e3b2e, 0xf0eadb, { pose: 2, scarf: 0xf0eadb })); part('skaterB', (K) => man(K, 0x3d5f73, 0xd9a441, { pose: 2, scarf: 0xd9a441 }));
part('hour', (K) => K.box(0, 0.09, 0, 0.034, 0.2, 0.01, 0x1c1c1a)); part('minute', (K) => K.box(0, 0.13, 0, 0.022, 0.29, 0.01, 0x1c1c1a));
part('wing', (K) => { K.max = 5; const n = V3(0, 1, 0), c = hex(0x25272a); K.tri(V3(0, 0, 0.09), V3(0.32, 0, 0.04), V3(0, 0, -0.09), n, n, n, c, 0); K.tri(V3(0.32, 0, 0.04), V3(0.6, 0, -0.08), V3(0, 0, -0.09), n, n, n, c, 0); });
part('crow', (K) => { K.ball(0, 0, 0, 0.08, 0x25272a, { det: 1, s: [0.7, 0.7, 2.2] }); });
part('puff', (K) => K.ball(0, 0, 0, 1, 0xffffff, { det: 1, jit: 0 }));

/* ---------- запекание ---------- */
globalThis.LOG = process.argv.includes('--log'); const t0 = Date.now(), nW = W.p.length / 3, nG = terra.p.length / 3;
console.log('путь', LEN.toFixed(1), 'ёлок', nT, 'вершин', nW, '+ земля', nG);
const mkBVH = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3)); return new MeshBVH(g, { maxLeafSize: 6 }); };
const tp = []; for (const i of terra.index) tp.push(terra.p[i * 3], terra.p[i * 3 + 1], terra.p[i * 3 + 2]);
// светящиеся детали не должны затенять сами себя: из трассировки их убираем
const solid = []; for (let i = 0; i < nW; i += 3) if (W.id[i] === 0) for (let k = 0; k < 9; k++) solid.push(W.p[i * 3 + k]);
const ray = new THREE.Ray();
const hit = (b, o, d, far) => { ray.origin.copy(o); ray.direction.copy(d); const h = b.raycastFirst(ray, THREE.DoubleSide, 0, far); return h && h.distance < far ? h : null; };
const NS = GEO ? 1 : QUICK ? 8 : 36, dirs = [...Array(NS)].map((_, i) => { const u = (i + 0.5) / NS, r = Math.sqrt(u), a = i * 2.39996; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]; });
const T = V3(), Bn = V3(), D = V3(), O = V3();
function ao(b, p, n, reach) {
  O.copy(p).addScaledVector(n, 0.025); T.set(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0).cross(n).normalize(); Bn.crossVectors(n, T);
  const rot = rnd() * 6.283, c = Math.cos(rot), s = Math.sin(rot); let o = 0;
  for (const [x, y, z] of dirs) { const X = x * c - y * s, Y = x * s + y * c; D.set(0, 0, 0).addScaledVector(T, X).addScaledVector(Bn, Y).addScaledVector(n, z); const h = hit(b, O, D, reach); if (h) o += 1 - 0.55 * (h.distance / reach); }
  return 1 - o / NS;
}
// источники: фонари (точки), окна (площадки), ёлка (объём)
const src = [];
for (const p of lampsP) for (const k of [[0.09, 0, 0.09], [-0.09, 0, -0.09], [0.09, -0.02, -0.09], [-0.09, -0.02, 0.09]]) src.push({ p: p.clone().add(V3(...k)), n: V3(0, -1, 0), pow: 0.85, ch: 0, r: 7.5, wide: 0.35 });
for (const w of windows) { const n = V3(0, 0, 1).transformDirection(w.m); for (const [u, v] of [[-0.3, 0.28], [0, -0.1], [0.3, 0.2]]) src.push({ p: V3(u * w.w, v * w.h, 0).applyMatrix4(w.m), n, pow: w.w * w.h * 0.95, ch: 1, r: 5.2, wide: 0.05 }); }
{ const y = H(...YP); for (let i = 0; i < 16; i++) { const f = i / 16, a = i * 2.4; src.push({ p: V3(YP[0] + Math.cos(a) * 1.35 * (1 - f * 0.9), y + 0.9 + f * 3.4, YP[1] + Math.sin(a) * 1.35 * (1 - f * 0.9)), n: V3(Math.cos(a), -0.15, Math.sin(a)).normalize(), pow: 0.26, ch: 2, r: 9, wide: 0.5 }); } }
if (GEO) src.length = 0;
const srcA = new Float32Array(src.flatMap((q) => { let pw = q.pow * (q.ch === 1 ? 2 : 1); return [q.p.x, q.p.y, q.p.z, q.n.x, q.n.y, q.n.z, pw, q.ch, q.r, q.wide, 0]; }));
const trisA = new Float32Array(tp.concat(solid));
const pool = [...Array(Math.min(4, os.cpus().length))].map(() => new Worker(new URL('ray.mjs', import.meta.url), { workerData: { tris: trisA, src: srcA, NS } }));
function bake(p, m, reach) { // точки раздаём порциями
  const n = p.length / 3, out = new Float32Array(n * 4), step = 3000; let next = 0, left = Math.ceil(n / step);
  return new Promise((res) => { for (const w of pool) { const give = () => { if (next >= n) return; const i0 = next; next += step; w.postMessage({ i0, p: p.slice(i0 * 3, i0 * 3 + step * 3), m: m.slice(i0 * 3, i0 * 3 + step * 3), reach }); }; w.removeAllListeners('message'); w.on('message', ({ i0, out: o }) => { out.set(o, i0 * 4); if (globalThis.LOG) console.log(((Date.now() - t0) / 1000).toFixed(1), w.threadId, i0, 'из', n); if (--left === 0) res(out); else give(); }); give(); give(); } });
}
const enc = (v) => Math.round(255 * Math.sqrt(clamp(v / 2)));
const bakeW = new Uint8Array(nW * 4), cache = new Map(), P = V3(), N = V3(), uq = [], up = [], un = [];
for (let i = 0; i < nW; i++) {
  const p = W.p.slice(i * 3, i * 3 + 3), n = W.n.slice(i * 3, i * 3 + 3), key = p.map((v) => Math.round(v * 60)).join() + '|' + n.map((v) => Math.round(v * 5)).join();
  let j = cache.get(key); if (j === undefined) { j = cache.size; cache.set(key, j); up.push(...p); un.push(...n); } uq.push(j);
}
const bw = await bake(new Float32Array(up), new Float32Array(un), 4);
for (let i = 0; i < nW; i++) { const j = uq[i] * 4; bakeW.set([Math.round(255 * clamp(bw[j])), enc(bw[j + 1]), enc(bw[j + 2]), enc(bw[j + 3])], i * 4); }
console.log('предметы', ((Date.now() - t0) / 1000).toFixed(0) + 'с, уникальных', cache.size);
const LM = QUICK ? 200 : 512; let map = new Float32Array(LM * LM * 4);
{ const at = [], lp = [], ln = []; for (let j = 0; j < LM; j++) for (let i = 0; i < LM; i++) { const x = ((i + 0.5) / LM * 2 - 1) * R, z = ((j + 0.5) / LM * 2 - 1) * R; if (Math.hypot(x, z) > R + 0.15) { map[(j * LM + i) * 4] = 1; continue; } const n = Hn(x, z); at.push(j * LM + i); lp.push(x, H(x, z) + 0.03, z); ln.push(n.x, n.y, n.z); }
  console.log('точек земли', at.length, ((Date.now() - t0) / 1000).toFixed(0) + 'с'); const o = await bake(new Float32Array(lp), new Float32Array(ln), 5); at.forEach((k, i) => map.set(o.subarray(i * 4, i * 4 + 4), k * 4)); pool.forEach((w) => w.terminate()); }
for (let pass = 0; pass < 2; pass++) { const o = map.slice(); for (let j = 1; j < LM - 1; j++) for (let i = 1; i < LM - 1; i++) for (let c = 0; c < 4; c++) { if (pass && c) continue; let s = 0; for (const [a, b, w] of [[0, 0, 4], [1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1]]) s += w * map[((j + b) * LM + i + a) * 4 + c]; o[(j * LM + i) * 4 + c] = s / 16; } map = o; }
const lm = new Uint8Array(LM * LM * 4); for (let i = 0; i < LM * LM; i++) { lm[i * 4] = Math.round(255 * clamp(map[i * 4])); for (let c = 1; c < 4; c++) lm[i * 4 + c] = enc(map[i * 4 + c]); }
console.log('земля', ((Date.now() - t0) / 1000).toFixed(0) + 'с');

/* ---------- запись ---------- */
const chunks = []; let off = 0; const add = (ta) => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength), pad = (4 - (b.length % 4)) % 4, r = [off, ta.length]; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return r; };
function pack(k, bake, scale) {
  // склеиваем одинаковые вершины в индекс
  const n = k.p.length / 3, idx = k.index ? new Uint32Array(k.index) : new Uint32Array(n), pos = [], nor = [], col = [], bk = [], seen = new Map(); let u = 0;
  for (let i = 0; i < n; i++) {
    const q = [0, 1, 2].map((c) => Math.round(clamp(k.p[i * 3 + c] / scale, -1, 1) * 32767)), m = [0, 1, 2].map((c) => Math.round(k.n[i * 3 + c] * 127)), cc = [0, 1, 2].map((c) => Math.round(clamp(k.c[i * 3 + c]) * 255)), b = bake ? [...bake.slice(i * 4, i * 4 + 4)] : [255, 0, 0, 0], key = k.index ? i : [...q, ...m, ...cc, k.id[i], ...b].join();
    let j = seen.get(key); if (j === undefined) { j = u++; seen.set(key, j); pos.push(...q, 0); nor.push(...m, 0); col.push(...cc, k.id[i]); bk.push(...b); } if (!k.index) idx[i] = j;
  }
  const small = u < 65536; return { scale, n: u, small, pos: add(new Int16Array(pos)), nor: add(new Int8Array(nor)), col: add(new Uint8Array(col)), bake: add(new Uint8Array(bk)), idx: add(small ? new Uint16Array(idx) : idx) };
}
const out = { R, RAIL, LEN, ICE, LM, ID, PF, CLOCK, glows, smokeAt, barriers, XS, crossing: [xp.x, xp.z], tree: [YP[0], H(...YP), YP[1]], stop: nearestTo(2.6, 6.9), tunnel: path.map((p) => (p.tun ? 1 : 0)).join(''), path: path.flatMap((p) => [p.x, p.z].map((v) => +v.toFixed(4))), sign: { x: ST.x, y: 0.5 + 0.28 + 2.12, z: ST.z + 1.35 + 0.46 }, meshes: {} };
out.meshes.world = pack(W, bakeW, 24); out.meshes.terra = pack(terra, null, 24);
for (const [name, k] of Object.entries(parts)) { const b = mkBVH(k.p), bk = new Uint8Array(k.p.length / 3 * 4); for (let i = 0; i < k.p.length / 3; i++) { P.fromArray(k.p, i * 3); N.fromArray(k.n, i * 3); bk[i * 4] = name === 'puff' || name === 'wing' ? 255 : Math.round(255 * ao(b, P, N, 1.2)); } out.meshes[name] = pack(k, bk, 3); }
out.light = add(lm);
fs.mkdirSync(new URL('../data/', import.meta.url), { recursive: true }); fs.writeFileSync(new URL('../data/world.bin', import.meta.url), Buffer.concat(chunks)); fs.writeFileSync(new URL('../data/world.json', import.meta.url), JSON.stringify(out));
console.log('готово', (off / 1e6).toFixed(1), 'МБ; мир:', out.meshes.world.n, 'вершин,', out.meshes.world.idx[1] / 3, 'треугольников');

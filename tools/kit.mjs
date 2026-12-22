// Набор для сборки геометрии: накапливает треугольники с цветом и меткой материала.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

let seed = 214;
export const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const rr = (a, b) => a + (b - a) * rnd();
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export const noise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return mix(mix(hash(xi, yi), hash(xi + 1, yi), u), mix(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
};
export const fbm = (x, y, o = 4) => { let a = 0.5, s = 0; for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= 0.5; } return s; };

export const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => v / 255);
export const SNOW = 0xf1f3f4;

export class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; this.id = []; this.stack = [new THREE.Matrix4()]; this.max = 1.1; }
  get m() { return this.stack[this.stack.length - 1]; }
  at(x, y, z, ry = 0, s = 1, rx = 0, rz = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
    return this.m.clone().multiply(m);
  }
  in(x, y, z, ry, s, fn, rx = 0, rz = 0) { this.stack.push(this.at(x, y, z, ry, s, rx, rz)); fn(); this.stack.pop(); }
  // треугольник с дроблением длинных рёбер: свет запекается в вершины, им нужна плотность
  tri(a, b, c, na, nb, nc, col, id, depth = 0) {
    const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a), L = Math.max(ab, bc, ca);
    if (L > this.max && depth < 12) {
      if (L === ab) { const m = a.clone().lerp(b, 0.5), nm = na.clone().lerp(nb, 0.5); this.tri(a, m, c, na, nm, nc, col, id, depth + 1); this.tri(m, b, c, nm, nb, nc, col, id, depth + 1); }
      else if (L === bc) { const m = b.clone().lerp(c, 0.5), nm = nb.clone().lerp(nc, 0.5); this.tri(a, b, m, na, nb, nm, col, id, depth + 1); this.tri(a, m, c, na, nm, nc, col, id, depth + 1); }
      else { const m = c.clone().lerp(a, 0.5), nm = nc.clone().lerp(na, 0.5); this.tri(a, b, m, na, nb, nm, col, id, depth + 1); this.tri(m, b, c, nm, nb, nc, col, id, depth + 1); }
      return;
    }
    for (const [v, n] of [[a, na], [b, nb], [c, nc]]) {
      const cc = typeof col === 'function' ? col(v, n) : col;
      this.p.push(v.x, v.y, v.z); const l = n.length() || 1; this.n.push(n.x / l, n.y / l, n.z / l); this.c.push(cc[0], cc[1], cc[2]); this.id.push(id);
    }
  }
  geo(g, color, { id = 0, jit = 0.05, flat = false, m = this.m } = {}) {
    g = g.index ? g.toNonIndexed() : g;
    if (flat) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(m);
    let col = color;
    if (typeof color === 'number') { const k = 1 + (rnd() - 0.5) * 2 * jit; col = hex(color).map((v) => clamp(v * k)); }
    const V = (i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(m), W = (i) => new THREE.Vector3().fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
    for (let i = 0; i < P.count; i += 3) this.tri(V(i), V(i + 1), V(i + 2), W(i), W(i + 1), W(i + 2), col, id);
  }
  box(x, y, z, w, h, d, color, o = {}) { let g = new THREE.BoxGeometry(w, h, d); if (o.skip) { const I = [...g.index.array].filter((_, i) => !o.skip.includes(Math.floor(i / 6))); g.setIndex(I); } this.geo(g, color, { ...o, m: this.at(x, y, z, o.ry || 0, 1, o.rx || 0, o.rz || 0) }); }
  soft(x, y, z, w, h, d, color, o = {}) { this.geo(new RoundedBoxGeometry(w, h, d, Math.min(w, h, d) < 0.14 ? 1 : 2, o.r ?? Math.min(w, h, d) * 0.45), color, { jit: 0.01, ...o, m: this.at(x, y, z, o.ry || 0, 1, o.rx || 0, o.rz || 0) }); }
  cyl(x, y, z, r1, r2, h, color, o = {}) { this.geo(new THREE.CylinderGeometry(r1, r2, h, o.seg || 12, 1, o.open || false), color, { ...o, m: this.at(x, y, z, o.ry || 0, 1, o.rx || 0, o.rz || 0) }); }
  ball(x, y, z, r, color, o = {}) { const g = new THREE.IcosahedronGeometry(r, o.det ?? 2); const s = o.s || [1, 1, 1]; g.scale(...s); g.computeVertexNormals(); if ((o.det ?? 2) > 0) { const P = g.attributes.position, N = g.attributes.normal; for (let i = 0; i < P.count; i++) { const v = new THREE.Vector3(P.getX(i) / s[0] ** 2, P.getY(i) / s[1] ** 2, P.getZ(i) / s[2] ** 2).normalize(); N.setXYZ(i, v.x, v.y, v.z); } } this.geo(g, color, { ...o, m: this.at(x, y, z, o.ry || 0, 1, o.rx || 0, o.rz || 0) }); }
  // палка между двумя точками
  rod(a, b, r1, r2, color, o = {}) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
    const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1));
    this.geo(new THREE.CylinderGeometry(r2, r1, L, o.seg || 5, 1, true), color, { ...o, m: this.m.clone().multiply(m) });
  }
}

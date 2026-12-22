// Рабочий поток: для точек считает затенение неба и свет ламп
import { parentPort, workerData as W } from 'node:worker_threads';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const { tris, src, NS } = W, S = src.length / 11;
const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(tris, 3));
const bvh = new MeshBVH(g, { maxLeafSize: 6 }), ray = new THREE.Ray();
const hit = (o, d, far) => { ray.origin.copy(o); ray.direction.copy(d); const h = bvh.raycastFirst(ray, THREE.DoubleSide, 0, far); return h && h.distance < far ? h.distance : 0; };
const dirs = [...Array(NS)].map((_, i) => { const u = (i + 0.5) / NS, r = Math.sqrt(u), a = i * 2.39996; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]; });
const T = V3(), B = V3(), D = V3(), O = V3(), n = V3();
parentPort.on('message', ({ i0, p, m, reach }) => {
  const c = p.length / 3, out = new Float32Array(c * 4);
  for (let i = 0; i < c; i++) {
    n.fromArray(m, i * 3); O.fromArray(p, i * 3).addScaledVector(n, 0.025);
    T.set(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0).cross(n).normalize(); B.crossVectors(n, T);
    const rot = ((i + i0) * 0.7548776662 % 1) * 6.283, cs = Math.cos(rot), sn = Math.sin(rot); let o = 0;
    for (const [x, y, z] of dirs) { D.set(0, 0, 0).addScaledVector(T, x * cs - y * sn).addScaledVector(B, x * sn + y * cs).addScaledVector(n, z); const h = hit(O, D, reach); if (h) o += 1 - 0.55 * (h / reach); }
    out[i * 4] = 1 - o / NS;
    if (p[i * 3 + 1] < -3) continue;
    for (let k = 0; k < S; k++) {
      const q = k * 11, r = src[q + 8]; D.set(src[q] - O.x, src[q + 1] - O.y, src[q + 2] - O.z); const d2 = D.lengthSq(); if (d2 > r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2); D.divideScalar(d); const cr = (n.dot(D) + 0.12) / 1.12, w = src[q + 9], ce = w - (1 - w) * (src[q + 3] * D.x + src[q + 4] * D.y + src[q + 5] * D.z);
      if (cr <= 0 || ce <= 0) continue; const f = src[q + 6] * cr * ce / (d2 + 0.18) * (1 - (d / r) ** 4);
      if (f < 0.007 || hit(O, D, d - 0.06)) continue; out[i * 4 + 1 + src[q + 7]] += f;
    }
  }
  parentPort.postMessage({ i0, out }, [out.buffer]);
});

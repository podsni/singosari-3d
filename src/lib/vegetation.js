import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function colored(geo, c, jitter = 0.08, r = Math.random) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const n = geo.attributes.position.count, col = new Float32Array(n * 3), base = new THREE.Color(c);
  for (let i = 0; i < n; i += 3) {
    const k = 1 - jitter + r() * jitter * 2;
    for (let v = 0; v < 3; v++) { col[(i + v) * 3] = base.r * k; col[(i + v) * 3 + 1] = base.g * k; col[(i + v) * 3 + 2] = base.b * k; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  return geo;
}
function lumpy(radius, detail, amp, r) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1 + (r() - 0.5) * amp); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}

/** Procedural tree meshes (high + low LOD). Heights in metres. */
export function makeTreeGeometries(seed = 3) {
  const r = rng(seed);
  const T = (h, rt) => colored(new THREE.CylinderGeometry(rt * 0.7, rt, h, 7).translate(0, h / 2, 0), '#5a4330', 0.1, r);
  // broadleaf (mango / trembesi-like): several canopy lumps
  const broadHi = [T(4.5, 0.35)];
  const crowns = [[0, 6.6, 0, 3.4], [1.7, 6.0, 0.9, 2.5], [-1.5, 6.4, -1.0, 2.6]];
  crowns.forEach(([x, y, z, s], i) => broadHi.push(colored(lumpy(s, 1, 0.35, r).translate(x, y, z), i % 2 ? '#3f6e28' : '#4b7d2c', 0.16, r)));
  const broadLo = mergeGeometries([T(4.5, 0.35), colored(lumpy(3.8, 0, 0.3, r).scale(1.15, 0.9, 1.15).translate(0, 6.6, 0), '#44742a', 0.12, r)]);
  // tall tree (albasia / mahoni-like)
  const tallHi = [T(8, 0.3)];
  [[0, 10, 0, 2.7], [1.1, 8.6, 0.4, 2.0], [-0.2, 11.8, 0.2, 1.9]].forEach(([x, y, z, s], i) =>
    tallHi.push(colored(lumpy(s, 1, 0.3, r).scale(1, 0.8, 1).translate(x, y, z), i % 2 ? '#56862f' : '#4a7a2b', 0.15, r)));
  const tallLo = mergeGeometries([T(8, 0.3), colored(lumpy(2.9, 0, 0.3, r).translate(0, 10, 0), '#4f7f2d', 0.12, r)]);
  // coconut palm: curved trunk + drooping fronds
  const palm = [];
  for (let i = 0; i < 6; i++) palm.push(colored(new THREE.CylinderGeometry(0.17, 0.2, 2.2, 6).translate(0, i * 2.1 + 1.1, 0).rotateZ(0.02 * i).translate(i * i * 0.03, 0, 0), '#7a6650', 0.08, r));
  const top = new THREE.Vector3(0.75, 12.6, 0);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const f = new THREE.PlaneGeometry(4.6, 0.9, 4, 1); const p = f.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + 2.3; p.setXYZ(i, x, -0.09 * x * x, p.getY(i) * (1 - x / 5.5)); }
    f.rotateY(a).translate(top.x, top.y, top.z);
    palm.push(colored(f, k % 2 ? '#5e8f2c' : '#6d9a33', 0.12, r));
  }
  palm.push(colored(new THREE.IcosahedronGeometry(0.5, 0).translate(top.x, top.y - 0.3, 0), '#6b5a2a', 0.1, r));
  const palmHi = mergeGeometries(palm);
  const palmLo = mergeGeometries([colored(new THREE.CylinderGeometry(0.15, 0.2, 12.5, 4).translate(0.3, 6.25, 0), '#7a6650', 0.05, r),
    colored(new THREE.ConeGeometry(2.8, 1.6, 6).translate(0.75, 12.2, 0), '#628f2f', 0.1, r)]);
  // tea bush (hedge segment)
  const tea = colored(lumpy(0.7, 1, 0.25, r).scale(1.5, 0.75, 0.75).translate(0, 0.45, 0), '#3f7b22', 0.18, r);
  return {
    broad: [mergeGeometries(broadHi), broadLo], tall: [mergeGeometries(tallHi), tallLo], palm: [palmHi, palmLo], tea,
  };
}

export function foliageMaterial(uniforms, cast = true) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float hgt = max(position.y - 3.0, 0.0);
        float ph = uTime * 1.1 + ip.x * 0.045 + ip.z * 0.03;
        transformed.x += (sin(ph) * 0.05 + sin(ph * 2.7) * 0.015) * hgt;
        transformed.z += cos(ph * 0.8) * 0.035 * hgt;
      #endif`);
    // translucent-ish lift for sunlit leaves
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.08;');
  };
  m.customProgramCacheKey = () => 'foliage';
  return m;
}

/**
 * Tree instancing from ESA WorldCover classes on the core grid.
 * Chunks (200 m) are re-assigned to a high and a low LOD InstancedMesh as the camera moves.
 */
export class Vegetation {
  constructor({ scene, grid, landcover, mask, heightAt, uniforms, quality }) {
    this.scene = scene; this.heightAt = heightAt; this.q = quality;
    this.geos = makeTreeGeometries();
    this.mat = foliageMaterial(uniforms);
    const CH = 200; this.CH = CH;
    const chunks = new Map();
    const r = rng(1222);
    const { nx, nz, x0, z0, step } = grid;
    const lc = landcover.rgba, mk = mask.rgba;
    const push = (type, x, z, s, rot) => {
      const key = Math.floor(x / CH) + ':' + Math.floor(z / CH);
      let c = chunks.get(key);
      if (!c) { c = { cx: (Math.floor(x / CH) + 0.5) * CH, cz: (Math.floor(z / CH) + 0.5) * CH, items: { broad: [], tall: [], palm: [] } }; chunks.set(key, c); }
      c.items[type].push(x, z, s, rot);
    };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, cls = lc[k * 4], tea = mk[k * 4];
      if (tea > 60) continue;
      const x = x0 + i * step, z = z0 + j * step;
      if (Math.abs(x) < 26 && Math.abs(z) < 24) continue;           // candi courtyard
      let n = 0, palmP = 0;
      if (cls === 10) n = r() < 0.92 ? (r() < 0.35 ? 2 : 1) : 0;
      else if (cls === 50) { n = r() < 0.08 ? 1 : 0; palmP = 0.09; }
      else if (cls === 40 || cls === 30) { n = r() < 0.03 ? 1 : 0; palmP = 0.035; }
      for (let t = 0; t < n; t++) push(r() < 0.72 ? 'broad' : 'tall', x + (r() - 0.5) * step, z + (r() - 0.5) * step, 0.7 + r() * 0.6, r() * 6.28);
      if (palmP && r() < palmP) push('palm', x + (r() - 0.5) * step, z + (r() - 0.5) * step, 0.8 + r() * 0.4, r() * 6.28);
    }
    this.chunks = [...chunks.values()];
    for (const c of this.chunks) for (const t in c.items) {
      const a = c.items[t]; const out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i += 4) { out[i] = a[i]; out[i + 1] = heightAt(a[i], a[i + 1]) - 0.3; out[i + 2] = a[i + 2]; out[i + 3] = a[i + 3]; }
      // y replaces z slot? keep x,y,z,s,rot -> store separately
      c.items[t] = { x: a.filter((_, i) => i % 4 === 0), z: a.filter((_, i) => i % 4 === 1), y: out.filter((_, i) => i % 4 === 1), s: a.filter((_, i) => i % 4 === 2), r: a.filter((_, i) => i % 4 === 3) };
    }
    this.total = this.chunks.reduce((s, c) => s + c.items.broad.x.length + c.items.tall.x.length + c.items.palm.x.length, 0);
    this.meshes = {};
    const cap = { hi: quality.treesHi, lo: quality.treesLo };
    for (const t of ['broad', 'tall', 'palm']) {
      const hi = new THREE.InstancedMesh(this.geos[t][0], this.mat, cap.hi); hi.castShadow = quality.treeShadows; hi.receiveShadow = true;
      const lo = new THREE.InstancedMesh(this.geos[t][1], this.mat, cap.lo); lo.castShadow = false; lo.receiveShadow = true;
      hi.frustumCulled = lo.frustumCulled = false; hi.count = lo.count = 0;
      scene.add(hi, lo); this.meshes[t] = { hi, lo };
    }
    this.last = new THREE.Vector3(1e9, 0, 0);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
  }
  setQuality(q) { this.q = q; this.last.set(1e9, 0, 0); for (const t in this.meshes) this.meshes[t].hi.castShadow = q.treeShadows; }
  update(camera, force = false) {
    if (!force && camera.position.distanceToSquared(this.last) < 400) return;
    this.last.copy(camera.position);
    const cp = camera.position, dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    const ground = this.heightAt(cp.x, cp.z), alt = Math.max(0, cp.y - ground);
    const R1 = this.q.nearR + alt * 0.3, R2 = this.q.farR + alt * 1.8;
    const counts = {};
    for (const t in this.meshes) counts[t] = { hi: 0, lo: 0 };
    const m = this._m, q = this._q, s = this._s, p = this._p;
    for (const c of this.chunks) {
      const dx = c.cx - cp.x, dz = c.cz - cp.z, d = Math.hypot(dx, dz);
      if (d > R2 + 150) continue;
      if (d > 300 && (dx * dir.x + dz * dir.z) / d < -0.35) continue; // behind camera
      const lod = d < R1 ? 'hi' : 'lo';
      for (const t in c.items) {
        const it = c.items[t], mesh = this.meshes[t][lod], cap = mesh.instanceMatrix.count;
        const stride = lod === 'lo' ? this.q.loStride : 1;
        for (let i = 0; i < it.x.length; i += stride) {
          const n = counts[t][lod]; if (n >= cap) break;
          p.set(it.x[i], it.y[i], it.z[i]); q.setFromAxisAngle(this._up, it.r[i]); const sc = it.s[i] * (lod === 'lo' ? 1.05 : 1); s.set(sc, sc, sc);
          m.compose(p, q, s); m.toArray(mesh.instanceMatrix.array, n * 16); counts[t][lod]++;
        }
      }
    }
    for (const t in this.meshes) for (const l of ['hi', 'lo']) {
      const mesh = this.meshes[t][l]; mesh.count = counts[t][l]; mesh.instanceMatrix.needsUpdate = true;
    }
    this.visible = Object.values(counts).reduce((a, c) => a + c.hi + c.lo, 0);
  }
}

/** Tea hedges near the camera: only inside the Kebun Teh polygon mask, rows follow contour lines. */
export class TeaField {
  constructor({ scene, grid, mask, heightAt, uniforms, max = 30000 }) {
    this.grid = grid; this.mask = mask; this.heightAt = heightAt;
    this.mesh = new THREE.InstancedMesh(makeTreeGeometries().tea, foliageMaterial(uniforms), max);
    this.mesh.count = 0; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    scene.add(this.mesh); this.last = new THREE.Vector3(1e9, 0, 0); this.radius = 140;
  }
  teaAt(x, z) {
    const g = this.grid, i = Math.round((x - g.x0) / g.step), j = Math.round((z - g.z0) / g.step);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return 0;
    return this.mask.rgba[(j * g.nx + i) * 4];
  }
  update(camera, focus) {
    if (focus.distanceToSquared(this.last) < 100) return;
    this.last.copy(focus);
    const R = this.radius, m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let n = 0; const cap = this.mesh.instanceMatrix.count, r = rng(7);
    const fx = Math.round(focus.x / 1.6) * 1.6, fz = Math.round(focus.z / 1.6) * 1.6;
    for (let z = fz - R; z < fz + R && n < cap; z += 1.6) for (let x = fx - R; x < fx + R && n < cap; x += 1.6) {
      if ((x - fx) ** 2 + (z - fz) ** 2 > R * R) continue;
      if (this.teaAt(x, z) < 128) continue;
      const h = this.heightAt(x, z), hx = this.heightAt(x + 2, z) - this.heightAt(x - 2, z), hz = this.heightAt(x, z + 2) - this.heightAt(x, z - 2);
      const g = Math.hypot(hx, hz) / 4; const sp = 1.55 * Math.max(g, 0.06);
      const fr = (h / sp) - Math.floor(h / sp);
      if (fr > 0.55) continue;
      const ang = Math.atan2(hz, hx) + Math.PI / 2;
      p.set(x + (r() - 0.5) * 0.4, h - 0.15, z + (r() - 0.5) * 0.4); q.setFromAxisAngle(up, -ang); const sc = 0.85 + r() * 0.3; s.set(sc * 1.15, sc, sc);
      m.compose(p, q, s); m.toArray(this.mesh.instanceMatrix.array, n * 16); n++;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
}

import * as THREE from 'three';

/** Decode a 16-bit height PNG (high byte in R, low byte in G) into metres relative to H0. */
export async function loadHeights(url, grid, meta) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  const n = bmp.width * bmp.height;
  const h = new Float32Array(n);
  const k = (meta.hmax - meta.hmin) / 65535;
  for (let i = 0; i < n; i++) h[i] = (px[i * 4] * 256 + px[i * 4 + 1]) * k + meta.hmin - meta.H0;
  return { ...grid, w: bmp.width, h: bmp.height, data: h };
}

export async function loadBytes(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, rgba: ctx.getImageData(0, 0, bmp.width, bmp.height).data };
}

export function sampler(core, outer) {
  const s = (g, x, z) => {
    let gx = (x - g.x0) / g.step, gz = (z - g.z0) / g.step;
    if (gx < 0 || gz < 0 || gx > g.nx - 1 || gz > g.nz - 1) return null;
    gx = Math.min(gx, g.nx - 1.0001); gz = Math.min(gz, g.nz - 1.0001);
    const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, d = g.data, w = g.nx;
    const a = d[j * w + i], b = d[j * w + i + 1], c = d[(j + 1) * w + i], e = d[(j + 1) * w + i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + e * fx) * fz;
  };
  return (x, z) => s(core, x, z) ?? s(outer, x, z) ?? 0;
}

/** Build a tiled terrain mesh group from a height grid. */
export function buildTerrain(g, { step = 1, tiles = 8, material, skip = null, sink = 0, name = 'Terrain' }) {
  const group = new THREE.Group(); group.name = name;
  const { nx, nz, data } = g;
  const H = (i, j) => data[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  const tx = Math.ceil((nx - 1) / tiles), tz = Math.ceil((nz - 1) / tiles);
  for (let ty = 0; ty < tiles; ty++) for (let txi = 0; txi < tiles; txi++) {
    const i0 = txi * tx, j0 = ty * tz, i1 = Math.min(nx - 1, i0 + tx), j1 = Math.min(nz - 1, j0 + tz);
    if (i1 <= i0 || j1 <= j0) continue;
    const is = [], js = [];
    for (let i = i0; i < i1; i += step) is.push(i); is.push(i1);
    for (let j = j0; j < j1; j += step) js.push(j); js.push(j1);
    const W = is.length, Hn = js.length;
    const pos = new Float32Array(W * Hn * 3), nor = new Float32Array(W * Hn * 3), uv = new Float32Array(W * Hn * 2);
    let k = 0;
    for (let b = 0; b < Hn; b++) for (let a = 0; a < W; a++, k++) {
      const i = is[a], j = js[b];
      pos[k * 3] = g.x0 + i * g.step; pos[k * 3 + 1] = H(i, j) - sink; pos[k * 3 + 2] = g.z0 + j * g.step;
      const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * g.step), dz = (H(i, j + 1) - H(i, j - 1)) / (2 * g.step);
      const l = Math.hypot(dx, 1, dz); nor[k * 3] = -dx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -dz / l;
      uv[k * 2] = i / (nx - 1); uv[k * 2 + 1] = 1 - j / (nz - 1);
    }
    const idx = [];
    for (let b = 0; b < Hn - 1; b++) for (let a = 0; a < W - 1; a++) {
      if (skip) {
        const x0 = g.x0 + is[a] * g.step, x1 = g.x0 + is[a + 1] * g.step, z0 = g.z0 + js[b] * g.step, z1 = g.z0 + js[b + 1] * g.step;
        if (x0 > skip.x0 && x1 < skip.x1 && z0 > skip.z0 && z1 < skip.z1) continue;
      }
      const p = b * W + a;
      idx.push(p, p + W, p + 1, p + 1, p + W, p + W + 1);
    }
    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(W * Hn > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true; m.castShadow = false;
    group.add(m);
  }
  return group;
}

const NOISE = /* glsl */`
float th(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float tn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(th(i),th(i+vec2(1,0)),u.x), mix(th(i+vec2(0,1)),th(i+vec2(1,1)),u.x), u.y); }
float tfbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*tn(p); p*=2.03; a*=0.5; } return v; }
`;

/** Terrain material: Sentinel-2 imagery + land-cover mask driven procedural detail (sawah, tea rows, forest floor). */
export function terrainMaterial({ map, mask = null, uniforms }) {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.maskMap = { value: mask };
    sh.uniforms.uHasMask = { value: mask ? 1 : 0 };
    sh.uniforms.uTime = uniforms.uTime;
    sh.uniforms.uDetail = uniforms.uDetail;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vWN; uniform sampler2D maskMap; uniform float uHasMask; uniform float uTime; uniform float uDetail;\n${NOISE}\nfloat gWet = 0.0; vec3 gPert = vec3(0.0);`)
      .replace('#include <map_fragment>', /* glsl */`
#include <map_fragment>
{
  vec3 sat = diffuseColor.rgb;
  // colour grade the (rather dark) satellite mosaic
  sat = pow(max(sat, 0.0), vec3(0.92)) * 1.22;
  float lum = dot(sat, vec3(0.299, 0.587, 0.114));
  sat = mix(vec3(lum), sat, 1.35);
  vec3 col = sat;
  float dist = length(cameraPosition - vW);
  float dfade = (1.0 - smoothstep(700.0, 3200.0, dist)) * uDetail;
  float n1 = tfbm(vW.xz * 0.045), n2 = tn(vW.xz * 0.55), n3 = tn(vW.xz * 3.1);
  float ny = clamp(vWN.y, 0.05, 1.0);
  float tanS = sqrt(max(1.0 - ny * ny, 0.0)) / ny;
  // micro variation everywhere
  col *= mix(1.0, 0.86 + 0.28 * n2, dfade);
  // near-field ground detail: grass / bare earth patches so close-ups don't show 10 m imagery pixels
  float nf = (1.0 - smoothstep(60.0, 420.0, dist)) * uDetail;
  float n4 = tfbm(vW.xz * 0.35), n5 = tn(vW.xz * 7.0);
  vec3 grassC = vec3(0.17, 0.27, 0.07) * (0.75 + 0.5 * n5), earth = vec3(0.30, 0.22, 0.14) * (0.8 + 0.4 * n5);
  vec3 ground = mix(grassC, earth, smoothstep(0.45, 0.75, n4));
  ground *= 0.7 + 0.6 * clamp(dot(sat, vec3(0.33)) * 2.2, 0.0, 1.0);
  col = mix(col, ground, nf * 0.55);
  if (uHasMask > 0.5) {
    vec4 m = texture2D(maskMap, vMapUv);
    // ---- forest floor under the tree cover (trees are instanced on top)
    float mTree = step(0.3, m.b) * (1.0 - step(0.75, m.b)); float mBuilt = step(0.75, m.b);
    col = mix(col, col * vec3(0.78, 0.9, 0.72), mTree * 0.4);
    // ---- sawah (cropland): paddies on flats, contour terraces on slopes
    if (m.g > 0.02) {
      float a = 0.42; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
      vec2 p = R * vW.xz + vec2(n1 * 9.0);
      vec2 cs = vec2(30.0, 19.0);
      vec2 cell = floor(p / cs), f = fract(p / cs);
      float terr = smoothstep(0.035, 0.09, tanS);
      float ct = vW.y / max(1.25, 0.0) + n1 * 0.8;
      float cIdx = floor(ct);
      float r = mix(th(cell), th(vec2(cIdx, floor(p.x / 45.0))), terr);
      float edge = min(min(f.x, 1.0 - f.x) * cs.x, min(f.y, 1.0 - f.y) * cs.y);
      float dikeG = 1.0 - smoothstep(0.35, 0.8, edge);
      float fc = fract(ct);
      float dikeT = smoothstep(0.88, 0.95, fc) + (1.0 - smoothstep(0.0, 0.05, fc)) * 0.6;
      float dike = clamp(mix(dikeG, dikeT, terr), 0.0, 1.0);
      vec3 water = vec3(0.10, 0.14, 0.15), young = vec3(0.36, 0.58, 0.12), green = vec3(0.20, 0.42, 0.08), ripe = vec3(0.62, 0.56, 0.20), fallow = vec3(0.42, 0.36, 0.24);
      vec3 pc = r < 0.16 ? water : r < 0.5 ? young : r < 0.82 ? green : r < 0.94 ? ripe : fallow;
      pc *= 0.82 + 0.3 * n3 + 0.12 * n2;
      pc = mix(pc, vec3(0.30, 0.36, 0.13), dike);
      float w = smoothstep(0.02, 0.6, m.g) * dfade;
      col = mix(col, pc, w * 0.8);
      gWet = (r < 0.16 ? 1.0 : 0.0) * (1.0 - dike) * w;
      gPert += vec3(0.0, 0.0, 0.0);
    }
    // ---- Kebun Teh: hedgerows following the contours
    if (m.r > 0.02) {
      float sp = 1.55 * max(tanS, 0.06);
      float ct = vW.y / sp + n1 * 1.2;
      float fr = fract(ct);
      float bush = smoothstep(0.0, 0.18, fr) * (1.0 - smoothstep(0.62, 0.8, fr));
      vec3 top = vec3(0.30, 0.55, 0.12) * (0.85 + 0.3 * n3), gap = vec3(0.14, 0.14, 0.07);
      vec3 tc = mix(gap, top, bush);
      float w = smoothstep(0.05, 0.6, m.r) * mix(0.55, 1.0, dfade);
      col = mix(col, tc, w);
      // fake relief: tilt the normal along the slope direction
      vec2 gdir = normalize(vWN.xz + 1e-4);
      float slopeProf = cos(fr * 6.2831);
      gPert += vec3(gdir.x, 0.0, gdir.y) * slopeProf * 0.35 * w * dfade;
    }
    // built-up land: slightly dusty, desaturated
    col = mix(col, vec3(dot(col, vec3(0.33))) * vec3(1.05, 1.0, 0.92), mBuilt * 0.35);
  }
  // steep slopes on the volcanoes -> rock & scree
  float rock = smoothstep(0.75, 1.3, tanS) * smoothstep(1400.0, 2200.0, vW.y);
  col = mix(col, vec3(0.36, 0.33, 0.3) * (0.8 + 0.4 * n2), rock);
  diffuseColor.rgb = col;
}
`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.07, gWet);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (gWet > 0.0) { vec2 q = vW.xz * 0.35 + uTime * 0.15; vec3 wp = vec3(tn(q) - 0.5, 0.0, tn(q + 7.3) - 0.5) * 0.25 * gWet; gPert += wp; }\nnormal = normalize(normal + (viewMatrix * vec4(gPert, 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => 'terrain' + (mask ? 'm' : '');
  return mat;
}

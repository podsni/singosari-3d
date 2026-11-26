import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, SMAAEffect, HueSaturationEffect, BrightnessContrastEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { loadHeights, loadBytes, sampler, buildTerrain, terrainMaterial } from './lib/terrain.js';
import { Vegetation, TeaField } from './lib/vegetation.js';
import { upgradeMaterials } from './lib/materials.js';
import { makeGrass } from './lib/grass.js';
import { Minimap } from './lib/minimap.js';

const $ = (s) => document.querySelector(s);
const isMobile = matchMedia('(max-width: 760px)').matches || /Mobi|Android|iPhone/i.test(navigator.userAgent);
const params = new URLSearchParams(location.search);
const SNAP = params.has('snap');

// ---------------------------------------------------------------- quality presets
const PRESETS = {
  rendah: { label: 'Rendah', pr: 1, terrainStep: 3, shadow: 1024, ao: false, bloom: true, smaa: false, nearR: 200, farR: 800, loStride: 3, treesHi: 2500, treesLo: 12000, treeShadows: false, tea: 9000, grass: 6000 },
  sedang: { label: 'Sedang', pr: 1.25, terrainStep: 2, shadow: 2048, ao: true, aoHalf: true, bloom: true, smaa: true, nearR: 420, farR: 1600, loStride: 2, treesHi: 7000, treesLo: 40000, treeShadows: true, tea: 18000, grass: 16000 },
  tinggi: { label: 'Tinggi', pr: 1.75, terrainStep: 1, shadow: 4096, ao: true, aoHalf: false, bloom: true, smaa: true, nearR: 650, farR: 2600, loStride: 1, treesHi: 14000, treesLo: 70000, treeShadows: true, tea: 30000, grass: 30000 },
};
let qKey = params.get('q') || localStorage.getItem('sgs-quality') || (isMobile ? 'rendah' : 'tinggi');
if (!PRESETS[qKey]) qKey = 'sedang';
let Q = PRESETS[qKey];

// ---------------------------------------------------------------- renderer / scene
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.toneMappingExposure = +(params.get('exp') || 0.6);            // tone mapping happens in the post stack (AgX)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const HAZE = new THREE.Color('#b3c6d6');
scene.fog = new THREE.FogExp2(HAZE, 0.000048);
const camera = new THREE.PerspectiveCamera(isMobile ? 58 : 45, innerWidth / innerHeight, 1.0, 60000);
camera.position.set(1500, 900, 4000);

const uniforms = { uTime: { value: 0 }, uDetail: { value: 1 } };

// ---------------------------------------------------------------- sky, sun, environment
const sky = new Sky(); sky.scale.setScalar(50000);
const su = sky.material.uniforms;
su.turbidity.value = 4.5; su.rayleigh.value = 1.35; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.82;
const sunDir = new THREE.Vector3();
// morning sun from the east-south-east (local: +x east, +z south)
sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(57), THREE.MathUtils.degToRad(62));
su.sunPosition.value.copy(sunDir);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(); const sky2 = new Sky(); sky2.scale.setScalar(1000);
Object.assign(sky2.material.uniforms.turbidity, { value: 4.5 }); sky2.material.uniforms.rayleigh.value = 1.35;
sky2.material.uniforms.mieCoefficient.value = 0.004; sky2.material.uniforms.sunPosition.value.copy(sunDir);
envScene.add(sky2);
scene.environment = pmrem.fromScene(envScene, 0, 1, 2000).texture;
scene.environmentIntensity = +(params.get('env') || 0.25);

const sun = new THREE.DirectionalLight('#ffeed6', 2.7);
sun.castShadow = true;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight('#cfe3ff', '#4a5534', 0.35);
scene.add(hemi);
function setShadowRes(n) { sun.shadow.mapSize.set(n, n); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
setShadowRes(Q.shadow);

// ---------------------------------------------------------------- post-processing
let composer, aoPass, effectPass;
function buildComposer() {
  composer?.dispose();
  composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  if (Q.ao) {
    aoPass = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
    aoPass.configuration.aoRadius = 4.0; aoPass.configuration.distanceFalloff = 1.2; aoPass.configuration.intensity = 2.2;
    aoPass.configuration.halfRes = !!Q.aoHalf; aoPass.configuration.gammaCorrection = false;
    aoPass.setQualityMode(Q.aoHalf ? 'Low' : 'Medium');
    composer.addPass(aoPass);
  } else aoPass = null;
  const fx = [];
  if (Q.bloom) fx.push(new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.82, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 }));
  fx.push(new ToneMappingEffect({ mode: ToneMappingMode.AGX }));
  fx.push(new HueSaturationEffect({ saturation: 0.22, hue: 0 }));
  fx.push(new BrightnessContrastEffect({ brightness: -0.01, contrast: +(params.get('con') || 0.22) }));
  fx.push(new VignetteEffect({ offset: 0.32, darkness: 0.5 }));
  if (Q.smaa) fx.push(new SMAAEffect());
  effectPass = new EffectPass(camera, ...fx);
  composer.addPass(effectPass);
  composer.setSize(innerWidth, innerHeight);
}

// ---------------------------------------------------------------- loading UI
const bar = $('#bar-fill'), ltxt = $('#loader-text');
let loadedBytes = 0; const expected = 7.2e6;
function progress(msg, add = 0) { loadedBytes += add; const p = Math.min(99, Math.round(loadedBytes / expected * 100)); bar.style.width = p + '%'; ltxt.textContent = `${msg}… ${p}%`; }
async function fetchTracked(url, msg) {
  const res = await fetch(url); const len = +res.headers.get('content-length') || 0;
  const reader = res.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; progress(msg, value.length); }
  return new Blob(chunks);
}

const texLoader = new THREE.TextureLoader();
const loadTex = (url, srgb = true) => new Promise((ok, err) => texLoader.load(url, (t) => {
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); t.generateMipmaps = true; ok(t);
}, undefined, err));
const draco = new DRACOLoader().setDecoderPath('/draco/');
const gltfLoader = new GLTFLoader().setDRACOLoader(draco);
async function loadGLB(url, msg) {
  const blob = await fetchTracked(url, msg);
  return gltfLoader.parseAsync(await blob.arrayBuffer(), '/models/');
}

// ---------------------------------------------------------------- world
let heightAt = () => 0, meta, veg, tea, minimap, grass, coreGrid;
const world = new THREE.Group(); scene.add(world);
let terrainCore, terrainOuter, coreMat, outerMat;

async function buildWorld() {
  progress('Memuat data peta');
  meta = await (await fetch('/data/meta.json')).json();
  const [hc, ho, sat, satO, mask, maskBytes, lcBytes] = await Promise.all([
    loadHeights('/data/height_core.png', meta.core, meta), loadHeights('/data/height_outer.png', meta.outer, meta),
    loadTex('/data/sat_core.jpg'), loadTex('/data/sat_outer.jpg'), loadTex('/data/mask_core.png', false),
    loadBytes('/data/mask_core.png'), loadBytes('/data/landcover_core.png'),
  ]);
  progress('Membangun medan dari data DEM', 1.6e6);
  coreGrid = { ...meta.core, data: hc.data };
  const outerGrid = { ...meta.outer, data: ho.data };
  heightAt = sampler(coreGrid, outerGrid);
  coreMat = terrainMaterial({ map: sat, mask, uniforms });
  outerMat = terrainMaterial({ map: satO, uniforms });
  const coreRect = { x0: meta.core.x0, z0: meta.core.z0, x1: meta.core.x0 + (meta.core.nx - 1) * meta.core.step, z1: meta.core.z0 + (meta.core.nz - 1) * meta.core.step };
  const buildCore = () => { if (terrainCore) { world.remove(terrainCore); terrainCore.traverse((o) => o.geometry?.dispose()); } terrainCore = buildTerrain(coreGrid, { step: Q.terrainStep, tiles: 10, material: coreMat, name: 'TerrainCore' }); world.add(terrainCore); };
  buildCore(); buildWorld.rebuildCore = buildCore;
  terrainOuter = buildTerrain(outerGrid, { step: 1, tiles: 6, material: outerMat, skip: { x0: coreRect.x0 + 60, z0: coreRect.z0 + 60, x1: coreRect.x1 - 60, z1: coreRect.z1 - 60 }, sink: 1.5, name: 'TerrainOuter' });
  world.add(terrainOuter);

  progress('Memuat bangunan & jalan (OpenStreetMap)');
  const [city, lm] = await Promise.all([loadGLB('/models/city.glb', 'Memuat bangunan & jalan'), loadGLB('/models/landmarks.glb', 'Memuat candi & arca')]);
  for (const g of [city.scene, lm.scene]) {
    g.traverse((o) => { if (o.isMesh) { o.castShadow = !/Road|Rail|Stream|Yard/.test(o.name); o.receiveShadow = true; } });
    upgradeMaterials(g, uniforms);
    world.add(g);
  }
  { let sx = 0, sz = 0, n = 0; const g = meta.core;
    for (let j = 0; j < g.nz; j += 2) for (let i = 0; i < g.nx; i += 2) if (maskBytes.rgba[(j * g.nx + i) * 4] > 128) { sx += g.x0 + i * g.step; sz += g.z0 + j * g.step; n++; }
    const tx = sx / n, tz = sz / n; meta.teaCenter = [tx, heightAt(tx, tz), tz]; }
  progress('Menanam pohon (ESA WorldCover)');
  veg = new Vegetation({ scene: world, grid: meta.core, landcover: lcBytes, mask: maskBytes, heightAt, uniforms, quality: Q });
  tea = new TeaField({ scene: world, grid: meta.core, mask: maskBytes, heightAt, uniforms, max: PRESETS.tinggi.tea });
  grass = makeGrass({ center: meta.landmarks.candi, heightAt, uniforms, count: PRESETS.tinggi.grass });
  grass.count = Q.grass; world.add(grass);
  addClouds();
  minimap = new Minimap($('#minimap'), { meta, satUrl: '/data/sat_core.jpg', onPick: flyToPoint });
  if (isMobile) $('#minimap').classList.add('collapsed');
  makeLabels();
  window.__stats = { trees: veg.total, buildings: city.scene.children.length };
}

// soft billboard clouds hugging the Arjuno-Welirang massif
function addClouds() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const t = Math.random(), x = 40 + t * 176, y = 150 - Math.sin(t * Math.PI) * (20 + Math.random() * 55), r = 14 + Math.random() * 34 * Math.sin(t * Math.PI + 0.2);
    const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(r, 8)); gr.addColorStop(0, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true, opacity: 0.8 });
  mat.color.setScalar(1.9);
  const P = meta.peaks.arjuno, W = meta.peaks.welirang;
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(mat);
    const base = i < 7 ? P : W;
    const a = Math.random() * Math.PI * 2, r = 800 + Math.random() * 3000;
    s.position.set(base.x + Math.cos(a) * r, 2000 + Math.random() * 1100, base.z + Math.sin(a) * r);
    const sc = 1800 + Math.random() * 2600; s.scale.set(sc * 1.8, sc * 0.6, 1);
    s.userData.v = 4 + Math.random() * 6;
    clouds.add(s);
  }
}
const clouds = new THREE.Group(); scene.add(clouds);

// ---------------------------------------------------------------- labels
const labels = [];
function makeLabels() {
  const host = $('#labels'); const L = meta.landmarks;
  const add = (text, p, cls = '', minD = 0, maxD = 1e9) => {
    const el = document.createElement('div'); el.className = 'label ' + cls; el.textContent = text; host.appendChild(el);
    labels.push({ el, p: new THREE.Vector3(...p), minD, maxD, place: cls.startsWith('place') });
  };
  add('Candi Singosari', [L.candi[0], L.candi[1] + 17, L.candi[2]], 'lm', 0, 6000);
  add('Arca Dwarapala', [L.dwarapala[0], L.dwarapala[1] + 6, L.dwarapala[2]], 'lm', 0, 2500);
  add('Candi Sumberawan', [L.sumberawan[0], L.sumberawan[1] + 10, L.sumberawan[2]], 'lm', 0, 5000);
  add('Balai Desa Toyomarto', [L.balai_toyomarto[0], L.balai_toyomarto[1] + 12, L.balai_toyomarto[2]], 'lm', 0, 7000);
  add('Pabrik Teh Wonosari', [L.tea_factory[0], L.tea_factory[1] + 14, L.tea_factory[2]], 'lm', 0, 9000);
  add('Stasiun Singosari', [L.station[0], L.station[1] + 12, L.station[2]], '', 0, 4000);
  add('G. Arjuno', [meta.peaks.arjuno.x, meta.peaks.arjuno.y + 120, meta.peaks.arjuno.z], 'peak');
  add('G. Welirang', [meta.peaks.welirang.x, meta.peaks.welirang.y + 120, meta.peaks.welirang.z], 'peak');
  const lmPts = labels.map((x) => x.p);
  for (const l of meta.labels) {
    if (lmPts.some((q) => Math.hypot(q.x - l.x, q.z - l.z) < 900)) continue; // avoid overlap with landmark labels
    if (['village', 'town'].includes(l.place)) add(l.name, [l.x, l.y + 40, l.z], 'place', 0, 9000);
    else if (l.place === 'hamlet') add(l.name, [l.x, l.y + 20, l.z], 'place small', 0, 2200);
  }
}
const tmpV = new THREE.Vector3();
function updateLabels() {
  const alt = camera.position.y - heightAt(camera.position.x, camera.position.z);
  for (const l of labels) {
    const d = camera.position.distanceTo(l.p);
    tmpV.copy(l.p).project(camera);
    let vis = !(l.place && (alt < 70 || isMobile)) && d < l.maxD && d > l.minD && tmpV.z < 1 && Math.abs(tmpV.x) < 1.05 && Math.abs(tmpV.y) < 1.05;
    if (vis && (l.occT = (l.occT || 0) - 1) <= 0) {
      // terrain occlusion: march along the line of sight against the height field
      l.occT = 8; l.occ = false;
      for (let k = 1; k < 24; k++) {
        const t = k / 24; const x = camera.position.x + (l.p.x - camera.position.x) * t, z = camera.position.z + (l.p.z - camera.position.z) * t;
        const y = camera.position.y + (l.p.y - camera.position.y) * t;
        if (heightAt(x, z) > y + 2) { l.occ = true; break; }
      }
    }
    vis = vis && !l.occ;
    // on phones the story panels cover the lower half; keep labels in the clear upper area only
    if (vis && isMobile && !explore && tmpV.y < 0.12) vis = false;
    l.el.classList.toggle('hidden', !vis);
    if (vis) l.el.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * innerWidth}px, ${(-tmpV.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
  }
}

// ---------------------------------------------------------------- story camera
const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), wantPos = new THREE.Vector3(), wantTgt = new THREE.Vector3();
let anchors = [];
function makeAnchors() {
  const L = meta.landmarks, V = (a, dx, dy, dz) => new THREE.Vector3(a[0] + dx, a[1] + dy, a[2] + dz);
  const P = meta.peaks.arjuno, TEA = meta.teaCenter;
  const m = isMobile ? 1.3 : 1;
  const A = (pos, tgt) => ({ pos: tgt.clone().add(pos.clone().sub(tgt).multiplyScalar(m)), tgt });
  return {
    cam_intro: A(new THREE.Vector3(1100, 560, 1750), new THREE.Vector3(-1500, 160, -4600)),
    cam_sejarah: A(V(L.candi, 260, 170, 330), V(L.candi, -120, 0, -90)),
    cam_candi: A(V(L.candi, -34, 7.5, 13), V(L.candi, 0, 6.5, 0)),
    cam_dwarapala: A(V(L.dwarapala, 11, 3.0, -10), V(L.dwarapala, 0, 2.0, -15)),
    cam_toyomarto: A(V(L.balai_toyomarto, 900, 420, 1100), V(L.balai_toyomarto, -500, 60, -500)),
    cam_teh: A(V(TEA, 70, 16, 95), V(TEA, -110, 2, -150)),
    cam_arjuno: A(new THREE.Vector3(2600, 1200, 2400), new THREE.Vector3(P.x, P.y * 0.75, P.z)),
  };
}
function storyKeys() {
  return [...document.querySelectorAll('[data-cam]')].map((s) => ({ el: s, a: anchors[s.dataset.cam] })).filter((k) => k.a);
}
let keys = [];
function storyTarget() {
  const y = scrollY;
  const pts = keys.map((k) => k.el.offsetTop + k.el.offsetHeight / 2 - innerHeight / 2);
  let i = 0; while (i < pts.length - 2 && y > pts[i + 1]) i++;
  let t = (y - pts[i]) / Math.max(1, pts[i + 1] - pts[i]); t = Math.min(1, Math.max(0, t));
  t = t * t * (3 - 2 * t);
  const a = keys[i].a, b = keys[Math.min(i + 1, keys.length - 1)].a;
  wantPos.lerpVectors(a.pos, b.pos, t); wantTgt.lerpVectors(a.tgt, b.tgt, t);
  const span = a.pos.distanceTo(b.pos);
  wantPos.y += Math.sin(Math.PI * t) * Math.min(span * 0.22, 1400);
  const active = t < 0.5 ? i : i + 1;
  return active;
}

// ---------------------------------------------------------------- free explore (MapControls)
const controls = new MapControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 8; controls.maxDistance = 22000; controls.screenSpacePanning = false; controls.enabled = false;
let explore = false, flying = null;
function setExplore(on) {
  explore = on; controls.enabled = on;
  document.body.classList.toggle('explore', on);
  $('#explore').setAttribute('aria-pressed', String(on));
  $('#explore').textContent = on ? 'Kembali ke cerita' : 'Jelajah bebas';
  if (on) { controls.target.copy(camTgt); camera.position.copy(camPos); controls.update(); }
}
function flyToPoint(x, z) {
  if (!explore) setExplore(true);
  const y = heightAt(x, z);
  const off = camera.position.clone().sub(controls.target);
  if (off.length() > 1500) off.setLength(1500);
  flying = { t: 0, fromT: controls.target.clone(), toT: new THREE.Vector3(x, y, z), fromP: camera.position.clone(), toP: new THREE.Vector3(x, y, z).add(off) };
}
document.querySelectorAll('[data-fly]').forEach((b) => b.addEventListener('click', () => {
  const L = meta.landmarks[b.dataset.fly] || [meta.peaks[b.dataset.fly].x, 0, meta.peaks[b.dataset.fly].z];
  flyToPoint(L[0], L[2]);
}));
$('#explore').addEventListener('click', () => setExplore(!explore));

// ---------------------------------------------------------------- quality toggle
const qBtn = $('#quality');
function applyQuality(k) {
  qKey = k; Q = PRESETS[k]; localStorage.setItem('sgs-quality', k);
  qBtn.textContent = 'Grafis: ' + Q.label;
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr));
  setShadowRes(Q.shadow);
  if (meta) { buildWorld.rebuildCore(); veg.setQuality(Q); grass.count = Q.grass; tea.mesh.count = 0; tea.last.set(1e9, 0, 0); }
  buildComposer();
}
qBtn.addEventListener('click', () => applyQuality(qKey === 'rendah' ? 'sedang' : qKey === 'sedang' ? 'tinggi' : 'rendah'));
qBtn.textContent = 'Grafis: ' + Q.label;

// ---------------------------------------------------------------- loop
const timer = new THREE.Timer();
let ready = false;
let fpsAcc = 0, fpsN = 0, fps = 0, lastActive = -1;
function frame(now) {
  requestAnimationFrame(frame);
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  uniforms.uTime.value = timer.getElapsed();
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; if (statsEl) statsEl.textContent = `${fps.toFixed(0)} fps · ${renderer.info.render.triangles.toLocaleString()} tris · ${veg?.visible ?? 0} pohon`; window.__fps = fps; }
  if (!ready) return;
  if (explore) {
    if (flying) {
      flying.t = Math.min(1, flying.t + dt / 2.2); const e = flying.t * flying.t * (3 - 2 * flying.t);
      controls.target.lerpVectors(flying.fromT, flying.toT, e); camera.position.lerpVectors(flying.fromP, flying.toP, e);
      camera.position.y += Math.sin(Math.PI * e) * 600; if (flying.t >= 1) flying = null;
    }
    controls.update();
    const g = heightAt(camera.position.x, camera.position.z) + 4; if (camera.position.y < g) camera.position.y = g;
    camTgt.copy(controls.target); camPos.copy(camera.position);
  } else {
    const active = storyTarget();
    if (active !== lastActive) { lastActive = active; minimap?.setActive(keys[active]?.el.id); }
    const k = SNAP ? 1 : 1 - Math.exp(-dt * 3.2);
    camPos.lerp(wantPos, k); camTgt.lerp(wantTgt, k);
    const g = heightAt(camPos.x, camPos.z) + 3; if (camPos.y < g) camPos.y = g;
    camera.position.copy(camPos);
    camera.position.x += Math.sin(uniforms.uTime.value * 0.2) * 0.4;
    camera.lookAt(camTgt);
  }
  // adaptive shadow frustum around the focus point (size follows camera distance)
  const dist = camera.position.distanceTo(camTgt);
  const size = THREE.MathUtils.clamp(dist * 0.9, 45, 2200);
  const sc = sun.shadow.camera;
  if (Math.abs(sc.right - size) > size * 0.05) { sc.left = -size; sc.right = size; sc.top = size; sc.bottom = -size; sc.near = 1; sc.far = size * 4 + 3000; sc.updateProjectionMatrix(); }
  sun.target.position.copy(camTgt);
  sun.position.copy(camTgt).addScaledVector(sunDir, size * 2 + 1500);
  // snap to texel grid to avoid shimmering
  const texel = (size * 2) / sun.shadow.mapSize.x;
  sun.position.x = Math.round(sun.position.x / texel) * texel; sun.position.z = Math.round(sun.position.z / texel) * texel;
  sun.target.position.x = Math.round(sun.target.position.x / texel) * texel; sun.target.position.z = Math.round(sun.target.position.z / texel) * texel;
  veg.update(camera);
  const teaD = camTgt.distanceTo(camera.position);
  if (teaD < 1500) tea.update(camera, tmpV.copy(camera.position).lerp(camTgt, 0.35)); else if (tea.mesh.count) { tea.mesh.count = 0; tea.last.set(1e9, 0, 0); }
  tea.mesh.count = Math.min(tea.mesh.count, Q.tea);
  for (const c of clouds.children) { c.position.x += c.userData.v * dt; }
  updateLabels();
  minimap.update(camera, camTgt, heightAt(camTgt.x, camTgt.z) + meta.H0);
  renderer.info.reset();
  composer.render(dt);
}
const statsEl = params.has('stats') ? Object.assign(document.body.appendChild(document.createElement('div')), { id: 'stats' }) : null;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- boot
buildComposer();
requestAnimationFrame(frame);
buildWorld().then(() => {
  anchors = makeAnchors(); keys = storyKeys();
  storyTarget(); camPos.copy(wantPos); camTgt.copy(wantTgt);
  window.__dbg = () => ({ y: scrollY, pts: keys.map((k) => [k.el.id, k.el.offsetTop, k.el.offsetHeight]), cam: camera.position.toArray().map(Math.round), want: wantPos.toArray().map(Math.round), tgt: camTgt.toArray().map(Math.round) });
  veg.update(camera, true);
  bar.style.width = '100%'; ltxt.textContent = 'Siap!';
  ready = true;
  setTimeout(() => $('#loader').classList.add('done'), 350);
  window.__sceneReady = true;
}).catch((e) => {
  console.error(e);
  ltxt.textContent = 'Gagal memuat peta 3D. Coba muat ulang halaman.';
});

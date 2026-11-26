import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const isMobile = matchMedia('(max-width: 720px)').matches || /Mobi|Android/i.test(navigator.userAgent);
const canvas = document.getElementById('scene');

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.66;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color('#cbd9d6');
scene.fog = new THREE.Fog(FOG, 160, 760);

const camera = new THREE.PerspectiveCamera(isMobile ? 55 : 45, innerWidth / innerHeight, 0.5, 2000);
camera.position.set(80, 50, 90);

// ---------------------------------------------------------------- sky + light
const sky = new Sky();
sky.scale.setScalar(4000);
scene.add(sky);
const sun = new THREE.Vector3();
const u = sky.material.uniforms;
u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.85;
// sun from the south, slightly west (glTF: -X = west, +Z = south)
sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(48), THREE.MathUtils.degToRad(-8));
u.sunPosition.value.copy(sun);

const hemi = new THREE.HemisphereLight('#e4f1ff', '#5d6b3c', 1.5);
scene.add(hemi);
const dir = new THREE.DirectionalLight('#ffe2b8', 2.6);
dir.position.copy(sun).multiplyScalar(160);
dir.castShadow = true;
dir.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
const sc = dir.shadow.camera;
sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 400;
dir.shadow.bias = -0.0005; dir.shadow.normalBias = 0.04;
scene.add(dir, dir.target);

// ---------------------------------------------------------------- clouds
const clouds = new THREE.Group();
const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
const puff = new THREE.IcosahedronGeometry(1, 1);
for (let i = 0; i < 14; i++) {
  const c = new THREE.Group();
  const n = 3 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(puff, cloudMat);
    const s = 6 + Math.random() * 7;
    m.scale.set(s * 1.4, s * 0.7, s);
    m.position.set(k * 9 - n * 4, Math.random() * 3, Math.random() * 6);
    c.add(m);
  }
  c.position.set(-300 + Math.random() * 600, 110 + Math.random() * 50, -420 + Math.random() * 520);
  c.userData.speed = 1 + Math.random() * 2;
  clouds.add(c);
}
scene.add(clouds);

// ---------------------------------------------------------------- controls (free explore)
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 6;
controls.maxDistance = 320;
controls.enabled = false;

// ---------------------------------------------------------------- loading
const loaderEl = document.getElementById('loader');
const barFill = document.getElementById('bar-fill');
const loaderText = document.getElementById('loader-text');
const manager = new THREE.LoadingManager();
manager.onProgress = (_url, loaded, total) => setProgress(loaded / total);
function setProgress(p) {
  const pct = Math.round(p * 100);
  barFill.style.width = pct + '%';
  loaderText.textContent = `Memuat lanskap… ${pct}%`;
}

const anchors = {};
const target = new THREE.Vector3(-20, 8, -30);
const labelDefs = [
  { name: 'Candi_Singosari', text: 'Candi Singosari', offset: 5 },
  { name: 'Dwarapala_Utara', text: 'Arca Dwarapala', offset: 1 },
  { name: 'Kebun_Teh_Wonosari', text: 'Kebun Teh Wonosari', offset: 6, center: true },
  { name: 'Gunung_Arjuno', text: 'Gunung Arjuno', peak: true },
  { name: 'Gunung_Welirang', text: 'Gunung Welirang', peak: true },
];
const labels = [];

const draco = new DRACOLoader(manager).setDecoderPath('/draco/');
const gltfLoader = new GLTFLoader(manager).setDRACOLoader(draco);
gltfLoader.load(
  '/models/singosari.glb',
  (gltf) => {
    const root = gltf.scene;
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = !/^Gunung|^Bukit|^Tanah/.test(o.name);
        o.receiveShadow = !/^Gunung|^Bukit/.test(o.name);
        const m = o.material;
        if (m) {
          m.flatShading = true;
          if (m.name === 'AirSawah') { m.metalness = 0.1; m.roughness = 0.05; m.envMapIntensity = 1; }
          m.needsUpdate = true;
        }
      }
    });
    scene.add(root);
    root.updateMatrixWorld(true);

    root.traverse((o) => {
      if (o.name.startsWith('cam_') && !o.name.endsWith('_target')) {
        const t = root.getObjectByName(o.name + '_target');
        anchors[o.name] = { pos: o.getWorldPosition(new THREE.Vector3()), target: t.getWorldPosition(new THREE.Vector3()) };
      }
    });

    makeLabels(root);
    setupScroll();
    setProgress(1);
    setTimeout(() => loaderEl.classList.add('done'), 300);
    window.__sceneReady = true;
  },
  (e) => { if (e.total) setProgress(e.loaded / e.total); },
  (err) => {
    console.error(err);
    loaderText.textContent = 'Gagal memuat model 3D. Coba muat ulang halaman.';
  }
);

// ---------------------------------------------------------------- labels
function makeLabels(root) {
  const host = document.getElementById('labels');
  for (const d of labelDefs) {
    const obj = root.getObjectByName(d.name);
    if (!obj) continue;
    const box = new THREE.Box3().setFromObject(obj);
    const p = new THREE.Vector3();
    if (d.peak) {
      // highest vertex of the mountain
      const pos = obj.geometry.attributes.position; let best = -Infinity; const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld); if (v.y > best) { best = v.y; p.copy(v); } }
      p.y += 4;
    } else {
      box.getCenter(p); p.y = box.max.y + (d.offset || 2) * 0.2;
    }
    const el = document.createElement('div');
    el.className = 'label'; el.textContent = d.text; host.appendChild(el);
    labels.push({ el, p });
  }
}
const tmp = new THREE.Vector3();
function updateLabels() {
  for (const l of labels) {
    tmp.copy(l.p).project(camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
    l.el.classList.toggle('hidden', !vis);
    if (vis) l.el.style.transform = `translate(-50%,-100%) translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight - 14}px)`;
    l.el.style.left = '0'; l.el.style.top = '0';
  }
}

// ---------------------------------------------------------------- scroll-driven camera
const camState = { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0 };
function apply(a) { Object.assign(camState, { px: a.pos.x, py: a.pos.y, pz: a.pos.z, tx: a.target.x, ty: a.target.y, tz: a.target.z }); }
function mobileAdjust(a) {
  if (!isMobile) return a;
  // pull the camera back a little on narrow screens
  const dir = a.pos.clone().sub(a.target);
  return { pos: a.target.clone().add(dir.multiplyScalar(1.35)), target: a.target };
}
function setupScroll() {
  const sections = [...document.querySelectorAll('[data-cam]')];
  const keys = sections.map((s) => s.dataset.cam).filter((k) => anchors[k]);
  if (!keys.length) return;
  apply(mobileAdjust(anchors[keys[0]]));
  const tl = gsap.timeline({ defaults: { ease: 'power1.inOut' } });
  keys.slice(1).forEach((k) => {
    const a = mobileAdjust(anchors[k]);
    tl.to(camState, { px: a.pos.x, py: a.pos.y, pz: a.pos.z, tx: a.target.x, ty: a.target.y, tz: a.target.z, duration: 1 });
  });
  ScrollTrigger.create({
    trigger: '#content',
    start: 'top top',
    end: 'bottom bottom',
    scrub: 1.2,
    animation: tl,
  });
}

// ---------------------------------------------------------------- free explore toggle
const exploreBtn = document.getElementById('explore');
exploreBtn.addEventListener('click', () => {
  const on = !controls.enabled;
  controls.enabled = on;
  document.body.classList.toggle('explore', on);
  exploreBtn.setAttribute('aria-pressed', String(on));
  exploreBtn.textContent = on ? 'Kembali ke cerita' : 'Jelajah bebas';
  if (on) controls.target.set(camState.tx, camState.ty, camState.tz);
});

// ---------------------------------------------------------------- loop
const timer = new THREE.Timer();
function tick(now) {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();
  for (const c of clouds.children) { c.position.x += c.userData.speed * dt; if (c.position.x > 320) c.position.x = -320; }
  if (controls.enabled) {
    controls.update();
  } else {
    const sway = Math.sin(t * 0.25) * 0.6;
    camera.position.set(camState.px + sway, camState.py + Math.sin(t * 0.33) * 0.3, camState.pz);
    target.set(camState.tx, camState.ty, camState.tz);
    camera.lookAt(target);
  }
  // keep the shadow frustum centred on what we look at
  const focus = controls.enabled ? controls.target : target;
  dir.target.position.set(focus.x, 0, focus.z);
  dir.position.copy(dir.target.position).addScaledVector(sun, 160);
  updateLabels();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

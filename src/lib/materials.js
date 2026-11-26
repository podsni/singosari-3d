import * as THREE from 'three';

const N = /* glsl */`
float mh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float mn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(mh(i),mh(i+vec2(1,0)),u.x), mix(mh(i+vec2(0,1)),mh(i+vec2(1,1)),u.x), u.y); }`;

function patch(mat, key, { vert = '', frag = '', afterMap = '', afterRough = '', afterNormal = '', uniforms = {} }) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vUv2; varying vec3 vW2;${vert}`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvUv2 = uv; vW2 = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vUv2; varying vec3 vW2; float gW = 0.0; vec3 gP = vec3(0.0);\n${N}\n${frag}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${afterMap}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${afterRough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${afterNormal}`);
  };
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
}

/** Upgrade the materials coming from the Blender GLBs with procedural detail. */
export function upgradeMaterials(root, uniforms) {
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material; if (!m || seen.has(m)) return; seen.add(m);
    const name = m.name;
    if (name === 'Wall') {
      m.roughness = 0.9;
      patch(m, 'wall', {
        afterMap: /* glsl */`
          // windows & doors from facade UVs (u = metres along facade, v = metres above ground)
          vec2 q = vec2(mod(vUv2.x + 0.6, 3.1), mod(vUv2.y, 3.4));
          float floorIdx = floor(vUv2.y / 3.4);
          float win = step(0.9, q.x) * step(q.x, 2.2) * step(1.0, q.y) * step(q.y, 2.35) * step(0.0, vUv2.y);
          float frame = win - step(1.0, q.x) * step(q.x, 2.1) * step(1.1, q.y) * step(q.y, 2.25);
          float n = mn(vec2(floor((vUv2.x + 0.6) / 3.1), floorIdx) * 3.7 + vW2.xz * 0.01);
          vec3 glass = mix(vec3(0.05, 0.07, 0.09), vec3(0.85, 0.7, 0.45), step(0.93, n) * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, win - frame);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.9, 0.86), frame);
          diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(-0.6, 0.6, vUv2.y));          // plinth / dirt
          diffuseColor.rgb *= 0.9 + 0.12 * mn(vW2.xz * 0.8 + vW2.y);
          gW = win - frame;`,
        afterRough: 'roughnessFactor = mix(roughnessFactor, 0.12, gW);',
      });
    } else if (name === 'Roof') {
      patch(m, 'roof', {
        afterMap: /* glsl */`
          float rows = fract(vUv2.y * 9.0); float cols = fract(vUv2.x / 0.32 + floor(vUv2.y * 9.0) * 0.5);
          diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 0.25, rows) * (0.9 + 0.1 * smoothstep(0.0, 0.1, cols));
          diffuseColor.rgb *= 0.85 + 0.25 * mn(vW2.xz * 0.35);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.17, 0.14), smoothstep(0.55, 0.9, mn(vW2.xz * 0.15)) * 0.35);`,
      });
    } else if (name === 'RoofMetal') {
      patch(m, 'metal', { afterMap: 'diffuseColor.rgb *= 0.85 + 0.15 * step(0.5, fract(vW2.x * 1.3 + vW2.z * 1.3));' });
    } else if (name === 'Road' || name === 'RoadDirt') {
      m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
      m.vertexColors = false;
      const dirt = name === 'RoadDirt';
      patch(m, dirt ? 'dirt' : 'road', {
        vert: '\nattribute vec4 color; varying float vMajor;',
        frag: '\nvarying float vMajor;',
        afterMap: dirt ? 'diffuseColor.rgb *= 0.8 + 0.35 * mn(vW2.xz * 1.5);' : /* glsl */`
          float edge = smoothstep(0.0, 0.08, vUv2.x) * smoothstep(1.0, 0.92, vUv2.x);
          diffuseColor.rgb *= mix(0.7, 1.0, edge) * (0.85 + 0.25 * mn(vW2.xz * 2.0)) ;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.3, 0.27), (1.0 - smoothstep(0.0, 0.06, vUv2.x)) + smoothstep(0.94, 1.0, vUv2.x));
          float dash = step(abs(vUv2.x - 0.5), 0.012) * step(fract(vUv2.y / 7.0), 0.5) * vMajor;
          float side = (step(abs(vUv2.x - 0.06), 0.008) + step(abs(vUv2.x - 0.94), 0.008)) * vMajor;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85), clamp(dash + side, 0.0, 1.0));`,
      });
      // pass road class (vertex colour R) through
      const ob = m.onBeforeCompile;
      m.onBeforeCompile = (sh) => { ob(sh); sh.vertexShader = sh.vertexShader.replace('vUv2 = uv;', 'vUv2 = uv; vMajor = color.r;'); };
    } else if (name === 'Water') {
      m.color.set('#2a4448'); m.roughness = 0.04; m.metalness = 0.0;
      patch(m, 'water', {
        uniforms: { uTime: uniforms.uTime }, frag: '\nuniform float uTime;',
        afterNormal: 'vec2 wq = vW2.xz * 0.6 + uTime * vec2(0.3, 0.2); normal = normalize(normal + (viewMatrix * vec4(mn(wq) - 0.5, 0.0, mn(wq + 4.1) - 0.5, 0.0)).xyz * 0.35);',
      });
    } else if (name === 'Stone') {
      m.roughness = 0.92;
      patch(m, 'stone', {
        afterMap: /* glsl */`
          // andesite blocks: horizontal courses + vertical joints, moss in the lower courses
          float course = fract(vW2.y / 0.32);
          float joint = smoothstep(0.0, 0.05, course) * smoothstep(1.0, 0.95, course);
          float vj = fract((vW2.x + vW2.z) / 0.55 + floor(vW2.y / 0.32) * 0.5);
          joint *= smoothstep(0.0, 0.04, vj) * smoothstep(1.0, 0.96, vj);
          diffuseColor.rgb *= 0.7 + 0.3 * joint;
          diffuseColor.rgb *= 0.85 + 0.3 * mn(vW2.xz * 3.0 + vW2.y * 2.0);
          float moss = smoothstep(0.55, 0.85, mn(vW2.xz * 1.7 + vW2.y)) * (1.0 - smoothstep(0.0, 5.0, vW2.y - 0.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.26, 0.12), moss * 0.6);`,
      });
    } else if (name === 'Lawn') {
      patch(m, 'lawn', { afterMap: 'diffuseColor.rgb *= 0.75 + 0.4 * mn(vW2.xz * 0.9);' });
    }
  });
}

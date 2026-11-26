import * as THREE from 'three';
/** Instanced grass blades for close-ups of the Candi Singosari courtyard. */
export function makeGrass({ center, heightAt, uniforms, count = 30000, w = 40, d = 36 }) {
  const blade = new THREE.PlaneGeometry(0.07, 0.42, 1, 3).translate(0, 0.21, 0);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - y / 0.45)); p.setZ(i, y * y * 0.4); }
  blade.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: '#5d8a2e', roughness: 0.9, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vH;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvH = position.y / 0.42;\nvec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);\ntransformed.x += sin(uTime * 2.0 + ip.x * 0.7 + ip.z * 0.4) * 0.06 * vH * vH;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.45, 1.15, vH);');
  };
  const mesh = new THREE.InstancedMesh(blade, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  while (n < count) {
    const x = (Math.random() - 0.5) * w, z = (Math.random() - 0.5) * d;
    if (Math.abs(x) < 7.6 && Math.abs(z) < 7.6) continue;      // temple base
    if (x < -14 && x > -26 && Math.abs(z) < 1.8) continue;     // paved path
    v.set(center[0] + x, center[1] + 0.1, center[2] + z);
    q.setFromAxisAngle(up, Math.random() * 6.28); const k = 0.7 + Math.random() * 0.8; s.set(k, k, k);
    m.compose(v, q, s); mesh.setMatrixAt(n++, m);
  }
  mesh.receiveShadow = true; mesh.castShadow = false;
  return mesh;
}

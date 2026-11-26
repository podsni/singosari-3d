import * as THREE from 'three';
/** Minimap over the Sentinel-2 core mosaic, with real coordinates of the view target. */
export class Minimap {
  constructor(root, { meta, satUrl, onPick }) {
    this.meta = meta; this.root = root; this.onPick = onPick;
    this.c = root.querySelector('canvas'); this.ctx = this.c.getContext('2d'); this.info = root.querySelector('.mm-info');
    const g = meta.core; this.W = (g.nx - 1) * g.step; this.H = (g.nz - 1) * g.step;
    this.img = new Image(); this.img.src = satUrl; this.img.onload = () => (this.ready = true);
    this.c.addEventListener('click', (e) => {
      const r = this.c.getBoundingClientRect();
      const x = g.x0 + (e.clientX - r.left) / r.width * this.W, z = g.z0 + (e.clientY - r.top) / r.height * this.H;
      onPick?.(x, z);
    });
    root.querySelector('.mm-toggle')?.addEventListener('click', () => root.classList.toggle('collapsed'));
  }
  setActive() {}
  toPx(x, z) { const g = this.meta.core; return [(x - g.x0) / this.W * this.c.width, (z - g.z0) / this.H * this.c.height]; }
  update(camera, target, elev) {
    if (!this.ready || this.root.classList.contains('collapsed')) return;
    const { ctx, c } = this; ctx.drawImage(this.img, 0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, 0, c.width, c.height);
    const L = this.meta.landmarks;
    const dot = (p, col, r = 3.5) => { const [x, y] = this.toPx(p[0], p[2]); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#1d2b22'; ctx.stroke(); };
    dot(L.candi, '#e8c77a', 4.5); dot(L.dwarapala, '#e8c77a'); dot(L.sumberawan, '#e8c77a'); dot(L.balai_toyomarto, '#9fe3a0'); dot(L.tea_factory, '#9fe3a0'); dot(L.station, '#ffffff', 2.5);
    // view cone
    const [cx, cy] = this.toPx(camera.position.x, camera.position.z), [tx, ty] = this.toPx(target.x, target.z);
    const a = Math.atan2(ty - cy, tx - cx);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, 26, a - 0.45, a + 0.45); ctx.closePath(); ctx.fillStyle = 'rgba(232,199,122,0.35)'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fillStyle = '#e8c77a'; ctx.fill(); ctx.strokeStyle = '#1d2b22'; ctx.stroke();
    const lat = this.meta.origin.lat - target.z / this.meta.mPerDegLat, lon = this.meta.origin.lon + target.x / this.meta.mPerDegLon;
    this.info.textContent = `${Math.abs(lat).toFixed(5)}° LS, ${lon.toFixed(5)}° BT · ${Math.round(elev)} mdpl`;
  }
}

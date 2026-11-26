# Singosari 3D

Website 3D tentang Singosari, Kabupaten Malang, Jawa Timur. Isinya Candi Singosari, sepasang Arca Dwarapala, sawah, Kebun Teh Wonosari, serta Gunung Arjuno dan Welirang. Modelnya dibuat dengan **Blender** lewat skrip Python (bpy) dan ditampilkan di web dengan **Three.js**.

![Pemandangan utama](docs/screenshot-hero.png)

## Struktur

| Path | Isi |
| --- | --- |
| `blender/build_scene.py` | Skrip bpy yang membangun seluruh lanskap low-poly lalu mengekspornya ke GLB (Draco) |
| `blender/singosari.blend` | File Blender hasil skrip, bisa dibuka dan diedit manual |
| `public/models/singosari.glb` | Model yang dimuat website (±0,5 MB) |
| `src/main.js` | Scene Three.js: langit, cahaya, bayangan, kamera yang bergerak saat halaman digulir (GSAP ScrollTrigger), mode jelajah bebas (OrbitControls), dan label |
| `index.html`, `src/style.css` | Konten berbahasa Indonesia dan tampilan yang responsif |

## Menjalankan

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # hasil build ada di dist/
```

## Membuat ulang model 3D

Perlu Blender 4.2 atau yang lebih baru di PATH:

```bash
npm run model
# sama dengan: blender -b --python blender/build_scene.py -- public/models/singosari.glb
```

Titik kamera untuk tiap bagian cerita (`cam_intro`, `cam_candi`, `cam_dwarapala`, ...) dibuat sebagai empty di Blender, lalu dibaca Three.js dari GLB. Jadi sudut kamera bisa diatur langsung dari Blender.

## Catatan

Modelnya bergaya low-poly dan disederhanakan, bukan replika yang presisi. Jarak dan ukuran gunung sengaja dipadatkan. Fakta di halaman ini diambil dari BPCB/INCAR Jatim, Kepustakaan Candi Perpusnas, Kompas, dan detikJatim.

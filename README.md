# Singosari 3D (v2)

Website 3D tentang Singosari dan Desa Toyomarto, Kabupaten Malang, Jawa Timur. Peta dibangun dari **data geografis nyata** pada koordinat dan skala sebenarnya (1 unit = 1 meter). Bangunan dan landmark dibuat dengan **Blender** (bpy), lalu dirender dengan **Three.js** memakai pencahayaan PBR dan efek pascaproses.

Live: https://singosari-3d.vercel.app

## Sumber data

| Data | Sumber | Lisensi |
| --- | --- | --- |
| Elevasi (DEM) | AWS Terrain Tiles (Terrarium, berbasis SRTM): grid 10 m di inti, 60 m di area gunung | Bebas, lihat atribusi Mapzen/AWS |
| Citra satelit | EOX Sentinel-2 cloudless 2016 | CC BY 4.0 |
| Tutupan lahan | ESA WorldCover 10 m 2021 v200 | CC BY 4.0 |
| Bangunan, jalan, rel, sungai, kebun teh, nama tempat | OpenStreetMap (Overpass) | ODbL |

Titik acuan (0,0,0) ada di Candi Singosari (-7,88774; 112,66391). Sumbu x mengarah ke timur, z ke selatan, dan y ke atas.

## Pipeline

```bash
python3 -m venv geovenv && geovenv/bin/pip install numpy pillow rasterio scipy shapely pyproj
geovenv/bin/python tools/fetch_data.py         # DEM, citra, WorldCover -> public/data
bash tools/fetch_osm.sh                        # OSM (Overpass) -> data-raw/osm.json
geovenv/bin/python tools/process_osm.py        # -> data-raw/features.json, public/data/mask_core.png, meta.json
blender -b --python blender/build_city.py -- data-raw/features.json public/models/city.glb
blender -b --python blender/build_landmarks.py -- data-raw/features.json public/models/landmarks.glb
npm install && npm run build
```

`data-raw/` tidak ikut di-commit dan bisa dibuat ulang dengan perintah di atas.

## Kualitas grafis

Tombol **Grafis** mengganti preset Rendah, Sedang, dan Tinggi. Di ponsel, preset bawaannya Rendah. Parameter URL yang tersedia: `?q=rendah|sedang|tinggi` dan `?stats` untuk menampilkan fps dan jumlah segitiga.

## Batasan

- OSM tidak punya batas administratif Desa Toyomarto, jadi wilayah desa ditandai lewat titik balai desa dan nama dusun.
- Tinggi bangunan diperkirakan (1–2 lantai) karena OSM jarang mencatat tingginya.
- DEM 60 m di area gunung membuat puncak Arjuno di model ±3.306 m. Tinggi resminya 3.339 m.
- Citra satelit diambil tahun 2016 dengan resolusi 10 m.

"""
Data pipeline for Singosari 3D v2.
Downloads + preprocesses real geodata into public/data and data-raw/.
  - DEM: AWS Terrain Tiles (Terrarium, mostly SRTM 30 m here)  s3://elevation-tiles-prod
  - Imagery: Sentinel-2 cloudless 2016 by EOX (CC BY 4.0)
  - Land cover: ESA WorldCover 10 m 2021 v200 (CC BY 4.0)
  - Vectors: OpenStreetMap via Overpass (ODbL) -> data-raw/osm.json (fetched separately)
Local frame: origin = Candi Singosari, x = east (m), z = south (m), y = up (m, minus H0).
"""
import io, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data-raw"); OUT = os.path.join(ROOT, "public", "data")
os.makedirs(RAW, exist_ok=True); os.makedirs(OUT, exist_ok=True)

LAT0, LON0 = -7.88774, 112.66391          # Candi Singosari (OSM way 419830755)
MX = 111320.0 * math.cos(math.radians(LAT0))  # m per deg lon
MY = 110574.0                               # m per deg lat
def ll2xz(lat, lon): return (lon - LON0) * MX, -(lat - LAT0) * MY
def xz2ll(x, z): return LAT0 - z / MY, LON0 + x / MX

# core = detailed area (Singosari town -> Toyomarto -> Kebun Teh Wonosari)
CORE = dict(lat_s=-7.905, lat_n=-7.805, lon_w=112.625, lon_e=112.690, step=10.0)
# outer = context ring incl. Gunung Arjuno & Welirang
OUTER = dict(lat_s=-7.985, lat_n=-7.680, lon_w=112.505, lon_e=112.790, step=60.0)

def fetch(url, cache):
    p = os.path.join(RAW, "cache", cache)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    if not os.path.exists(p):
        req = urllib.request.Request(url, headers={"User-Agent": "singosari-3d/2.0 (github.com/podsni/singosari-3d)"})
        with urllib.request.urlopen(req, timeout=60) as r: data = r.read()
        open(p, "wb").write(data)
    return open(p, "rb").read()

def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (np.asarray(lon) + 180) / 360 * n
    r = np.radians(np.asarray(lat, dtype=np.float64))
    y = (1 - np.log(np.tan(r) + 1 / np.cos(r)) / np.pi) / 2 * n
    return x, y

def mosaic(bb, z, url_fmt, kind, ext):
    x0, y0 = tile_xy(bb["lat_n"], bb["lon_w"], z); x1, y1 = tile_xy(bb["lat_s"], bb["lon_e"], z)
    tx0, ty0, tx1, ty1 = int(float(x0)), int(float(y0)), int(float(x1)), int(float(y1))
    W, H = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
    big = Image.new("RGB", (W, H))
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            b = fetch(url_fmt.format(z=z, x=tx, y=ty), f"{kind}/{z}_{tx}_{ty}.{ext}")
            big.paste(Image.open(io.BytesIO(b)).convert("RGB"), ((tx - tx0) * 256, (ty - ty0) * 256))
    return np.asarray(big), (tx0, ty0, z)

def sampler(arr, origin):
    tx0, ty0, z = origin
    def pix(lat, lon):
        x, y = tile_xy(lat, lon, z)
        return (x - tx0) * 256 - 0.5, (y - ty0) * 256 - 0.5
    return pix

def bilinear(arr, px, py):
    h, w = arr.shape[:2]
    px = np.clip(px, 0, w - 1.001); py = np.clip(py, 0, h - 1.001)
    x0 = np.floor(px).astype(int); y0 = np.floor(py).astype(int); fx = px - x0; fy = py - y0
    if arr.ndim == 3: fx = fx[..., None]; fy = fy[..., None]
    a = arr[y0, x0]; b = arr[y0, x0 + 1]; c = arr[y0 + 1, x0]; d = arr[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def grid(bb):
    xw, zn = ll2xz(bb["lat_n"], bb["lon_w"]); xe, zs = ll2xz(bb["lat_s"], bb["lon_e"])
    s = bb["step"]
    nx = int((xe - xw) / s) + 1; nz = int((zs - zn) / s) + 1
    xs = xw + np.arange(nx) * s; zs_ = zn + np.arange(nz) * s
    X, Z = np.meshgrid(xs, zs_)
    lat, lon = xz2ll(X, Z)
    return dict(x0=float(xw), z0=float(zn), step=s, nx=nx, nz=nz), lat, lon

TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
EOX = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"

def dem_for(bb, z):
    rgb, org = mosaic(bb, z, TERRARIUM, "terrarium", "png")
    rgb = rgb.astype(np.float64)
    h = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    return h, sampler(h, org)

def main():
    meta = {"origin": {"lat": LAT0, "lon": LON0}, "mPerDegLon": MX, "mPerDegLat": MY}
    # ---------------- DEM core
    h, pix = dem_for(CORE, 14)
    g, lat, lon = grid(CORE)
    px, py = pix(lat, lon)
    core_h = bilinear(h, px, py)
    from scipy.ndimage import gaussian_filter
    core_h = gaussian_filter(core_h, 0.8)   # soften SRTM stair artifacts
    H0 = float(bilinear(h, *[np.array(v) for v in pix(LAT0, LON0)]))
    meta["H0"] = round(H0, 2)
    # ---------------- DEM outer
    ho, pixo = dem_for(OUTER, 11)
    go, lato, lono = grid(OUTER)
    outer_h = gaussian_filter(bilinear(ho, *pixo(lato, lono)), 0.6)
    lo = float(min(core_h.min(), outer_h.min())) - 5; hi = float(max(core_h.max(), outer_h.max())) + 5
    meta["hmin"], meta["hmax"] = lo, hi
    def save16(a, name):
        q = np.round((a - lo) / (hi - lo) * 65535).astype(np.uint16)
        # pack 16-bit into RG of an 8-bit PNG (browser-friendly)
        rg = np.zeros(q.shape + (3,), np.uint8); rg[..., 0] = q >> 8; rg[..., 1] = q & 255
        Image.fromarray(rg, "RGB").save(os.path.join(OUT, name), optimize=True)
    save16(core_h, "height_core.png"); save16(outer_h, "height_outer.png")
    np.save(os.path.join(RAW, "core_h.npy"), core_h - H0)
    meta["core"] = g; meta["outer"] = go
    print("core grid", g["nx"], g["nz"], "outer", go["nx"], go["nz"], "H0", H0, "range", core_h.min(), core_h.max(), outer_h.max())

    # ---------------- Imagery (Sentinel-2 cloudless 2016, EOX, CC BY 4.0)
    def imagery(bb, z, gr, out, maxw):
        img, org = mosaic(bb, z, EOX, "eox", "jpg")
        s = sampler(img, org)
        # texture pixels sampled on a finer local grid aligned to the terrain grid extents
        W = maxw; Hh = int(round(W * (gr["nz"] - 1) / (gr["nx"] - 1)))
        xs = gr["x0"] + np.linspace(0, (gr["nx"] - 1) * gr["step"], W)
        zs = gr["z0"] + np.linspace(0, (gr["nz"] - 1) * gr["step"], Hh)
        X, Z = np.meshgrid(xs, zs); la, lo_ = xz2ll(X, Z)
        col = bilinear(img.astype(np.float32), *s(la, lo_))
        Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(OUT, out), quality=86, optimize=True, progressive=True)
        return W, Hh
    meta["coreTex"] = imagery(CORE, 15, g, "sat_core.jpg", 1536)
    meta["outerTex"] = imagery(OUTER, 12, go, "sat_outer.jpg", 1024)

    # ---------------- Land cover: ESA WorldCover 10 m (2021 v200)
    import rasterio
    from rasterio.windows import from_bounds
    url = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_S09E111_Map.tif"
    cache = os.path.join(RAW, "cache", "worldcover_core.npy")
    if not os.path.exists(cache):
        with rasterio.open("/vsicurl/" + url) as ds:
            w = from_bounds(CORE["lon_w"] - .002, CORE["lat_s"] - .002, CORE["lon_e"] + .002, CORE["lat_n"] + .002, ds.transform)
            arr = ds.read(1, window=w); tr = ds.window_transform(w)
        np.save(cache, arr); json.dump(list(tr)[:6], open(cache + ".json", "w"))
    arr = np.load(cache); tr = json.load(open(cache + ".json"))
    # resample (nearest) to the core grid
    col = ((lon - tr[2]) / tr[0]).astype(int); row = ((lat - tr[5]) / tr[4]).astype(int)
    lc = arr[np.clip(row, 0, arr.shape[0] - 1), np.clip(col, 0, arr.shape[1] - 1)]
    Image.fromarray(lc.astype(np.uint8), "L").save(os.path.join(OUT, "landcover_core.png"), optimize=True)
    u, c = np.unique(lc, return_counts=True)
    meta["landcoverClasses"] = {int(a): int(b) for a, b in zip(u, c)}
    print("landcover", meta["landcoverClasses"])
    json.dump(meta, open(os.path.join(OUT, "meta.json"), "w"), indent=1)



def peaks():
    """find Arjuno & Welirang summits in the outer DEM and store them in meta.json"""
    meta = json.load(open(os.path.join(OUT, "meta.json")))
    im = np.asarray(Image.open(os.path.join(OUT, "height_outer.png"))).astype(np.float64)
    h = (im[..., 0] * 256 + im[..., 1]) / 65535 * (meta["hmax"] - meta["hmin"]) + meta["hmin"]
    go = meta["outer"]; res = {}
    for name, (lat, lon) in {"arjuno": (-7.765, 112.59), "welirang": (-7.725, 112.58)}.items():
        x, z = ll2xz(lat, lon)
        i = int((x - go["x0"]) / go["step"]); j = int((z - go["z0"]) / go["step"]); r = 25
        sub = h[max(0, j - r):j + r, max(0, i - r):i + r]
        jj, ii = np.unravel_index(np.argmax(sub), sub.shape)
        jj += max(0, j - r); ii += max(0, i - r)
        px, pz = go["x0"] + ii * go["step"], go["z0"] + jj * go["step"]
        la, lo_ = xz2ll(px, pz)
        res[name] = dict(x=round(px, 1), z=round(pz, 1), y=round(float(h[jj, ii]) - meta["H0"], 1), elev=round(float(h[jj, ii])), lat=round(la, 5), lon=round(lo_, 5))
    meta["peaks"] = res
    json.dump(meta, open(os.path.join(OUT, "meta.json"), "w"), indent=1)
    print(res)


if __name__ == "__main__":
    if "--peaks-only" not in sys.argv:
        main()
    peaks()

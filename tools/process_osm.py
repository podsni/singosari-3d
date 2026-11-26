"""OSM (data-raw/osm.json, from Overpass) -> data-raw/features.json for Blender + public/data/mask_core.png for the terrain shader."""
import json, math, os, hashlib
import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import Polygon, LineString, Point
from shapely import affinity

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data-raw"); OUT = os.path.join(ROOT, "public", "data")
meta = json.load(open(os.path.join(OUT, "meta.json")))
LAT0, LON0, MX, MY = meta["origin"]["lat"], meta["origin"]["lon"], meta["mPerDegLon"], meta["mPerDegLat"]
G = meta["core"]; H = np.load(os.path.join(RAW, "core_h.npy"))
def xz(lat, lon): return ((lon - LON0) * MX, -(lat - LAT0) * MY)
def hgt(x, z):
    gx = (x - G["x0"]) / G["step"]; gz = (z - G["z0"]) / G["step"]
    gx = min(max(gx, 0), G["nx"] - 1.001); gz = min(max(gz, 0), G["nz"] - 1.001)
    i, j = int(gx), int(gz); fx, fz = gx - i, gz - j
    return float((H[j, i] * (1 - fx) + H[j, i + 1] * fx) * (1 - fz) + (H[j + 1, i] * (1 - fx) + H[j + 1, i + 1] * fx) * fz)
def inside(x, z, pad=0):
    return G["x0"] + pad < x < G["x0"] + (G["nx"] - 1) * G["step"] - pad and G["z0"] + pad < z < G["z0"] + (G["nz"] - 1) * G["step"] - pad
def rnd(key, n=1.0):
    return int(hashlib.md5(str(key).encode()).hexdigest()[:8], 16) / 0xffffffff * n

osm = json.load(open(os.path.join(RAW, "osm.json")))["elements"]
# landmarks (true coordinates)
CANDI = xz(-7.88774, 112.66391)
DWARA = xz(-7.88689, 112.66204)   # OSM node 11735205895 (historic=archaeological_site)
TOYO_BALAI = xz(-7.86049, 112.65956)  # Balai Desa Toyomarto (OSM way 329409915)
TOYO_PLACE = xz(-7.86038, 112.65983)  # place=village Toyomarto (OSM node 1308716281)
TEA_FACTORY = xz(-7.82108, 112.64334)  # Wonosari tea factory (OSM node 6673596885)
STATION = xz(-7.89698, 112.66606)
SUMBERAWAN = xz(-7.85535, 112.64482)  # Kompleks Candi Sumberawan (OSM way 516937231)
keep_out = [Point(CANDI).buffer(22), Point(DWARA).buffer(28), Point(SUMBERAWAN).buffer(18)]

ROAD_W = {"trunk": 9, "trunk_link": 7, "primary": 9, "secondary": 8, "tertiary": 7, "unclassified": 5.5, "residential": 4.5,
          "living_street": 3.5, "service": 3.5, "track": 3, "path": 1.5, "footway": 1.5, "pedestrian": 4, "steps": 1.5}
buildings, roads, rails, streams, waters, tea, labels = [], [], [], [], [], [], []

def pts(e):
    return [xz(p["lat"], p["lon"]) for p in e.get("geometry", []) if p]

def densify(line, step=8.0):
    ls = LineString(line); n = max(2, int(ls.length / step) + 1)
    return [ls.interpolate(i / (n - 1), normalized=True).coords[0] for i in range(n)]

for e in osm:
    t = e.get("tags", {})
    if e["type"] == "way" and "building" in t and "geometry" in e:
        p = pts(e)
        if len(p) < 4: continue
        poly = Polygon(p)
        if not poly.is_valid or poly.area < 6: continue
        c = poly.centroid
        if not inside(c.x, c.y, 15) or any(k.intersects(poly) for k in keep_out): continue
        rect = poly.minimum_rotated_rectangle
        rc = list(rect.exterior.coords)[:4]
        e1 = math.dist(rc[0], rc[1]); e2 = math.dist(rc[1], rc[2])
        if e1 < e2:
            rc = rc[1:] + rc[:1]; e1, e2 = e2, e1
        ang = math.atan2(rc[1][1] - rc[0][1], rc[1][0] - rc[0][0])
        lv = t.get("building:levels")
        try: levels = max(1, min(6, int(float(lv))))
        except Exception: levels = 2 if (poly.area > 160 and rnd(e["id"]) < .45) else 1
        kind = t.get("building", "yes")
        big = poly.area > 700 or kind in ("industrial", "warehouse", "commercial", "retail", "school", "university", "hospital")
        hs = [hgt(x, z) for x, z in rc]
        buildings.append(dict(c=[round(c.x, 2), round(c.y, 2)], l=round(e1, 2), w=round(e2, 2), a=round(ang, 4),
                              y=round(min(hs), 2), dy=round(max(hs) - min(hs), 2), h=round(levels * 3.4 + (0.3 if big else 0), 2),
                              big=bool(big), r=round(rnd(e["id"], 1), 3), kind=kind,
                              name=t.get("name")))
    elif e["type"] == "way" and t.get("highway") in ROAD_W and "geometry" in e:
        p = [q for q in pts(e)]
        if len(p) < 2: continue
        d = densify(p, 6)
        roads.append(dict(k=t["highway"], w=ROAD_W[t["highway"]], p=[[round(x, 2), round(hgt(x, z), 2), round(z, 2)] for x, z in d if inside(x, z, 2)],
                          name=t.get("name")))
    elif e["type"] == "way" and t.get("railway") in ("rail",) and "geometry" in e:
        d = densify(pts(e), 6)
        rails.append([[round(x, 2), round(hgt(x, z), 2), round(z, 2)] for x, z in d if inside(x, z, 2)])
    elif e["type"] == "way" and t.get("waterway") in ("stream", "river", "canal", "ditch") and "geometry" in e:
        d = densify(pts(e), 8)
        streams.append(dict(w=4 if t["waterway"] == "river" else 2.2, p=[[round(x, 2), round(hgt(x, z), 2), round(z, 2)] for x, z in d if inside(x, z, 2)]))
    elif e["type"] == "way" and t.get("natural") == "water" and "geometry" in e:
        p = pts(e)
        if len(p) >= 4: waters.append([[round(x, 2), round(z, 2)] for x, z in p])
    elif e["type"] == "way" and t.get("landuse") == "orchard" and "geometry" in e:
        p = pts(e)
        if len(p) >= 4: tea.append(dict(name=t.get("name"), crop=t.get("crop") or t.get("trees"), p=p, area=Polygon(p).area))
    elif e["type"] == "node" and "place" in t and t.get("name"):
        x, z = xz(e["lat"], e["lon"])
        if inside(x, z): labels.append(dict(name=t["name"], place=t["place"], x=round(x, 1), z=round(z, 1), y=round(hgt(x, z), 1)))

roads = [r for r in roads if len(r["p"]) >= 2]
print("buildings", len(buildings), "roads", len(roads), "rails", len(rails), "streams", len(streams), "waters", len(waters))
for t_ in tea: print("orchard", t_["name"], t_["crop"], round(t_["area"] / 1e4, 1), "ha")

feat = dict(buildings=buildings, roads=roads, rails=rails, streams=streams, waters=waters,
            landmarks=dict(candi=[CANDI[0], hgt(*CANDI), CANDI[1]], dwarapala=[DWARA[0], hgt(*DWARA), DWARA[1]],
                           toyomarto=[TOYO_PLACE[0], hgt(*TOYO_PLACE), TOYO_PLACE[1]], balai_toyomarto=[TOYO_BALAI[0], hgt(*TOYO_BALAI), TOYO_BALAI[1]],
                           tea_factory=[TEA_FACTORY[0], hgt(*TEA_FACTORY), TEA_FACTORY[1]], station=[STATION[0], hgt(*STATION), STATION[1]], sumberawan=[SUMBERAWAN[0], hgt(*SUMBERAWAN), SUMBERAWAN[1]]))
json.dump(feat, open(os.path.join(RAW, "features.json"), "w"))

# ---------- mask texture for the terrain shader, same grid as the core heightmap
lc = np.asarray(Image.open(os.path.join(OUT, "landcover_core.png")))
nx, nz = G["nx"], G["nz"]
def to_px(x, z): return ((x - G["x0"]) / G["step"], (z - G["z0"]) / G["step"])
tea_img = Image.new("L", (nx, nz), 0); dr = ImageDraw.Draw(tea_img)
for t_ in tea:
    if t_["name"] and "teh" in t_["name"].lower() or (t_["crop"] or "").lower() == "tea":
        dr.polygon([to_px(x, z) for x, z in t_["p"]], fill=255)
# RGB only (no alpha: canvas premultiplication would destroy the other channels)
# R = tea estate (OSM), G = cropland/grass (WorldCover 40/30), B = built-up 255 / tree cover 128 (WorldCover 50/10)
mask = np.zeros((nz, nx, 3), np.uint8)
mask[..., 0] = np.asarray(tea_img)
mask[..., 1] = np.where((lc == 40) | (lc == 30), 255, 0)
mask[..., 2] = np.where(lc == 50, 255, np.where(lc == 10, 128, 0))
# roads into built channel lightly, keeps grass/trees off roads
Image.fromarray(mask, "RGB").save(os.path.join(OUT, "mask_core.png"), optimize=True)
meta["landmarks"] = {k: [round(v, 2) for v in vv] for k, vv in feat["landmarks"].items()}
meta["labels"] = labels
json.dump(meta, open(os.path.join(OUT, "meta.json"), "w"), indent=1)
print("tea px", int((mask[..., 0] > 0).sum()), "landmarks", meta["landmarks"])

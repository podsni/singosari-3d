"""
Singosari 3D v2 — builds the real-world city layer in Blender from OpenStreetMap-derived features.
Run: blender -b --python blender/build_city.py -- data-raw/features.json public/models/city.glb
Local frame (from tools/fetch_data.py): x = east, z = south, y = up (metres, relative to Candi Singosari ground).
Blender: X = x, Y = -z, Z = y.
"""
import bpy, bmesh, json, math, sys, random
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
FEAT, OUT = argv[0], argv[1]
F = json.load(open(FEAT))
random.seed(1292)
bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection

def B(x, y, z):  # local -> blender
    return Vector((x, -z, y))

def srgb_lin(c):
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)

def material(name, rgb=(0.8, 0.8, 0.8), rough=0.85, metal=0.0, vcol=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (*srgb_lin(rgb), 1)
    bs.inputs["Roughness"].default_value = rough; bs.inputs["Metallic"].default_value = metal
    if vcol:
        n = m.node_tree.nodes.new("ShaderNodeVertexColor"); n.layer_name = "Col"
        m.node_tree.links.new(n.outputs["Color"], bs.inputs["Base Color"])
    return m

M = {
    "Wall": material("Wall", (1, 1, 1), 0.9, vcol=True),
    "Roof": material("Roof", (1, 1, 1), 0.75, vcol=True),
    "RoofMetal": material("RoofMetal", (1, 1, 1), 0.45, 0.3, vcol=True),
    "Road": material("Road", (0.24, 0.24, 0.25), 0.9),
    "RoadDirt": material("RoadDirt", (0.52, 0.43, 0.32), 1.0),
    "Ballast": material("Ballast", (0.42, 0.40, 0.37), 1.0),
    "Rail": material("Rail", (0.55, 0.52, 0.5), 0.35, 0.9),
    "Water": material("Water", (0.15, 0.25, 0.27), 0.05),
}

class MB:
    """mesh builder with face-corner colours and uvs"""
    def __init__(s, name, mat):
        s.name, s.mat = name, mat
        s.bm = bmesh.new(); s.cl = s.bm.loops.layers.color.new("Col"); s.uv = s.bm.loops.layers.uv.new("UVMap")
    def face(s, pts, color=(1, 1, 1), uvs=None):
        vs = [s.bm.verts.new(p) for p in pts]
        try: f = s.bm.faces.new(vs)
        except ValueError: return
        for i, l in enumerate(f.loops):
            l[s.cl] = (*color, 1.0)
            if uvs: l[s.uv].uv = uvs[i]
    def build(s):
        if not s.bm.faces: s.bm.free(); return None
        bmesh.ops.remove_doubles(s.bm, verts=s.bm.verts, dist=0.001)
        me = bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free()
        me.materials.append(s.mat)
        ob = bpy.data.objects.new(s.name, me); col.objects.link(ob)
        return ob

# ------------------------------------------------------------------ buildings
WALLS = [(0.93, 0.91, 0.86), (0.96, 0.95, 0.92), (0.90, 0.86, 0.76), (0.85, 0.88, 0.84), (0.93, 0.84, 0.72), (0.80, 0.84, 0.88), (0.97, 0.93, 0.80)]
ROOFS = [(0.62, 0.27, 0.17), (0.55, 0.22, 0.14), (0.68, 0.33, 0.20), (0.45, 0.20, 0.15), (0.58, 0.30, 0.22), (0.36, 0.33, 0.32)]
METAL = [(0.55, 0.58, 0.62), (0.40, 0.50, 0.62), (0.70, 0.70, 0.68), (0.62, 0.30, 0.22)]
# buildings are chunked spatially so three.js can frustum-cull them
CH = 1000.0
walls, roofs, metals = {}, {}, {}
def chunk(dct, key, prefix, mat):
    if key not in dct: dct[key] = MB(f"{prefix}_{key[0]}_{key[1]}", mat)
    return dct[key]

for b in F["buildings"]:
    cx, cz = b["c"]; L, W, a = b["l"], b["w"], b["a"]
    if L < 2 or W < 1.5: continue
    key = (int(math.floor(cx / CH)), int(math.floor(cz / CH)))
    wb = chunk(walls, key, "Walls", M["Wall"])
    ca, sa = math.cos(a), math.sin(a)
    def P(u, v, y):  # u along length, v across, local -> blender
        return B(cx + u * ca - v * sa, y, cz + u * sa + v * ca)
    y0 = b["y"] - 0.8; y1 = b["y"] + b["dy"] * 0.6 + b["h"]
    wc = WALLS[int(b["r"] * 997) % len(WALLS)]
    hl, hw = L / 2, W / 2
    corners = [(-hl, -hw), (hl, -hw), (hl, hw), (-hl, hw)]
    per = 0.0
    for i in range(4):
        u0, v0 = corners[i]; u1, v1 = corners[(i + 1) % 4]
        seg = math.dist((u0, v0), (u1, v1))
        # uv: u = metres along facade, v = metres up from ground (windows drawn in shader)
        wb.face([P(u0, v0, y0), P(u1, v1, y0), P(u1, v1, y1), P(u0, v0, y1)], wc,
                [(per, y0 - b["y"]), (per + seg, y0 - b["y"]), (per + seg, y1 - b["y"]), (per, y1 - b["y"])])
        per += seg
    if b["big"]:
        mb = chunk(metals, key, "RoofsMetal", M["RoofMetal"]); rc = METAL[int(b["r"] * 991) % len(METAL)]
        ov = 0.5; rh = min(2.5, W * 0.12)
        q = [P(-hl - ov, -hw - ov, y1), P(hl + ov, -hw - ov, y1), P(hl + ov, 0, y1 + rh), P(-hl - ov, 0, y1 + rh)]
        mb.face(q, rc)
        mb.face([P(hl + ov, hw + ov, y1), P(-hl - ov, hw + ov, y1), P(-hl - ov, 0, y1 + rh), P(hl + ov, 0, y1 + rh)], rc)
        wb.face([P(-hl, -hw, y1), P(-hl, 0, y1 + rh), P(-hl, hw, y1)], wc)
        wb.face([P(hl, hw, y1), P(hl, 0, y1 + rh), P(hl, -hw, y1)], wc)
    else:
        rb = chunk(roofs, key, "Roofs", M["Roof"]); rc = ROOFS[int(b["r"] * 983) % len(ROOFS)]
        shade = 0.9 + b["r"] * 0.2; rc = tuple(min(1, c * shade) for c in rc)
        ov = 0.55; rh = max(1.2, W * 0.36)
        rl = max(0.05, hl - hw)        # half ridge length (hip roof)
        A = P(-hl - ov, -hw - ov, y1); Bq = P(hl + ov, -hw - ov, y1); C = P(hl + ov, hw + ov, y1); D = P(-hl - ov, hw + ov, y1)
        R1 = P(-rl, 0, y1 + rh); R2 = P(rl, 0, y1 + rh)
        rb.face([A, Bq, R2, R1], rc, [(0, 0), (L, 0), (L, 1), (0, 1)])
        rb.face([C, D, R1, R2], rc, [(0, 0), (L, 0), (L, 1), (0, 1)])
        rb.face([Bq, C, R2], tuple(c * 0.92 for c in rc), [(0, 0), (W, 0), (W / 2, 1)])
        rb.face([D, A, R1], tuple(c * 0.92 for c in rc), [(0, 0), (W, 0), (W / 2, 1)])
        # soffit (underside) so overhang isn't see-through from below
        rb.face([D, C, Bq, A], (0.35, 0.3, 0.27))

for d in (walls, roofs, metals):
    for mb in d.values(): mb.build()

# ------------------------------------------------------------------ roads / rails / streams (draped ribbons)
DIRT = {"track", "path", "footway", "steps"}
LIFT = {"trunk": .42, "trunk_link": .40, "primary": .42, "secondary": .38, "tertiary": .36, "unclassified": .32, "residential": .30,
        "living_street": .28, "service": .26, "pedestrian": .27, "track": .22, "path": .2, "footway": .2, "steps": .2}
roads_p, roads_d = {}, {}
def ribbon(mb, pts, w, lift, color=(1, 1, 1), vscale=1.0):
    n = len(pts)
    if n < 2: return
    acc = 0.0
    for i in range(n - 1):
        x0, y0, z0 = pts[i]; x1, y1, z1 = pts[i + 1]
        dx, dz = x1 - x0, z1 - z0; ln = math.hypot(dx, dz) or 1e-6
        def off(j):
            # averaged normal at vertex j
            a = pts[max(0, j - 1)]; c = pts[min(n - 1, j + 1)]
            tx, tz = c[0] - a[0], c[2] - a[2]; tl = math.hypot(tx, tz) or 1e-6
            return -tz / tl * w / 2, tx / tl * w / 2
        o0 = off(i); o1 = off(i + 1)
        p = [B(x0 - o0[0], y0 + lift, z0 - o0[1]), B(x0 + o0[0], y0 + lift, z0 + o0[1]),
             B(x1 + o1[0], y1 + lift, z1 + o1[1]), B(x1 - o1[0], y1 + lift, z1 - o1[1])]
        mb.face(p, color, [(0, acc * vscale), (1, acc * vscale), (1, (acc + ln) * vscale), (0, (acc + ln) * vscale)])
        acc += ln

for r in F["roads"]:
    x, _, z = r["p"][0]
    key = (int(math.floor(x / CH)), int(math.floor(z / CH)))
    dirt = r["k"] in DIRT
    mb = chunk(roads_d if dirt else roads_p, key, "RoadsDirt" if dirt else "Roads", M["RoadDirt" if dirt else "Road"])
    # encode road class in vertex colour R (1 = major, used for lane markings in shader)
    major = 1.0 if r["k"] in ("trunk", "primary", "secondary", "tertiary") else 0.0
    ribbon(mb, r["p"], r["w"], LIFT[r["k"]], (major, 1, 1))
for d in (roads_p, roads_d):
    for mb in d.values(): mb.build()

bal = MB("Rail_Ballast", M["Ballast"]); rail = MB("Rail_Steel", M["Rail"])
for line in F["rails"]:
    if len(line) < 2: continue
    ribbon(bal, line, 3.4, 0.45)
    for side in (-0.72, 0.72):
        shifted = []
        for i, (x, y, z) in enumerate(line):
            a = line[max(0, i - 1)]; c = line[min(len(line) - 1, i + 1)]
            tx, tz = c[0] - a[0], c[2] - a[2]; tl = math.hypot(tx, tz) or 1e-6
            shifted.append((x - tz / tl * side, y + 0.62, z + tx / tl * side))
        ribbon(rail, shifted, 0.12, 0.0)
bal.build(); rail.build()

wat = MB("Streams", M["Water"])
for s in F["streams"]:
    ribbon(wat, s["p"], s["w"], 0.08)
for poly in F["waters"]:
    pass
wat.build()

# ------------------------------------------------------------------ export
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                          export_draco_position_quantization=16, export_draco_texcoord_quantization=12,
                          export_draco_color_quantization=8, export_cameras=False, export_lights=False)
print("EXPORTED", OUT)

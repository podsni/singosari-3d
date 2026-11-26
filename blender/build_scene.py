"""
Singosari 3D — stylized low-poly scene generator.
Run:  blender -b --python blender/build_scene.py -- public/models/singosari.glb
Blender units = meters. Blender: X = east, Y = north, Z = up (glTF export converts to Y-up).
"""
import bpy, bmesh, math, random, sys
from mathutils import Vector, noise

random.seed(1222)  # tahun berdirinya Singhasari ;)
OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "singosari.glb"

# ---------------------------------------------------------------- reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col_root = scene.collection

# ---------------------------------------------------------------- helpers
MATS = {}
def mat(name, rgb, rough=0.9, metal=0.0, vcol=False, emissive=None):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emissive:
        bsdf.inputs["Emission Color"].default_value = (*emissive, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    if vcol:
        ca = m.node_tree.nodes.new("ShaderNodeVertexColor")
        ca.layer_name = "Col"
        m.node_tree.links.new(ca.outputs["Color"], bsdf.inputs["Base Color"])
    MATS[name] = m
    return m

def hexc(h):
    """hex -> raw sRGB tuple (for byte vertex colors, which Blender stores as sRGB)"""
    h = h.lstrip("#")
    return tuple(int(h[i:i+2], 16) / 255 for i in (0, 2, 4))

def srgb(h):
    """hex -> linear rgb"""
    h = h.lstrip("#")
    c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

STONE   = mat("BatuAndesit", srgb("#8a8476"), 0.95)
STONE_D = mat("BatuAndesitGelap", srgb("#5c574f"), 0.95)
STONE_L = mat("BatuAndesitTerang", srgb("#99927f"), 0.95)
MOSS    = mat("Lumut", srgb("#55663a"), 1.0)
LEAF    = mat("Daun", srgb("#3f7a2e"), 0.85)
LEAF2   = mat("DaunTua", srgb("#2d5e25"), 0.85)
PALM    = mat("DaunKelapa", srgb("#5b8f2b"), 0.85)
TRUNK   = mat("Batang", srgb("#6b4a2f"), 1.0)
TEA     = mat("Teh", srgb("#2f6b2a"), 0.8)
RICE_A  = mat("PadiMuda", srgb("#8fc23c"), 0.8)
RICE_B  = mat("PadiHijau", srgb("#6aa933"), 0.8)
RICE_C  = mat("PadiKuning", srgb("#c8b84a"), 0.8)
WATER   = mat("AirSawah", srgb("#8fb9c4"), 0.08, 0.0)
DIKE    = mat("Pematang", srgb("#7a8f3a"), 1.0)
PATH    = mat("JalanTanah", srgb("#b59c76"), 1.0)
ROOF    = mat("Genteng", srgb("#a4472c"), 0.9)
WALL    = mat("Dinding", srgb("#efe6d2"), 0.9)
GRASS   = mat("Rumput", srgb("#6d9a3c"), 1.0)
TERRAIN = mat("Tanah", (1, 1, 1), 1.0, vcol=True)
MOUNT   = mat("Gunung", (1, 1, 1), 1.0, vcol=True)
CLUB    = mat("Gada", srgb("#6a645a"), 0.9)

def link(obj, coll=None):
    (coll or col_root).objects.link(obj)
    return obj

def new_coll(name):
    c = bpy.data.collections.new(name)
    col_root.children.link(c)
    return c

def mesh_from_bm(name, bm, material, coll=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me)
    return link(ob, coll)

def box(name, size, loc, material, coll=None, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    ob = mesh_from_bm(name, bm, material, coll)
    ob.location = loc
    ob.rotation_euler = rot
    return ob

def cyl(name, r1, r2, depth, seg, loc, material, coll=None, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=depth)
    ob = mesh_from_bm(name, bm, material, coll)
    ob.location = loc
    ob.rotation_euler = rot
    return ob

def ico(name, r, subdiv, loc, material, coll=None, scale=(1, 1, 1), jitter=0.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    if jitter:
        for v in bm.verts:
            v.co += Vector((random.uniform(-1, 1) for _ in range(3))) * jitter
    ob = mesh_from_bm(name, bm, material, coll)
    ob.location = loc
    ob.scale = scale
    return ob

def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o

def apply_all(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

# ---------------------------------------------------------------- terrain height
ARJUNO = Vector((-230, 280))
WELIRANG = Vector((-110, 370))

def height(x, y):
    d = math.hypot(x, y)
    flat = 1.0 if d < 75 else max(0.0, 1.0 - (d - 75) / 60)
    n = noise.noise(Vector((x * 0.012, y * 0.012, 0.3))) * 6 + noise.noise(Vector((x * 0.04, y * 0.04, 1.7))) * 1.5
    # rise toward the Arjuno foothills (north-west)
    dm = (Vector((x, y)) - ARJUNO).length
    foot = max(0.0, 1.0 - dm / 330) ** 2 * 45
    h = (n + foot) * (1 - flat)
    return h

# ---------------------------------------------------------------- terrain
c_land = new_coll("Lanskap")
SIZE, RES = 780, 120
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=RES, y_segments=RES, size=SIZE / 2)
for v in bm.verts:
    v.co.z = height(v.co.x, v.co.y) - 0.05
col_layer = bm.loops.layers.color.new("Col")
g_low, g_mid, g_hi = Vector(hexc("#6f9c3e") + (1,)), Vector(hexc("#5f8f3a") + (1,)), Vector(hexc("#55803a") + (1,))
for f in bm.faces:
    z = sum(v.co.z for v in f.verts) / len(f.verts)
    t = min(1, max(0, z / 30))
    c = g_low.lerp(g_mid, min(1, t * 2)) if t < .5 else g_mid.lerp(g_hi, (t - .5) * 2)
    c = c * (0.94 + random.random() * 0.12)
    c.w = 1
    for l in f.loops:
        l[col_layer] = c
terrain = mesh_from_bm("Tanah", bm, TERRAIN, c_land)

# ---------------------------------------------------------------- mountains
def mountain(name, center, radius, h, seg=48, rings=14, seed=0.0):
    bm = bmesh.new()
    verts = [[None] * seg for _ in range(rings)]
    for r in range(rings):
        t = r / (rings - 1)               # 0 = base, 1 = near summit
        rr = radius * (1 - t) + radius * 0.04 * t
        for s in range(seg):
            a = s / seg * math.tau
            x, y = math.cos(a) * rr, math.sin(a) * rr
            prof = (1 - t) ** 1.0
            z = h * (1 - prof ** 0.55)    # concave stratovolcano profile
            ridge = noise.noise(Vector((math.cos(a) * 2 + seed, math.sin(a) * 2, t * 3))) * (1 - t) * h * 0.18
            z += ridge
            x += noise.noise(Vector((x * .05, y * .05, seed))) * 6 * (1 - t)
            verts[r][s] = bm.verts.new((center.x + x, center.y + y, z - 4))
    top = bm.verts.new((center.x, center.y, h - 5))
    for r in range(rings - 1):
        for s in range(seg):
            bm.faces.new((verts[r][s], verts[r][(s + 1) % seg], verts[r + 1][(s + 1) % seg], verts[r + 1][s]))
    for s in range(seg):
        bm.faces.new((verts[-1][s], verts[-1][(s + 1) % seg], top))
    cl = bm.loops.layers.color.new("Col")
    forest = Vector(hexc("#5b8c45") + (1,)); scrub = Vector(hexc("#869358") + (1,)); rock = Vector(hexc("#a39684") + (1,))
    for f in bm.faces:
        z = sum(v.co.z for v in f.verts) / len(f.verts) / h
        c = forest.lerp(scrub, min(1, max(0, (z - .45) / .25))) if z < .72 else scrub.lerp(rock, min(1, (z - .72) / .18))
        c = c * (0.92 + random.random() * .16); c.w = 1
        for l in f.loops:
            l[cl] = c
    return mesh_from_bm(name, bm, MOUNT, c_land)

mountain("Gunung_Arjuno", ARJUNO, 200, 135, seed=1.3)
mountain("Gunung_Welirang", WELIRANG, 160, 110, seed=4.1)
mountain("Bukit_Timur", Vector((320, 300)), 140, 50, seg=32, rings=8, seed=7.7)
mountain("Bukit_Selatan", Vector((60, -380)), 170, 45, seg=32, rings=8, seed=2.2)

# ---------------------------------------------------------------- Candi Singosari
c_candi = new_coll("Candi_Singosari")
parts = []
# Batur (13.85 x 13.85 x 1.9) & kaki (8.8 x 8.8 x 4.86) – faces west (-X)
parts.append(box("batur", (13.85, 13.85, 1.9), (0, 0, 0.95), STONE_D))
parts.append(box("batur_lis", (14.3, 14.3, 0.25), (0, 0, 1.78), STONE))
parts.append(box("kaki_bawah", (9.6, 9.6, 0.6), (0, 0, 2.2), STONE))
parts.append(box("kaki", (8.8, 8.8, 3.7), (0, 0, 4.35), STONE))
parts.append(box("kaki_lis", (9.4, 9.4, 0.55), (0, 0, 6.45), STONE_L))
# side chambers on the kaki (Singosari has niches in the foot on 3 sides + portico west)
for sx, sy, rot in ((0, 4.6, 0), (0, -4.6, 0), (4.6, 0, math.pi / 2)):
    parts.append(box("bilik", (2.6, 1.2, 3.0) if rot == 0 else (2.6, 1.2, 3.0), (sx, sy, 4.3), STONE_L, rot=(0, 0, rot)))
    parts.append(box("bilik_atap", (3.0, 1.4, 0.5), (sx, sy, 6.0), STONE, rot=(0, 0, rot)))
    parts.append(box("relung", (1.3, 0.3, 2.0), (sx * 1.13, sy * 1.13, 4.1), STONE_D, rot=(0, 0, rot)))
# west portico + stair
parts.append(box("gapura", (1.6, 3.2, 3.4), (-4.9, 0, 4.4), STONE_L))
parts.append(box("pintu", (0.4, 1.4, 2.4), (-5.6, 0, 4.0), STONE_D))
for i in range(7):
    parts.append(box(f"tangga{i}", (1.0, 2.6, 0.32), (-7.4 - i * 0.55 + 3.3 - 3.3, 0, 2.1 - i * 0.3), STONE_L))
for i in range(6):
    parts.append(box(f"tangga_batur{i}", (0.7, 3.2, 0.32), (-7.3 - i * 0.6, 0, 1.75 - i * 0.32), STONE))
# tubuh 5.2 x 5.2 x 4.85
parts.append(box("tubuh", (5.2, 5.2, 4.85), (0, 0, 9.15), STONE))
for a in range(4):
    ang = a * math.pi / 2
    dx, dy = math.cos(ang) * 2.68, math.sin(ang) * 2.68
    parts.append(box("relung_tubuh", (1.6, 0.25, 2.6), (dx, dy, 9.0), STONE_D, rot=(0, 0, ang + math.pi / 2)))
    parts.append(box("kala", (1.0, 0.35, 0.7), (dx * 1.03, dy * 1.03, 10.65), STONE_L, rot=(0, 0, ang + math.pi / 2)))
parts.append(box("tubuh_lis", (5.9, 5.9, 0.45), (0, 0, 11.75), STONE_L))
# atap: stepped tiers, each with corner menara (turrets)
z = 11.98
w = 5.4
for tier in range(5):
    hgt = 1.15 - tier * 0.12
    parts.append(box(f"atap{tier}", (w, w, hgt), (0, 0, z + hgt / 2), STONE if tier % 2 == 0 else STONE_L))
    for cx in (-1, 1):
        for cy in (-1, 1):
            parts.append(cyl(f"menara{tier}", w * 0.11, w * 0.02, hgt * 1.6, 6, (cx * w * 0.42, cy * w * 0.42, z + hgt * 1.3), STONE_L))
    for a in range(4):
        ang = a * math.pi / 2
        parts.append(cyl(f"menara_t{tier}", w * 0.09, w * 0.02, hgt * 1.4, 6, (math.cos(ang) * w * 0.42, math.sin(ang) * w * 0.42, z + hgt * 1.2), STONE))
    z += hgt
    w *= 0.78
parts.append(cyl("puncak", w * 0.55, w * 0.12, 1.4, 8, (0, 0, z + 0.7), STONE_L))  # runtuh/unfinished top
candi = join(parts, "Candi_Singosari")
for p in candi.data.polygons:
    p.use_smooth = False
candi.users_collection[0].objects.unlink(candi)
c_candi.objects.link(candi)

# temple courtyard (halaman) & scattered statues/stones
box("Halaman", (34, 34, 0.12), (0, 0, 0.0), GRASS, c_candi)
box("Pagar_U", (34, 0.4, 0.6), (0, 17, 0.3), STONE_D, c_candi)
box("Pagar_S", (34, 0.4, 0.6), (0, -17, 0.3), STONE_D, c_candi)
box("Pagar_T", (0.4, 34, 0.6), (17, 0, 0.3), STONE_D, c_candi)
box("Pagar_B1", (0.4, 14, 0.6), (-17, 10, 0.3), STONE_D, c_candi)
box("Pagar_B2", (0.4, 14, 0.6), (-17, -10, 0.3), STONE_D, c_candi)
for i in range(9):
    x, y = random.uniform(8, 15) * random.choice((-1, 1)), random.uniform(-15, 15)
    if abs(x) < 9 and abs(y) < 9:
        continue
    cyl(f"Arca_kecil{i}", 0.35, 0.28, 0.9 + random.random() * .5, 6, (x, y, 0.5), STONE_D, c_candi)

# ---------------------------------------------------------------- Arca Dwarapala (pair, ~3.7 m, west of the temple)
c_dwara = new_coll("Arca_Dwarapala")
def dwarapala(name, loc, face_angle):
    p = []
    p.append(box("lapik", (2.6, 2.6, 0.6), (0, 0, 0.3), STONE_D))
    # seated body: crossed legs + torso + belly
    p.append(ico("kaki_bersila", 1.0, 2, (0.15, 0, 0.95), STONE, scale=(1.0, 1.25, 0.45), jitter=0.04))
    p.append(ico("badan", 0.85, 2, (0, 0, 1.85), STONE, scale=(0.85, 1.0, 1.05), jitter=0.04))
    p.append(ico("perut", 0.6, 2, (0.35, 0, 1.55), STONE_L, scale=(1, 1.1, 0.9)))
    # head: big round face, bulging eyes, fangs
    p.append(ico("kepala", 0.62, 2, (0.1, 0, 3.1), STONE, scale=(1, 1, 1.05), jitter=0.03))
    p.append(ico("rambut", 0.66, 1, (-0.12, 0, 3.32), STONE_D, scale=(0.9, 1.05, 0.8)))
    for s in (-1, 1):
        p.append(ico("mata", 0.15, 1, (0.62, s * 0.22, 3.2), STONE_L))
        p.append(ico("biji_mata", 0.07, 1, (0.75, s * 0.22, 3.2), STONE_D))
        p.append(cyl("taring", 0.06, 0.0, 0.25, 4, (0.66, s * 0.13, 2.82), STONE_L, rot=(math.pi, 0, 0)))
        p.append(ico("telinga", 0.18, 1, (0.0, s * 0.62, 3.1), STONE_D, scale=(0.6, 0.5, 1.3)))
        # arms
        p.append(cyl("lengan", 0.22, 0.18, 1.1, 6, (0.25, s * 0.85, 2.1), STONE, rot=(0, -0.5, 0)))
    p.append(ico("hidung", 0.13, 1, (0.72, 0, 3.05), STONE))
    p.append(box("mulut", (0.12, 0.4, 0.08), (0.68, 0, 2.9), STONE_D))
    # gada (club) held pointing down at the right side
    p.append(cyl("gada_tangkai", 0.11, 0.11, 1.4, 6, (0.75, -1.0, 1.6), CLUB))
    p.append(cyl("gada_kepala", 0.32, 0.18, 0.9, 7, (0.75, -1.0, 0.95), CLUB, rot=(math.pi, 0, 0)))
    p.append(ico("tangan_gada", 0.2, 1, (0.75, -1.0, 2.3), STONE))
    # snake/ornament band
    p.append(cyl("kalung", 0.62, 0.62, 0.1, 10, (0.05, 0, 2.55), STONE_D, rot=(0, 0.2, 0)))
    o = join(p, name)
    o.users_collection[0].objects.unlink(o)
    c_dwara.objects.link(o)
    o.location = loc
    o.rotation_euler = (0, 0, face_angle)
    return o

dwarapala("Dwarapala_Utara", (-30, 12, 0), 0.0)           # facing east, toward the candi
dwarapala("Dwarapala_Selatan", (-30, -12, 0), math.radians(25))

# road between the two arca, toward the temple
box("Jalan_Kertanegara", (6, 120, 0.06), (-30, 0, 0.03), PATH, c_land)
box("Jalan_ke_Candi", (30, 4, 0.06), (-15, 0, 0.03), PATH, c_land)

# ---------------------------------------------------------------- rice fields (sawah) – east & south
c_sawah = new_coll("Sawah")
plots_water, plots_rice = [], {RICE_A: [], RICE_B: [], RICE_C: []}
dikes = []
def sawah_block(x0, y0, nx, ny, w, d):
    for i in range(nx):
        for j in range(ny):
            x = x0 + i * (w + 0.8); y = y0 + j * (d + 0.8)
            if math.hypot(x, y) < 26 or height(x, y) > 0.6:
                continue
            r = random.random()
            if r < 0.2:
                plots_water.append(box("air", (w, d, 0.1), (x, y, 0.03), WATER))
            else:
                m = RICE_A if r < 0.55 else (RICE_B if r < 0.88 else RICE_C)
                plots_rice[m].append(box("padi", (w, d, 0.45), (x, y, 0.22), m))
            dikes.append(box("pematang", (w + 0.8, 0.6, 0.3), (x, y + d / 2 + 0.4, 0.15), DIKE))
            dikes.append(box("pematang", (0.6, d + 0.8, 0.3), (x + w / 2 + 0.4, y, 0.15), DIKE))
sawah_block(22, -70, 7, 6, 9, 7)
sawah_block(22, 2, 7, 6, 9, 7)
sawah_block(-70, -70, 5, 4, 8, 8)
sawah_block(-60, 30, 4, 4, 8, 7)
for m, lst in plots_rice.items():
    if lst:
        o = join(lst, f"Sawah_{m.name}"); o.users_collection[0].objects.unlink(o); c_sawah.objects.link(o)
if plots_water:
    o = join(plots_water, "Sawah_Air"); o.users_collection[0].objects.unlink(o); c_sawah.objects.link(o)
o = join(dikes, "Pematang"); o.users_collection[0].objects.unlink(o); c_sawah.objects.link(o)

# ---------------------------------------------------------------- tea plantation (Kebun Teh Wonosari) on foothill slopes
c_teh = new_coll("Kebun_Teh")
rows = []
cx, cy = -105, 95
for r in range(26):
    for s in range(22):
        x = cx + s * 3.2
        y = cy + r * 2.6
        h = height(x, y)
        o = ico("teh", 1.0, 1, (x, y, h + 0.35), TEA if (r + s) % 3 else LEAF, scale=(2.1, 1.0, 0.65), jitter=0.05)
        rows.append(o)
for o in rows:
    apply_all(o)
teh = join(rows, "Kebun_Teh_Wonosari")
for p in teh.data.polygons:
    p.use_smooth = False
teh.users_collection[0].objects.unlink(teh); c_teh.objects.link(teh)

# ---------------------------------------------------------------- trees (shared meshes → instanced in glTF)
c_trees = new_coll("Pohon")
# coconut palm
trunk = cyl("palm_trunk", 0.22, 0.14, 7.5, 6, (0, 0, 3.75), TRUNK)
fronds = []
for k in range(7):
    a = k / 7 * math.tau
    f = box("frond", (3.4, 0.7, 0.08), (math.cos(a) * 1.5, math.sin(a) * 1.5, 7.3), PALM, rot=(0, 0.45, a))
    f.rotation_euler = (0, 0.45, a)
    fronds.append(f)
for f in fronds:
    apply_all(f)
palm_src = join([trunk] + fronds, "Pohon_Kelapa")
apply_all(palm_src)
# round tropical tree
t_trunk = cyl("tree_trunk", 0.3, 0.22, 3.0, 6, (0, 0, 1.5), TRUNK)
t_crown = ico("tree_crown", 2.4, 1, (0, 0, 4.3), LEAF, jitter=0.25)
t_crown2 = ico("tree_crown2", 1.6, 1, (0.9, 0.6, 5.6), LEAF2, jitter=0.2)
tree_src = join([t_trunk, t_crown, t_crown2], "Pohon_Rindang")
# banyan-ish big tree for the courtyard
b_trunk = cyl("b_trunk", 0.7, 0.5, 4, 7, (0, 0, 2), TRUNK)
b_crown = ico("b_crown", 4.2, 1, (0, 0, 7), LEAF2, scale=(1.3, 1.3, 0.8), jitter=0.4)
banyan_src = join([b_trunk, b_crown], "Pohon_Beringin")
for src in (palm_src, tree_src, banyan_src):
    src.users_collection[0].objects.unlink(src); c_trees.objects.link(src)
palm_src.location = (24, 20, 0); tree_src.location = (-22, 22, 0); banyan_src.location = (-12, -24, 0)

def scatter(src, n, rmin, rmax, avoid):
    placed = 0; tries = 0
    while placed < n and tries < n * 30:
        tries += 1
        a = random.uniform(0, math.tau); r = random.uniform(rmin, rmax)
        x, y = math.cos(a) * r, math.sin(a) * r
        if any(fn(x, y) for fn in avoid):
            continue
        o = bpy.data.objects.new(src.name + f"_{placed}", src.data)
        c_trees.objects.link(o)
        s = random.uniform(0.75, 1.3)
        o.scale = (s, s, s * random.uniform(0.9, 1.15))
        o.rotation_euler = (0, 0, random.uniform(0, math.tau))
        o.location = (x, y, height(x, y) - 0.1)
        placed += 1

in_court = lambda x, y: abs(x) < 19 and abs(y) < 19
on_road = lambda x, y: abs(x + 30) < 13 or (abs(y) < 4 and -33 < x < 0)
in_sawah = lambda x, y: (18 < x < 95 and -75 < y < 50) or (-75 < x < -28 and -75 < y < -35) or (-65 < x < -28 and 25 < y < 60)
in_teh = lambda x, y: (-110 < x < -30 and 90 < y < 165)
avoid = [in_court, on_road, in_sawah, in_teh]
scatter(palm_src, 55, 22, 150, avoid)
scatter(tree_src, 80, 22, 230, avoid)
scatter(banyan_src, 6, 35, 120, avoid)

# ---------------------------------------------------------------- village houses (rumah kampung)
c_rumah = new_coll("Rumah")
h_body = box("rumah_dinding", (5, 4, 2.6), (0, 0, 1.3), WALL)
bm = bmesh.new()
v = [bm.verts.new(p) for p in ((-3, -2.6, 0), (3, -2.6, 0), (3, 2.6, 0), (-3, 2.6, 0), (-1.4, 0, 2.0), (1.4, 0, 2.0))]
for f in ((0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)):
    bm.faces.new([v[i] for i in f])
roof = mesh_from_bm("rumah_atap", bm, ROOF); roof.location = (0, 0, 2.6)
house_src = join([h_body, roof], "Rumah_Kampung")
house_src.users_collection[0].objects.unlink(house_src); c_rumah.objects.link(house_src)
house_src.location = (-42, 30, 0)
spots = [(-42, 30), (-44, 42), (-40, -32), (-46, -44), (-20, 34), (-8, 36), (8, 34), (-20, -34), (6, -36), (-55, 5), (-56, -14),
         (-42, 60), (-48, 72), (30, 60), (42, 64), (55, 58), (-85, -20), (-90, 0), (100, -10), (104, 10)]
for i, (x, y) in enumerate(spots[1:]):
    o = bpy.data.objects.new(f"Rumah_{i}", house_src.data); c_rumah.objects.link(o)
    o.location = (x, y, height(x, y)); o.rotation_euler = (0, 0, random.choice((0, math.pi / 2)) + random.uniform(-.1, .1))

# ---------------------------------------------------------------- camera anchors (empties read by three.js)
c_cam = new_coll("Kamera")
def anchor(name, pos, target):
    e = bpy.data.objects.new(name, None); e.location = pos; c_cam.objects.link(e)
    t = bpy.data.objects.new(name + "_target", None); t.location = target; c_cam.objects.link(t)
anchor("cam_intro", (75, -95, 46), (-30, 45, 10))
anchor("cam_sejarah", (35, -32, 16), (0, 0, 7))
anchor("cam_candi", (-24, -8, 9), (0, 0, 8))
anchor("cam_dwarapala", (-21.5, 4.5, 3.6), (-30, 11, 2.1))
anchor("cam_teh", (-30, 55, 24), (-75, 130, 6))
anchor("cam_arjuno", (45, -50, 22), (-230, 280, 85))

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=False,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7,
    export_cameras=False,
    export_lights=False,
)
bpy.ops.wm.save_as_mainfile(filepath=OUT.replace(".glb", ".blend").replace("public/models", "blender"))
print("EXPORTED", OUT)

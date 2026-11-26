"""
Singosari 3D v2 — detailed landmark models, placed at their real coordinates.
Run: blender -b --python blender/build_landmarks.py -- data-raw/features.json public/models/landmarks.glb
Candi Singosari dimensions from BPCB Jatim / INCAR: batur 13.85 m sq x 1.90 m, kaki 8.8 m sq x 4.86 m,
tubuh 5.2 m sq x 4.85 m, remaining roof ~2.5 m (upper roof collapsed), total remaining height 14.10 m, faces west.
Arca Dwarapala: ~3.7 m tall, ~30 m apart, north statue faces east, south statue faces north (Kompas 2022).
"""
import bpy, bmesh, json, math, sys, random
from mathutils import Vector, Matrix, noise

argv = sys.argv[sys.argv.index("--") + 1:]
F = json.load(open(argv[0])); OUT = argv[1]
LM = F["landmarks"]
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def lin(c): return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
def material(name, rgb, rough=0.9, metal=0.0, vcol=True):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (*lin(rgb), 1); bs.inputs["Roughness"].default_value = rough
    if vcol:
        n = m.node_tree.nodes.new("ShaderNodeVertexColor"); n.layer_name = "Col"
        m.node_tree.links.new(n.outputs["Color"], bs.inputs["Base Color"])
    return m
STONE = material("Stone", (1, 1, 1), 0.92)
GRASS = material("Lawn", (1, 1, 1), 1.0)
PAVE = material("Paving", (1, 1, 1), 0.95)

class Builder:
    def __init__(s): s.bm = bmesh.new(); s.cl = s.bm.loops.layers.color.new("Col")
    def add(s, bm2, color, mat=Matrix()):
        bm2.transform(mat)
        tmp = bpy.data.meshes.new("tmp"); bm2.to_mesh(tmp); bm2.free()
        n0 = len(s.bm.faces)
        s.bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
        s.bm.faces.ensure_lookup_table()
        for f in s.bm.faces[n0:]:
            v = noise.noise(f.calc_center_median() * 0.7) * 0.06
            c = tuple(max(0, min(1, ch + v)) for ch in color)
            for l in f.loops: l[s.cl] = (*c, 1)
    def box(s, size, loc, color, rot=0.0, bevel=0.0):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:] + bm.verts[:], offset=bevel, segments=1, affect="EDGES")
        s.add(bm, color, Matrix.Translation(loc) @ Matrix.Rotation(rot, 4, "Z"))
    def cone(s, r1, r2, d, seg, loc, color, rot=Matrix()):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=d)
        s.add(bm, color, Matrix.Translation(loc) @ rot)
    def sphere(s, r, loc, color, scale=(1, 1, 1), sub=2, rot=Matrix()):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
        s.add(bm, color, Matrix.Translation(loc) @ rot)
    def obj(s, name, mat, smooth=False):
        me = bpy.data.meshes.new(name); s.bm.to_mesh(me); s.bm.free(); me.materials.append(mat)
        for p in me.polygons: p.use_smooth = smooth
        ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob); return ob

def place(ob, key, yaw=0.0, dx=0.0, dz=0.0, dy=0.0):
    x, y, z = LM[key]
    ob.location = (x + dx, -(z + dz), y + dy)
    ob.rotation_euler = (0, 0, yaw)
    return ob

A = (0.40, 0.38, 0.34); A2 = (0.32, 0.30, 0.28); A3 = (0.47, 0.44, 0.40); MOSS = (0.28, 0.32, 0.20)

# ================================================================== CANDI SINGOSARI (front = -X, west)
c = Builder()
def stack(z, layers, cx=0.0, cy=0.0, color=A):
    for (sx, sy, h) in layers:
        c.box((sx, sy, h), (cx, cy, z + h / 2), color, bevel=0.02); z += h
    return z
# batur 13.85 x 1.90 (plain, no relief)
z = stack(-0.4, [(14.3, 14.3, 0.4), (13.85, 13.85, 1.55), (14.15, 14.15, 0.2), (13.85, 13.85, 0.15)], color=A2)
z_batur = z  # 1.9
# west stairs onto the batur
for i in range(7):
    c.box((0.42, 2.8, z_batur - i * 0.27), (-6.92 - 0.21 - i * 0.42, 0, (z_batur - i * 0.27) / 2), A3, bevel=0.015)
# kaki 8.8 x 4.86 with mouldings
z = stack(z_batur, [(9.4, 9.4, 0.35), (9.1, 9.1, 0.25), (8.8, 8.8, 3.3), (9.1, 9.1, 0.3), (9.5, 9.5, 0.36), (9.2, 9.2, 0.3)])
z_kaki = z  # ~6.76
# side chambers (bilik) projecting from N, E, S sides of the kaki, portico (penampil) on the west
for ang in (math.pi / 2, 0.0, -math.pi / 2, math.pi):
    ca, sa = math.cos(ang), math.sin(ang)
    west = abs(ang - math.pi) < 1e-3
    depth = 2.4 if west else 1.3; width = 3.4 if west else 2.8
    d0 = 4.4 + depth / 2
    rot = ang
    c.box((depth, width, 3.9), (ca * d0, sa * d0, z_batur + 0.6 + 1.95), A, rot=rot, bevel=0.03)
    c.box((depth + 0.3, width + 0.4, 0.35), (ca * d0, sa * d0, z_batur + 4.6), A3, rot=rot, bevel=0.02)
    c.box((depth + 0.1, width + 0.2, 0.5), (ca * d0, sa * d0, z_batur + 5.0), A, rot=rot, bevel=0.02)
    # doorway (dark recess) + frame
    fx = 4.4 + depth + 0.02
    c.box((0.12, 1.25, 2.3), (ca * fx, sa * fx, z_batur + 0.6 + 1.25), (0.12, 0.11, 0.10), rot=rot)
    c.box((0.18, 1.7, 0.35), (ca * (fx + .03), sa * (fx + .03), z_batur + 0.6 + 2.55), A3, rot=rot)
    for s_ in (-1, 1):
        px, py = -sa * s_ * 0.78, ca * s_ * 0.78
        c.box((0.18, 0.25, 2.5), (ca * (fx + .03) + px, sa * (fx + .03) + py, z_batur + 0.6 + 1.25), A3, rot=rot)
    # kala head above the door
    kx = fx + 0.1
    c.box((0.35, 1.0, 0.8), (ca * kx, sa * kx, z_batur + 3.45), A3, rot=rot, bevel=0.05)
    for s_ in (-1, 1):
        px, py = -sa * s_ * 0.22, ca * s_ * 0.22
        c.sphere(0.11, (ca * (kx + .17) + px, sa * (kx + .17) + py, z_batur + 3.6), A2, sub=1)
    c.box((0.12, 0.6, 0.12), (ca * (kx + .17), sa * (kx + .17), z_batur + 3.25), A2, rot=rot)
    if west:
        # steps from the batur up to the portico
        for i in range(5):
            c.box((0.4, 1.8, 0.6 + i * 0.0), (ca * (fx + 0.3 + (4 - i) * 0.4), 0, z_batur + 0.12 * (i + 1) / 2 + 0.0), A3)
# tubuh 5.2 x 4.85 with empty niches
z = stack(z_kaki, [(5.6, 5.6, 0.3), (5.2, 5.2, 3.95), (5.6, 5.6, 0.25), (5.9, 5.9, 0.35)])
z_tubuh = z
for ang in (0, math.pi / 2, math.pi, -math.pi / 2):
    ca, sa = math.cos(ang), math.sin(ang)
    c.box((0.2, 1.5, 2.4), (ca * 2.62, sa * 2.62, z_kaki + 0.3 + 1.7), (0.18, 0.17, 0.15), rot=ang)
    for s_ in (-1, 1):
        c.box((0.25, 0.25, 2.8), (ca * 2.68 - sa * s_ * 0.88, sa * 2.68 + ca * s_ * 0.88, z_kaki + 0.3 + 1.7), A3, rot=ang)
    c.box((0.3, 2.1, 0.32), (ca * 2.7, sa * 2.7, z_kaki + 3.25), A3, rot=ang, bevel=0.03)
    c.box((0.35, 0.9, 0.62), (ca * 2.75, sa * 2.75, z_kaki + 3.62), A3, rot=ang, bevel=0.05)  # kala
# roof: tier 1 complete with turrets, tier 2 partial (upper roof collapsed)
def turret(x, y, z0, s):
    c.box((s, s, s * 0.9), (x, y, z0 + s * 0.45), A, bevel=0.02)
    c.box((s * 1.15, s * 1.15, s * 0.15), (x, y, z0 + s * 0.97), A3)
    c.cone(s * 0.55, s * 0.08, s * 1.0, 8, (x, y, z0 + s * 1.55), A)
z = stack(z_tubuh, [(5.4, 5.4, 0.9), (5.7, 5.7, 0.22)])
for i in (-1, 0, 1):
    for j in (-1, 0, 1):
        if i == 0 and j == 0: continue
        turret(i * 2.35, j * 2.35, z, 0.75)
z2 = stack(z, [(4.2, 4.2, 0.55), (4.4, 4.4, 0.15)], color=A2)
# ragged collapsed top: a few loose blocks
for k in range(14):
    a_ = random.uniform(0, math.tau); r_ = random.uniform(0.2, 1.6)
    c.box((random.uniform(.4, .8), random.uniform(.3, .6), random.uniform(.25, .45)), (math.cos(a_) * r_, math.sin(a_) * r_, z2 + random.uniform(0.1, 0.35)),
          random.choice((A, A2, MOSS)), rot=random.uniform(0, 3), bevel=0.03)
candi = place(c.obj("Candi_Singosari", STONE), "candi")
print("candi top z", z2 + 0.4)

# courtyard lawn, paving and scattered statues in the temple yard
y_ = Builder()
y_.box((44, 40, 0.3), (0, 0, -0.1), (0.36, 0.50, 0.22))
y_.box((3, 26, 0.32), (-20, 0, -0.08), (0.62, 0.58, 0.52))
yard_stone = Builder()
for k in range(8):
    x = random.choice((-1, 1)) * random.uniform(9, 18); yy = random.uniform(-17, 17)
    yard_stone.box((0.6, 0.6, 0.4), (x, yy, 0.2), A2, bevel=0.03)
    yard_stone.cone(0.28, 0.2, random.uniform(0.7, 1.2), 8, (x, yy, 0.8), A)
place(y_.obj("Candi_Yard", GRASS), "candi", dy=-0.05)
place(yard_stone.obj("Candi_Yard_Arca", STONE), "candi")

# ================================================================== ARCA DWARAPALA
def dwarapala(name):
    d = Builder()
    d.box((2.6, 2.4, 0.5), (0, 0, 0.25), A2, bevel=0.06)
    S = (0.31, 0.30, 0.27); S2 = (0.25, 0.24, 0.22)
    # kneeling body: one knee raised
    d.sphere(0.95, (0.1, 0.35, 0.95), S, (1.0, 0.9, 0.5), sub=3)              # folded leg
    d.sphere(0.45, (0.6, -0.45, 1.25), S, (1.0, 0.8, 1.3), sub=3)             # raised knee
    d.sphere(0.85, (-0.05, 0, 1.95), S, (0.85, 1.0, 1.05), sub=3)             # torso
    d.sphere(0.62, (0.3, 0, 1.7), S, (1, 1.1, 0.9), sub=3)                    # belly
    d.sphere(0.66, (0.1, 0, 3.05), S, (1.0, 1.0, 1.05), sub=3)                # head
    d.sphere(0.7, (-0.15, 0, 3.3), S2, (0.85, 1.05, 0.75), sub=2)             # curled hair
    for s_ in (-1, 1):
        d.sphere(0.17, (0.66, s_ * 0.24, 3.18), S2, sub=2)                    # bulging eyes
        d.sphere(0.08, (0.8, s_ * 0.24, 3.18), (0.25, 0.24, 0.22), sub=1)
        d.cone(0.06, 0.0, 0.28, 6, (0.72, s_ * 0.14, 2.78), (0.62, 0.6, 0.55), Matrix.Rotation(math.pi, 4, "X"))  # fangs
        d.sphere(0.2, (0.0, s_ * 0.65, 3.05), S2, (0.5, 0.45, 1.3), sub=2)    # ears / ear ornaments
        d.cone(0.21, 0.17, 1.15, 10, (0.3, s_ * 0.86, 2.15), S, Matrix.Rotation(-0.45, 4, "Y"))  # arms
        d.cone(0.16, 0.16, 0.12, 10, (0.33, s_ * 0.86, 2.3), S2, Matrix.Rotation(-0.45, 4, "Y"))  # armband
    d.sphere(0.15, (0.76, 0, 3.02), S, sub=2)                                  # nose
    d.box((0.14, 0.42, 0.1), (0.72, 0, 2.86), (0.25, 0.24, 0.22))              # mouth
    d.cone(0.68, 0.68, 0.12, 16, (0.05, 0, 2.58), S2, Matrix.Rotation(0.2, 4, "Y"))  # necklace (snake)
    d.cone(0.85, 0.8, 0.18, 16, (0.0, 0, 1.45), S2)                            # belt
    # gada (club): head on the ground beside the right leg, held by the right hand
    d.cone(0.11, 0.11, 1.5, 8, (0.8, -1.05, 1.55), (0.45, 0.43, 0.4))
    d.cone(0.34, 0.2, 0.95, 10, (0.8, -1.05, 0.95), (0.45, 0.43, 0.4), Matrix.Rotation(math.pi, 4, "X"))
    d.sphere(0.22, (0.8, -1.05, 2.3), S, sub=2)
    ob = d.obj(name, STONE, smooth=True)
    mod = ob.modifiers.new("smooth", "SUBSURF"); mod.levels = 1; mod.render_levels = 1
    return ob
dn = dwarapala("Dwarapala_Utara"); place(dn, "dwarapala", yaw=0.0, dz=-15)                 # faces east
ds = dwarapala("Dwarapala_Selatan"); place(ds, "dwarapala", yaw=math.pi / 2, dz=15)         # faces north

# ================================================================== CANDI SUMBERAWAN (stupa)
s = Builder()
z = 0
for (w, h) in ((7.4, 0.4), (6.25, 1.2), (6.6, 0.25), (5.2, 0.9), (5.5, 0.2)):
    s.box((w, w, h), (0, 0, z + h / 2), A2 if z < 1 else A, bevel=0.03); z += h
for i in range(4):  # stairs (north side)
    s.box((1.6, 0.4, 1.6 - i * 0.4), (0, 3.4 + i * 0.4, (1.6 - i * 0.4) / 2), A3)
s.cone(2.4, 2.4, 0.35, 8, (0, 0, z + 0.17), A); z += 0.35
s.cone(2.2, 2.0, 0.3, 16, (0, 0, z + 0.15), A3); z += 0.3
bmS = bmesh.new(); bmesh.ops.create_uvsphere(bmS, u_segments=24, v_segments=12, radius=1.9)
bmesh.ops.delete(bmS, geom=[v for v in bmS.verts if v.co.z < -0.2], context="VERTS")
s.add(bmS, A, Matrix.Translation((0, 0, z)) @ Matrix.Scale(1.0, 4)); z += 1.9
s.box((0.9, 0.9, 0.6), (0, 0, z + 0.25), A, bevel=0.03)
s.cone(0.18, 0.15, 0.7, 8, (0, 0, z + 0.9), A2)
place(s.obj("Candi_Sumberawan", STONE, smooth=False), "sumberawan", dy=-0.1)

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_draco_mesh_compression_enable=True,
                          export_draco_mesh_compression_level=7, export_cameras=False, export_lights=False)
bpy.ops.wm.save_as_mainfile(filepath=OUT.replace("public/models", "blender").replace(".glb", ".blend"))
print("EXPORTED", OUT)

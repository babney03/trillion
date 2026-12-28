"""Builds the house in Blender, then writes geometry and one lightmap per light.

  python bake.py preview out.png      quick render of the open house
  python bake.py mesh  <outdir>       geometry + unwrap (saves scene.blend beside it)
  python bake.py export <outdir>      geometry again, from the saved scene
  python bake.py light <outdir> [px] [samples] [group ...]
"""
import sys, os, json, zlib, base64, math
import bpy, bmesh
import numpy as np, cv2
from mathutils import Matrix

mode, out = sys.argv[1], sys.argv[2]
D = bpy.data
COL = {  # albedo used for bounced light; the page has its own, brandable copy
 'siding': (.62, .66, .64), 'trim': (.85, .84, .8), 'cut': (.8, .78, .74), 'shingle': (.09, .1, .12), 'slate': (.08, .09, .1), 'brick': (.36, .16, .11), 'block': (.42, .42, .41), 'concrete': (.4, .39, .37),
 'boards': (.42, .25, .13), 'oak': (.45, .27, .13), 'timber': (.55, .38, .22), 'timber_end': (.5, .34, .2), 'chair': (.12, .1, .09), 'ceiling': (.8, .78, .74), 'ceiling_b': (.5, .42, .33),
 'wall_kitchen': (.72, .66, .52), 'wall_living': (.2, .3, .3), 'wall_bath': (.62, .7, .7), 'wall_bed': (.62, .45, .38), 'wall_attic': (.5, .36, .22), 'cabinet': (.12, .24, .22), 'counter': (.7, .68, .64),
 'soil': (.16, .09, .055), 'clay': (.26, .14, .08), 'topsoil': (.07, .045, .03), 'lawn': (.13, .17, .05), 'hedge': (.05, .09, .035), 'asphalt': (.06, .06, .065), 'paving': (.42, .4, .37), 'sofa': (.5, .2, .1),
 'rug_a': (.5, .4, .3), 'duvet': (.75, .72, .66), 'copper': (.7, .3, .16), 'heater': (.7, .7, .68), 'boiler': (.25, .32, .34), 'bark': (.12, .09, .07), 'black_glass': (.02, .02, .02), 'cab_dark': (.04, .05, .05)}


part = lambda o: o.name.split('|')[0]
mat = lambda o: o.name.split('|')[1]
meshes = lambda: [o for o in D.objects if o.type == 'MESH']


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import house, kit
    sc = bpy.context.scene
    for (part, mat), (v, f, s) in sorted(kit.parts.items()):
        if part == 'van': v = (np.array(v) + [-1.2, -7.75, -.1]).tolist()
        if part == 'valve':
            a = np.array(v); v = np.c_[a[:, 0] + 4.05, -a[:, 2] - 3.46 - .07, a[:, 1] - 1.2].tolist()
        me = D.meshes.new(f'{part}|{mat}'); me.from_pydata(v, [], f)
        me.polygons.foreach_set('use_smooth', s)
        m = D.materials.get(mat) or D.materials.new(mat); me.materials.append(m)
        b = bmesh.new(); b.from_mesh(me)
        if mat not in ('glass', 'leaf', 'lawn', 'curtain', 'linen', 'shower_curtain', 'van_glass', 'van_line', 'van_brand', 'van_arch', 'sewer_dark'): bmesh.ops.recalc_face_normals(b, faces=b.faces)
        bad = [q for q in b.faces if q.calc_area() < 1e-9]; bmesh.ops.delete(b, geom=bad, context='FACES')
        b.to_mesh(me); b.free()
        co = np.array([q.co for q in me.vertices]); uv = me.uv_layers.new(name='uv0')
        nor = np.array([p.normal for p in me.polygons]); ls = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', ls)
        pl = np.repeat(np.arange(len(me.polygons)), [p.loop_total for p in me.polygons]); ax = abs(nor).argmax(1)[pl]; c = co[ls]
        q = np.where((ax == 0)[:, None], c[:, [1, 2]], np.where((ax == 1)[:, None], c[:, [0, 2]], c[:, [0, 1]]))
        uv.data.foreach_set('uv', q.astype(np.float32).ravel())
        o = D.objects.new(me.name, me); sc.collection.objects.link(o)
    json.dump(house.flows, open(os.path.join(os.path.dirname(os.path.abspath(out)) if mode == 'preview' else out, 'pipes.json'), 'w'))
    json.dump(house.tips, open(os.path.join(os.path.dirname(os.path.abspath(out)) if mode == 'preview' else out, 'tips.json'), 'w'))


ROOM = {'kitchen': (-2.3, 0, 1.6), 'living': (2.3, 0, 1.6), 'bath': (-2.5, 0, 4.4), 'bed': (2, 0, 4.4), 'basement': (0, 0, -1.2), 'attic': (0, 0, 6.6), 'left': (0, 0, 3), 'right': (0, 0, 3)}
SKINS = ('tile', 'wall_', 'boards', 'hextile', 'ceiling', 'timber_end')


def trim_hidden():
    """Drop faces nobody can see, so the light images spend their pixels on ones they can."""
    n = 0
    for o in meshes():
        p, m = part(o), mat(o); b = bmesh.new(); b.from_mesh(o.data); gone = []
        for f in b.faces:
            c, k = f.calc_center_median(), f.normal
            if p in ROOM and (m.startswith(SKINS) or (p == 'basement' and m in ('block', 'concrete', 'gravel'))) and (f.calc_area() > .002 or m.startswith('tile')):
                away = sum(k[i] * (ROOM[p][i] - c[i]) for i in range(3)) < 0; section = k.y < -.9 and c.y < -3.4
                hide = away and not section
            elif m == 'cut' and p == 'shell': hide = not (k.y < -.9 and c.y < -3)
            elif m == 'cut': hide = k.y < -.9
            elif p in ('ground', 'front') and m in ('soil', 'clay', 'topsoil'): hide = not ((abs(k.x) > .9 and abs(c.x) > 8.5) or (k.y < -.9 and c.y < (-3.4 if p == 'ground' else -9.5)) or (k.y > .9 and c.y > 5.5))
            else: hide = m not in ('leaf', 'lawn') and k.z < -.9 and p in ('front', 'ground') and m not in ('trim', 'shingle')
            if hide: gone.append(f)
        n += len(gone); bmesh.ops.delete(b, geom=gone, context='FACES'); b.to_mesh(o.data); b.free()
    print('hidden faces dropped', n)


FLAT = ('siding', 'tile', 'tile_bath', 'shingle', 'boards', 'hextile', 'ceiling', 'ceiling_b', 'wall_', 'paving', 'fence')
COARSE = {'soil': .45, 'clay': .4, 'topsoil': .5, 'lawn': .6, 'asphalt': .5, 'paving': .7, 'shingle': .6, 'wool': .5, 'bark': .6, 'timber_end': .6, 'concrete': .7, 'gravel': .4, 'tyre': .6}


def one_piece(o, scale, slot):
    """Lay every board or tile of a surface into one continuous patch, so light runs across the joins."""
    me = o.data; nv = len(me.vertices); co = np.array([v.co for v in me.vertices]); e = np.array([q.vertices[:] for q in me.edges]); lab = np.arange(nv)
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]]); new = lab.copy(); np.minimum.at(new, e[:, 0], m); np.minimum.at(new, e[:, 1], m); new = new[new]
        if (new == lab).all(): break
        lab = new
    li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li); uv = np.zeros((len(li), 2)); groups = {}
    out = np.zeros((nv, 2))
    for k in np.unique(lab):
        i = lab == k; c = co[i]; lo, hi = c.min(0), c.max(0); d = hi - lo
        ax = 2 if mat(o) == 'shingle' else int(d.argmin()); u = [a for a in range(3) if a != ax]
        key = (ax, round(float((lo[ax] + hi[ax]) / 2) / .35) if mat(o) != 'shingle' else (hi[0] > .01), )
        q = c[:, u]; mid = (q.min(0) + q.max(0)) / 2; size = np.maximum(q.max(0) - q.min(0), 1e-3); q = mid + (q - mid) * (size + .012) / size
        groups.setdefault(key, slot[0] + len(groups)); out[i] = (q + 20) * scale + [groups[key] * 40 * scale, 50]
    slot[0] += len(groups); return out[li].astype(np.float32)


def materials(img=None):
    for m in D.materials:
        m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
        o = nt.nodes.new('ShaderNodeOutputMaterial'); s = nt.nodes.new('ShaderNodeBsdfDiffuse')
        s.inputs[0].default_value = (*COL.get(m.name, (.5, .48, .45)), 1); nt.links.new(s.outputs[0], o.inputs[0])


LAMPS = {  # group: [(x, y, z, watts, radius)]
 'basement': [(-1.9, -1.2, -.5, 60, .05), (2.0, -1.0, -.25, 45, .05)],
 'kitchen': [(-2.55, -.9, 2.0, 62, .07), (-2.7, 2.95, 1.8, 9, .05), (-1.4, 2.75, 1.75, 7, .04)],
 'living': [(.5, .8, 1.72, 48, .07), (3.0, -.6, 2.7, 22, .12)],
 'bath': [(-2.4, -.8, 5.4, 52, .11), (-2.62, 3.0, 4.95, 8, .03), (-1.78, 3.0, 4.95, 8, .03)],
 'bed': [(2.2, 2.9, 4.1, 30, .05), (1.8, -1.2, 5.3, 20, .12)],
 'attic': [(0, -2, 8.18, 34, .05)],
 'street': [(1.83, -3.98, 1.76, 12, .05), (-6.2, -6.1, 3.5, 110, .1)],
}
SHOW = {'basement': 'basement pipes valve', 'kitchen': 'kitchen shell pipes left front', 'living': 'living radiator shell pipes right front', 'bath': 'bath shell pipes left front', 'bed': 'bed radiator shell pipes right front', 'attic': 'attic shell pipes left right',
        'street': 'front ground left right shell van'}
HIDE = {'glass', 'bulb', 'shade', 'globe', 'van_line'}        # never block light
CLOSED = {'left', 'right', 'front', 'van'}


def setup(px=None, spp=48):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; c = sc.cycles; c.device = 'CPU'; c.samples = spp
    c.max_bounces = 5; c.diffuse_bounces = 3; c.use_adaptive_sampling = False; c.sample_clamp_indirect = 4; c.caustics_reflective = c.caustics_refractive = False
    w = D.worlds.get('w') or D.worlds.new('w'); sc.world = w; w.use_nodes = True
    return sc


def light(group):
    for o in [o for o in D.objects if o.type == 'LIGHT']: D.objects.remove(o)
    w = bpy.context.scene.world.node_tree.nodes['Background']; w.inputs[0].default_value = (1, 1, 1, 1); w.inputs[1].default_value = 1.0 if group == 'sky' else 0
    if group == 'sun':
        l = D.lights.new('s', 'SUN'); l.energy = 4; l.angle = .03; o = D.objects.new('s', l); bpy.context.scene.collection.objects.link(o)
        d = np.array([.62, .86, -.62]); d /= np.linalg.norm(d); from mathutils import Vector
        o.rotation_euler = Vector(d).to_track_quat('-Z', 'Y').to_euler()
    for x, y, z, p, r in LAMPS.get(group, []):
        l = D.lights.new('p', 'POINT'); l.energy = p; l.shadow_soft_size = r; o = D.objects.new('p', l); o.location = (x, y, z); bpy.context.scene.collection.objects.link(o)



if mode == 'preview':
    build(); materials(); sc = setup(spp=24)
    light('sky'); sc.world.node_tree.nodes['Background'].inputs[1].default_value = .55
    for g in LAMPS:
        for x, y, z, p, r in LAMPS[g]:
            l = D.lights.new('p', 'POINT'); l.energy = p; l.color = (1, .75, .5); l.shadow_soft_size = r; o = D.objects.new('p', l); o.location = (x, y, z); sc.collection.objects.link(o)
    closed = len(sys.argv) > 3 and sys.argv[3] == 'closed'
    for o in meshes(): o.hide_render = mat(o) in HIDE or (part(o) in CLOSED and not closed)
    cam = D.cameras.new('c'); cam.lens = 50; o = D.objects.new('c', cam); sc.collection.objects.link(o); sc.camera = o
    from mathutils import Vector
    p, t = (Vector((-9, -24, 7)), Vector((0, -2, 2.6))) if closed else (Vector((-2, -23, 5)), Vector((0, 0, 2.6)))
    o.location = p; o.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x, sc.render.resolution_y = 1000, 760; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = .4
    sc.cycles.use_denoising = True; sc.render.filepath = os.path.abspath(out); bpy.ops.render.render(write_still=True)

METAL = {'copper', 'chrome', 'brass', 'steel', 'galv', 'mirror', 'glass', 'bulb', 'globe', 'rim', 'van_glass', 'black_glass', 'leaf', 'shade', 'van_line'}
ATLAS_B = {'shell', 'left', 'right', 'front', 'ground', 'van'}
lit = lambda o: mat(o) not in METAL

def export():
    """Geometry for the page: rounded to about a third of a millimetre, indexed, packed."""
    lo, span = np.array([-10., -4.5, -7.]), 20.0
    blobs, man, at_, tris = [], [], 0, 0
    def put(a, bits=16):
        """Differences between neighbours, small numbers first, one byte plane at a time: this squeezes far better."""
        nonlocal at_
        a = a.astype(np.int64); d = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), np.int64)); half = 1 << (bits - 1); d = (d + half) % (1 << bits) - half
        z = np.where(d < 0, -2 * d - 1, 2 * d).T.astype(np.uint32); b = b''.join(((z >> s) & 255).astype(np.uint8).tobytes() for s in range(0, bits, 8))
        blobs.append(b); at_ += len(b); return at_ - len(b)
    for o in meshes():
        me = o.data; me.calc_loop_triangles(); n = len(me.loops)
        v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
        li = np.empty(n, int); me.loops.foreach_get('vertex_index', li)
        nr = np.empty(n * 3, np.float32); me.corner_normals.foreach_get('vector', nr); nr = nr.reshape(-1, 3)
        uv = [np.empty(n * 2, np.float32) for _ in range(2)]
        for i, k in enumerate(('uv0', 'uv1')):
            if k in me.uv_layers: me.uv_layers[k].data.foreach_get('uv', uv[i])
            else: uv[i][:] = 0
        P = v[li]; P = np.c_[P[:, 0], P[:, 2], -P[:, 1]]; NN = np.c_[nr[:, 0], nr[:, 2], -nr[:, 1]]
        if part(o) == 'van': P = P - [-1.2, -.1, 7.75]
        if part(o) == 'valve': P = P - [4.05, -1.2, 3.46 + .07]
        row = np.c_[np.round((P - lo) / span * 65535), np.round(NN * 127), np.round(uv[0].reshape(-1, 2) * 512), np.round(np.clip(uv[1].reshape(-1, 2), 0, 1) * 65535)].astype(np.int32)
        q, inv = np.unique(row, axis=0, return_inverse=True)
        t = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('loops', t); ix = inv.reshape(-1)[t]
        order = np.full(len(q), -1); seen, first = np.unique(ix, return_index=True); order[seen[np.argsort(first)]] = np.arange(len(seen))
        q2 = np.empty((len(seen), q.shape[1]), np.int32); q2[order[seen]] = q[seen]; ix = order[ix]; tris += len(ix) // 3
        man.append(dict(part=part(o), mat=mat(o), atlas=('B' if part(o) in ATLAS_B else 'A') if lit(o) else '', n=len(q2), i=len(ix), wide=len(q2) > 65535,
            p=put(q2[:, :3]), nr=put(q2[:, 3:6], 8), u0=put(q2[:, 6:8]), u1=put(q2[:, 8:10]), ix=put(ix[:, None], 32 if len(q2) > 65535 else 16)))
    raw = b''.join(blobs); z = zlib.compress(raw, 9)
    json.dump(dict(bytes=len(raw), z=base64.b64encode(z).decode()), open(f'{out}/model.json', 'w'))
    json.dump(dict(lo=lo.tolist(), span=span, meshes=man), open(f'{out}/house.json', 'w'), separators=(',', ':'))
    print('triangles', tris, 'raw', len(raw), 'packed', len(z), 'as text', os.path.getsize(f'{out}/model.json'))


if mode == 'mesh':
    build(); trim_hidden(); materials(); setup()
    for name in 'AB':
        g = [o for o in meshes() if lit(o) and (part(o) in ATLAS_B) == (name == 'B')]
        bpy.ops.object.select_all(action='DESELECT')
        for o in g:
            u = o.data.uv_layers.new(name='uv1'); o.data.uv_layers.active = u; o.select_set(True)
        bpy.context.view_layer.objects.active = g[0]
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0, area_weight=0, scale_to_bounds=False)
        bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(rotate=False, margin_method='FRACTION', margin=.0005, shape_method='AABB')      # scaling pushed some into each other
        bpy.ops.object.mode_set(mode='OBJECT')
        a3 = a2 = 0
        for o in g[:60]:
            u = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers['uv1'].data.foreach_get('uv', u); u = u.reshape(-1, 2)
            for p in o.data.polygons:
                q = u[p.loop_start:p.loop_start + p.loop_total]; a3 += p.area; a2 += .5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], 1)) - np.dot(q[:, 1], np.roll(q[:, 0], 1)))
        k, slot = math.sqrt(a2 / a3), [0]
        for n, o in enumerate(g):
            s = COARSE.get(mat(o), 1) * (.55 if part(o) in ('attic', 'van') else 1); lay = o.data.uv_layers['uv1']
            if mat(o).startswith(FLAT) or (mat(o) == 'cut' and part(o) in ('left', 'right')): u = one_piece(o, k * s, slot)
            else:
                u = np.empty(len(o.data.loops) * 2, np.float32); lay.data.foreach_get('uv', u); u = u * s
                if s != 1: u = u + np.tile(np.float32([3 * n + 3, -5]), len(u) // 2)       # keep clear of the others: whatever overlaps gets glued together
            lay.data.foreach_set('uv', u.astype(np.float32).ravel())
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', margin_method='FRACTION', margin=.0007, shape_method='AABB', merge_overlap=True)
        bpy.ops.object.mode_set(mode='OBJECT')
        a = 0
        for o in g:
            u = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers['uv1'].data.foreach_get('uv', u); u = u.reshape(-1, 2)
            for p in o.data.polygons:
                q = u[p.loop_start:p.loop_start + p.loop_total]; a += .5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], 1)) - np.dot(q[:, 1], np.roll(q[:, 0], 1)))
        # two surfaces on the same pixels would swap shadows, so count pixels claimed by more than one patch
        claim = np.zeros((2048, 2048), np.uint8)
        for o in g:
            if mat(o).startswith(FLAT) or (mat(o) == 'cut' and part(o) in ('left', 'right')): continue
            u = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers['uv1'].data.foreach_get('uv', u); u = u.reshape(-1, 2); mine = np.zeros_like(claim)
            cv2.fillPoly(mine, [np.floor(u[p.loop_start:p.loop_start + p.loop_total] * 2048).astype(np.int32) for p in o.data.polygons if p.area > .003], 1); claim += cv2.erode(mine, np.ones((3, 3), np.uint8))
        print('atlas', name, len(g), 'objects, coverage', round(float(a), 3), 'shared pixels', int((claim > 1).sum()))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(f'{out}/scene.blend'))
    export()

if mode == 'export':                                          # geometry again, from the saved scene
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f'{out}/scene.blend')); export()

if mode == 'light':
    full, spp = int(sys.argv[3]), int(sys.argv[4]); only = sys.argv[5:]
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f'{out}/scene.blend')); sc = setup(spp=spp)
    # baking has a fixed cost per object, so join each room's pieces first (in memory only)
    sets = {}
    for o in meshes(): sets.setdefault(part(o) + '|' + ('joined' if lit(o) else 'glass' if mat(o) in HIDE else 'chrome'), []).append(o)
    for name, objs in sets.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        objs[0].name = name
    import time
    def bake(group, atlas, objs, img, clear):
        for o in meshes(): o.select_set(False)
        for m in D.materials:
            nt = m.node_tree; n = nt.nodes.get('B') or nt.nodes.new('ShaderNodeTexImage'); n.name = 'B'; n.image = img; nt.nodes.active = n
        for o in objs: o.select_set(True); o.data.uv_layers.active = o.data.uv_layers['uv1']; o.data.uv_layers['uv1'].active_render = True
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=3, use_clear=clear)
    for group in ['sky', 'sun', *LAMPS]:
        if only and group not in only: continue
        light(group)
        for atlas in 'AB':
            allowed = None if group in ('sky', 'sun') else SHOW[group].split()
            todo = [o for o in meshes() if lit(o) and (part(o) in ATLAS_B) == (atlas == 'B') and (allowed is None or part(o) in allowed)]
            if not todo: continue
            px = full if group in ('sky', 'sun') or atlas == 'A' else full // 2          # lamp glow on the outside is soft; half size is plenty
            img = D.images.new(f'{group}{atlas}', px, px, float_buffer=True, is_data=True); t0 = time.time()
            lampy = group in LAMPS
            # the open house first; then its front, without the van so the van leaves no shadow behind; then the van
            first = True
            for stage in ('open', 'front', 'van'):
                objs = [o for o in todo if stage == ('van' if part(o) == 'van' else 'front' if part(o) in CLOSED or lampy else 'open')]
                if not objs: continue
                for o in meshes(): o.hide_render = mat(o) in HIDE or (part(o) in CLOSED and stage == 'open') or (part(o) == 'van' and stage == 'front')
                bake(group, atlas, objs, img, first); first = False
            a = np.empty(px * px * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(px, px, 4)[::-1, :, :3].mean(2)
            np.save(f'{out}/{group}{atlas}.npy', a.astype(np.float16)); D.images.remove(img); print(group, atlas, len(todo), 'max', a.max(), 'sec', round(time.time() - t0), flush=True)

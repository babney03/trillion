"""The house: a cutaway two-storey home with a basement, garden and service van."""
import json, math, random
from kit import *
import kit

R = random.random
def rr(a, b): return a + (b - a) * R()

W, F, B = 4.5, -3.5, 3.5            # half width, front, back
PLATE, PITCH = 5.7, .8              # top of the walls, roof slope
IX, IB = W - .22, B - .22           # inside faces
GF, GC, UF, UC = .3, 2.9, 3.2, 5.62 # floors and ceilings
BF = -2.3                           # basement floor
roof_z = lambda x: PLATE + (W - abs(x)) * PITCH

# ------------------------------------------------------------- windows, walls
def window(u0, u1, v0, v1, d=.2, cols=2, rows=2, sill=True, curtain=None):
    """In a wall frame: u right, y inward, z up; y=0 is the outside face."""
    t, m = .055, 'trim'
    for a, b, c, e in ((u0, u0 + t, v0, v1), (u1 - t, u1, v0, v1), (u0, u1, v1 - t, v1), (u0, u1, v0, v0 + t)):
        box(m, a, b, .02, d, c, e, .004)
    w = .09                                                   # outside casing
    box(m, u0 - w, u0, -.055, .02, v0, v1, .006); box(m, u1, u1 + w, -.055, .02, v0, v1, .006)
    box(m, u0 - w - .03, u1 + w + .03, -.075, .02, v1, v1 + .12, .01)
    box(m, u0 - w - .04, u1 + w + .04, -.11, .02, v0 - .07, v0, .01)
    mid = (v0 + v1) / 2
    for lo, hi, y in ((v0 + t, mid + .02, .075), (mid - .02, v1 - t, .045)):
        a, b = u0 + t, u1 - t
        s = .04
        for q in ((a, a + s, lo, hi), (b - s, b, lo, hi), (a, b, lo, lo + s), (a, b, hi - s, hi)):
            box(m, q[0], q[1], y, y + .03, q[2], q[3], .004)
        for i in range(1, cols):
            x = a + (b - a) * i / cols
            box(m, x - .01, x + .01, y + .004, y + .026, lo, hi, 0)
        for i in range(1, rows):
            z = lo + (hi - lo) * i / rows
            box(m, a, b, y + .004, y + .026, z - .01, z + .01, 0)
        add('glass', [[a, y + .015, lo], [b, y + .015, lo], [b, y + .015, hi], [a, y + .015, hi]], [[0, 1, 2, 3]])
    box(m, u0 - .06, u1 + .06, d - .01, d + .045, v1, v1 + .08, .004)  # inside casing
    box(m, u0 - .06, u0, d - .01, d + .045, v0, v1, .004); box(m, u1, u1 + .06, d - .01, d + .045, v0, v1, .004)
    if sill: box(m, u0 - .1, u1 + .1, d - .02, d + .09, v0 - .03, v0, .008)
    if curtain:
        tube('brass', [[u0 - .22, d + .1, v1 + .12], [u1 + .22, d + .1, v1 + .12]], .012, 8)
        for a, b in ((u0 - .2, u0 + .16), (u1 - .16, u1 + .2)):
            n = 22
            v, f = [], []
            for i in range(n + 1):
                x = a + (b - a) * i / n
                y = d + .1 + .028 * math.sin(i * 1.75)
                v += [[x, y, v1 + .11], [x + .01 * math.sin(i), y * 1.02, v0 - .22]]
            for i in range(n): f.append([2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1])
            add(curtain, v, f, True)


def clapboard(u0, u1, z0, top, cuts, mat='siding'):
    """Lapped boards, trimmed to a sloping top edge and around openings."""
    h, z = .165, z0
    u0, u1 = u0 + .03, u1 - .03
    zmax = max(top(u) for u in np.linspace(u0, u1, 41))
    edge = lambda z, a, b, s: next((u for u in (np.linspace(a, b, 200) if s else np.linspace(b, a, 200)) if top(u) >= z), None)
    while z < zmax - .01:
        z2 = min(z + h, zmax)
        a0, a1 = edge(z, u0, u1, 1), edge(z, u0, u1, 0)
        b0, b1 = edge(z2, u0, u1, 1), edge(z2, u0, u1, 0)
        if a0 is None: break
        if b0 is None: b0 = b1 = (a0 + a1) / 2
        for a, b, c, d in holes(min(a0, b0), max(a1, b1), z, z2, [q for q in cuts if q[2] < z2 and q[3] > z]):
            la, lb = (a0, b0) if a == min(a0, b0) else (a, a)
            ra, rb = (a1, b1) if b == max(a1, b1) else (b, b)
            v = [[la, -.034, c], [ra, -.034, c], [rb, -.012, d + .001], [lb, -.012, d + .001], [la, .01, c], [ra, .01, c], [rb, .01, d], [lb, .01, d]]
            add(mat, v, [[0, 1, 2, 3], [1, 0, 4, 5]])
        z = z2


def core(u0, u1, z0, z1, cuts, y0=.0, y1=.19, mat='cut'):
    for a, b, c, d in holes(u0, u1, z0, z1, cuts): box(mat, a, b, y0, y1, c, d, 0)


BACK = [(-3.3, -2.1, 1.5, 2.5), (2.2, 3.8, 1.0, 2.5), (-1.5, -.8, 4.5, 5.35), (2.2, 3.8, 4.0, 5.3)]
LEFT = [(-1.4, .1, 1.1, 2.5), (-1.2, -.1, 4.4, 5.35)]
RIGHT = [(-1.6, .4, .95, 2.5), (-1.4, .1, 4.0, 5.3)]
flat = lambda u: PLATE + .1
use('shell')
# back wall is drawn from behind, so x is mirrored
with at(0, B, 0, 180):
    cuts = [(-b, -a, c, d) for a, b, c, d in BACK]
    core(-W, W, 0, PLATE, cuts); slab('cut', [(-W, PLATE), (W, PLATE), (0, roof_z(0))], 0, .19)
    clapboard(-W, W, .32, lambda u: roof_z(u), cuts)
    for i, c in enumerate(cuts): window(*c, curtain=[None, 'linen', None, 'curtain'][i])
    for s in (-1, 1): box('trim', s * W - .06, s * W + .06, -.05, .02, .2, PLATE + .05, .008)
    box('trim', -W, W, -.05, .01, .16, .34, .008)
with at(W, 0, 0, 90):
    core(F, B - .19, 0, PLATE, RIGHT); clapboard(F, B, .32, flat, RIGHT)
    for i, c in enumerate(RIGHT): window(*c, cols=3 if i == 0 else 2, curtain=['linen', 'curtain'][i])
    box('trim', F, F + .14, -.05, .02, .2, PLATE, .008); box('trim', B - .12, B + .04, -.05, .02, .2, PLATE, .008)
    box('trim', F, B, -.05, .01, .16, .34, .008)
with at(-W, 0, 0, -90):
    cuts = LEFT
    core(-B + .19, -F, 0, PLATE, cuts); clapboard(-B, -F, .32, flat, cuts)
    for c in cuts: window(*c, curtain='linen' if c[2] < 2 else None)
    box('trim', -F - .14, -F, -.05, .02, .2, PLATE, .008); box('trim', -B - .04, -B + .12, -.05, .02, .2, PLATE, .008)
    box('trim', -B, -F, -.05, .01, .16, .34, .008)

# roof
SL = math.hypot(1, PITCH)
for s in (-1, 1):
    run = W + .42
    ang = math.degrees(math.atan(PITCH))
    n = 27
    for i in range(n):
        x0, x1 = run * (1 - i / n), run * (1 - (i + 1.01) / n)
        x1 = max(x1, 0)
        za, zb = roof_z(x0) + .16, roof_z(x1) + .16
        if x0 > W: za = PLATE - (x0 - W) * PITCH + .16
        v = [[s * x0, F - .02, za + .035], [s * x0, B + .4, za + .035], [s * x1, B + .4, zb + .006], [s * x1, F - .02, zb + .006],
             [s * x0, F - .02, za], [s * x0, B + .4, za]]
        add('shingle', v, [[0, 1, 2, 3], [0, 1, 5, 4], [0, 3, 4], [1, 2, 5]])
    eave = PLATE - .42 * PITCH
    slab('cut', [(s * run, eave + .03), (s * run, eave + .16), (0, roof_z(0) + .16), (0, roof_z(0) + .03)][::s], F, B + .36)
    box('trim', *sorted((s * run, s * (run + .03))), F, B + .38, eave - .06, eave + .15, .006)
    box('trim', *sorted((s * W, s * run)), F, B + .36, eave - .03, eave, .004)
    v = []                                                    # half-round gutter
    pts = [(s * (run + .1) + .065 * math.cos(t), eave + .1 + .065 * math.sin(t)) for t in np.linspace(math.pi, 2 * math.pi, 9)]
    for y in (F, B + .38): v += [[x, y, z] for x, z in pts]
    add('trim', v, [[i, i + 1, i + 10, i + 9] for i in range(8)], True)
    tube('trim', bend([[s * (run + .1), B + .2, eave + .05], [s * (run + .1), B + .2, eave - .12], [s * (W + .09), B - .1, eave - .4], [s * (W + .09), B - .1, .15], [s * (W + .35), B - .1, .06]], .08), .04, 8)
box('slate', -.09, .09, F - .02, B + .4, roof_z(0) + .15, roof_z(0) + .21, .02)
with at(0, B + .4, 0):
    for s in (-1, 1): slab('trim', [(s * (W + .42), PLATE - .42 * PITCH - .08), (s * (W + .42), PLATE - .42 * PITCH + .17), (0, roof_z(0) + .17), (0, roof_z(0) - .08)][::s], 0, .04)
# chimney on the right gable end
box('brick', 4.56, 5.16, .7, 1.6, 0, 8.3, .004); box('brick', 4.5, 5.22, .64, 1.66, 8.3, 8.42, .004); box('stone', 4.46, 5.26, .6, 1.7, 8.42, 8.5, .012)
for y in (.95, 1.35): lathe('terracotta', [(.13, 0), (.13, .05), (.1, .08), (.09, .36), (.12, .4), (.12, .44), (.08, .44), (.08, .1)], 4.86, y, 8.5, 18)

# ------------------------------------------------------------------- rooms
def room(tag, x0, x1, z0, z1, wall, floor, back=(), left=(), right=(), skirt=.13, cornice=True):
    use(tag)
    for a, b, c, d in holes(x0, x1, z0, z1, back): box(wall, a, b, IB, IB + .03, c, d, 0)
    for side, cuts, x in ((-1, left, x0), (1, right, x1)):
        for a, b, c, d in holes(F, IB, z0, z1, cuts): box(wall, *sorted((x, x - side * -.03)), a, b, c, d, 0)
    box(floor, x0, x1, F, IB, z0 - .03, z0, 0)
    box('ceiling', x0, x1, F, IB, z1, z1 + .02, 0)
    if skirt:
        box('trim', x0, x1, IB - .018, IB, z0, z0 + skirt, .005)
        box('trim', x0, x0 + .018, F, IB, z0, z0 + skirt, .005); box('trim', x1 - .018, x1, F, IB, z0, z0 + skirt, .005)
    if cornice:
        for q in ((x0, x1, IB - .05, IB), (x0, x0 + .05, F, IB), (x1 - .05, x1, F, IB)): box('trim', *q, z1 - .05, z1, .015)

LB = [(-b, -a, c, d) for a, b, c, d in LEFT]
room('kitchen', -IX, -.06, GF, GC, 'wall_kitchen', 'boards', BACK[:1], LB[:1])
room('living', .06, IX, GF, GC, 'wall_living', 'boards', BACK[1:2], (), RIGHT[:1])
room('bath', -IX, -.56, UF, UC, 'wall_bath', 'hextile', BACK[2:3], LB[1:], cornice=False)
room('bed', -.44, IX, UF, UC, 'wall_bed', 'boards', BACK[3:], (), RIGHT[1:])
use('shell')
# foundation seen between the grass and the boards
box('block', -W + .02, W - .02, B - .14, B - .015, -.3, .3, 0)
for s in (-1, 1):
    box('block', *sorted((s * (W - .14), s * (W - .015))), F + .03, B - .14, -.3, .3, 0)
box('cut', -.05, .05, F - .012, IB, GF, GC, .004); box('cut', -.55, -.45, F - .012, IB, UF, UC, .004)
# floors shown in section: joists, boards, ceiling
for z0, z1, tag in ((0, GF, 'kitchen'), (GC, UF, 'bath')):
    use('shell')
    box('timber', -IX, IX, F + .32, F + .36, z0 + .03, z1 - .05, .003)
    for y in np.arange(F + .9, B - .3, .55): box('timber', -IX, IX, y, y + .045, z0 + .03, z1 - .05, 0)
    box('timber_end', -IX, IX, F, F + .5, z1 - .05, z1 - .03, 0)
box('cut', -IX, IX, F, IB, UC + .02, UC + .05, 0)

# ------------------------------------------------------------------- attic
use('attic')
box('timber_end', -IX, IX, F, IB, PLATE - .02, PLATE, 0)
for s in (-1, 1):
    v = [[s * IX, F, PLATE], [s * IX, IB, PLATE], [0, IB, roof_z(0) - .1], [0, F, roof_z(0) - .1]]
    add('timber_end', v, [[0, 1, 2, 3]])
for y in np.arange(F + .04, IB, .62):
    for s in (-1, 1): slab('timber', [(s * IX, PLATE), (s * IX, PLATE + .1), (0, roof_z(0) - .1), (0, roof_z(0) - .26)][::s], y, y + .05)
    box('timber', -1.7, 1.7, y + .05, y + .09, 7.75, 7.9, .003)
slab('wall_attic', [(-IX, PLATE), (IX, PLATE), (0, roof_z(0) - .1)], IB, IB + .02)
for i in range(16):                                           # insulation between joists
    x = -4 + i * .53
    if abs(x) < 3.7: soft('wool', x, x + .46, F + .3, IB - .1, PLATE, PLATE + .1, .05, 2, noise=.004)
def carton(x, y, z, a, b, c, t=0):
    with at(x, y, z, t):
        box('card', -a / 2, a / 2, -b / 2, b / 2, 0, c, .006); box('tape', -.03, .03, -b / 2 - .002, b / 2 + .002, .01, c + .003, 0)
carton(1.3, -2.4, 5.82, .6, .45, .42, 8); carton(1.95, -2.2, 5.82, .5, .5, .34, -12); carton(1.4, -2.35, 6.24, .4, .36, .28, 24)
carton(2.4, -1.2, 5.82, .55, .45, .4, 4)
with at(-1.9, -2.3, 5.82, 14):                               # trunk
    box('leather', -.45, .45, -.26, .26, 0, .34, .02); soft('leather', -.46, .46, -.27, .27, .3, .48, .09)
    for x in (-.3, .3): box('brass', x - .025, x + .025, -.28, .28, .01, .49, .004)
cyl('steel', (.0, -2, 8.7), (.0, -2, 8.3), .006, n=6); ball('bulb', 0, -2, 8.22, .055, 12)

# ----------------------------------------------------------------- kitchen
use('kitchen')
def handle(x, y, z, w=.12, vert=False):
    d = (0, 0, w / 2) if vert else (w / 2, 0, 0)
    a, b = [x - d[0], y, z - d[2]], [x + d[0], y, z + d[2]]
    tube('brass', bend([[a[0], y + .03, a[2]], a, b, [b[0], y + .03, b[2]]], .015, 4), .006, 6)
def door_front(mat, x0, x1, y, z0, z1, knob=None):
    box(mat, x0 + .004, x1 - .004, y - .02, y, z0 + .004, z1 - .004, .004)
    for q in ((x0 + .01, x0 + .06, z0 + .01, z1 - .01), (x1 - .06, x1 - .01, z0 + .01, z1 - .01), (x0 + .06, x1 - .06, z0 + .01, z0 + .06), (x0 + .06, x1 - .06, z1 - .06, z1 - .01)):
        box(mat, q[0], q[1], y - .03, y - .02, q[2], q[3], .004)
    if knob is not None: handle(knob, y - .055, (z0 + z1) / 2 if z1 - z0 < .3 else (z1 - .16 if z0 < 1 else z0 + .16), vert=z1 - z0 >= .3)
YB = IB
CZ = GF + .1
def base(x0, x1, drawers=False, doors=2, open_=False):
    y = YB - .58
    box('cab_dark', x0, x1, y + .06, YB, GF, CZ, 0)
    if open_:
        for q in ((x0, x0 + .02, y, YB, CZ, 1.14), (x1 - .02, x1, y, YB, CZ, 1.14), (x0, x1, y, YB, CZ, CZ + .02), (x0, x1, YB - .02, YB, CZ, 1.14)): box('cab_in', *q, .002)
        w = (x1 - x0) / 2
        for s, hx in ((1, x0), (-1, x1)):
            with at(hx, y, 0, -112 if s > 0 else 112): door_front('cabinet', *sorted((0, s * w)), 0, CZ, 1.13, s * (w - .05))
        return
    box('cabinet', x0, x1, y, YB, CZ, 1.14, .002)
    if drawers:
        for a, b in ((CZ, CZ + .3), (CZ + .3, CZ + .55), (CZ + .55, 1.13)): door_front('cabinet', x0, x1, y, a, b, (x0 + x1) / 2)
    else:
        w = (x1 - x0) / doors
        for i in range(doors): door_front('cabinet', x0 + i * w, x0 + (i + 1) * w, y, CZ, 1.13, x0 + i * w + (w - .06 if i == 0 and doors > 1 else .06))
base(-4.25, -3.2, doors=2); base(-3.2, -2.2, open_=True); base(-2.2, -1.72, drawers=True)
SX = -2.7
for a, b, c, d in holes(-4.27, -1.72, YB - .62, YB, [(SX - .33, SX + .33, YB - .5, YB - .12)]): box('counter', a, b, c, d, 1.14, 1.18, .004)
t = .012                                                      # sink
for q in ((SX - .33, SX - .33 + t), (SX + .33 - t, SX + .33)): box('steel', *q, YB - .5, YB - .12, .96, 1.185, .003)
for q in ((YB - .5, YB - .5 + t), (YB - .12 - t, YB - .12)): box('steel', SX - .33, SX + .33, *q, .96, 1.185, .003)
box('steel', SX - .33, SX + .33, YB - .5, YB - .12, .955, .967, 0); lathe('chrome', [(0, .002), (.04, .003), (.045, 0)], SX, YB - .31, .967, 16)
FY = YB - .07
tube('chrome', bend([[SX, FY, 1.18], [SX, FY, 1.5], [SX, FY - .1, 1.56], [SX, FY - .2, 1.5], [SX, FY - .2, 1.42]], .1, 7), .014, 12)
lathe('chrome', [(.035, 0), (.03, .02), (.02, .03), (.018, .08)], SX, FY, 1.18, 16)
for s in (-1, 1):
    lathe('chrome', [(.028, 0), (.022, .02), (.014, .03), (.014, .06), (.02, .065), (0, .07)], SX + s * .1, FY, 1.18, 14); cyl('chrome', (SX + s * .1, FY, 1.235), (SX + s * .155, FY - .02, 1.245), .007, n=8)
# trap under the sink
tube('pvc', bend([[SX, YB - .31, .955], [SX, YB - .31, .66], [SX + .12, YB - .31, .62], [SX + .12, YB - .31, .8], [SX + .12, YB - .1, .8]], .06, 6), .024, 12)
for z in (.9, .76): cyl('pvc_nut', (SX, YB - .31, z), (SX, YB - .31, z + .035), .036, n=12, smooth=False)
cyl('pvc_nut', (SX + .12, YB - .31, .7), (SX + .12, YB - .31, .735), .036, n=12, smooth=False)
lathe('bucket', [(0, 0), (.1, 0), (.13, .22), (.137, .22), (.137, .235), (.125, .235), (.095, .012), (0, .012)], SX - .02, YB - .36, CZ + .02, 24)
for x, m in ((SX - .33, 'bottle_a'), (SX - .24, 'bottle_b'), (SX + .33, 'bottle_c')): lathe(m, [(0, 0), (.035, 0), (.037, .14), (.015, .18), (.015, .22), (0, .22)], x, YB - .2, CZ + .02, 14)
# tiled splashback, upper cupboards, shelf
for i in range(17):
    for j in range(5):
        x, z = -4.24 + i * .152 + (j % 2) * .076, 1.185 + j * .076
        x1 = min(x + .148, -1.62)
        if x1 - x > .03 and z + .07 < 1.46 + .09 and not (x1 > -3.42 and x < -1.98 and z > 1.4): box('tile', x, x1, YB - .012, YB, z, z + .072, .003)
for x0, x1 in ((-4.25, -3.55), (-1.9, -1.2)):
    box('cabinet', x0, x1, YB - .33, YB, 1.85, 2.7, .003)
    for i in range(2): door_front('cabinet', x0 + i * .35, x0 + .35 * (i + 1), YB - .33, 1.85, 2.7, x0 + (.3 if i == 0 else .4))
    box('cabinet', x0 - .02, x1 + .02, YB - .36, YB, 2.7, 2.76, .012)
# range and hood
with at(-1.4, YB - .62, GF):
    box('enamel', -.31, .31, 0, .6, .06, .86, .01); box('iron', -.31, .31, -.01, .6, .86, .885, .006); box('enamel', -.31, .31, .54, .6, .88, 1.02, .01)
    box('black_glass', -.25, .25, -.012, 0, .26, .6, .006); tube('chrome', bend([[-.24, 0, .68], [-.24, -.05, .68], [.24, -.05, .68], [.24, 0, .68]], .02, 4), .009, 8)
    for x in (-.24, -.12, 0, .12, .24): cyl('chrome', (x, -.012, .79), (x, -.04, .79), .02, n=14)
    for x in (-.15, .15):
        for y in (.14, .4):
            for k in range(3):
                with at(x, y, .89, k * 60): box('iron', -.1, .1, -.006, .006, 0, .014, .002)
    lathe('copper', [(0, 0), (.1, 0), (.115, .03), (.115, .13), (.12, .135), (.108, .135), (.105, .02), (0, .015)], -.15, .4, .905, 24); tube('brass', [[-.15, .29, 1.02], [-.15, .1, 1.05]], .009, 8)
    lathe('kettle', [(0, 0), (.09, 0), (.105, .03), (.09, .11), (.04, .15), (.035, .155), (.012, .165), (.018, .185), (0, .19)], .15, .14, .905, 24)
    tube('kettle', bend([[.23, .14, .95], [.28, .14, 1.0], [.31, .14, 1.05]], .03, 4), .014, 8); tube('iron', bend([[.08, .14, 1.04], [.08, .14, 1.15], [.22, .14, 1.15], [.22, .14, 1.04]], .05, 5), .008, 8)
# fridge
with at(-.55, YB - .72, GF):
    soft('fridge', -.36, .36, .04, .7, .03, 1.95, .05, 3); box('cab_dark', -.345, .345, .02, .06, .05, 1.92, .004)
    soft('fridge', -.355, .355, -.03, .03, .06, 1.28, .025, 3); soft('fridge', -.355, .355, -.03, .03, 1.31, 1.92, .025, 3)
    for a, b in ((.75, 1.2), (1.4, 1.7)): tube('chrome', bend([[-.29, -.03, a], [-.29, -.08, a], [-.29, -.08, b], [-.29, -.03, b]], .03, 4), .011, 8)
    for x, z, c in ((.1, 1.6, 'paper'), (-.05, 1.1, 'paper'), (.16, 1.02, 'note')): box(c, x, x + .12, -.034, -.031, z, z + .15, 0)
# counter things
box('timber', -4.1, -3.75, YB - .1, YB - .07, 1.185, 1.6, .01)
for i, x in enumerate((-3.98, -3.86, -3.74)): lathe('ceramic', [(0, 0), (.05, 0), (.052, .13 - .02 * i), (.045, .14 - .02 * i), (0, .15 - .02 * i)], x, YB - .22, 1.18, 18)
lathe('ceramic', [(0, 0), (.05, 0), (.14, .07), (.145, .075), (.13, .072), (.04, .012), (0, .01)], -1.95, YB - .3, 1.18, 26)
for x, y in ((-1.98, .03), (-1.91, -.02), (-1.95, -.06)): ball('orange', x, YB - .3 + y, 1.245, .038, 12)
# table, chairs, pendant
def chair(x, y, t, seat='timber', z=GF):
    with at(x, y, z, t):
        for a, b in ((-.18, -.18), (.18, -.18)): cyl('chair', (a * 1.08, b * 1.08, 0), (a, b, .44), .013, .017, 10)
        for a in (-.18, .18):
            tube('chair', bend([[a * 1.1, .21, 0], [a, .18, .45], [a * 1.02, .25, .92]], .2, 6), .016, 8)
        soft('chair', -.215, .215, -.215, .2, .43, .47, .018, 2)
        for z2 in (.62, .74, .86): soft('chair', -.19, .19, .2 + (z2 - .45) * .14, .225 + (z2 - .45) * .14, z2, z2 + .06, .012, 2)
        for b in (-.17, .17): cyl('chair', (-.18, b, .2), (.18, b, .2), .009, n=8)
TX, TY = -2.55, -.9
lathe('oak', [(0, .70), (.6, .70), (.62, .715), (.62, .735), (.6, .75), (0, .75)], TX, TY, GF, 44)
lathe('oak', [(.26, 0), (.25, .03), (.08, .07), (.05, .14), (.055, .4), (.045, .5), (.1, .68), (.2, .7)], TX, TY, GF, 24)
chair(TX - .75, TY - .1, 95); chair(TX + .78, TY + .05, -88); chair(TX - .62, TY + .74, 40)
lathe('ceramic', [(0, 0), (.06, 0), (.15, .08), (.155, .085), (.14, .08), (.05, .012), (0, .01)], TX, TY, GF + .75, 28)
for a in range(5): ball(('orange', 'lemon')[a % 2], TX + .07 * math.cos(a * 1.26), TY + .07 * math.sin(a * 1.26), GF + .81, .04, 12)
for a, s in ((200, 1), (-10, 1)):
    x, y = TX + .4 * math.cos(math.radians(a)), TY + .4 * math.sin(math.radians(a))
    lathe('ceramic', [(0, 0), (.03, 0), (.038, .08), (.034, .08), (.027, .01), (0, .008)], x, y, GF + .75, 16)
cyl('iron', (TX, TY, GC), (TX, TY, 2.22), .005, n=6); lathe('iron', [(.05, 0), (.05, .02), (0, .025)], TX, TY, GC - .025, 16)
lathe('shade', [(.2, 0), (.19, .03), (.12, .13), (.04, .18), (.02, .22), (0, .22)], TX, TY, 2.02, 32); ball('bulb', TX, TY, 2.07, .045, 12)
with at(0, 0, 0): box('rug_b', -3.35, -2.0, 1.95, 2.55, GF, GF + .012, .004)

# ------------------------------------------------------------------ living
use('living')
box('rug_a', 1.0, 3.7, -2.5, .7, GF, GF + .014, .005); box('rug_c', 1.12, 3.58, -2.38, .58, GF + .01, GF + .0155, 0)
with at(.62, -.75, GF, -90):                                  # sofa with its back to the kitchen wall
    soft('sofa', -1.05, 1.05, -.42, .42, .12, .34, .05, 3); soft('sofa', -1.05, 1.05, .2, .44, .2, .82, .1, 3)
    for s in (-1, 1): soft('sofa', *sorted((s * 1.05, s * .86)), -.44, .4, .14, .6, .08, 3)
    for a, b in ((-.85, 0), (0, .85)):
        soft('sofa', a + .005, b - .005, -.45, .22, .33, .48, .06, 3, puff=.05); soft('sofa', a + .01, b - .01, .1, .28, .46, .84, .08, 3, puff=.05)
    for x, c, t in ((-.62, 'cushion_a', 12), (-.35, 'cushion_b', -8), (.66, 'cushion_a', -14)):
        with at(x, .06, .47, t, -18): soft(c, -.2, .2, -.07, .07, 0, .38, .07, 3, puff=.12)
    for x in (-.95, .95):
        for y in (-.36, .36): cyl('oak', (x, y, 0), (x, y, .13), .018, .026, 10)
    soft('throw', .84, 1.08, -.46, .1, .59, .625, .015, 3, noise=.004); soft('throw', 1.045, 1.075, -.44, .08, .3, .61, .012, 3, noise=.004)
with at(2.05, -.8, GF):                                       # coffee table
    soft('oak', -.32, .32, -.6, .6, .36, .4, .018, 2); box('oak', -.28, .28, -.54, .54, .12, .14, .006)
    for x in (-.26, .26):
        for y in (-.52, .52): cyl('oak', (x * 1.05, y * 1.02, 0), (x, y, .37), .014, .02, 10)
    for i, c in enumerate(('book_a', 'book_c', 'book_b')):
        with at(.02, .26, .4 + i * .03, 6 * i): box(c, -.11, .11, -.15, .15, 0, .028, .003)
    lathe('ceramic', [(0, 0), (.03, 0), (.037, .08), (.033, .08), (.026, .01), (0, .01)], -.1, -.15, .4, 16)
with at(3.35, -2.0, GF, 145):                                 # armchair
    soft('armchair', -.38, .38, -.36, .36, .16, .36, .06, 3); soft('armchair', -.3, .3, -.38, .26, .34, .47, .06, 3, puff=.05); soft('armchair', -.38, .38, .2, .42, .2, .95, .1, 3)
    for s in (-1, 1): soft('armchair', *sorted((s * .42, s * .28)), -.38, .36, .2, .62, .07, 3)
    for x in (-.3, .3):
        for y in (-.28, .32): cyl('oak', (x * 1.06, y * 1.06, 0), (x, y, .17), .014, .02, 10)
def lamp(x, y, z, h, r):
    lathe('brass', [(0, 0), (.13, 0), (.13, .015), (.03, .03), (.011, .05), (.011, h), (0, h)], x, y, z, 24)
    lathe('shade', [(r, 0), (r * .72, r * 1.35)], x, y, z + h - .04, 32); ball('bulb', x, y, z + h + .06, .04, 10)
lamp(.5, .8, GF, 1.35, .2)
def bookcase(x, w, h, z=GF):
    with at(x, YB - .3, z):
        for q in ((0, .025, 0, h), (w - .025, w, 0, h), (0, w, h - .025, h), (0, w, .05, .075)): box('oak', q[0], q[1], 0, .3, q[2], q[3], .004)
        box('oak', 0, w, .28, .3, 0, h, 0)
        n = 5
        for i in range(n):
            zz = .075 + i * (h - .1) / n
            if i: box('oak', 0, w, 0, .29, zz - .02, zz, .003)
            u = .035
            while u < w - .07:
                if R() < .1: u += rr(.04, .12); continue
                t, hh = rr(.018, .045), rr(.19, .27)
                if u + t > w - .03: break
                lean = 0 if R() < .88 else 7
                with at(u, .05 + rr(0, .03), zz): box(random.choice(['book_a', 'book_b', 'book_c', 'book_d', 'paper']), 0, t, 0, .19, 0, hh, .002)
                u += t + .002
bookcase(.14, .95, 2.05)
with at(1.35, YB, GF):                                        # hall door
    box('trim', -.08, 0, -.03, 0, 0, 2.12, .006); box('trim', .85, .93, -.03, 0, 0, 2.12, .006); box('trim', -.1, .95, -.035, 0, 2.05, 2.15, .008)
    box('door_in', 0, .85, -.015, 0, .01, 2.05, .002)
    for x0, x1 in ((.1, .39), (.46, .75)):
        for z0, z1 in ((.18, .8), (.95, 1.9)): box('door_in', x0, x1, -.027, -.013, z0, z1, .008)
    ball('brass', .77, -.06, 1.0, .028, 14); cyl('brass', (.77, -.02, 1), (.77, -.06, 1), .01, n=8)
def radiator(x0, x1, y, z, name='radiator'):
    n = round((x1 - x0) / .075)
    for i in range(n):
        x = x0 + i * .075
        for d in (0, .075): tube(name, [[x, y - d, z + .1], [x, y - d, z + .72]], .021, 8)
        for zz in (z + .13, z + .69): soft(name, x - .036, x + .036, y - .105, y + .03, zz - .035, zz + .035, .03, 2)
    for x in (x0, x1 - .075): box(name, x - .02, x + .02, y - .09, y + .02, z, z + .11, .008)
    cyl('brass', (x0 - .04, y - .04, z + .13), (x0 - .13, y - .04, z + .13), .014, n=10); lathe('chrome', [(0, 0), (.022, 0), (.026, .02), (.024, .07), (0, .075)], x0 - .13, y - .04, z + .14, 14)
use('radiator'); radiator(2.45, 3.55, YB - .1, GF); radiator(2.45, 3.55, YB - .1, UF)
use('living')
def frame_pic(x, z, w, h, mat, y=YB, m='oak'):
    box(m, x - w / 2, x + w / 2, y - .03, y, z - h / 2, z + h / 2, .006); box('paper', x - w / 2 + .025, x + w / 2 - .025, y - .033, y - .02, z - h / 2 + .025, z + h / 2 - .025, 0)
    k = .22; box(mat, x - w * (.5 - k), x + w * (.5 - k), y - .035, y - .03, z - h * (.5 - k), z + h * (.5 - k), 0)
frame_pic(1.77, 2.62, .5, .26, 'art_a')
with at(.09, -.75, 0, 90): frame_pic(-.45, 1.95, .62, .8, 'art_b', 0); frame_pic(.4, 1.95, .62, .8, 'art_a', 0)
def plant(x, y, z, s=1, n=13):
    lathe('terracotta', [(0, 0), (.11 * s, 0), (.15 * s, .24 * s), (.165 * s, .24 * s), (.165 * s, .29 * s), (.14 * s, .29 * s), (.13 * s, .24 * s), (0, .23 * s)], x, y, z, 24)
    for i in range(n):
        a, L, up = i * 2.4 + rr(-.2, .2), s * rr(.35, .6), rr(.5, 1.3)
        base_ = np.array([x, y, z + .24 * s]); d = np.array([math.cos(a), math.sin(a), 0]); q = np.array([-d[1], d[0], 0])
        v, f = [], []
        for k in range(8):
            t = k / 7
            p = base_ + d * L * t + np.array([0, 0, L * up * (1.6 * t - 1.1 * t * t)])
            w = s * .075 * math.sin(math.pi * min(1, t * 1.02 + .02)) ** .8
            v += [p - q * w + [0, 0, w * .35], p, p + q * w + [0, 0, w * .35]]
        for k in range(7):
            for j in (0, 1): f.append([3 * k + j, 3 * k + j + 1, 3 * k + j + 4, 3 * k + j + 3])
        add('leaf', v, f, True)
plant(3.9, 1.2, GF, 1.5, 17); plant(.62, YB - .15, GF + 2.05, .7, 11)
with at(3.98, -.2, GF): box('oak', -.2, .2, -.2, .2, .48, .5, .005); [cyl('oak', (a, b, 0), (a, b, .48), .012, n=8) for a in (-.17, .17) for b in (-.17, .17)]

# ---------------------------------------------------------------- bathroom
use('bath')
for j in range(8):                                            # wainscot tiles
    z = UF + j * .151
    for i in range(25):
        x = -IX + .002 + i * .1505
        if x + .148 < -.56 and not (j == 7): box('tile_bath', x, x + .148, IB - .014, IB, z, z + .148, .004)
    for i in range(45):
        y = F + i * .1505
        if y + .148 < IB: box('tile_bath', -IX, -IX + .014, y, y + .148, z, z + .148, .004) if j < 7 else None
box('tile_cap', -IX, -.56, IB - .03, IB, UF + 1.057, UF + 1.1, .008); box('tile_cap', -IX, -IX + .03, F, IB, UF + 1.057, UF + 1.1, .008)
with at(-3.25, .55, UF, 0):                                   # claw-foot tub
    n, L = 40, [(.30, .16), (.36, .2), (.40, .36), (.415, .56), (.44, .585), (.445, .6), (.42, .605), (.395, .56), (.37, .36), (.3, .25), (0, .24)]
    v, f = [], []
    for r, h in [(0, .155)] + L:
        for i in range(n):
            a = 2 * math.pi * i / n; c, s = math.cos(a), math.sin(a)
            v.append([(r + .42 * (r > 0)) * c if r else 0, r * s, h + (.07 * max(0, -c) ** 2 if h > .5 else 0)])
    for k in range(len(L)): f += [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for i in range(n)]
    add('porcelain', v, f, True)
    for x in (-.5, .5):
        for y in (-.24, .24): tube('brass', bend([[x * .95, y, .2], [x, y * 1.1, .1], [x * 1.06, y * 1.3, .0]], .06, 5), .022, 8, radii=None)
    # riser, shower ring and curtain
    tube('chrome', bend([[.62, -.06, 0], [.62, -.06, .78], [.72, -.06, .78]], .04, 5), .011, 10); tube('chrome', bend([[.62, .06, 0], [.62, .06, .78], [.72, .06, .78]], .04, 5), .011, 10)
    tube('chrome', bend([[.72, 0, .7], [.72, 0, 1.98], [.28, 0, 2.06], [.28, 0, 1.97]], .14, 8), .012, 12); box('chrome', .68, .75, -.12, .12, .74, .8, .012)
    lathe('chrome', [(0, .02), (.105, 0), (.11, .012), (.03, .04), (.012, .07)], .28, 0, 1.9, 28)
    tube('chrome', bend([[.72, 0, .77], [.6, 0, .77], [.56, 0, .7]], .04, 5), .014, 10)
    ring = [[.66 * math.cos(t), .4 * math.sin(t), 1.86] for t in np.linspace(0, 2 * math.pi, 41)]
    tube('chrome', ring, .009, 8, cap=False)
    for x in (-.6, .6): cyl('chrome', (x, 0, 1.86), (x, 0, UC - UF), .006, n=8)
    v, f = [], []
    m = 46
    for i in range(m + 1):
        t = math.radians(120 + 88 * i / m); k = 1 + .045 * math.sin(i * 1.5)
        v += [[.66 * k * math.cos(t), .4 * k * math.sin(t), 1.84], [.68 * k * math.cos(t), .42 * k * math.sin(t), .5]]
    add('shower_curtain', v, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(m)], True)
with at(-1.1, IB - .02, UF):                                  # toilet
    soft('porcelain', -.21, .21, -.2, 0, .4, .78, .035, 3); soft('porcelain', -.22, .22, -.21, .005, .77, .81, .015, 2)
    cyl('chrome', (0, -.1, .81), (0, -.1, .822), .022, n=14)
    n, v, f = 28, [], []
    P = [(.11, .0, .02), (.105, .05, .02), (.1, .16, .0), (.15, .3, -.03), (.185, .38, -.05), (.19, .4, -.05), (.15, .4, -.05), (.12, .3, -.04), (0, .26, -.03)]
    for r, h, o in P:
        for i in range(n):
            a = 2 * math.pi * i / n; v.append([r * math.cos(a), -.42 + o + r * 1.28 * math.sin(a), h])
    for k in range(len(P) - 1): f += [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for i in range(n)]
    add('porcelain', v, f, True)
    soft('porcelain', -.13, .13, -.36, -.12, .05, .4, .05, 2)
    v = [[.2 * math.cos(a) , -.47 + .25 * math.sin(a), h] for h in (.405, .43) for a in np.linspace(0, 2 * math.pi, 28, endpoint=False)]
    add('seat', v, [[i, (i + 1) % 28, 28 + (i + 1) % 28, 28 + i] for i in range(28)] + [list(range(28, 56))])
    lathe('chrome', [(.035, 0), (.035, .02)], .32, -.03, .7, 12); cyl('paper', (.27, -.09, .7), (.39, -.09, .7), .05, n=18)
with at(-2.2, IB, UF):                                        # basin and mirror cabinet
    lathe('porcelain', [(.13, 0), (.1, .06), (.07, .2), (.075, .6), (.12, .7)], 0, -.24, 0, 24)
    n, v, f = 32, [], []
    for r, h in ((.1, .68), (.2, .74), (.28, .82), (.29, .85), (.27, .855), (.2, .8), (.12, .75), (0, .74)):
        for i in range(n):
            a = 2 * math.pi * i / n; v.append([r * 1.12 * math.cos(a), max(-.27, 0) + -.25 + r * .86 * math.sin(a), h])
    for k in range(7): f += [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for i in range(n)]
    add('porcelain', v, f, True); soft('porcelain', -.27, .27, -.1, -.005, .78, .87, .02, 2)
    tube('chrome', bend([[0, -.06, .86], [0, -.06, .98], [0, -.18, .97], [0, -.18, .93]], .04, 5), .012, 10)
    for x in (-.11, .11): lathe('chrome', [(.022, 0), (.014, .03), (.024, .04), (.02, .055), (0, .06)], x, -.06, .865, 12)
    box('oak', -.3, .3, -.13, 0, 1.24, 1.95, .008); box('mirror', -.27, .27, -.134, -.13, 1.27, 1.92, 0)
    for s in (-1, 1): lathe('shade', [(.05, 0), (.035, .11), (0, .115)], s * .42, -.1, 1.62, 18); cyl('brass', (s * .42, 0, 1.6), (s * .42, -.1, 1.6), .01, n=8); ball('bulb', s * .42, -.1, 1.66, .025, 8)
    for x, m in ((.2, 'bottle_b'),): lathe(m, [(0, 0), (.022, 0), (.022, .08), (.008, .1), (.008, .12), (0, .12)], x, -.07, .87, 12)
soft('mat', -3.0, -2.2, -.35, .05, UF, UF + .025, .012, 2, noise=.002)
with at(-.575, 1.5, UF, 90):                                 # towel rail on the partition
    for z in (.6, .85, 1.1, 1.35): cyl('chrome', (-.3, .045, z), (.3, .045, z), .011, n=10)
    for x in (-.3, .3): cyl('chrome', (x, .045, .5), (x, .045, 1.42), .013, n=10)
    soft('towel', -.24, .1, .02, .075, .86, 1.36, .015, 3, noise=.003)
with at(-3.9, -1.7, UF, 0):                                  # stool with towels
    lathe('oak', [(0, .42), (.17, .42), (.175, .44), (.17, .46), (0, .46)], 0, 0, 0, 24)
    for a in range(3): cyl('oak', (.19 * math.cos(a * 2.1), .19 * math.sin(a * 2.1), 0), (.12 * math.cos(a * 2.1), .12 * math.sin(a * 2.1), .43), .012, .015, 8)
    for i, c in enumerate(('towel', 'cushion_b', 'towel')): soft(c, -.13, .13, -.1, .1, .46 + i * .055, .515 + i * .055, .025, 2)
plant(-3.98, 2.9, UF, .9, 12)
cyl('iron', (-2.4, -.8, UC), (-2.4, -.8, UC - .06), .06, n=20); ball('globe', -2.4, -.8, UC - .15, .12, 20)

# ----------------------------------------------------------------- bedroom
use('bed')
with at(1.12, 1.95, UF):
    for s in (-1, 1): box('oak', *sorted((s * .84, s * .79)), -1.05, 1.02, .2, .36, .01)
    box('oak', -.84, .84, -1.08, -1.03, .12, .5, .015); box('oak', -.88, .88, 1.22, 1.28, 0, 1.15, .02)
    for i in range(6): box('oak', -.8 + i * .275, -.8 + i * .275 + .24, 1.2, 1.225, .5, 1.08, .008)
    for x in (-.8, .8): cyl('oak', (x, -1.05, 0), (x, -1.05, .14), .02, .03, 10)
    soft('sheet', -.78, .78, -1.02, 1.2, .3, .54, .07, 3); soft('duvet', -.86, .86, -1.07, .52, .46, .62, .07, 5, noise=.009)
    for s in (-1, 1): soft('duvet', *sorted((s * .885, s * .83)), -1.02, .5, .24, .58, .025, 3, noise=.008)
    soft('duvet', -.8, .8, -1.1, -1.05, .3, .6, .02, 3, noise=.006); soft('sheet', -.86, .86, .34, .62, .56, .645, .035, 3, noise=.005)
    for x, c in ((-.4, 'sheet'), (.4, 'sheet')):
        with at(x, .93, .56, 0, 28): soft(c, -.33, .33, -.09, .09, 0, .42, .085, 3, puff=.12)
    with at(.02, .72, .56, 4, 34): soft('cushion_a', -.2, .2, -.07, .07, 0, .34, .06, 3, puff=.12)
    soft('throw', -.87, .87, -.95, -.45, .6, .64, .02, 4, noise=.007)
for x in (2.2,):
    with at(x, 2.95, UF):
        box('oak', -.2, .2, -.18, .2, .12, .5, .008); box('oak', -.22, .22, -.2, .21, .5, .525, .006)
        for z in (.15, .33): box('oak', -.18, .18, -.195, -.18, z, z + .155, .005); ball('brass', 0, -.21, z + .08, .013, 10)
        for a in (-.17, .17):
            for b in (-.15, .17): cyl('oak', (a, b, 0), (a, b, .13), .013, .018, 8)
lathe('ceramic', [(0, 0), (.07, 0), (.1, .08), (.06, .2), (.015, .24), (.012, .3), (0, .3)], 2.2, 2.95, UF + .525, 24); lathe('shade', [(.15, 0), (.1, .2)], 2.2, 2.95, UF + .79, 28); ball('bulb', 2.2, 2.95, UF + .87, .035, 10)
box('rug_b', .0, 2.6, -.4, 1.3, UF, UF + .014, .005)
with at(-.11, 1.2, UF, 90):                                   # wardrobe against the bathroom wall
    box('wardrobe', -.75, .75, -.32, .28, .08, 1.95, .008); box('wardrobe', -.79, .79, -.36, .3, 1.95, 2.02, .014); box('wardrobe', -.77, .77, -.34, .29, 0, .1, .008)
    for i in range(2):
        door_front('wardrobe', -.75 + i * .75, i * .75, -.32, .1, 1.94); ball('brass', (-.04, .04)[i], -.37, 1.0, .014, 10)
with at(3.55, -1.9, UF, 200):
    soft('armchair', -.32, .32, -.3, .3, .3, .44, .06, 3, puff=.04); soft('armchair', -.32, .32, .18, .32, .36, .92, .06, 3, puff=.04)
    for x in (-.28, .28):
        for y in (-.26, .28): cyl('oak', (x * 1.1, y * 1.1, 0), (x, y, .32), .013, .018, 8)
with at(1.12, 0, 0): frame_pic(0, UF + 1.75, .9, .6, 'art_b')
plant(4.0, 2.95, UF, .8, 12)
box('oak', 2.9, 4.0, -.9, -.86, UF + 0, UF + 0.001, 0)

# ---------------------------------------------------------------- basement
use('basement')
for a, b, c, d in ((-W, W, 3.2, 3.5), ): box('block', a, b, c - .02, d, BF, 0, 0)
for s in (-1, 1): box('block', *sorted((s * W, s * (W - .3))), F, 3.2, BF, 0, 0)
box('concrete', -W - .2, W + .2, F - .015, 3.7, BF - .22, BF, 0); box('gravel', -W - .2, W + .2, F - .01, 3.7, BF - .36, BF - .22, 0)
box('ceiling_b', -W + .3, W - .3, F + .02, 3.2, .0, .03, 0)
HX, HY = 1.35, -2.1                                           # water heater
lathe('heater', [(0, .1), (.27, .1), (.29, .115), (.29, 1.52), (.275, 1.57), (.12, 1.61), (0, 1.615)], HX, HY, BF, 40)
for z in (.13, .5, 1.5): lathe('heater_band', [(.292, z), (.294, z + .004), (.294, z + .016), (.292, z + .02)], HX, HY, BF, 40)
for a in range(3): t = a * 2.09 + .5; cyl('iron', (HX + .2 * math.cos(t), HY + .2 * math.sin(t), BF), (HX + .2 * math.cos(t), HY + .2 * math.sin(t), BF + .11), .02, n=8)
with at(HX, HY, BF):
    box('heater_panel', -.1, .1, -.315, -.26, .2, .42, .008); box('black_glass', -.05, .05, -.32, -.314, .3, .36, 0); cyl('iron', (.05, -.315, .25), (.05, -.34, .25), .022, n=16)
    box('label', -.09, .09, -.294, -.288, .85, 1.12, 0); cyl('brass', (-.0, -.28, .16), (0, -.35, .16), .012, n=8); lathe('dial', [(0, 0), (.03, 0)], .17, -.27, .24, 8)
tube('galv', bend([[HX, HY, -.69], [HX, HY, -.42], [HX + .5, 1.15, -.3], [4.2, 1.15, -.22]], .12, 6), .062, 14)
with at(2.65, -1.9, BF):                                      # boiler
    box('boiler', -.31, .31, -.3, .3, .1, 1.12, .014); box('boiler_dark', -.27, .27, -.315, -.29, .16, .52, .008); box('black_glass', -.18, .18, -.312, -.3, .84, 1.0, .004)
    for i in range(7): box('iron', -.2, .2, -.32, -.31, .2 + i * .04, .215 + i * .04, 0)
    for x in (-.06, .06): cyl('chrome', (x, -.312, .92), (x, -.33, .92), .035, n=20)
    for x in (-.25, .25): box('iron', x - .04, x + .04, -.27, .27, 0, .1, .005)
tube('galv', bend([[2.75, -1.7, BF + 1.12], [2.75, -1.7, -.55], [2.75, 1.15, -.3], [3.0, 1.15, -.24]], .12, 6), .055, 14)
soft('tank_red', 3.32, 3.62, -2.1, -1.8, -1.15, -.72, .14, 5); cyl('copper', (3.47, -1.95, -.72), (3.47, -1.95, -.32), .012, n=10)   # expansion tank
with at(-3.75, 2.75, BF):                                     # washer, dryer, tub sink
    for x in (0, .72):
        soft('appliance', x - .32, x + .32, -.32, .32, .02, .88, .025, 2); lathe('chrome', [(.17, 0), (.21, .0), (.215, .02), (.17, .03)], 0, 0, 0, 4) if False else None
        with at(x, -.325, .45, 0, 90): lathe('chrome', [(.155, 0), (.2, 0), (.2, .02), (.155, .035)], 0, 0, 0, 36); lathe('black_glass', [(0, .05), (.09, .045), (.155, .02)], 0, 0, 0, 36)
        box('boiler_dark', x - .29, x + .29, -.33, -.31, .74, .85, .004); cyl('chrome', (x + .18, -.33, .795), (x + .18, -.355, .795), .028, n=18)
    with at(1.6, 0, 0):
        for q in ((-.3, .3, -.28, -.255), (-.3, .3, .255, .28), (-.3, -.275, -.28, .28), (.275, .3, -.28, .28)): box('sink_tub', *q, .55, .9, .01)
        box('sink_tub', -.3, .3, -.28, .28, .54, .57, .01)
        for a in (-.26, .26):
            for b in (-.24, .24): cyl('steel', (a, b, 0), (a, b, .56), .015, n=8)
        tube('chrome', bend([[0, .24, .9], [0, .24, 1.12], [0, .05, 1.12], [0, .05, 1.04]], .06, 6), .012, 10)
    box('timber', -.42, 1.12, -.02, .3, 1.35, 1.375, .004)
    for i, m in enumerate(('bottle_a', 'paper', 'bottle_c', 'bucket', 'bottle_b')): soft(m, -.3 + i * .27, -.12 + i * .27, .05, .22, 1.375, 1.6 - .03 * (i % 3), .02, 2)
with at(-4.15, -1.2, BF, 90):                                 # shelving with paint and tools
    for x in (-1, 0, 1):
        for y in (-.02, -.36): box('galv', x - .018, x + .018, y - .018, y + .018, 0, 1.75, 0)
    for z in (.2, .7, 1.2, 1.72): box('timber', -1.02, 1.02, -.39, .01, z, z + .025, .004)
    for z in (.225, .725, 1.225):
        x = -.92
        while x < .85:
            k = R()
            if k < .5:
                m = random.choice(['paint_a', 'paint_b', 'paint_c', 'galv']); lathe('galv', [(0, 0), (.085, 0), (.085, .19), (.09, .195), (0, .195)], x + .09, -.19, z, 20); lathe(m, [(.0865, .03), (.0865, .16)], x + .09, -.19, z, 20); x += .21
            elif k < .8: carton(x + .17, -.19, z, .3, .28, rr(.18, .3)); x += .36
            else: x += .12
for i in range(9): box('timber', -1.4 + i * .24, -1.15 + i * .24, 2.25, 3.1, BF + .02 + i * .255, BF + .06 + i * .255, .004)   # stairs
for y in (2.25, 3.07): slab('timber', [(-1.45, BF), (-1.15, BF), (.98, -.02), (.68, -.02)], y, y + .04)
box('panel', 4.12, 4.2, .1, .5, -1.35, -.65, .01)
cyl('iron', (-1.9, -1.2, 0), (-1.9, -1.2, -.28), .005, n=6); lathe('iron', [(.17, 0), (.05, .08), (.03, .12), (0, .12)], -1.9, -1.2, -.42, 24); ball('bulb', -1.9, -1.2, -.42, .045, 12)
cyl('iron', (2.0, -1.0, 0), (2.0, -1.0, -.1), .005, n=6); ball('bulb', 2.0, -1.0, -.14, .045, 12)
with at(-2.6, -2.5, BF, 20):                                  # toolbox
    box('tank_red', -.25, .25, -.12, .12, 0, .2, .012); box('tank_red', -.255, .255, -.125, .125, .2, .25, .015); tube('chrome', bend([[-.12, 0, .25], [-.12, 0, .31], [.12, 0, .31], [.12, 0, .25]], .03, 4), .009, 8)

# ---------------------------------------------------------------- pipework
flows = {}
def pipe(name, pts, r, mat, flow, collars=True, order=0):
    p = bend(pts, max(.05, r * 3), 6)
    use('pipes'); tube(mat, p, r, 14)
    if collars:
        for a, b, c in zip(pts, pts[1:], pts[2:]):
            a, b, c = (np.array(q, float) for q in (a, b, c))
            for q in (a, c):
                d = q - b; L = np.linalg.norm(d)
                if L > r * 7: d /= L; cyl(mat, b + d * r * 3, b + d * r * 4.6, r * 1.28, n=14)
    flows[name] = {'kind': flow, 'r': r, 'order': order, 'pts': [[round(float(v), 3) for v in (q[0], q[2], -q[1])] for q in p]}
P0, P1 = -3.46, -3.36
FY2 = 2.95
pipe('main', [(8.5, P0, -1.2), (3.3, P0, -1.2), (3.3, P0, -.22), (-.3, P0, -.22)], .024, 'copper', 'cold', order=0)
pipe('heater_in', [(1.22, P0, -.22), (1.22, HY, -.22), (1.22, HY, -.7)], .017, 'copper', 'cold', order=1)
pipe('cold_up', [(-.3, P0, -.22), (-.3, P0, 3.08), (-3.75, P0, 3.08), (-3.75, .5, 3.08)], .019, 'copper', 'cold', order=1)
pipe('hot', [(1.5, HY, -.7), (1.5, HY, -.1), (1.5, P1, -.1), (-.42, P1, -.1), (-.42, P1, 3.0), (-3.5, P1, 3.0), (-3.5, .5, 3.0)], .019, 'copper', 'hot', order=2)
pipe('kitchen_cold', [(-.3, P0, .2), (-2.62, P0, .2), (-2.62, FY2, .2), (-2.62, FY2 + .15, .62), (-2.62, FY2 + .15, 1.12)], .013, 'copper', 'cold', order=2)
pipe('kitchen_hot', [(-.42, P1, .13), (-2.82, P1, .13), (-2.82, FY2, .13), (-2.82, FY2 + .15, .62), (-2.82, FY2 + .15, 1.12)], .013, 'copper', 'hot', order=3)
pipe('basin_cold', [(-2.05, P0, 3.08), (-2.05, FY2 + .1, 3.08), (-2.05, FY2 + .1, 3.9)], .012, 'copper', 'cold', order=3)
pipe('basin_hot', [(-2.35, P1, 3.0), (-2.35, FY2 + .1, 3.0), (-2.35, FY2 + .1, 3.9)], .012, 'copper', 'hot', order=3)
pipe('toilet_cold', [(-1.32, P0, 3.08), (-1.32, FY2 + .15, 3.08), (-1.32, FY2 + .15, 3.7)], .012, 'copper', 'cold', order=3)
pipe('heat_out', [(2.52, -1.9, BF + 1.12), (2.52, -1.9, -.34), (2.52, P1, -.34), (4.08, P1, -.34), (4.08, P1, 3.08), (2.35, P1, 3.08), (2.35, YB - .14, 3.08), (2.35, YB - .14, 3.33)], .017, 'copper', 'heat', order=2)
pipe('heat_living', [(4.08, P1, .17), (2.35, P1, .17), (2.35, YB - .14, .17), (2.35, YB - .14, .43)], .015, 'copper', 'heat', order=3)
pipe('stack', [(-.7, P1, 9.35), (-.7, P1, -2.02), (.2, P1, -2.09), (4.3, P0, -2.3), (7.35, P0, -2.5)], .052, 'pvc', 'waste', order=4)
pipe('kitchen_waste', [(SX + .12, YB - .1, .8), (SX + .12, YB - .1, .12), (SX + .12, P1 + .05, .08), (-.7, P1, -.02)], .026, 'pvc', 'waste', order=4)
pipe('bath_waste', [(-3.4, .5, 3.0), (-3.4, P1 + .1, 2.98), (-.7, P1, 2.94)], .028, 'pvc', 'waste', order=4)
use('pipes')
for x, y, z in ((1.22, P0, -.22), (-.3, P0, .2), (-2.05, P0, 3.08), (-1.32, P0, 3.08)): cyl('copper', (x - .05, y, z), (x + .05, y, z), .029, n=14)
for z in np.arange(-1.7, 5.6, 1.25): cyl('pvc_nut', (-.7, P1, z), (-.7, P1, z + .07), .062, n=20)
for x, z in ((.2, 2.0), (-.3, 1.0), (-.3, 2.4), (-.42, 1.0), (-.42, 2.4)): pass
lathe('brass', [(0, -.06), (.04, -.06), (.045, -.03), (.045, .03), (.04, .06), (0, .06)], 3.62, P0, -1.2, 16)      # meter
lathe('chrome', [(.062, 0), (.066, .01), (.066, .05), (.05, .06), (0, .062)], 3.62, P0, -1.15, 24)
cyl('brass', (3.98, P0, -1.2), (4.12, P0, -1.2), .036, n=8, smooth=False); cyl('brass', (4.05, P0, -1.2), (4.05, P0 - .075, -1.2), .02, n=12)
use('valve')                                                  # drawn around its own axis so the page can turn it
lathe('valve', [(.0, .0), (.02, 0), (.02, .02), (0, .02)], 0, 0, 0, 14)
ring = [[.075 * math.cos(t), .075 * math.sin(t), .012] for t in np.linspace(0, 2 * math.pi, 37)]
tube('valve', ring, .0105, 10, cap=False)
for a in range(5): t = a * 2 * math.pi / 5; cyl('valve', (0, 0, .012), (.074 * math.cos(t), .074 * math.sin(t), .012), .007, n=8)

# ------------------------------------------------------------------ ground
GX, GB, GZ = 8.6, 5.6, -3.7
def earth(x0, x1, y0, y1, face):
    for (a, b, m) in ((GZ, -1.55, 'clay'), (-1.55, -.28, 'soil'), (-.28, -.035, 'topsoil')): box(m, x0, x1, y0, y1, a, b, 0)
def lawn(x0, x1, y0, y1, bump=.03):
    nx, ny = max(2, int((x1 - x0) / .22)), max(2, int((y1 - y0) / .22))
    v = []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny
            e = min(1, 4 * min(i / nx, 1 - i / nx, j / ny, 1 - j / ny))
            v.append([x, y, .0 + bump * e * (1.6 + math.sin(x * 1.7 + y) + math.sin(y * 2.3 - x * .8)) * .8])
    add('lawn', v, [[j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i] for j in range(ny) for i in range(nx)], True)
    for a, b, c, d in ((x0, x1, y0, y0 + .01), (x0, x1, y1 - .01, y1), (x0, x0 + .01, y0, y1), (x1 - .01, x1, y0, y1)): box('lawn', a, b, c, d, -.06, .0, 0)
use('ground')
E0 = F + .06                                                  # cut face sits just behind the buried pipes
earth(-GX, -W, E0, GB, 0); earth(W, GX, E0, GB, 0); earth(-W, W, B, GB, 0); box('clay', -W, W, E0, B, GZ, BF - .36, 0)
lawn(-GX, -W, F, GB); lawn(W, GX, F, GB); lawn(-W, W, B, GB)
for i in range(110):                                          # stones in the cut face
    x = rr(-GX + .2, GX - .2); z = rr(GZ + .15, -.35)
    if -W - .35 < x < W + .35 and z > BF - .5 or (x > 4 and (abs(z + 1.2) < .16 or abs(z + 2.35) < .3)): continue
    r = rr(.03, .1) * (1.4 if z < -1.55 else 1); ball('stone', x, E0 + r * .45, z, r, 8, (1.3, .8, .85), .12)
with at(7.35, E0 - .02, -2.75):                                      # street sewer
    for s in (0,):
        n = 36
        v = [[r * math.cos(t), y, r * math.sin(t)] for r, y in ((.46, -.03), (.36, -.03), (.36, 1.2), (.46, 1.2)) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
        add('concrete', v, [[k * n + i, k * n + (i + 1) % n, ((k + 1) % 4) * n + (i + 1) % n, ((k + 1) % 4) * n + i] for k in range(4) for i in range(n)], True)
        add('sewer_dark', [[.36 * math.cos(t), -.005, .36 * math.sin(t)] for t in np.linspace(0, 2 * math.pi, n, endpoint=False)], [list(range(n))])
def tree(x, y, h, seed, tag):
    rnd = random.Random(seed)
    def branch(p, d, L, r, k):
        n = 4
        pts, rad = [p], [r]
        for i in range(n):
            d = d + np.array([rnd.gauss(0, .13), rnd.gauss(0, .13), rnd.gauss(.05, .08)]); d /= np.linalg.norm(d)
            pts.append(pts[-1] + d * L / n); rad.append(r * (1 - .42 * (i + 1) / n))
        tube('bark', pts, r, 7 if k > 3 else 4 if k < 2 else 5, radii=rad, cap=False)
        tips.append([round(float(c), 3) for c in (pts[-1][0], pts[-1][2], -pts[-1][1])]) if k < 2 else None
        if k == 0: return
        for i in range(3 if k > 1 else 2):
            t = rnd.randint(2, n); u, w = _f(d); a = rnd.uniform(0, 6.28); s = rnd.uniform(.45, .85)
            nd = d * math.cos(s) + (u * math.cos(a) + w * math.sin(a)) * math.sin(s)
            branch(pts[t], nd, L * rnd.uniform(.62, .8), rad[t] * .72, k - 1)
    from kit import _frame as _f
    use(tag); branch(np.array([x, y, -.05]), np.array([.03, 0, 1.0]), h * .34, h * .024, 5)
tips = []
tree(-6.7, 1.2, 7.2, 5, 'ground'); tree(6.9, 3.7, 6.0, 11, 'ground')
def hedge(x0, x1, y0, y1, h):
    n = int(max(x1 - x0, y1 - y0) / .32)
    for i in range(n):
        for k in range(2):
            t = (i + .5) / n; x, y = (x0 + (x1 - x0) * t, (y0 + y1) / 2) if x1 - x0 > y1 - y0 else ((x0 + x1) / 2, y0 + (y1 - y0) * t)
            ball('hedge', x + rr(-.08, .08), y + rr(-.08, .08), h * (.3 + .42 * k) + rr(-.04, .04), rr(.24, .33), 12, (1, 1, .95), .13)
hedge(-8.3, -5.3, 5.0, 5.5, .9); hedge(5.4, 8.3, 5.0, 5.5, .9); hedge(-5.05, -4.75, -2.9, 1.5, .55)
def fence(x0, y0, x1, y1):
    L = math.hypot(x1 - x0, y1 - y0)
    with at(x0, y0, 0, math.degrees(math.atan2(y1 - y0, x1 - x0))):
        for z in (.28, .72): box('trim', 0, L, .02, .055, z, z + .07, .004)
        n = int(L / .135)
        for i in range(n + 1):
            x = i * L / n - .035; slab('trim', [(x, .05), (x + .07, .05), (x + .07, .88), (x + .035, .95), (x, .88)], 0, .02)
        for x in np.arange(0, L + .1, 2.0): box('trim', x - .05, x + .05, .02, .12, 0, 1.02, .01); box('trim', x - .065, x + .065, .005, .135, 1.02, 1.06, .012)
fence(-8.45, -3.4, -8.45, 5.4)
with at(6.3, 2.0, 0, 90):                                     # outdoor tap and hose reel feel
    pass

# ------------------------------------------- front garden and street (drops away)
use('front')
FY0 = -9.6
box('topsoil', -GX, GX, -6.55, F, -.3, -.035, 0); box('topsoil', -GX, GX, FY0, -6.55, -.3, -.13, 0); box('soil', -GX, GX, FY0, F, -.75, -.3, 0)
DX = 1.05
lawn(-GX, DX - .62, -5.35, F); lawn(DX + .62, GX, -5.35, F)
for i in range(4): box('paving', DX - .6, DX + .6, -5.32 + i * .46, -4.88 + i * .46, -.05, .03, .015)
for i in range(12): box('paving', -GX + i * 1.434, -GX + (i + 1) * 1.434 - .015, -6.35, -5.36, -.08, .02, .012)
for i in range(10): box('stone', -GX + i * 1.72, -GX + (i + 1) * 1.72 - .01, -6.52, -6.36, -.2, .02, .015)
box('asphalt', -GX, GX, FY0, -6.52, -.2, -.1, 0)
for x in np.arange(-7.8, 8, 2.2): box('paint', x, x + 1.1, FY0 + .1, FY0 + .2, -.1, -.097, 0)
hedge(-4.2, -.4, -4.15, -3.85, .5); hedge(2.3, 4.3, -4.15, -3.85, .5)
fence(-8.45, -5.3, .3, -5.3); fence(1.85, -5.3, 8.45, -5.3)
with at(2.2, -5.75, 0):                                       # mailbox
    box('oak', -.05, .05, -.05, .05, 0, 1.05, .008); soft('mailbox', -.11, .11, -.25, .2, 1.03, 1.28, .09, 4); box('tank_red', .115, .125, -.05, .02, 1.15, 1.34, .002)
with at(-6.2, -6.1, 0):                                       # street lamp
    lathe('iron', [(.13, 0), (.13, .06), (.07, .12), (.055, .5), (.035, .6), (.032, 3.2), (.05, 3.22), (.05, 3.26), (.03, 3.3)], 0, 0, 0, 18)
    lathe('iron', [(.07, 3.3), (.09, 3.34), (.09, 3.36)], n=6); lathe('globe', [(.085, 3.36), (.14, 3.7), (.13, 3.72)], n=6); lathe('iron', [(.17, 3.7), (.16, 3.76), (.05, 3.9), (.02, 3.94), (0, 4.0)], n=6)

# --------------------------------------------------------------- the front wall
def facade(tag, s):
    use(tag)
    a, b = (-W - .06, 0) if s < 0 else (0, W + .06)
    top = lambda x: roof_z(x) + .02
    wins = [(-3.35, -1.75, 1.15, 2.6), (2.25, 3.85, 1.0, 2.6), (-3.05, -2.05, 4.3, 5.4), (1.3, 2.9, 4.0, 5.4), (-1.05, -.2, 6.45, 7.65), (.2, 1.05, 6.45, 7.65)]
    door = (DX - .5, DX + .5, .3, 2.42)
    cuts = [w for w in wins if a <= w[0] < b] + ([door] if s > 0 else [])
    with at(0, F - .24, 0):
        for x0, x1, z0, z1 in holes(a, b, .0, PLATE, cuts): box('cut', x0, x1, .0, .15, z0, z1, 0)
        up = [c for c in cuts if c[2] > PLATE]
        zs = np.arange(PLATE, roof_z(0), .12)
        for z in zs:
            e = W - (z - PLATE) / PITCH; q = sorted((s * max(e - .1, 0), 0))
            for x0, x1, z0, z1 in holes(q[0], q[1], z, z + .12, up): box('cut', x0, x1, 0, .15, z0, z1, 0)
        for r0, r1, z0, z1, m in ((-IX, -.06, GF, GC, 'wall_kitchen'), (.06, IX, GF, GC, 'wall_living'), (-IX, -.56, UF, UC, 'wall_bath'), (-.44, IX, UF, UC, 'wall_bed')):
            r0, r1 = max(r0, a), min(r1, b)
            if r1 - r0 > .2:
                for q in holes(r0, r1, z0, z1, cuts): box(m, q[0], q[1], .15, .17, q[2], q[3], 0)
        for z in zs:
            if z + .12 > roof_z(0) - .25: continue
            q = sorted((s * (W - (z + .12 - PLATE) / PITCH - .16), 0))
            if q[1] - q[0] > .05:
                for x0, x1, z0, z1 in holes(q[0], q[1], z, z + .12, up): box('wall_attic', x0, x1, .15, .165, z0, z1, 0)
        clapboard(min(a, -.03) if s > 0 else a, max(b, .03) if s < 0 else b, .32, top, cuts)
        for w in cuts:
            if w is not door: window(*w, d=.15, cols=2 if w[1] - w[0] < 1.2 else 3, rows=2, curtain='linen' if w[2] < 6 else None)
        box('trim', a, b, -.06, .01, .16, .34, .008); box('trim', *sorted((s * W + s * .06, s * W - s * .09)), -.055, .02, .2, PLATE + .02, .008)
        box('trim', a, b, -.05, .005, 2.98, 3.16, .008)
        slab('trim', [(s * (W + .44), PLATE - .42 * PITCH - .1), (s * (W + .44), PLATE - .42 * PITCH + .22), (0, roof_z(0) + .22), (0, roof_z(0) - .1)][::s], -.1, .22)
        slab('trim', [(s * (W + .46), PLATE - .42 * PITCH + .16), (s * (W + .46), PLATE - .42 * PITCH + .24), (0, roof_z(0) + .24), (0, roof_z(0) + .16)][::s], -.15, .22)
        box('block', a, b, .02, .17, -.3, .2, 0)
        if s > 0:
            x0, x1, z0, z1 = door
            for q in ((x0 - .1, x0, z0, z1), (x1, x1 + .1, z0, z1)): box('trim', q[0], q[1], -.06, .03, q[2], q[3], .008)
            box('trim', x0 - .14, x1 + .14, -.08, .03, z1, z1 + .14, .01)
            box('frontdoor', x0 + .02, x1 - .02, .05, .1, z0 + .02, z1 - .3, .006); box('trim', x0, x1, .03, .1, z1 - .3, z1 - .25, .006)
            add('glass', [[x0, .07, z1 - .25], [x1, .07, z1 - .25], [x1, .07, z1], [x0, .07, z1]], [[0, 1, 2, 3]])
            for u0, u1 in ((x0 + .12, DX - .05), (DX + .05, x1 - .12)):
                box('frontdoor', u0, u1, .035, .055, .42, 1.0, .012); box('frontdoor', u0, u1, .035, .055, 1.12, 1.95, .012)
            ball('brass', x1 - .1, .0, 1.25, .032, 16); cyl('brass', (x1 - .1, .05, 1.25), (x1 - .1, 0, 1.25), .012, n=8); box('brass', DX - .13, DX + .13, .028, .036, 1.03, 1.075, .003)
            tube('iron', [[x0 - .02, .06, 3.0], [x0 - .02, -.0, 3.0]], .01, 6)
            # little porch roof on brackets, lantern, steps
            for i in range(5): box('shingle', DX - .95, DX + .95, -.98 + i * .19, -.76 + i * .19, 2.72 + i * .085, 2.76 + i * .085, .006)
            slab('trim', [(DX - .92, 2.64), (DX + .92, 2.64), (DX + .92, 2.72), (DX - .92, 2.72)], -.95, 0)
            for x in (DX - .82, DX + .82):
                box('trim', x - .035, x + .035, -.82, -.02, 2.56, 2.64, .006); box('trim', x - .035, x + .035, -.09, -.02, 1.95, 2.64, .006); tube('trim', bend([[x, -.72, 2.58], [x, -.32, 2.42], [x, -.06, 2.05]], .3, 7), .028, 8)
            with at(DX + .78, -.05, 1.75): box('iron', -.04, .04, 0, .02, -.05, .12, .004); lathe('globe', [(.045, 0), (.065, .17)], 0, -.1, -.08, 6); lathe('iron', [(.085, 0), (.03, .07), (0, .09)], 0, -.1, .09, 6); lathe('iron', [(0, -.02), (.05, -.01), (.05, .01)], 0, -.1, -.09, 6)
            box('stone', DX - .75, DX + .75, -1.0, .0, .0, .24, .015); box('stone', DX - .9, DX + .9, -1.3, -1.0, 0, .12, .015); box('mat', DX - .35, DX + .35, -.6, -.15, .24, .255, .004)
            for x in (DX - .62, DX + .62): soft('pumpkin', x - .13, x + .13, -.42, -.16, .24, .44, .1, 5, noise=.006); cyl('bark', (x, -.29, .43), (x + .02, -.3, .5), .015, n=6)
facade('left', -1); facade('right', 1)

# --------------------------------------------------------------------- the van
use('van')                                                    # its own space: nose towards +x, wheels on z=0
prof = [(-2.35, .32), (1.95, .32), (2.32, .4), (2.36, .78), (2.22, .98), (1.62, 1.12), (.92, 1.98), (.72, 2.08), (-2.22, 2.12), (-2.36, 2.0)]
def outline(k, ins=0):
    c = np.array([0, 1.15]); return [tuple(c + (np.array(p) - c) * (1 - ins)) for p in prof]
v, f, n = [], [], len(prof)
for y, ins in ((-.93, .035), (-.97, .012), (-.99, 0), (.99, 0), (.97, .012), (.93, .035)): v += [[a, y * (1 - .05 * max(0, b - 1.2)), b] for a, b in outline(0, ins)]
for k in range(5): f += [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for i in range(n)]
f += [list(range(n)), list(range(5 * n, 6 * n))[::-1]]
add('van', v, f)
sidey = lambda z: .99 * (1 - .05 * max(0, z - 1.2)) + .004
def side(mat, poly, off=0):
    for s in (-1, 1):
        q = [[a, s * (sidey(b) + off), b] for a, b in poly]; add(mat, q, [list(range(len(q)))[::(-1 if s > 0 else 1)]])
side('van_glass', [(.02, 1.2), (1.36, 1.2), (.86, 1.84), (.02, 1.88)])
for a, b in ((.0, .025),): side('van_line', [(a, .5), (b, .5), (b, 2.0), (a, 2.0)])
side('van_line', [(-2.2, 1.1), (-.02, 1.1), (-.02, 1.115), (-2.2, 1.115)]); side('van_brand', [(-2.33, .46), (2.3, .46), (2.34, .66), (-2.34, .66)])
v = [[1.58, -.86, 1.17], [1.58, .86, 1.17], [.96, .8, 1.93], [.96, -.8, 1.93]]; add('van_glass', [[a + .02, b, c + .015] for a, b, c in v], [[0, 1, 2, 3]])
box('iron', 2.2, 2.42, -.9, .9, .3, .52, .04); box('iron', -2.44, -2.3, -.9, .9, .3, .48, .03); box('iron', 2.3, 2.37, -.42, .42, .58, .76, .01)
for y in (-.7, .7): soft('headlight', 2.18, 2.36, y - .16, y + .16, .64, .86, .05, 3); box('taillight', -2.375, -2.34, y * 1.24 - .05, y * 1.24 + .05, .9, 1.4, .01)
for x in (-1.45, 1.5):
    for s in (-1, 1):
        with at(x, s * .84, .34, 0, 90): lathe('tyre', [(.2, -.1), (.31, -.1), (.335, -.07), (.335, .07), (.31, .1), (.2, .1)], n=32); lathe('rim', [(0, .07 * s), (.06, .075 * s), (.09, .03 * s), (.17, .04 * s), (.205, .09 * s)], n=32)
        q = [[x + .4 * math.cos(t), s * .996, .34 + .4 * math.sin(t)] for t in np.linspace(-.05, math.pi + .05, 20)]; add('van_arch', q, [list(range(20))[::(-1 if s > 0 else 1)]])
box('iron', .82, .98, -1.18, -1.0, 1.2, 1.48, .03); box('iron', .82, .98, 1.0, 1.18, 1.2, 1.48, .03)
for x in (-1.9, -.9, .1): box('galv', x, x + .05, -.8, .8, 2.13, 2.2, .006)
for y in (-.35, -.2): tube('galv', [[-2.1, y * 1.6, 2.24], [.4, y * 1.6, 2.24]], .02, 8)
tube('pvc', [[-2.0, .4, 2.25], [.5, .4, 2.25]], .055, 14)

if __name__ == '__main__':
    print({k: len(v[1]) for k, v in sorted(kit.parts.items(), key=lambda q: -len(q[1][1]))[:14]}, sum(len(v[1]) for v in kit.parts.values()))

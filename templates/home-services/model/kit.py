"""Small geometry kit: every shape is appended to a (part, material) bucket.
Blender axes: x right, y back (the house front faces -y), z up. Metres."""
import math, random
import numpy as np

random.seed(7)
rng = np.random.default_rng(7)
parts = {}          # (part, material) -> [verts, faces, smooth flags]
part = 'shell'
M = [np.eye(4)]     # transform stack


def use(p):
    global part
    part = p


class at:
    """with at(x, y, z, turn): draws in a moved and turned frame."""
    def __init__(s, x=0, y=0, z=0, turn=0, tilt=0, k=1):
        a, b = math.radians(turn), math.radians(tilt)
        rz = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
        rx = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
        s.m = np.eye(4)
        s.m[:3, :3] = rz @ rx * k
        s.m[:3, 3] = (x, y, z)

    def __enter__(s): M.append(M[-1] @ s.m)
    def __exit__(s, *a): M.pop()


def add(mat, v, f, smooth=False):
    v = np.asarray(v, float)
    v = v @ M[-1][:3, :3].T + M[-1][:3, 3]
    b = parts.setdefault((part, mat), [[], [], []])
    n = len(b[0])
    b[0].extend(v.tolist())
    b[1].extend([[i + n for i in q] for q in f])
    b[2].extend([smooth] * len(f))


def box(mat, x0, x1, y0, y1, z0, z1, b=.006):
    lo, hi = np.array([x0, y0, z0], float), np.array([x1, y1, z1], float)
    b = min(b, *(hi - lo) * .45)
    if b <= 0:
        v = [[(lo, hi)[i][0], (lo, hi)[j][1], (lo, hi)[k][2]] for i in (0, 1) for j in (0, 1) for k in (0, 1)]
        add(mat, v, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])
        return
    v, ix = [], {}
    for c in range(8):
        s = [(c >> a) & 1 for a in range(3)]
        for a in range(3):
            q = [hi[i] - (0 if i == a else b) if s[i] else lo[i] + (0 if i == a else b) for i in range(3)]
            ix[c, a] = len(v)
            v.append(q)
    f = []
    for a in range(3):
        u, w = (a + 1) % 3, (a + 2) % 3
        for s in (0, 1):
            c = [s << a | i << u | j << w for i, j in ((0, 0), (1, 0), (1, 1), (0, 1))]
            q = [ix[k, a] for k in c]
            f.append(q if s else q[::-1])
        for i in (0, 1):
            for j in (0, 1):
                c0 = i << u | j << w
                c1 = c0 | 1 << a
                q = [ix[c0, u], ix[c1, u], ix[c1, w], ix[c0, w]]
                f.append(q if i != j else q[::-1])
    for c in range(8):
        q = [ix[c, 0], ix[c, 1], ix[c, 2]]
        f.append(q if bin(c).count('1') % 2 else q[::-1])
    add(mat, v, f)


def soft(mat, x0, x1, y0, y1, z0, z1, r=.05, n=3, puff=0, noise=0):
    """Rounded box, for cushions, tubs and anything without a hard edge."""
    lo, hi = np.array([x0, y0, z0], float), np.array([x1, y1, z1], float)
    c, h = (lo + hi) / 2, (hi - lo) / 2
    r = min(r, *h)
    t = np.concatenate([-1 + np.linspace(0, 1, n + 1) * .5, [0], 1 - np.linspace(1, 0, n + 1) * .5])
    v, f, ids = [], [], {}
    k = len(t)

    def vert(p):
        key = tuple(np.round(p, 5))
        if key not in ids:
            q = np.array(p)
            inner = h - r
            s = np.sign(q) * np.where(abs(q) >= .5, inner, abs(q) * 2 * inner)
            d = np.where(abs(q) >= .5, np.sign(q) * (abs(q) - .5) * 2, 0)
            L = np.linalg.norm(d)
            w = s + (d / L * r if L > 0 else 0)
            if puff:
                w = w * (1 + puff * np.prod([1 - .5 * (w[i] / h[i]) ** 2 for i in range(3)]))
            if noise:
                w = w + noise * np.array([math.sin(7 * w[1] + 9 * w[2] + 3 * w[0] * i) for i in (1, 2, 3)])
            ids[key] = len(v)
            v.append(c + w)
        return ids[key]
    for a in range(3):
        for s in (-1, 1):
            for i in range(k - 1):
                for j in range(k - 1):
                    q = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        p = [0, 0, 0]
                        p[a], p[(a + 1) % 3], p[(a + 2) % 3] = s, t[i + di], t[j + dj]
                        q.append(vert(p))
                    f.append(q if s > 0 else q[::-1])
    add(mat, v, f, True)


def _frame(d):
    d = d / np.linalg.norm(d)
    u = np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0])
    u /= np.linalg.norm(u)
    return u, np.cross(d, u)


def cyl(mat, a, b, r, r2=None, n=20, cap=True, smooth=True):
    a, b = np.array(a, float), np.array(b, float)
    r2 = r if r2 is None else r2
    u, w = _frame(b - a)
    ring = [math.cos(t) * u + math.sin(t) * w for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
    v = [a + r * q for q in ring] + [b + r2 * q for q in ring]
    add(mat, v, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], smooth)
    if cap:
        add(mat, v, [list(range(n))[::-1], list(range(n, 2 * n))])


def lathe(mat, prof, x=0, y=0, z=0, n=28):
    """prof: (radius, height) pairs, bottom to top on the outside."""
    v, f = [], []
    for r, h in prof:
        v += [[x + r * math.cos(t), y + r * math.sin(t), z + h] for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
    for i in range(len(prof) - 1):
        for j in range(n):
            k = (j + 1) % n
            f.append([i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j])
    add(mat, v, f, True)


def bend(pts, r=.07, n=5):
    """Round the corners of a path, the way a fitter's elbow does."""
    p = [np.array(q, float) for q in pts]
    out = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        u, w = a - b, c - b
        lu, lw = np.linalg.norm(u), np.linalg.norm(w)
        k = min(r, lu * .45, lw * .45)
        s, e = b + u / lu * k, b + w / lw * k
        for t in np.linspace(0, 1, n):
            out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
    return out + [p[-1]]


def tube(mat, pts, r, n=10, radii=None, cap=True):
    pts = [np.array(p, float) for p in pts]
    v, f = [], []
    d = pts[1] - pts[0]
    u, w = _frame(d)
    for i, p in enumerate(pts):
        d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
        d /= np.linalg.norm(d)
        u = u - d * u.dot(d)
        u /= np.linalg.norm(u)
        w = np.cross(d, u)
        q = r if radii is None else radii[i]
        v += [p + q * (math.cos(t) * u + math.sin(t) * w) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
    for i in range(len(pts) - 1):
        for j in range(n):
            k = (j + 1) % n
            f.append([i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j])
    add(mat, v, f, True)
    if cap:
        m = (len(pts) - 1) * n
        add(mat, v, [list(range(n))[::-1], list(range(m, m + n))])


def ball(mat, x, y, z, r, n=12, sq=(1, 1, 1), noise=0):
    v, f = [], []
    for i in range(n // 2 + 1):
        p = math.pi * i / (n // 2)
        for j in range(n):
            t = 2 * math.pi * j / n
            d = np.array([math.sin(p) * math.cos(t), math.sin(p) * math.sin(t), -math.cos(p)])
            k = 1 + noise * (math.sin(d[0] * 5 + x * 9) * math.sin(d[1] * 6 + y * 7) + .6 * math.sin(d[2] * 9 + z * 5 + d[0] * 7))
            v.append(np.array([x, y, z]) + d * r * k * np.array(sq))
    for i in range(n // 2):
        for j in range(n):
            k = (j + 1) % n
            f.append([i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j])
    add(mat, v, f, True)


def slab(mat, poly, y0, y1, plane='xz'):
    """Extrude a polygon (counter-clockwise seen from the front) along y, or up z when plane is 'xy'."""
    n = len(poly)
    if plane == 'xz':
        v = [[a, y0, b] for a, b in poly] + [[a, y1, b] for a, b in poly]
    else:
        v = [[a, b, y1] for a, b in poly] + [[a, b, y0] for a, b in poly]
    add(mat, v, [list(range(n)), list(range(2 * n - 1, n - 1, -1))] + [[(i + 1) % n, i, n + i, n + (i + 1) % n] for i in range(n)])


def holes(u0, u1, v0, v1, cuts):
    """Split a rectangle around rectangular openings."""
    us = sorted({u0, u1, *[c for h in cuts for c in h[:2] if u0 < c < u1]})
    for a, b in zip(us, us[1:]):
        vs = [v0]
        for h in sorted(cuts, key=lambda h: h[2]):
            if h[0] < (a + b) / 2 < h[1] and h[3] > v0 and h[2] < v1:
                vs += [max(v0, h[2]), min(v1, h[3])]
        vs.append(v1)
        for c, d in zip(vs[::2], vs[1::2]):
            if d - c > 1e-4:
                yield a, b, c, d

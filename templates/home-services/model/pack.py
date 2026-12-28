"""Turns the raw light bakes into small images, and draws the tiling surface textures.
  python pack.py <workdir> <assets dir>"""
import sys, json, glob, os, shutil, importlib.util, ctypes as C
import numpy as np, cv2
from PIL import Image
work, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True)
man = json.load(open(f'{work}/house.json'))
man['light'] = {}

# Intel's render denoiser comes with Blender; call it directly
lib = C.CDLL(glob.glob(os.path.join(os.path.dirname(importlib.util.find_spec('bpy').origin), 'lib', 'libOpenImageDenoise.so.2'))[0]); V = C.c_void_p
for f, res, args in (('oidnNewDevice', V, [C.c_int]), ('oidnCommitDevice', None, [V]), ('oidnNewFilter', V, [V, C.c_char_p]), ('oidnSetSharedFilterImage', None, [V, C.c_char_p, V, C.c_int] + [C.c_size_t] * 5), ('oidnSetFilterBool', None, [V, C.c_char_p, C.c_bool]), ('oidnCommitFilter', None, [V]), ('oidnExecuteFilter', None, [V]), ('oidnGetDeviceError', C.c_int, [V, C.POINTER(C.c_char_p)])):
    q = getattr(lib, f); q.restype = res; q.argtypes = args
dev = lib.oidnNewDevice(0); lib.oidnCommitDevice(dev)
def denoise(a):
    h, w = a.shape; src = np.ascontiguousarray(np.repeat(a[..., None], 3, 2), np.float32); dst = np.zeros_like(src); fl = lib.oidnNewFilter(dev, b'RT'); lib.oidnSetFilterBool(fl, b'hdr', True)
    for n, x in ((b'color', src), (b'output', dst)): lib.oidnSetSharedFilterImage(fl, n, x.ctypes.data, 3, w, h, 0, 0, 0)
    lib.oidnCommitFilter(fl); lib.oidnExecuteFilter(fl); m = C.c_char_p(); e = lib.oidnGetDeviceError(dev, C.byref(m)); assert e == 0, m.value
    return dst.mean(2)
def spread(a, hole, n=6):                                                 # bleed colour outward so gaps never show
    a, hole = a.copy(), hole.copy()
    for _ in range(n):
        w = cv2.blur((~hole).astype(np.float32), (3, 3)); v = cv2.blur(np.where(hole, 0, a), (3, 3)); new = hole & (w > 0); a[new] = v[new] / w[new]; hole &= ~new
    return a
def calm(a):                                                              # a lone bright pixel is a stray sample; the denoiser would smear it into a spot
    p = np.pad(a, 1); n = np.stack([p[1 + i:p.shape[0] - 1 + i, 1 + j:p.shape[1] - 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    return np.minimum(a, 1.25 * np.partition(n, 5, 0)[5] + .004)
raw = {os.path.basename(f)[:-4]: np.nan_to_num(np.load(f).astype(np.float32)) for f in sorted(glob.glob(f'{work}/*.npy'))}
used = {}                                                                 # pixels that belong to a surface, whether or not a given lamp reaches it
for k, a in raw.items():
    m = (a > 0).astype(np.uint8); m = m if len(m) == 2048 else np.kron(m, np.ones((2048 // len(m),) * 2, np.uint8)); used[k[-1]] = used.get(k[-1], 0) | m
for k, a in raw.items():
    n = 2048 // len(a); hole = (a <= 0) & (used[k[-1]].reshape(len(a), n, len(a), n).max((1, 3)) == 0); a = np.maximum(a, 0)
    a = spread(np.maximum(denoise(spread(calm(a), hole)), 0), hole)
    top = max(float(np.percentile(a[~hole], 99.6)), 1e-3); man['light'][k] = round(top, 4)
    enc = lambda q: Image.fromarray((np.sqrt(np.clip(q / top, 0, 1)) * 255 + .5).astype(np.uint8))        # square root keeps detail in the dark
    enc(a).save(f'{out}/light-{k}.webp', quality=82, method=6)
    enc(cv2.resize(a, (1024, 1024), interpolation=cv2.INTER_AREA) if a.shape[0] > 1024 else a).save(f'{out}/light-{k}-s.webp', quality=80, method=6)
man['pipes'] = json.load(open(f'{work}/pipes.json')); man['tips'] = json.load(open(f'{work}/tips.json'))
json.dump(man, open(f'{out}/house.json', 'w'), separators=(',', ':'))
shutil.copy(f'{work}/model.json', f'{out}/model.json')

N = 512; rng = np.random.default_rng(3)
def noise(fx, fy=None, p=1.0):                                            # seamless: filtered in the frequency domain
    fy = fy or fx; u = np.fft.fftfreq(N) * N; X, Y = np.meshgrid(u, u)
    k = np.exp(-((X / fx) ** 2 + (Y / fy) ** 2) / 2)
    n = np.fft.ifft2(np.fft.fft2(rng.normal(size=(N, N))) * k).real; return n / n.std() * p
y, x = np.mgrid[0:N, 0:N] / N
T = {}
p = 8; row = (x * p).astype(int); tone = rng.normal(0, 1, p)[row]                    # floorboards run front to back
grain = np.zeros((N, N))
for i in range(p): grain += (row == i) * np.roll(noise(60, 3), i * 71, 0)
gap = np.minimum((x * p) % 1, 1 - (x * p) % 1); joint = np.abs(((y + np.array([.1, .6, .33, .85, .2, .7, .45, .95])[row]) % 1) - .5)
T['boards'] = .82 + .075 * tone + .05 * grain + .025 * noise(120, 6) - .5 * (gap < .02) - .4 * (joint < .0025)
T['wood'] = .85 + .07 * noise(40, 2.5) + .05 * noise(110, 5) + .04 * noise(4)
r = 8; c = 4; by = y * r; bx = x * c + .5 * (by.astype(int) % 2); m = (np.minimum(by % 1, 1 - by % 1) < .07) | (np.minimum(bx % 1, 1 - bx % 1) < .035)
T['brick'] = np.where(m, 1.25, .8 + .13 * rng.normal(0, 1, (r, c + 1))[by.astype(int), (bx % c).astype(int)] + .07 * noise(60))
r = 5; c = 2.5; by = y * r; bx = x * 2 + .5 * (by.astype(int) % 2); m = (np.minimum(by % 1, 1 - by % 1) < .025) | (np.minimum(bx % 1, 1 - bx % 1) < .012)
T['block'] = np.where(m, .72, .9 + .04 * rng.normal(0, 1, (r, 2))[by.astype(int), (bx % 2).astype(int)] + .05 * noise(90) + .03 * noise(8))
T['concrete'] = .88 + .05 * noise(5) + .035 * noise(40) + .03 * noise(140)
T['soil'] = .8 + .12 * noise(12, 26) + .12 * noise(60) + .1 * noise(150)
T['lawn'] = .78 + .1 * noise(5) + .16 * noise(120, 70) + .12 * noise(220)
r = 14; by = y * r; bx = x * 10 + .5 * (by.astype(int) % 2); T['shingle'] = .85 + .16 * rng.normal(0, 1, (r, 10))[by.astype(int), (bx % 10).astype(int)] - .35 * (np.minimum(bx % 1, 1 - bx % 1) < .035) + .08 * noise(170)
T['fabric'] = .88 + .07 * np.sin(x * 2 * np.pi * 64) * np.sin(y * 2 * np.pi * 64) + .05 * noise(60) + .03 * noise(6)
h = 16; hx = x * h; hy = y * h; d = np.full((N, N), 9.); d2 = d.copy()                # small hexagon floor tiles
for i in range(-1, h + 2):
    for j in range(-1, h + 2):
        q = np.hypot(hx - i - .5 * (j % 2), hy - j); d2 = np.minimum(d2, np.maximum(d, q)); d = np.minimum(d, q)
T['hex'] = np.where(d2 - d < .11, .68, .95 + .02 * noise(9))
for k, a in T.items(): Image.fromarray((np.clip(a / 1.3, 0, 1) * 255).astype(np.uint8)).save(f'{out}/tex-{k}.webp', quality=76, method=6)
print({f: os.path.getsize(f'{out}/{f}') // 1024 for f in sorted(os.listdir(out))}, 'KB total', sum(os.path.getsize(f'{out}/{f}') for f in os.listdir(out)) // 1024)

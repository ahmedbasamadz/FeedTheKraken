# غيوم ورغوة مرسومة مسبقًا، فتطلع نفسها على كل جهاز. الاستخدام: python3 sky-sea-textures.py <out>
import sys, numpy as np
from PIL import Image
O = sys.argv[1]; rng = np.random.default_rng(12); ss = lambda a, b, v: (lambda k: k * k * (3 - 2 * k))(np.clip((v - a) / (b - a), 0, 1))
def perlin(h, w, cy, cx, seed): # ضوضاء تدرجية متكررة الحواف، بدون مربعات
    r = np.random.default_rng(seed); a = r.random((cy, cx)) * 2 * np.pi; gx, gy = np.cos(a), np.sin(a); y = np.arange(h) * cy / h; x = np.arange(w) * cx / w; iy, ix = y.astype(int), x.astype(int); fy, fx = (y - iy)[:, None], (x - ix)[None]
    u = lambda t: t ** 3 * (t * (t * 6 - 15) + 10); g = lambda j, i, dy, dx: gx[(iy + j) % cy][:, (ix + i) % cx] * dx + gy[(iy + j) % cy][:, (ix + i) % cx] * dy
    n0 = g(0, 0, fy, fx) * (1 - u(fx)) + g(0, 1, fy, fx - 1) * u(fx); n1 = g(1, 0, fy - 1, fx) * (1 - u(fx)) + g(1, 1, fy - 1, fx - 1) * u(fx); return (n0 * (1 - u(fy)) + n1 * u(fy)) * 1.5
def fbm(h, w, cy, cx, o, seed, g=.5): return sum(perlin(h, w, cy << i, cx << i, seed + i) * g ** i for i in range(o))
# ---------- الغيوم: 360 درجة × 34 درجة ارتفاع. الشفافية = مسافة ناعمة عن الحافة، واللون = الإضاءة ----------
H, Wd = 400, 4096; PX = Wd / 360; F = np.full((H, Wd), -1.6, np.float32); Lg = np.zeros((H, Wd), np.float32); wt = np.full((H, Wd), 1e-6, np.float32)
n1 = fbm(H, Wd, 6, 64, 5, 40, .55); n2 = fbm(H, Wd, 20, 200, 3, 60)
yy, xx = np.mgrid[0:H, 0:Wd]; S = np.array([-.5, .78, .38]); S /= np.linalg.norm(S)
#         سمت، ارتفاع، عرض، علو (بالدرجات)
C = [(8, 13, 9, 3.2), (33, 21, 5, 1.8), (58, 9, 12, 3.6), (83, 17, 4, 1.5), (104, 24, 7, 2.3), (128, 8.5, 9, 3), (151, 15, 5, 2), (176, 11, 13, 4), (199, 22, 5, 1.7), (221, 8, 8, 2.6), (243, 18, 8, 2.7), (262, 26, 4, 1.3), (281, 10, 11, 3.6), (306, 15, 4, 1.5), (322, 7.5, 8, 2.4), (345, 23, 6, 2.1), (20, 6.5, 5, 1.3), (70, 27, 3, 1), (140, 20, 3, 1), (231, 13, 3, 1), (296, 21, 3, 1)]
for az, el, w, t in C:
    m = int(w * 2.4); xs = np.linspace(-1, 1, m * 2 + 5)
    for q, low in [(q, z) for z in (1, 0) for q in xs]: # صف يسطّح القاعدة ثم صف يعلّي القمة
        env = (1 - abs(q) ** 2.2); k = rng.random(); R = (.34 + .5 * env * (.55 + .6 * k)) * t * .62; cx = (az + q * w * .5 + rng.normal(0, .25)) * PX; cy = H - (el - t * .3 + R * .55 + (0 if low else env * t * .62 * rng.random())) * PX; r_ = .72 if low else 1; r = R * PX * r_; B = int(r * 2.4); x0 = int(cx) - B; ya, yb = max(0, int(cy) - B), min(H, int(cy) + B)
        if yb <= ya: continue
        X = np.arange(x0, x0 + 2 * B); xi = X % Wd; dx = (X - cx)[None] / r; dy = -(np.arange(ya, yb) - cy)[:, None] / r; d = np.sqrt(dx * dx + dy * dy); s = (1 - d).astype(np.float32); blk = np.ix_(np.arange(ya, yb), xi)
        nz = np.sqrt(np.clip(1 - np.minimum(d, 1) ** 2, 0, 1)); li = (dx / np.maximum(d, 1) * S[0] + dy / np.maximum(d, 1) * S[1] + nz * S[2]); wgt = np.exp(np.clip(s, -2, 1) * 5).astype(np.float32); f = F[blk]; h = np.clip(.5 + .5 * (s - f) / .35, 0, 1); F[blk] = f * (1 - h) + s * h + .35 * h * (1 - h) * .5; Lg[blk] += li * wgt; wt[blk] += wgt
base = ss(.02, .09, (H - yy) / H) # تختفي بنعومة قرب الأفق
fld = F + n1 * .34 + n2 * .12; A = np.clip(.5 + fld * .62, 0, 1) * np.where(base < 1, base, 1); L = np.clip(.60 + Lg / wt * .44 + n1 * .16 + np.clip(fld, 0, .7) * .16, 0, 1)
Image.fromarray(np.dstack([(L * 255).astype(np.uint8)] * 3 + [(A * 255).round().astype(np.uint8)]), 'RGBA').save(O + '/clouds.webp', quality=80, alpha_quality=92, method=6, exact=True)
# ---------- الماء: أحمر = دانتيل الرغوة، أخضر = ضوضاء ناعمة، أزرق = شبكة ضوء القاع ----------
N = 512
def voro(n, seed, warp):
    r = np.random.default_rng(seed); p = r.random((n, 2)) * N; wx = fbm(N, N, 4, 4, 4, seed + 1) * warp; wy = fbm(N, N, 4, 4, 4, seed + 9) * warp; Y, X = np.mgrid[0:N, 0:N]; X = X + wx; Y = Y + wy; f1 = np.full((N, N), 1e9); f2 = f1.copy()
    for a, b in p:
        dx = np.abs(X - a) % N; dy = np.abs(Y - b) % N; d = np.hypot(np.minimum(dx, N - dx), np.minimum(dy, N - dy)); nf = np.minimum(f1, d); f2 = np.minimum(np.maximum(f1, d), f2); f1 = nf
    s = N / np.sqrt(n); return f1 / s, f2 / s
a1, a2 = voro(70, 3, 46); b1, b2 = voro(260, 5, 26); web = lambda u, v, w: 1 - ss(0, w, v - u); g = fbm(N, N, 5, 5, 6, 21, .56); g = ss(-1.05, 1.05, g)
lace = np.clip(web(a1, a2, .42) * .62 + web(b1, b2, .5) * .42, 0, 1) * (.62 + .5 * g) + g * .16; lace = np.clip(lace / lace.max() * 1.12, 0, 1)
c1, c2 = voro(90, 31, 34); cau = np.clip(np.exp(-(c2 - c1) * 7.5) * 1.05, 0, 1)
Image.fromarray((np.dstack([lace, g, cau]) * 255).round().astype(np.uint8)).save(O + '/water.webp', quality=92, method=6)
import os; print({f: os.path.getsize(O + '/' + f) // 1024 for f in os.listdir(O)}, 'KB'); print('متوسط', lace.mean().round(2), g.mean().round(2), g.std().round(2), cau.mean().round(2))

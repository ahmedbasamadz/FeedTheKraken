# تلوين خامات السفينة لتطابق المرجع + دمج الظل الدقيق (AO) في اللون. الاستخدام: python3 ship-textures.py <src> <out>
import sys, os, numpy as np
from PIL import Image, ImageFilter
S, O = sys.argv[1:3]; os.makedirs(O, exist_ok=True)
rd = lambda n: np.asarray(Image.open(f'{S}/textures/dutch_ship_medium_{n}_1k.jpg').convert('RGB')).astype(np.float32) / 255
def sv(a, n, s=1024, q=82): Image.fromarray((np.clip(a, 0, 1) * 255).round().astype(np.uint8)).resize((s, s), Image.LANCZOS).save(f'{O}/{n}.webp', quality=q, method=6)
lum = lambda a: (a * [.3, .59, .11]).sum(-1, keepdims=True)
ss = lambda a, b, v: (lambda k: k * k * (3 - 2 * k))(np.clip((v - a) / (b - a), 0, 1))
mixf = lambda a, b, k: a + (b - a) * k
def blur(x, r): # ضبابية غاوسية بالتحويل السريع
    f = [np.exp(-2 * (np.pi * np.fft.fftfreq(n) * r) ** 2) for n in x.shape]; return np.fft.ifft2(np.fft.fft2(x) * f[0][:, None] * f[1][None]).real.astype(np.float32)
# البدن: خشب دافي أفتح، والدهان الأحمر يصير ذهبي معتّق
d, arm = rd('hull_diff'), rd('hull_arm'); L = lum(d); r, g, b = d[..., :1], d[..., 1:2], d[..., 2:3]
red = ss(.045, .11, r - g) * ss(-.03, .01, .03 - np.abs(g - b) + .01) * ss(.16, .26, r)
red = np.asarray(Image.fromarray((red[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))).astype(np.float32)[..., None] / 255
warm = np.array([1.42, .80, .42]); wood = np.clip(L * 1.34 + .02, 0, 1) * warm; wood = mixf(wood, d * 1.3, .12)
gold = np.clip(L * 2.0 + .16, 0, 1) * np.array([1.22, .80, .28]); col = mixf(wood, gold, red) * mixf(.42, 1, arm[..., :1] ** 1.1); sv(col, 'hull_diff', q=84)
mr = np.zeros_like(arm); mr[..., 1:2] = mixf(np.clip(arm[..., 1:2] * .85 + .08, .4, 1), .42, red); mr[..., 2:3] = mixf(arm[..., 2:3] * .6, .62, red); sv(mr, 'hull_mr', 512, 78); sv(rd('hull_nor_gl'), 'hull_nor', 1024, 86)
# الأشرعة: قماش عظمي نظيف بدون شقوق
d = rd('sails_diff'); al = np.asarray(Image.open(f'{S}/sails_alpha.png')).astype(np.float32); al /= al.max()
hole = Image.fromarray(((al < .9) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(13)); L = lum(d)[..., 0]; dk = Image.fromarray(((L < .2) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)); m = np.maximum(np.asarray(hole), np.asarray(dk)) / 255.
w = 1 - m; f = L.copy(); acc = np.zeros_like(L); wt = np.zeros_like(L)
for rr in (6, 14, 30, 60): k = blur(w, rr); v = blur(L * w, rr) / np.maximum(k, 1e-4); use = (wt == 0) & (k > .12); acc[use] = v[use]; wt[use] = 1
rng = np.random.default_rng(4); f = L * w + np.where(wt > 0, acc, L.mean()) * m * (1 + rng.normal(0, .02, L.shape)); base = blur(f, 70)
t = np.clip(.5 + (f - base) * 1.5 + (base - base.mean()) * .5, 0, 1)[..., None]; col = mixf(np.array([.66, .51, .33]), np.array([1., .925, .755]), ss(.05, .62, t)); sv(col, 'sails_diff', q=82); sv(rd('sails_nor_gl'), 'sails_nor', 512, 84)
# الحبال والصواري
d, arm = rd('rigging_diff'), rd('rigging_arm'); L = lum(d); sat = (d.max(-1, keepdims=True) - d.min(-1, keepdims=True)) / np.maximum(d.max(-1, keepdims=True), .02); cloth = ss(.24, .12, sat) * ss(.22, .34, L)
wood = np.clip(L * 2.15 + .07, 0, 1) * np.array([1.30, .80, .45]); col = mixf(wood, np.clip(L * 1.5 + .28, 0, 1) * np.array([1., .925, .755]), cloth) * mixf(.55, 1, arm[..., :1]); sv(col, 'rig_diff', q=82); sv(rd('rigging_nor_gl'), 'rig_nor', 512, 82)
print({f: os.path.getsize(f'{O}/{f}') // 1024 for f in sorted(os.listdir(O))})

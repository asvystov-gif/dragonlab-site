"""Hero background video: blur the ridge / horizon band (OSINT), keep the plane and launch rod clean.

Needs numpy, Pillow, opencv-python-headless. The whole clip is buffered in memory (~1.5 GB),
because processing looks at neighbouring frames. Command used for web/public/video/hero.mp4:

  ffmpeg -nostdin -v error -ss 2 -t 8 -i media/phone/20261108_161729.mp4 -an -vf "scale=1280:720,fps=30" \
         -f rawvideo -pix_fmt rgb24 - | python -I scripts/hero_horizon_blur.py | \
  ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s 1280x720 -r 30 -i - -c:v libx264 -crf 28 -preset slow \
         -x264-params zones=94,116,b=1.8 -pix_fmt yuv420p -movflags +faststart OUT.mp4

(zones: more bits while the big plane crosses the blurred band, otherwise x264 smears it.)

v3 method
1. Camera motion: ORB + RANSAC homography between frames (consecutive -> chain; direct for t±k).
2. Clean background B_t during the launch (hand-keyed track KEYS): median of neighbours t±4/8/12
   warped onto frame t. The plane and rod move relative to the scene, so B_t holds no plane/rod.
3. Object mask: shift-tolerant |f - B_t| inside the track, hysteresis threshold, connected components seeded by
   strong pixels, small ones dropped, closing + small-hole fill; matte = mask core softened by
   0.8 px (no outward ring -> no sharp background pixels around the object).
   No per-pixel colour heuristics -> no sharp tree specks.
4. Plane-free frame C_t = B_t under the (dilated) object; the band blur is taken from C_t, so the
   blurred band has no dark smear/halo of the plane: out = f + m*(1-alpha)*(blur(C) - C).
5. Horizon h(x): first row clearly darker than the sky (with 16 px persistence) on C_t, then a
   motion-compensated temporal median over ±5 frames (lag-free, no band-edge flicker during pans).
6. Band h-32 .. h+60 with 16/28 px feather, Gaussian blur radius 9 (same strength as before).
"""
import sys
import warnings
import numpy as np
import cv2
from PIL import Image, ImageFilter

warnings.filterwarnings('ignore', category=RuntimeWarning)
W, H = 1280, 720
FPS = 30
KEYS = [(3.00,450,730,300,450),(3.15,458,721,320,443),(3.275,362,601,259,382),(3.40,306,514,220,342),(3.525,266,443,189,324),
        (3.65,244,403,169,324),(3.775,234,375,153,336),(3.90,245,367,147,352),(4.025,278,382,151,383),(4.15,311,403,166,420),
        (4.275,356,442,191,469),(4.40,398,490,215,515),(4.55,420,520,220,540),(4.8,440,560,200,560)]
OFF = (-12, -8, -4, 4, 8, 12)      # background neighbours
HR = 5                             # horizon temporal median half-window
BLUR = 9


def box(tt):
    if tt < KEYS[0][0] or tt > KEYS[-1][0]:
        return None
    for a, b in zip(KEYS, KEYS[1:]):
        if a[0] <= tt <= b[0]:
            u = (tt - a[0]) / (b[0] - a[0])
            return [a[i] + u * (b[i] - a[i]) for i in range(1, 5)]


def read_all():
    fr, src, n = [], sys.stdin.buffer, W * H * 3
    while True:
        buf = src.read(n)
        if len(buf) < n:
            break
        fr.append(np.frombuffer(buf, np.uint8).reshape(H, W, 3))
    return np.stack(fr)


v = read_all()
N = len(v)

# ---- 1. camera motion -------------------------------------------------------------------------
orb = cv2.ORB_create(4000)
bfm = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
kp = [orb.detectAndCompute(cv2.cvtColor(f, cv2.COLOR_RGB2GRAY), None) for f in v]


def homog(a, b):
    """Homography mapping frame a coordinates to frame b coordinates."""
    ka, da = kp[a]
    kb, db = kp[b]
    m = bfm.match(da, db)
    pa = np.float32([ka[x.queryIdx].pt for x in m])
    pb = np.float32([kb[x.trainIdx].pt for x in m])
    return cv2.findHomography(pa, pb, cv2.RANSAC, 2.0)[0]


M = [np.eye(3)]                      # M[t]: frame t -> frame 0
for t in range(N - 1):
    M.append(M[-1] @ homog(t + 1, t))

# ---- 2-4. clean background, object mask, plane-free frame -------------------------------------
track = [t for t in range(N) if box(t / FPS) is not None]
ELL3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
ELL5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
ELL7 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))


def fill_small_holes(m, max_area=150):
    """Fill holes inside the object mask, but keep real see-through gaps (e.g. wing/tail-boom triangle)."""
    n, lab, stats, _ = cv2.connectedComponentsWithStats((~m).astype(np.uint8), connectivity=4)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    small = [k for k in range(1, n) if k not in border and stats[k, cv2.CC_STAT_AREA] <= max_area]
    return m | np.isin(lab, small)


def background(t):
    st = []
    for k in OFF:
        s = t + k
        if 0 <= s < N:
            st.append(cv2.warpPerspective(v[s].astype(np.float32), homog(s, t), (W, H), flags=cv2.INTER_LINEAR,
                                          borderMode=cv2.BORDER_CONSTANT, borderValue=(np.nan,) * 3))
    st = np.stack(st)
    ok = (~np.isnan(st[..., 0])).sum(0) >= 3
    with np.errstate(all='ignore'):
        b = np.nanmedian(st, 0)
    b[~ok] = v[t][~ok]
    return b, ok


def shift_tolerant_diff(f, b, r=2):
    """min over |shift| <= r of |f - shifted b|: ignores sub-pixel misalignment of the background
    (otherwise tree tops along the ridge light up next to the plane)."""
    bp = np.pad(b, ((r, r), (r, r), (0, 0)), mode='edge')
    d = np.full(f.shape[:2], np.inf, np.float32)
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            d = np.minimum(d, np.abs(f - bp[r + dy:r + dy + H, r + dx:r + dx + W]).sum(2))
    return d


def object_mask(t, b, ok):
    f = v[t].astype(np.float32)
    d = shift_tolerant_diff(cv2.GaussianBlur(f, (0, 0), 1), cv2.GaussianBlur(b, (0, 0), 1))
    d[~ok] = 0
    x0, x1, y0, y1 = box(t / FPS)
    g = 40
    reg = np.zeros((H, W), bool)
    reg[int(max(0, y0 - g)):int(min(H, y1 + g)), int(max(0, x0 - g)):int(min(W, x1 + g))] = True
    lo = ((d > 55) & reg).astype(np.uint8)
    hi = (d > 150) & reg
    n, lab, stats, _ = cv2.connectedComponentsWithStats(lo, connectivity=8)
    keep = np.unique(lab[hi])
    keep = [k for k in keep if k > 0 and stats[k, cv2.CC_STAT_AREA] >= 60]
    m = np.isin(lab, keep).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, ELL5) > 0
    return fill_small_holes(m)


C = {}        # plane-free frames
ALPHA = {}    # object matte (1 = original pixel kept sharp)
for t in track:
    b, ok = background(t)
    m = object_mask(t, b, ok).astype(np.uint8)
    # matte: mask core (1 px eroded, plus clearly different pixels), slightly softened; no outward ring,
    # so no sharp background pixels around the object
    d0 = shift_tolerant_diff(v[t].astype(np.float32), b, 1)
    core = (cv2.erode(m, ELL3) > 0) | ((m > 0) & (d0 > 70))
    ALPHA[t] = cv2.GaussianBlur(core.astype(np.float32), (0, 0), 0.8)
    ad = np.clip(cv2.GaussianBlur(cv2.dilate(m, ELL7).astype(np.float32), (0, 0), 1.2) * 1.5, 0, 1)
    C[t] = (v[t] * (1 - ad[..., None]) + b * ad[..., None]).astype(np.uint8)

# ---- 5. horizon -------------------------------------------------------------------------------


def raw_horizon(f):
    lum = f.astype(np.float32).mean(2)
    sky = np.median(lum[:20], 0)
    dk = lum < (sky[None] - 55)
    dk[:10] = False
    th = dk.copy()
    for o in (4, 8, 12, 16):
        th[:-o] &= dk[o:]
    th[-16:] = False
    h = np.where(th.any(0), th.argmax(0), np.nan).astype(float)
    k = 61
    pad = np.pad(h, k // 2, mode='edge')
    win = np.lib.stride_tricks.sliding_window_view(pad, k)
    with np.errstate(all='ignore'):
        return np.nanmedian(win, 1)


hr = np.array([raw_horizon(C.get(t, v[t])) for t in range(N)])
xs = np.arange(W, dtype=float)


def moved(s, t):
    """Horizon of frame s expressed in frame t coordinates."""
    q = (np.linalg.inv(M[t]) @ M[s]) @ np.stack([xs, hr[s], np.ones(W)])
    qx, qy = q[0] / q[2], q[1] / q[2]
    ok = ~np.isnan(qy)
    if ok.sum() < 2:
        return np.full(W, np.nan)
    o = np.argsort(qx[ok])
    return np.interp(xs, qx[ok][o], qy[ok][o], left=np.nan, right=np.nan)


ys = np.arange(H)[:, None]
dst = sys.stdout.buffer
for t in range(N):
    st = np.stack([moved(s, t) for s in range(max(0, t - HR), min(N, t + HR + 1))])
    with np.errstate(all='ignore'):
        h = np.nanmedian(st, 0)
    good = ~np.isnan(h)
    h = np.interp(xs, xs[good], h[good]) if good.any() else np.full(W, H / 2)
    h = cv2.GaussianBlur(h.reshape(1, -1), (0, 0), 6, borderType=cv2.BORDER_REPLICATE).ravel()
    # ---- 6. band + composite ------------------------------------------------------------------
    m = np.clip((ys - (h - 32)) / 16, 0, 1) * np.clip((h + 60 - ys) / 28, 0, 1)
    base = C.get(t, v[t])
    blr = np.asarray(Image.fromarray(base).filter(ImageFilter.GaussianBlur(BLUR)), dtype=np.float32)
    if t in ALPHA:
        m = m * (1 - ALPHA[t])
    # matting form: replace the (clean) background under the object edge by its blurred version
    out = v[t] + m[..., None] * (blr - base.astype(np.float32))
    dst.write(np.clip(out + 0.5, 0, 255).astype(np.uint8).tobytes())

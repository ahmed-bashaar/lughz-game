"""Rebuild framed art from its parts so CSS can repeat it instead of stretching it.
Run from the repo root: python3 art-src/frames.py  (needs Pillow and numpy)."""
import numpy as np
from PIL import Image

ART = 'public/art/'


def seamless(a, axis):
    """Blend a strip with itself shifted by half, so its two ends meet without a seam along `axis`."""
    n = a.shape[axis]
    w = 1 - np.abs(np.linspace(-1, 1, n))  # 0 at the ends, 1 in the middle
    shape = [1] * a.ndim
    shape[axis] = n
    w = w.reshape(shape)
    return (a * w + np.roll(a, n // 2, axis=axis) * (1 - w)).astype(a.dtype)


def fold(seg, period, length):
    """A clean repeating strip from a stretch of a band: every output column is the average of that same point of the
    stitching in each repeat available, so creases and blemishes average away. Rows = depth, cols = along the band."""
    M = seg.shape[1]
    n = max(1, round(length / period))
    L = round(n * period)
    step = L / n  # the output repeat, a hair off `period` so whole repeats fill the tile exactly
    out = np.zeros((seg.shape[0], L, seg.shape[2]), np.float32)
    for j in range(L):
        xs = (j % step) / step * period + np.arange(0, M - 1 - period, period)
        i = xs.astype(int)
        f = (xs - i)[None, :, None]
        out[:, j] = (seg[:, i] * (1 - f) + seg[:, i + 1] * f).mean(1)
    return out


def best_period(seg, rows, lo=22.0, hi=25.0):
    """The stitching's repeat: the period whose fold keeps the rope sharpest."""
    return max(np.arange(lo, hi, 0.05), key=lambda p: fold(seg[rows], p, 4 * p).var(1).mean())


def notebook():
    """Leather cover constructed from patterns: the corners as painted; each side a strip folded from a plain stretch of the
    band (see `fold`), which repeats with no visible seam or repeat; the page fades out after its edge onto a parchment tile."""
    src = np.asarray(Image.open(ART + 'ui-notebook.webp').convert('RGB')).astype(np.float32)
    H, W = src.shape[:2]
    K, F, ROPE = 230, 16, slice(10, 40)  # corner/strip depth; blend width at the corners; depth of the rope stitching
    ramp = np.linspace(0, 1, F)[None, :, None]
    # Each side seen as rows = depth from the outer edge, cols = distance from its near corner.
    view = {
        'top': lambda a: a[:K],
        'bottom': lambda a: a[-K:][::-1],
        'left': lambda a: a[:, :K].transpose(1, 0, 2),
        'right': lambda a: a[:, -K:][:, ::-1].transpose(1, 0, 2),
    }
    plain = {'top': (235, 145), 'bottom': (235, 145), 'left': (240, 280), 'right': (240, 280)}  # stretches between ornaments
    band = {k: get(src) for k, get in view.items()}
    period = best_period(band['top'][:, 235:380], ROPE)
    tiles = {k: fold(band[k][:, x:x + m], period, 140 if k in ('top', 'bottom') else 210) for k, (x, m) in plain.items()}
    Lh, Lv = tiles['top'].shape[1], tiles['left'].shape[1]
    out = np.zeros((2 * K + Lv, 2 * K + Lh, 3), np.float32)
    oh, ow = out.shape[:2]
    out[:K, :K], out[:K, -K:], out[-K:, :K], out[-K:, -K:] = src[:K, :K], src[:K, -K:], src[-K:, :K], src[-K:, -K:]
    for k, get in view.items():
        o, t = get(out), tiles[k]  # a view into `out`: writes land in place
        L = t.shape[1]
        o[:, K:K + L] = t
        o[:, K - F:K] = o[:, K - F:K] * (1 - ramp) + t[:, -F:] * ramp  # the near corner eases into the pattern
        o[:, -K:-K + F] = t[:, :F] * (1 - ramp) + o[:, -K:-K + F] * ramp  # and the pattern into the far corner
    y, x = np.mgrid[:oh, :ow]
    d = np.minimum.reduce([x, y, ow - 1 - x, oh - 1 - y])
    alpha = np.clip((185 - d) / 40, 0, 1)  # leather and the page's edge stay; the page fades onto the parchment tile
    Image.fromarray(np.dstack([out, alpha * 255]).astype(np.uint8), 'RGBA').save(ART + 'ui-notebook-frame.webp', quality=90)
    page = src[300:800, 200:700]
    Image.fromarray(seamless(seamless(page, 0), 1).astype(np.uint8)).save(ART + 'ui-parchment.webp', quality=88)
    print(f'notebook: stitch period {period:.2f}px, tiles {Lh}x{Lv}')


def door():
    """The menu arch as a doorway: the arch and its first panels, then one panel of each column that repeats downwards."""
    src = np.asarray(Image.open(ART + 'ui-menu-frame.webp').convert('RGBA'))
    top, a, b = 940, 940, 1122  # rows kept as they are; one repeating panel
    out = np.concatenate([src[:top], src[a:b]])
    Image.fromarray(out, 'RGBA').save(ART + 'ui-door.webp', quality=88)


notebook()
door()

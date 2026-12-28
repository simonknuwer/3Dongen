"""Kleur uit de scherpe luchtfoto (8 cm) en hoogte uit AHN op willekeurige punten."""
from functools import lru_cache

import numpy as np
import rasterio
from PIL import Image
from scipy import ndimage as nd

from gebied import RAW

PX = 125 / 1562


@lru_cache(maxsize=160)
def blok(x, y):
    pad = RAW / "luchtfoto_hr" / f"{x}_{y}.jpg"
    if not pad.exists():
        return None
    return np.asarray(Image.open(pad).convert("RGB"))


def monster(x, y):
    """Kleur (float, 0-255) op RD-punten; NaN waar geen foto is."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    uit = np.full((*x.shape, 3), np.nan, np.float32)
    bx, by = np.floor(x / 125).astype(int) * 125, np.floor(y / 125).astype(int) * 125
    for a, b in {(int(a), int(b)) for a, b in zip(bx.ravel(), by.ravel())}:
        f = blok(a, b)
        if f is None:
            continue
        m = (bx == a) & (by == b)
        r = np.clip((b + 125 - y[m]) / PX - 0.5, 0, 1561)
        k = np.clip((x[m] - a) / PX - 0.5, 0, 1561)
        r0, k0 = np.minimum(r.astype(int), 1560), np.minimum(k.astype(int), 1560)
        u, v = (r - r0)[:, None], (k - k0)[:, None]
        uit[m] = (f[r0, k0] * (1 - u) * (1 - v) + f[r0 + 1, k0] * u * (1 - v)
                  + f[r0, k0 + 1] * (1 - u) * v + f[r0 + 1, k0 + 1] * u * v)
    return uit


def roodheid(b):
    """Roodheid: asfalt ligt rond 0, rood fietsasfalt ruim daarboven, ook in de schaduw."""
    s = b.sum(-1) + 1e-3
    return (b[..., 0] - (b[..., 1] + b[..., 2]) / 2) / s


def chm(xs, ys):
    """Hoogte van het oppervlak boven de grond (AHN), om boomkruinen en auto's te herkennen."""
    uit = np.zeros(len(xs), np.float32)
    bx, by = (xs // 500 * 500).astype(int), (ys // 500 * 500).astype(int)
    for a, b in set(zip(bx.tolist(), by.tolist())):
        pad = [RAW / s / f"{a}_{b}.tif" for s in ("dsm", "dtm")]
        if not pad[0].exists():
            continue
        s, t = (rasterio.open(p).read(1)[:1000, :1000] for p in pad)
        d = nd.maximum_filter(np.where((s < 1e6) & (t < 1e6), s - t, 0), 3)
        m = (bx == a) & (by == b)
        uit[m] = d[np.clip(((b + 500 - ys[m]) * 2).astype(int), 0, 999), np.clip(((xs[m] - a) * 2).astype(int), 0, 999)]
    return uit

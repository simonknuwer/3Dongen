"""Straatfoto's van Mapillary (CC BY-SA 4.0): zoeken, camerastand en projectie van RD-punten in de foto.

De sleutel voegt de netwerkomgeving toe; zet anders MAPILLARY_TOKEN.
"""
import json
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from pyproj import Transformer

from gebied import RAW

NAAR_RD = Transformer.from_crs(4326, 28992, always_xy=True)
VAN_RD = Transformer.from_crs(28992, 4326, always_xy=True)
MAP = RAW / "straatfoto"
VELDEN = "id,captured_at,computed_geometry,computed_altitude,computed_rotation,camera_parameters,camera_type,width,height,sequence,creator"


def vraag(pad, pogingen=4):
    kop = {"User-Agent": "dongen3d/0.1"}
    if os.environ.get("MAPILLARY_TOKEN"):
        kop["Authorization"] = "OAuth " + os.environ["MAPILLARY_TOKEN"]
    for i in range(pogingen):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request("https://graph.mapillary.com/" + pad, headers=kop), timeout=60))
        except Exception:
            if i == pogingen - 1:
                raise


def lijst(x0, y0, x1, y1, stap=250):
    """Alle foto's met een berekende stand in een RD-gebied."""
    pad = MAP / f"lijst_{x0}_{y0}_{x1}_{y1}.json"
    if pad.exists():
        return json.loads(pad.read_text())
    MAP.mkdir(exist_ok=True)

    def blok(a):
        lo, hi = VAN_RD.transform(*a), VAN_RD.transform(a[0] + stap, a[1] + stap)
        return vraag(f"images?bbox={lo[0]:.6f},{lo[1]:.6f},{hi[0]:.6f},{hi[1]:.6f}&limit=2000&fields={VELDEN}")["data"]

    with ThreadPoolExecutor(6) as pool:
        delen = list(pool.map(blok, [(x, y) for x in range(x0, x1, stap) for y in range(y0, y1, stap)]))
    uit = {}
    for d in (d for deel in delen for d in deel):
        if d.get("computed_rotation") and d.get("computed_geometry") and d.get("camera_parameters") is not None:
            d["rd"] = NAAR_RD.transform(*d["computed_geometry"]["coordinates"])
            uit[d["id"]] = d
    pad.write_text(json.dumps(list(uit.values())))
    return list(uit.values())


def beeld(i, maat=2048):
    pad = MAP / f"{i}_{maat}.jpg"
    if not pad.exists():
        url = vraag(f"{i}?fields=thumb_{maat}_url")[f"thumb_{maat}_url"]
        pad.write_bytes(urllib.request.urlopen(url, timeout=60).read())
    return cv2.imread(str(pad))


def projecteer(d, x, y, dz, schuif=(0, 0, 0), draai=0.0):
    """RD-punten met hoogte dz ten opzichte van de camera naar pixels (0-1 van de breedte en hoogte), plus diepte.

    schuif: correctie op de camerapositie in meters; draai: correctie op de kijkrichting in radialen.
    """
    x0, y0 = d["rd"]
    # RD-noord is niet precies het echte noorden; de camerastand gaat uit van het echte.
    lon, lat = VAN_RD.transform(x0, y0)
    n = np.subtract(NAAR_RD.transform(lon, lat + 1e-4), (x0, y0))
    a = np.arctan2(n[0], n[1]) + draai
    e, m = np.asarray(x) - x0 - schuif[0], np.asarray(y) - y0 - schuif[1]
    P = np.stack([e * np.cos(a) - m * np.sin(a), e * np.sin(a) + m * np.cos(a), np.asarray(dz) - schuif[2]], -1)
    R, _ = cv2.Rodrigues(np.array(d["computed_rotation"], float))
    Q = P @ R.T
    w, h = d["width"], d["height"]
    if d["camera_type"] == "spherical":
        u = np.arctan2(Q[..., 0], Q[..., 2]) / (2 * np.pi) + 0.5
        v = np.arctan2(Q[..., 1], np.hypot(Q[..., 0], Q[..., 2])) / np.pi + 0.5
        return u, v, np.linalg.norm(Q, axis=-1)
    f, k1, k2 = d["camera_parameters"][:3]
    z = np.where(np.abs(Q[..., 2]) < 1e-6, 1e-6, Q[..., 2])
    p, q = Q[..., 0] / z, Q[..., 1] / z
    r2 = p * p + q * q
    s = f * (1 + r2 * (k1 + r2 * k2)) * max(w, h)
    # Ver buiten beeld slaat de lensformule om; daar hoort niets te landen.
    buiten = (Q[..., 2] < 0.3) | (r2 > 3)
    return np.where(buiten, -9, p * s / w + 0.5), np.where(buiten, -9, q * s / h + 0.5), Q[..., 2]


MODEL = "https://huggingface.co/Xenova/segformer-b0-finetuned-cityscapes-1024-1024/resolve/main/onnx/model.onnx"
_net = {}


def soort(i):
    """Wat staat waar op de foto: klassen van Cityscapes (2 gebouw, 3 muur, 8 groen, 10 lucht, 13 auto, ...)."""
    pad = MAP / f"{i}_soort.png"
    if not pad.exists():
        import onnxruntime as ort
        if not _net:
            m = MAP / "segformer-b0.onnx"
            if not m.exists():
                m.write_bytes(urllib.request.urlopen(MODEL, timeout=300).read())
            _net["s"] = ort.InferenceSession(str(m), providers=["CPUExecutionProvider"])
        f = beeld(i)
        q = cv2.resize(f, (1024, int(round(1024 * f.shape[0] / f.shape[1] / 32)) * 32), interpolation=cv2.INTER_AREA)
        x = ((q[..., ::-1] / 255.0 - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype(np.float32)
        o = _net["s"].run(None, {_net["s"].get_inputs()[0].name: x})[0][0].transpose(1, 2, 0)
        o = np.dstack([cv2.resize(o[..., k:k + 4], (q.shape[1] // 2, q.shape[0] // 2), interpolation=cv2.INTER_LINEAR) for k in range(0, 19, 4)])
        cv2.imwrite(str(pad), o.argmax(-1).astype(np.uint8))
    return cv2.imread(str(pad), cv2.IMREAD_GRAYSCALE)

"""Huizen in detail: voorgevel, voortuin en dak per adres, uit BAG, 3DBAG, kadaster en luchtfoto."""
import json
import math
import urllib.request

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box, shape

from gebied import OORSPRONG, OUT, RAW

OX, OY = OORSPRONG
STRATEN = ["de Ruyterstraat"]
KADASTER = ("https://service.pdok.nl/kadaster/kadastralekaart/wfs/v5_0?service=WFS&version=2.0.0&request=GetFeature"
            "&typeNames=kadastralekaart:Perceel&outputFormat=application/json&srsName=EPSG:28992&count=1000&startIndex=%d&bbox=%d,%d,%d,%d,EPSG:28992")


def percelen(straat, gebied):
    pad = RAW / "percelen" / (straat.replace(" ", "_") + ".json")
    if not pad.exists():
        pad.parent.mkdir(exist_ok=True)
        uit = []
        while True:
            with urllib.request.urlopen(KADASTER % (len(uit), *gebied), timeout=60) as r:
                deel = json.load(r)["features"]
            uit += deel
            if len(deel) < 1000:
                break
        pad.write_text(json.dumps(uit))
    return [shape(f["geometry"]) for f in json.loads(pad.read_text())]


def huizen():
    """Per adres: pand, voorgevel als lijn (links naar rechts, gezien vanaf de straat), voortuin."""
    net = json.loads((OUT / "net.json").read_text())["kanten"]
    vbo, pand = [], {}
    for f in sorted((RAW / "bag_vbo").glob("*.json")):
        vbo += [q for q in json.loads(f.read_text()) if q["properties"]["openbare_ruimte"] in STRATEN]
    pids = {q["properties"]["pandidentificatie"] for q in vbo}
    alle = []
    for f in sorted((RAW / "bag_pand").glob("*.json")):
        for q in json.loads(f.read_text()):
            g = shape(q["geometry"])
            g = g if g.is_valid else g.buffer(0)
            alle.append(g)
            if q["properties"]["identificatie"] in pids:
                pand[q["properties"]["identificatie"]] = g
    boom = shapely.STRtree(alle)
    uit = []
    for straat in STRATEN:
        weg = shapely.union_all([LineString([(a + OX, OY - b) for a, b in k["p"]]) for k in net
                                 if (k.get("n") or "").lower() == straat.lower()])
        hier = [q for q in vbo if q["properties"]["openbare_ruimte"] == straat]
        x0, y0, x1, y1 = shapely.union_all([pand[q["properties"]["pandidentificatie"]] for q in hier]).buffer(20).bounds
        P = percelen(straat, (x0, y0, x1, y1))
        for q in sorted(hier, key=lambda q: q["properties"]["huisnummer"]):
            p = q["properties"]
            g = pand[p["pandidentificatie"]]
            c = g.centroid
            n = shapely.shortest_line(c, weg)
            d = np.subtract(n.coords[-1], n.coords[0])
            d /= np.hypot(*d)
            # De voorgevel is de langste muur die naar de straat kijkt en niet tegen een buurpand staat.
            ring = np.asarray(shapely.geometry.polygon.orient(max(getattr(g, "geoms", [g]), key=lambda a: a.area).simplify(0.05)).exterior.coords)[:, :2]
            best = None
            for a, b in zip(ring[:-1], ring[1:]):
                l = np.hypot(*(b - a))
                if l < 1.5:
                    continue
                t = (b - a) / l
                buiten = np.array([t[1], -t[0]])
                m = (a + b) / 2 + buiten * 0.6
                if buiten @ d < 0.75 or any(alle[j].contains(Point(m)) for j in boom.query(Point(m))):
                    continue
                if best is None or l > best[0]:
                    best = (l, a, b, t, buiten)
            if best is None:
                print("geen voorgevel", p["huisnummer"])
                continue
            l, a, b, t, buiten = best
            # Voortuin: het deel van het perceel voor de gevel.
            perceel = max((h for h in P if h.contains(q_punt(q, g))), key=lambda h: -h.area, default=None)
            tuin = Polygon()
            if perceel is not None:
                voor = Polygon([a - t * 40, b + t * 40, b + t * 40 + buiten * 30, a - t * 40 + buiten * 30])
                tuin = perceel.intersection(voor).difference(shapely.union_all([alle[j] for j in boom.query(perceel)]))
                tuin = tuin.buffer(-0.05).buffer(0.05)
            uit.append(dict(nr=p["huisnummer"], pid=p["pandidentificatie"], a=a, b=b, t=t, n=buiten, L=l, pand=g, tuin=tuin, jaar=p["bouwjaar"]))
    return uit


def q_punt(q, g):
    p = Point(q["geometry"]["coordinates"])
    return p if g.contains(p) else g.representative_point()


# --- wat er per huis bekend is ------------------------------------------------------
# De luchtfoto kijkt schuin: hoge punten staan verschoven langs de straat. Daardoor zijn kopgevels en de
# witte lijst boven de pui zichtbaar. Maten in meters vanaf de linkerhoek, gezien vanaf de straat.
GEVELSTEEN = (186, 158, 118)  # geelbruine baksteen: kopgevels op de luchtfoto, tint van straatfoto's uit de buurt
KOZIJN = (232, 231, 226)
PUI = {5: (0.1, 3.4), 7: (0.1, 3.4), 9: (0.2, 3.4), 11: (0.1, 3.4), 15: (0.1, 3.3), 17: (0.3, 3.4), 19: (0.7, 3.9),
       21: (2.8, 5.9), 25: (2.7, 5.7), 27: (2.4, 5.7), 31: (0.8, 4.0), 33: (2.6, 5.4), 37: (2.4, 5.8), 39: (0.3, 4.1),
       41: (3.1, 5.9), 43: (1.1, 4.0), 53: (3.1, 6.1)}
# Bij een aanbouw staat een deel van de gevel verder naar voren of naar achteren: (u0, u1, diepte).
AANBOUW = {22: dict(L=6.5, raam=(0.2, 2.7, 0), deur=(4.55, 1.0), boven=0),
           23: dict(L=6.1, raam=(0.3, 3.1, 0), deur=(4.7, -1.5), boven=-1.5),
           35: dict(L=5.6, raam=(0.4, 3.5, 0), deur=(4.75, -1.5), boven=-1.5)}
ZONDER = {26, 28, 29, 30, 32}  # vrijstaand of afwijkend: hier is de voorgevel niet uit de foto te halen
# Schoorstenen: (u, v) in de luchtfoto, v negatief = richting nok, vóór correctie voor de scheefstand.
SCHOORSTEEN = {1: (-0.4, -4.6), 3: (-0.9, -4.6), 4: (0.8, -3.9), 5: (-0.8, -4.6), 7: (-0.7, -4.6), 8: (0.7, -4.1), 9: (-0.8, -4.8),
               11: (-0.8, -4.6), 12: (0.8, -4.1), 13: (-0.8, -4.6), 15: (-0.6, -4.6), 16: (0.3, -3.9), 17: (-0.6, -4.6),
               19: (0.3, -4.4), 20: (0.1, -4.0), 21: (0.0, -4.4), 24: (0.1, -4.0), 25: (-0.2, -4.5), 27: (-0.3, -4.4),
               31: (0.8, -4.5), 33: (0.8, -4.4), 37: (0.6, -4.4), 39: (0.5, -4.5), 41: (0.4, -4.5), 47: (0.8, -4.4),
               49: (0.9, -4.4), 53: (0.5, -4.4)}
PX = 0.08


def scheefstand(y):
    """Verschuiving op de foto in meters per meter hoogte, gemeten aan de kopgevels."""
    return float(np.interp(OY - y, [-740, -505], [0.345, 0.27]))


def bouw(W, hoogte, driehoeken):
    """Schrijft huizen.json en huizen.jpg; geeft per pand door wat het vak zelf niet meer hoeft te tekenen."""
    from PIL import Image
    from rasterio.features import rasterize
    from rasterio.transform import from_origin

    from wegbeeld import monster
    H = huizen()
    pids = {h["pid"]: h for h in H}
    langs = next(h["t"] for h in H if h["nr"] % 2)  # de foto helt langs de straat, van de oneven kant gezien naar rechts
    alles = shapely.union_all([h["pand"].buffer(5) for h in H] + [h["tuin"] for h in H])
    x0, y0, x1, y1 = [math.floor(q) for q in alles.bounds[:2]] + [math.ceil(q) for q in alles.bounds[2:]]
    bw, bh = round((x1 - x0) / PX), round((y1 - y0) / PX)
    uv = lambda x, y: np.column_stack([(x - x0) / (x1 - x0), (y - y0) / (y1 - y0)])

    lagen = {"dak": ([], [], []), "tuin": ([], [], [])}

    def bij(laag, p, z, k, idx):
        P, U, I = lagen[laag]
        n = sum(len(q) for q in P)
        P.append(np.column_stack([p[:, 0] - OX, z, OY - p[:, 1]]))
        U.append(uv(p[:, 0] + langs[0] * k, p[:, 1] + langs[1] * k))
        I.append(np.asarray(idx).ravel() + n)

    import mapbox_earcut
    gebruikt, nok = [], {}
    for f in sorted((RAW / "3dbag").glob("*.json")):
        x, y = map(int, f.stem.split("_"))
        if not box(x - 50, y - 50, x + 550, y + 550).intersects(alles):
            continue
        for q in json.loads(f.read_text()):
            o = next(o for o in q["CityObjects"].values() if o["type"] == "Building")
            pid = o["attributes"]["identificatie"].split(".")[-1]
            if pid not in pids or pid in nok:
                continue
            v = np.array(q["vertices"], float) * q["transform"]["scale"] + q["transform"]["translate"]
            grond = o["attributes"]["b3_h_maaiveld"]
            nok[pid] = float(v[:, 2].max())
            for g in (g for o in q["CityObjects"].values() for g in o.get("geometry", []) if g["lod"] == "2.2"):
                for schil, w in zip(g["boundaries"], g["semantics"]["values"]):
                    for vlak, s in zip(schil, w):
                        if g["semantics"]["surfaces"][s]["type"] != "RoofSurface":
                            continue
                        pts = np.concatenate([v[r] for r in vlak])
                        idx = mapbox_earcut.triangulate_float64(pts[:, :2], np.cumsum([len(r) for r in vlak]).astype(np.uint32)).reshape(-1, 3)
                        if not len(idx):
                            continue
                        k = scheefstand(pts[0, 1]) * (pts[:, 2] - grond)
                        d = pts[idx]
                        r, s_ = d[:, 1] - d[:, 0], d[:, 2] - d[:, 0]
                        om = r[:, 0] * s_[:, 1] - r[:, 1] * s_[:, 0] < 0
                        idx = np.where(om[:, None], idx[:, ::-1], idx)
                        bij("dak", pts, pts[:, 2], k, idx)
                        gebruikt.append(shapely.MultiPoint(np.column_stack([pts[:, 0] + langs[0] * k, pts[:, 1] + langs[1] * k])).convex_hull.buffer(0.4))

    struiken, gevels = [], []
    for h in H:
        a, t, n, L = h["a"], h["t"], h["n"], h["L"]
        m = (h["a"] + h["b"]) / 2
        g0 = float(hoogte(W["H"], *(a + t * L / 2 + n * 0.5)))
        # Voortuin: foto op de grond, in stukken van een meter zodat hij het maaiveld volgt.
        tuin = h["tuin"]
        gebruikt.append(tuin.buffer(0.4))
        for d in getattr(tuin, "geoms", [tuin]):
            if d.is_empty or d.geom_type != "Polygon" or d.area < 0.5:
                continue
            bx0, by0, bx1, by1 = d.bounds
            for i in np.arange(math.floor(bx0), bx1, 2.5):
                for j in np.arange(math.floor(by0), by1, 2.5):
                    s = d.intersection(box(i, j, i + 2.5, j + 2.5))
                    for r in getattr(s, "geoms", [s]):
                        if r.geom_type == "Polygon" and r.area > 0.01:
                            p, idx = driehoeken(r)
                            if len(idx):
                                bij("tuin", p, hoogte(W["H"], p[:, 0], p[:, 1]) + 0.1, 0, idx)
        struiken += beplanting(W, tuin, h["pand"], monster, hoogte)
        if h["nr"] in SCHOORSTEEN:
            u, v = SCHOORSTEEN[h["nr"]]
            q = m + t * u + n * v - langs * scheefstand(m[1]) * (nok[h["pid"]] + 0.6 - g0)
            gevels.append(["schoorsteen", round(q[0] - OX, 2), round(nok[h["pid"]], 2), round(OY - q[1], 2), round(math.atan2(t[1], t[0]), 3)])
        if h["nr"] in ZONDER:
            continue
        x = AANBOUW.get(h["nr"], {})
        L = x.get("L", L)
        if "raam" in x:
            raam, deur, boven = x["raam"], x["deur"], x["boven"]
        else:
            r = PUI.get(h["nr"]) or ((0.2, 3.4) if h["nr"] % 2 else (L - 3.4, L - 0.2))
            r = (max(0.2, r[0]), min(L - 0.2, r[1]))
            raam, deur, boven = (*r, 0), ((r[1] + L) / 2 if r[0] < L - r[1] else r[0] / 2, 0), 0
        gevels.append(["gevel", round(a[0] - OX, 2), round(g0, 2), round(OY - a[1], 2), round(math.atan2(t[1], t[0]), 4), round(L, 2),
                       h["nr"], [round(float(q), 2) for q in raam], [round(float(q), 2) for q in deur], boven])

    X, Y = np.meshgrid(x0 + (np.arange(bw) + 0.5) * PX, y1 - (np.arange(bh) + 0.5) * PX)
    beeld = np.nan_to_num(monster(X, Y))
    masker = rasterize([(g, 1) for g in gebruikt if not g.is_empty], (bh, bw), transform=from_origin(x0, y1, PX, PX), dtype=np.uint8) == 1
    beeld = np.where(masker[..., None], np.clip((beeld - 100) * 1.12 + 104, 0, 255), 110).astype(np.uint8)
    Image.fromarray(beeld).save(OUT / "huizen.jpg", quality=84, optimize=True)
    uit = {"steen": GEVELSTEEN, "gevels": gevels, "struiken": struiken}
    for naam, (P, U, I) in lagen.items():
        uit[naam] = {"p": np.concatenate(P).round(2).ravel().tolist(), "u": np.concatenate(U).round(5).ravel().tolist(), "i": np.concatenate(I).tolist()}
    c = alles.centroid
    uit["midden"] = [round(c.x - OX), round(OY - c.y), round(max(x1 - x0, y1 - y0) / 2)]
    (OUT / "huizen.json").write_text(json.dumps(uit, separators=(",", ":")))
    print(len(H), "huizen in detail,", len(struiken), "struiken, foto", bw, "x", bh)
    return {p: (h["n"], h["nr"] not in ZONDER) for p, h in pids.items()}, shapely.union_all([h["tuin"] for h in H])


def beplanting(W, tuin, pand, monster, hoogte):
    """Struiken waar de foto groen, rood of geel blad laat zien; hoogte uit de hoogtemeting."""
    from scipy import ndimage as nd
    if tuin.is_empty:
        return []
    s = 0.1
    x0, y0, x1, y1 = tuin.bounds
    X, Y = np.meshgrid(np.arange(x0, x1, s), np.arange(y0, y1, s))
    in_ = shapely.contains_xy(tuin.buffer(-0.15), X, Y)
    f = np.nan_to_num(monster(X, Y)).astype(float)
    som = f.sum(-1) + 1
    groen = (2 * f[..., 1] - f[..., 0] - f[..., 2]) / som
    bont = (f.max(-1) - f.min(-1)) / som
    ruw = nd.generic_gradient_magnitude(f.mean(-1), nd.sobel)
    m = nd.gaussian_filter(((groen > 0.03) | (bont > 0.12) & (f.sum(-1) < 480) | (groen > 0.012) & (ruw > 60)).astype(float), 1.2) > 0.5
    m &= in_
    m = nd.binary_opening(m, iterations=2)
    d = nd.distance_transform_edt(m) * s
    uit = []
    while len(uit) < 40:
        k = np.unravel_index(np.argmax(d), d.shape)
        r = d[k]
        if r < 0.2:
            break
        r = min(r, 0.75)
        x, y = X[k], Y[k]
        vrij = pand.distance(Point(x, y)) > 0.8
        h = float(hoogte_boven(W, x, y)) if vrij else 0
        h = float(np.clip(h if h > 0.25 else 0.35 + r * 0.7, 0.3, 2.4))
        kl = np.median(f[(X - x) ** 2 + (Y - y) ** 2 < r * r], 0)
        uit.append([round(x - OX, 2), round(float(hoogte(W["H"], x, y)), 2), round(OY - y, 2), round(float(r) * 1.15, 2), round(h, 2), *[int(q) for q in kl]])
        d[(X - x) ** 2 + (Y - y) ** 2 < (r * 1.35) ** 2] = 0
    return uit


def hoogte_boven(W, x, y):
    R = W["R"]
    r, c = int(R.y1 - y), int(x - R.x0)
    return np.nan_to_num(W["dsm"][r, c] - W["dtm"][r, c])

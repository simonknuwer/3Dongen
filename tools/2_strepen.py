"""Neemt wegmarkering en rood asfalt over van de luchtfoto (8 cm), binnen de BGT-verharding.

Uit: data-raw/strepen.json  {"wit": [ring, ...], "rood": [ring, ...]} in RD.
Elke streep is een lichte, smalle vlek op de weg. Rechthoekige vlekken worden als strakke
rechthoek teruggegeven; pijlen, fietssymbolen en haaientanden houden hun eigen vorm.
"""
import json
import pickle
import sys
from multiprocessing import Pool

import cv2
import numpy as np
import shapely
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from shapely.geometry import Polygon, box, shape

from bronnen import hoogteligging, lees_bgt
from gebied import RAW
from wegbeeld import PX, blok, chm, roodheid

RAND = 3.0  # meter overlap met de buren
W = {}


def mozaiek(x, y):
    n, m = 1562, round(RAND / PX)
    uit = np.zeros((n + 2 * m, n + 2 * m, 3), np.uint8)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            f = blok(x + a * 125, y + b * 125)
            if f is None:
                continue
            r, k = m - b * n, m + a * n
            r0, k0, r1, k1 = max(r, 0), max(k, 0), min(r + n, n + 2 * m), min(k + n, n + 2 * m)
            uit[r0:r1, k0:k1] = f[r0 - r:r1 - r, k0 - k:k1 - k]
    return uit, from_origin(x - m * PX, y + 125 + m * PX, PX, PX)


def schijf(meter):
    d = max(3, int(round(meter / PX)) | 1)
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (d, d))


def knip(g, lengte):
    """Lange, gebogen strepen in stukken van 8 m, zodat ieder stuk recht genoeg is."""
    if lengte > 8 and not g.is_empty:
        a, b, c, d = g.bounds
        g = [q for x in np.arange(a, c, 8) for y in np.arange(b, d, 8) for q in [shapely.intersection(g, box(x, y, x + 8, y + 8))]]
    else:
        g = [g]
    return [p for q in g for p in getattr(q, "geoms", [q]) if p.geom_type == "Polygon" and p.area > 0.03]


def vlekken(m, licht, auto, tf, eigen, hoek0):
    x0, y0 = hoek0
    lab, n = nd.label(m, np.ones((3, 3)))
    wit = []
    for i, s in enumerate(nd.find_objects(lab), 1):
        d = lab[s] == i
        opp = d.sum() * PX * PX
        if not 0.05 < opp < 80 or auto[s][d].mean() > 0.35:
            continue
        r, k = np.nonzero(d)
        (cx, cy), zij, hoek = cv2.minAreaRect(np.column_stack([k, r]).astype(np.float32))
        zij = (zij[0] + 1, zij[1] + 1)
        l, w = max(zij) * PX, min(zij) * PX
        vol = opp / (l * w)
        rx, ry = tf * (cx + s[1].start + 0.5, cy + s[0].start + 0.5)
        lang = l > 2.5
        if l < 0.35 or not lang and not (x0 <= rx < x0 + 125 and y0 <= ry < y0 + 125):
            continue
        sterkte = float(licht[s][d].mean())
        if vol > (0.52 if w < 0.42 else 0.62) and w < 0.75 and l / w > 1.4 or vol > 0.75 and w < 0.75:
            # Onscherpte maakt strepen breder dan ze zijn.
            smal = lambda v: max(v - (0.05 if v == max(zij) else 0.09) / PX, 1.2)
            hoekpunten = cv2.boxPoints(((cx + s[1].start + 0.5, cy + s[0].start + 0.5), (smal(zij[0]), smal(zij[1])), hoek))
            ring = [tf * tuple(map(float, p)) for p in hoekpunten]
            if lang:  # lange strepen lopen door in het buurblok; ieder tekent zijn eigen deel
                q = shapely.intersection(Polygon(ring), eigen)
                if q.geom_type != "Polygon" or q.area < 0.02:
                    continue
                ring = list(q.minimum_rotated_rectangle.exterior.coords)[:-1]
                rx, ry = q.centroid.coords[0]
                a, c = np.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), np.hypot(ring[2][0] - ring[1][0], ring[2][1] - ring[1][1])
                l = max(a, c)
            wit.append((ring, l, w, vol, sterkte, rx, ry, 1))
        else:
            for gg, v in shapes(np.pad(d, 1).astype(np.uint8), np.pad(d, 1), transform=tf * tf.translation(s[1].start - 1, s[0].start - 1)):
                q = shape(gg).buffer(-0.03).simplify(0.06)
                if lang:
                    q = shapely.intersection(q, eigen)
                for q in knip(q, l):
                    r4 = np.asarray(q.minimum_rotated_rectangle.exterior.coords)[:-1]
                    za, zb = sorted((np.hypot(*(r4[1] - r4[0])), np.hypot(*(r4[2] - r4[1]))))
                    if l > 5 and za < 0.6 and zb > 1.5 and q.area > 0.66 * za * zb:  # recht stuk van een lange streep
                        wit.append(([list(c) for c in r4], zb if zb < 5 else 9.0, za, 1, max(sterkte, 0.25), *q.centroid.coords[0], 1))
                    elif q.area > 0.03:
                        wit.append(([list(c) for c in q.exterior.coords[:-1]], l, w, vol, sterkte, rx, ry, 0,
                                    [[list(c) for c in r.coords[:-1]] for r in q.interiors]))
    return wit


def verwerk(xy):
    x, y = xy
    foto, tf = mozaiek(x, y)
    eigen = box(x, y, x + 125, y + 125)
    vlak = box(x - RAND, y - RAND, x + 125 + RAND, y + 125 + RAND)
    weg = [W["weg"][i] for i in W["boom"].query(vlak, predicate="intersects")]
    if not weg:
        return [], []
    h, b = foto.shape[:2]
    masker = rasterize([(g, 1) for g in weg], (h, b), transform=tf, dtype=np.uint8)
    # Een enkel blauw vlak per wegdeel zou naden geven; aaneensluiten en dan de trottoirband eraf halen.
    masker = cv2.morphologyEx(masker, cv2.MORPH_CLOSE, schijf(0.3))
    kern = cv2.erode(masker, schijf(0.42)).astype(bool)
    g = cv2.GaussianBlur(foto, (0, 0), 0.6).astype(np.float32).mean(-1)
    # Het zwakste kleurkanaal: wit steekt daar ook af op rode en bruine klinkers.
    zwak = cv2.GaussianBlur(foto, (0, 0), 0.6).astype(np.float32).min(-1)
    basis = cv2.morphologyEx(zwak, cv2.MORPH_OPEN, schijf(0.85))
    licht = (zwak - basis) / np.maximum(basis, 40)
    verz = (foto.max(-1).astype(np.float32) - foto.min(-1)) / np.maximum(foto.max(-1), 40)
    helder = (g > 75) & (verz < 0.22) & kern
    # Auto's: grote vlekken die sterk van het wegdek afwijken.
    buiten = nd.distance_transform_edt(~masker[::4, ::4].astype(bool), return_distances=False, return_indices=True)
    gevuld = np.where(masker, g, cv2.resize(g[::4, ::4][tuple(buiten)], (b, h), interpolation=cv2.INTER_NEAREST))
    klein = cv2.resize(gevuld.astype(np.float32), None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    kf = cv2.medianBlur(np.clip(klein, 0, 255).astype(np.uint8), 41).astype(np.float32)
    apart = (np.abs(klein - kf) > 32).astype(np.uint8)
    apart = cv2.morphologyEx(apart, cv2.MORPH_OPEN, np.ones((4, 4), np.uint8))
    _, al, st, _ = cv2.connectedComponentsWithStats(apart)
    m2 = st[:, cv2.CC_STAT_AREA] * (4 * PX) ** 2
    apart = np.isin(al, np.flatnonzero((m2 > 2.5) & (m2 < 22) & (st[:, 2:4].max(1) * 4 * PX < 7.5))).astype(np.uint8) * (al > 0).astype(np.uint8)
    auto = cv2.resize(cv2.dilate(apart, np.ones((5, 5), np.uint8)), (b, h), interpolation=cv2.INTER_NEAREST).astype(bool)

    wit = vlekken(helder & (licht > 0.16), licht, auto, tf, eigen, (x, y))
    # Tweede ronde voor vage strepen op klinkers; daarvan telt alleen wat straks netjes in een rij ligt.
    gezien = cKDTree([[w[5], w[6]] for w in wit]) if wit else None
    for w in vlekken(helder & (licht > 0.075), licht, auto, tf, eigen, (x, y)):
        if w[7] and w[2] < 0.45 and w[1] < 3.5 and (gezien is None or gezien.query([w[5], w[6]])[0] > 0.35):
            wit.append((*w[:4], min(w[4], 0.15), *w[5:]))

    # Rood asfalt. Klinkers zijn ook roodachtig, dus alleen op vlakken die volgens de BGT asfalt zijn.
    asf = [W["asfalt"][i] for i in W["asfaltboom"].query(vlak, predicate="intersects")]
    if not asf:
        return wit, []
    am = rasterize([(g, 1) for g in asf], (h, b), transform=tf, dtype=np.uint8)
    f = cv2.blur(foto.astype(np.float32) * am[..., None], (9, 9)) / np.maximum(cv2.blur(am.astype(np.float32), (9, 9)), 0.05)[..., None]
    ro = ((roodheid(f) > 0.021) & (am > 0) & ~auto).astype(np.uint8)
    ro = cv2.morphologyEx(ro, cv2.MORPH_CLOSE, schijf(0.9))
    ro = cv2.morphologyEx(ro, cv2.MORPH_OPEN, schijf(0.8)) & am
    uit = []
    for gg, v in shapes(ro, ro.astype(bool), transform=tf):
        q = shapely.intersection(shape(gg).simplify(0.15).buffer(0), eigen)
        for d in getattr(q, "geoms", [q]):
            if d.geom_type == "Polygon" and d.area > 3 and not onder_bomen(d):
                uit.append(shapely.to_wkt(d, rounding_precision=2))
    return wit, uit


def onder_bomen(g):
    p = np.asarray(shapely.segmentize(g.exterior, 1).coords)
    return (chm(p[:, 0], p[:, 1]) > 2.5).mean() > 0.35


def schift(wit):
    """Houdt over wat echt markering is: strepen in een patroon, of groot en scherp genoeg."""
    if not wit:
        return []
    P = np.array([[w[5], w[6]] for w in wit])
    L, B, S, recht = (np.array([w[i] for w in wit]) for i in (1, 2, 4, 7))
    H = np.array([richting(w[0]) for w in wit])
    kroon = chm(P[:, 0], P[:, 1]) > 2.2
    boom = cKDTree(P)
    houd = np.zeros(len(wit), bool)
    for i, buren in enumerate(boom.query_ball_point(P, np.clip(L * 3.2, 2.5, 14))):
        b = np.array([j for j in buren if j != i], int)
        gelijk = rijtje = 0
        if len(b):
            dh = np.abs((H[b] - H[i] + np.pi / 2) % np.pi - np.pi / 2)
            soort = (((recht[b] == recht[i]) | (B[b] < 0.45) & (B[i] < 0.45)) & (np.abs(L[b] / L[i] - 1) < 0.35) & (np.abs(B[b] - B[i]) < 0.14) & (dh < 0.22))
            if L[i] < 1.2 and B[i] > 0.22:  # haaientanden en blokken: de langste zijde zegt daar niets over de richting
                soort |= (L[b] < 1.2) & (B[b] > 0.22) & (np.abs(L[b] * B[b] / (L[i] * B[i]) - 1) < 0.5) & (np.hypot(*(P[b] - P[i]).T) < 1.7)
            gelijk = soort.sum()
            v = P[b] - P[i]
            rijtje = np.sum(soort & (np.abs(-v[:, 0] * np.sin(H[i]) + v[:, 1] * np.cos(H[i])) < 0.16 + 0.03 * np.hypot(*v.T)))
        if 2 < L[i] < 6.5 and 1.0 < B[i] < 2.7:
            continue
        if L[i] > 5 and S[i] > 0.22 and (recht[i] or B[i] < 0.12 * L[i]):
            houd[i] = True
        elif recht[i]:
            houd[i] = rijtje >= 3 if S[i] < 0.16 else (L[i] >= 2 and B[i] < 0.5 and S[i] > 0.24 and not kroon[i]) or gelijk >= (3 if kroon[i] or S[i] < 0.2 else 2)
        else:
            auto = 2.4 < L[i] < 5.6 and 1.1 < B[i] < 2.4 and S[i] > 0.3
            houd[i] = not auto and not kroon[i] and S[i] > 0.21 and (L[i] > 3 or gelijk >= (2 if L[i] < 1.2 else 3))
    # Losse symbolen (pijl, fiets) tellen alleen in de buurt van echte strepen.
    vast = cKDTree(P[houd]) if houd.any() else None
    for i in np.flatnonzero(~houd):
        if vast is not None and not kroon[i] and S[i] > 0.27 and L[i] > 0.8 and not (L[i] > 2.4 and B[i] > 1.1) and vast.query(P[i])[0] < 5:
            houd[i] = True
    return [w for w, h in zip(wit, houd) if h]


def richting(ring):
    r = np.asarray(ring)
    d = np.diff(np.vstack([r, r[:1]]), axis=0)
    k = d[np.argmax(np.hypot(*d.T))]
    return float(np.arctan2(k[1], k[0]))


def vul_aan(wit):
    """Ontbrekende strepen in een regelmatige rij (auto of boomkruin ervoor) alsnog neerleggen."""
    r = [w for w in wit if w[7] and 0.5 < w[1] < 5 and w[2] < 0.4]
    if not r:
        return []
    P = np.array([[w[5], w[6]] for w in r])
    boom, H, nieuw = cKDTree(P), np.array([richting(w[0]) for w in r]), []
    for i, w in enumerate(r):
        u = np.array([np.cos(H[i]), np.sin(H[i])])
        b = np.array([j for j in boom.query_ball_point(P[i], w[1] * 24) if j != i], int)
        if not len(b):
            continue
        d = P[b] - P[i]
        langs, dwars = d @ u, d @ [-u[1], u[0]]
        dh = np.abs((H[b] - H[i] + np.pi / 2) % np.pi - np.pi / 2)
        rij = (np.abs(dwars) < 0.12 + 0.02 * np.abs(langs)) & (dh < 0.12) & (np.abs(np.array([r[j][1] for j in b]) / w[1] - 1) < 0.3)
        achter, voor = -langs[rij & (langs < -0.3)], langs[rij & (langs > 0.3)]
        if not len(achter) or not len(voor):
            continue
        steek, gat = achter.min(), voor.min()  # vorige streep geeft de steek, volgende het gat
        n = round(gat / steek)
        if 2 <= n <= 7 and abs(gat / n - steek) < 0.12 * steek:
            v = (P[b][rij & (langs > 0.3)][np.argmin(voor)] - P[i]) / n
            for k in range(1, n):
                nieuw.append(([[float(p[0] + v[0] * k), float(p[1] + v[1] * k)] for p in w[0]], *w[1:]))
    return nieuw


def main():
    weg = [g for g, p in lees_bgt("wegdeel") if hoogteligging(p) >= 0
           and p.get("functie", "").startswith(("rijbaan", "fietspad", "inrit", "parkeer", "woonerf"))]
    asf = [g for g, p in lees_bgt("wegdeel") if hoogteligging(p) >= 0 and p.get("functie", "").startswith(("rijbaan", "fietspad", "inrit"))
           and (p.get("plus_fysiek_voorkomen") == "asfalt" or not p.get("plus_fysiek_voorkomen") and p.get("fysiek_voorkomen") == "gesloten verharding")]
    W.update(asfalt=asf, asfaltboom=shapely.STRtree(asf))
    W.update(weg=weg, boom=shapely.STRtree(weg))
    bl = [tuple(map(int, p.stem.split("_"))) for p in sorted((RAW / "luchtfoto_hr").glob("*.jpg"))]
    if len(sys.argv) > 1:
        a = [int(v) for v in sys.argv[1:5]]
        bl = [(x, y) for x, y in bl if a[0] - 125 < x < a[2] and a[1] - 125 < y < a[3]]
    with Pool(4) as pool:
        r = pool.map(verwerk, bl, chunksize=4)
    ruw = [w for a, _ in r for w in a]
    if len(sys.argv) == 1:
        (RAW / "cache").mkdir(exist_ok=True)
        pickle.dump(ruw, open(RAW / "cache" / "strepen_ruw.pkl", "wb"))
    wit = schift(ruw)
    extra = vul_aan(wit)
    uit = []
    for w in wit + extra:
        ring = w[0]
        if w[7] and w[1] > 5 and 0.27 < w[2] < 0.6:  # dubbele doorgetrokken streep, op de foto net een brede
            a, b, c, d = (np.array(p) for p in ring)
            if np.hypot(*(b - a)) < np.hypot(*(c - b)):
                a, b, c, d = b, c, d, a
            n = (d - a) / np.hypot(*(d - a))
            m1, m2 = (a + d) / 2, (b + c) / 2
            uit += [[[*(m1 + n * o)], [*(m2 + n * o)], [*(m2 + n * (o + 0.1))], [*(m1 + n * (o + 0.1))]] for o in (-0.16, 0.06)]
            uit = [[[float(v) for v in p] for p in q] for q in uit[-2:]] + uit[:-2]
        else:
            uit.append(ring)
    proef = len(sys.argv) > 1
    if proef:
        (RAW / "strepen_ruw.json").write_text(json.dumps(ruw))
    (RAW / ("strepen_proef.json" if proef else "strepen.json")).write_text(json.dumps(
        {"wit": [[[round(a, 2), round(b, 2)] for a, b in q] for q in uit], "rood": [q for _, a in r for q in a]}))
    print(len(bl), "blokken,", len(ruw), "vlekken,", len(wit), "gehouden,", len(extra), "aangevuld,", sum(len(a) for _, a in r), "rode vlakken")


if __name__ == "__main__":
    main()

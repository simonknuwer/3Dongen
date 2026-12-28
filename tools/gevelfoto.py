"""Echte gevels: projecteert straatfoto's op de muren van 3DBAG en maakt per muur een recht gevelbeeld."""
import json
import sys
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np
import shapely
from scipy.optimize import minimize

from gebied import OORSPRONG, RAW
from straatfoto import beeld, lijst, projecteer, soort

OX, OY = OORSPRONG
GEVEL = (2, 3, 4)  # gebouw, muur, schutting
OOG = 2.0  # camerahoogte boven de straat als eerste schatting


class Stad:
    """Muren en randen uit 3DBAG, met een index op plek."""

    def __init__(self, x0, y0, x1, y1):
        self.muren, self.randen, self.grond, voet = [], [], [], []
        self.voetpid = []
        for f in sorted((RAW / "3dbag").glob("*.json")):
            a, b = map(int, f.stem.split("_"))
            if a + 500 < x0 or a > x1 or b + 500 < y0 or b > y1:
                continue
            for q in json.loads(f.read_text()):
                v = np.array(q["vertices"], float) * q["transform"]["scale"] + q["transform"]["translate"]
                m = v[:, :2].mean(0)
                if not (x0 <= m[0] <= x1 and y0 <= m[1] <= y1):
                    continue
                o = next(o for o in q["CityObjects"].values() if o["type"] == "Building")
                pid, g0 = o["attributes"]["identificatie"].split(".")[-1], o["attributes"].get("b3_h_maaiveld")
                g0 = float(v[:, 2].min()) if g0 is None else g0
                vlakken = [(g["semantics"]["surfaces"][s]["type"], v[vlak[0]]) for o in q["CityObjects"].values() for g in o.get("geometry", [])
                           if g["lod"] == "2.2" for schil, w in zip(g["boundaries"], g["semantics"]["values"]) for vlak, s in zip(schil, w)]
                per = {}
                for soort, r in vlakken:
                    n = np.cross(r, np.roll(r, -1, 0)).sum(0)
                    l = np.linalg.norm(n)
                    if l < 0.02:
                        continue
                    n /= l
                    if soort == "GroundSurface":
                        voet.append(shapely.Polygon(r[:, :2]).buffer(0))
                        self.voetpid.append(pid)
                    elif soort != "RoofSurface" and abs(n[2]) < 0.1:
                        self.muren.append(dict(pid=pid, r=r, n=n[:2] / np.hypot(*n[:2]), g0=g0))
                    for a_, b_ in zip(r, np.roll(r, -1, 0)):
                        if np.linalg.norm(b_ - a_) > 0.6 and max(a_[2], b_[2]) > g0 + 1.8:
                            k = tuple(sorted([tuple(a_.round(2)), tuple(b_.round(2))]))
                            per.setdefault(k, []).append(n)
                for (a_, b_), ns in per.items():
                    if len(ns) < 2 or ns[0] @ ns[1] < 0.95:  # naden binnen één vlak zie je niet
                        self.randen.append((*a_, *b_, g0))
        self.voet = shapely.STRtree(voet)
        self.voeten = voet
        self.randen = np.array(self.randen)
        self.rm = (self.randen[:, :2] + self.randen[:, 3:5]) / 2

    def vrij(self, p, q, pid=None):
        """Staat er geen ander gebouw tussen twee punten?"""
        d = np.subtract(q, p)
        lijn = shapely.LineString([p, q - d / np.hypot(*d) * 0.3])
        return not any(shapely.length(shapely.intersection(self.voeten[i], lijn)) > 0.3 for i in self.voet.query(lijn))


def lijnen(stad, d, straal=40):
    """Zichtbare gebouwranden als puntenrijen rond een foto."""
    p = np.array(d["rd"])
    i = np.flatnonzero(np.hypot(*(stad.rm - p).T) < straal)
    uit = []
    for r in stad.randen[i]:
        a, b = r[:3], r[3:6]
        m = (a + b)[:2] / 2
        if not stad.vrij(p, m):
            continue
        n = max(4, int(np.linalg.norm(b - a) / 0.25))
        q = np.linspace(a, b, n)
        uit.append(np.column_stack([q, np.full(n, r[6]), np.full(n, b[0] - a[0]), np.full(n, b[1] - a[1]), np.full(n, b[2] - a[2])]))
    return np.concatenate(uit) if uit else None


def klik_vast(stad, d, foto, wat=None):
    """Verschuift de camera zo dat de gebouwranden op beeldranden vallen. Geeft (dx, dy, dz, draai), score."""
    L = lijnen(stad, d)
    if L is None or len(L) < 60:
        return None
    h, w = foto.shape[:2]
    k = 900 / w
    g = cv2.GaussianBlur(cv2.cvtColor(cv2.resize(foto, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY), (0, 0), 1.2).astype(np.float32)
    H, B = g.shape
    gx, gy = cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)
    m = np.hypot(gx, gy)
    m = np.minimum(m / (np.percentile(m, 93) + 1e-3), 1)
    if wat is not None:
        # Alleen randen op en langs gebouwen tellen; de rand van gebouw naar lucht telt extra.
        w_ = cv2.resize(wat, (B, H), interpolation=cv2.INTER_NEAREST)
        huis = np.isin(w_, GEVEL).astype(np.uint8)
        lucht = (w_ == 10).astype(np.uint8)
        bij = cv2.dilate(huis, np.ones((7, 7)))
        rand = cv2.GaussianBlur((huis * 255).astype(np.uint8), (0, 0), 2).astype(np.float32)
        rx, ry = cv2.Sobel(rand, cv2.CV_32F, 1, 0), cv2.Sobel(rand, cv2.CV_32F, 0, 1)
        dak = (cv2.dilate(lucht, np.ones((9, 9))) > 0) & (bij > 0)
        m = m * np.where(bij > 0, 0.6, 0.05)
        m = np.where(dak, np.maximum(m, np.minimum(np.hypot(rx, ry) / 120, 1) * 1.6), m)
        gx, gy = np.where(dak, rx, gx), np.where(dak, ry, gy)
    hoek = np.arctan2(gy, gx) * 2
    # Vier richtingskanalen (dubbele hoek), zodat een goot niet op een boomstam vastklikt.
    kan = [(m * np.clip(np.cos(hoek - c), 0, 1)) for c in np.arange(4) * np.pi / 2]
    trap = {s: np.stack([cv2.GaussianBlur(c, (0, 0), s) * (s ** 0.5) for c in kan]) for s in (9, 4, 1.7)}
    P = L[:, :3]
    straat = np.median(L[:, 3]) if len(L) else 0
    grond = straat + OOG
    Q = P + L[:, 4:7] / np.linalg.norm(L[:, 4:7], axis=1)[:, None] * 0.15

    def score(p, s):
        u, v, z = projecteer(d, P[:, 0], P[:, 1], P[:, 2] - grond, p[:3], p[3])
        u2, v2, _ = projecteer(d, Q[:, 0], Q[:, 1], Q[:, 2] - grond, p[:3], p[3])
        ok = (z > 1.5) & (u > 0.01) & (u < 0.99) & (v > 0.01) & (v < 0.99) & (u2 > -1)
        if ok.sum() < 50:
            return 0.0, 0
        a = np.arctan2((v2 - v)[ok] * H, (u2 - u)[ok] * B) * 2 + np.pi  # randrichting staat haaks op de helling
        i, j = (v[ok] * H).astype(int), (u[ok] * B).astype(int)
        T = trap[s][:, i, j]
        w_ = np.stack([np.clip(np.cos(a - c), 0, 1) for c in np.arange(4) * np.pi / 2])
        gewicht = 1 / np.sqrt(np.clip(z[ok], 4, 40))
        return float(((T * w_).sum(0) * gewicht).sum() / gewicht.sum()), int(ok.sum())

    straf = lambda p: 0.012 * ((p[0] / 1.5) ** 2 + (p[1] / 1.5) ** 2 + (p[2] / 0.4) ** 2 + (p[3] / 0.02) ** 2)
    best, sb = np.zeros(4), -9
    z = np.random.default_rng(0)
    proef = np.vstack([np.zeros(4), z.normal(0, 1, (260, 4)) * (1.5, 1.5, 0.35, 0.02)])
    rang = sorted(((score(p, 9)[0] - straf(p) * 3, tuple(p)) for p in proef), reverse=True)[:4]
    for _, p in rang:
        for s in (9, 4, 1.7):
            r = minimize(lambda q: -(score(q, s)[0] - straf(q)), p, method="Nelder-Mead",
                         options=dict(maxiter=110, initial_simplex=np.vstack([p, np.asarray(p) + np.diag([0.5, 0.5, 0.15, 0.01]) * {9: 1, 4: 0.6, 1.7: 0.25}[s]])))
            p = r.x
        q = score(p, 1.7)[0] - straf(p)
        if q > sb:
            best, sb = np.array(p), q
    # Hoeveel beter is dit dan een willekeurige stand? Dat zegt of het echt vastzit.
    rest = np.array([score(best + z.normal(0, 1, 4) * (1.2, 1.2, 0.3, 0.03), 1.7)[0] for _ in range(40)])
    return best, float((sb - rest.mean()) / (rest.std() + 1e-6)), sb, grond


# --- per muur ----------------------------------------------------------------------
PX = 0.035


def kies_beelden(stad, fotos, aantal=8):
    """Per muur de foto's die er het best zicht op hebben: [(muur, [(waarde, foto-id)])]."""
    P = np.array([d["rd"] for d in fotos])
    boom = shapely.STRtree(shapely.points(P))
    uit = []
    for m in stad.muren:
        r, n = m["r"], m["n"]
        lang = np.array([-n[1], n[0]])  # vanaf de straat gezien naar rechts
        s = r[:, :2] @ lang
        m["u0"], m["u1"], m["z0"], m["z1"] = s.min(), s.max(), m["g0"], r[:, 2].max()
        if m["u1"] - m["u0"] < 2.4 or r[:, 2].min() > m["g0"] + 1 or m["z1"] - m["z0"] < 2.4:
            continue
        m["lang"], m["diep"] = lang, float(np.mean(r[:, :2] @ n))
        c = lang * (m["u0"] + m["u1"]) / 2 + n * m["diep"]
        kand = []
        for i in boom.query(shapely.Point(c).buffer(24)):
            v = P[i] - c
            a = np.hypot(*v)
            cos = v @ n / a
            if cos < 0.3 or a < 3:
                continue
            q = np.array([lang * u + n * m["diep"] for u in np.linspace(m["u0"] + 0.1, m["u1"] - 0.1, 3)])
            d = fotos[i]
            u, w, z = projecteer(d, np.repeat(q[:, 0], 2), np.repeat(q[:, 1], 2), np.tile([m["z0"] + 0.5 - m["g0"] - OOG, m["z1"] - m["g0"] - OOG], 3))
            in_ = ((u > -0.02) & (u < 1.02) & (w > -0.02) & (w < 1.02)).mean()
            if in_ < 0.6:
                continue
            kand.append((in_ * cos / (6 + a), i))
        kand.sort(reverse=True)
        goed, plek = [], []
        for w, i in kand:
            if len(goed) == aantal:
                break
            if any(np.hypot(*(P[i] - p)) < 0.9 for p in plek) or not stad.vrij(P[i], c + n * 0.2):
                continue
            goed.append((w, fotos[i]["id"]))
            plek.append(P[i])
        if goed:
            uit.append((m, goed))
    return uit


def vul(beeld_, gat, vorm):
    """Vult wat achter een heg of auto zat met kale gevel van dezelfde muur."""
    h, b = gat.shape
    ph, pb = min(12, h // 4), min(22, b // 3)
    f = beeld_.astype(np.float32)
    goed = ~gat & vorm
    if goed.sum() < 200:
        return beeld_
    med = np.median(f[goed], 0)
    af = np.abs(f - med).sum(-1)
    af[~goed] = 900
    som = cv2.boxFilter(af, -1, (pb, ph), anchor=(0, 0), borderType=cv2.BORDER_CONSTANT)[:h - ph, :b - pb]
    y, x = np.unravel_index(np.argmin(som), som.shape)
    lap = f[y:y + ph, x:x + pb]
    lap = np.clip(lap - cv2.GaussianBlur(lap, (0, 0), 3), -14, 14) + np.median(lap, (0, 1))  # alleen de voegen, geen vlekken
    dubbel = np.vstack([np.hstack([lap, lap[:, ::-1]]), np.hstack([lap[::-1], lap[::-1, ::-1]])])
    vlak = np.tile(dubbel, (h // (2 * ph) + 1, b // (2 * pb) + 1, 1))[:h, :b]
    # Rafels langs de uitsnede horen nog bij de auto of heg.
    gat = cv2.dilate(gat.astype(np.uint8), np.ones((5, 5))) > 0
    klein = cv2.inpaint(beeld_, gat.astype(np.uint8), 4, cv2.INPAINT_TELEA).astype(np.float32)
    # Smalle gaten (lantaarnpaal) gewoon dichttrekken, brede vullen met steen.
    diep = cv2.distanceTransform(gat.astype(np.uint8), cv2.DIST_L2, 5)
    w = np.clip((diep - 4) / 6, 0, 1)[..., None]
    return np.clip(np.where(gat[..., None], klein * (1 - w) + vlak * w, f), 0, 255).astype(np.uint8)


def gevelbeeld(m, standen, haal):
    """Recht gevelbeeld uit meerdere foto's; None als er te weinig te zien is."""
    b, h = int(round((m["u1"] - m["u0"]) / PX)), int(round((m["z1"] - m["z0"]) / PX))
    U, Z = np.meshgrid(m["u0"] + (np.arange(b) + 0.5) * PX, m["z1"] - (np.arange(h) + 0.5) * PX)
    X, Y = m["lang"][0] * U + m["n"][0] * m["diep"], m["lang"][1] * U + m["n"][1] * m["diep"]
    s = np.column_stack([m["r"][:, :2] @ m["lang"] - m["u0"], m["z1"] - m["r"][:, 2]]) / PX
    vorm = np.zeros((h, b), np.uint8)
    cv2.fillPoly(vorm, [s.round().astype(np.int32)], 1)
    vorm = vorm > 0
    beelden, sift = [], cv2.SIFT_create(1500, contrastThreshold=0.02)
    for waarde, d, (p, grond) in standen:
        foto = haal(d["id"])
        u, v, z = projecteer(d, X, Y, Z - grond, p[:3], p[3])
        H, B = foto.shape[:2]
        k = cv2.remap(foto, (u * B).astype(np.float32), (v * H).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        ok = (u > 0.002) & (u < 0.998) & (v > 0.002) & (v < 0.998)
        # Kolommen waar een ander gebouw voor staat doen niet mee.
        stap = max(1, int(0.4 / PX))
        zicht = [G["stad"].vrij(np.add(d["rd"], p[:2]), m["lang"] * (m["u0"] + (c + 0.5) * PX) + m["n"] * (m["diep"] + 0.3)) for c in range(0, b, stap)]
        ok &= np.repeat(zicht, stap)[:b][None]
        w_ = cv2.remap(G["soort"](d["id"]), (u * G["soort"](d["id"]).shape[1]).astype(np.float32), (v * G["soort"](d["id"]).shape[0]).astype(np.float32), cv2.INTER_NEAREST, borderValue=255)
        # Lucht op de plek van een muur: dan klopt de stand of de muur niet.
        if ((w_ == 10) & vorm).sum() > 0.07 * max(1, (ok & vorm).sum()):
            continue
        ok &= cv2.dilate((~np.isin(w_, GEVEL)).astype(np.uint8), np.ones((7, 7))) == 0
        if (ok & vorm).sum() < 0.3 * vorm.sum():
            continue
        g = cv2.createCLAHE(3, (4, 4)).apply(cv2.cvtColor(k, cv2.COLOR_BGR2GRAY))
        kp, ds = sift.detectAndCompute(g, cv2.erode(ok.astype(np.uint8), np.ones((9, 9))) * 255)
        beelden.append((k.astype(np.float32), ok, np.array([q.pt for q in kp], np.float32).reshape(-1, 2), ds))
    # Alle paren koppelen op herkenningspunten; de foto met de meeste koppelingen is de basis.
    paar = {}
    for i in range(len(beelden)):
        for j in range(len(beelden)):
            if i == j or min(len(beelden[i][2]), len(beelden[j][2])) < 12:
                continue
            mt = cv2.BFMatcher().knnMatch(beelden[j][3], beelden[i][3], k=2)
            goed = [q[0] for q in mt if len(q) == 2 and q[0].distance < 0.78 * q[1].distance]
            # De standen kloppen al op een meter na: een koppeling die verder springt is onzin.
            pj, pi_ = beelden[j][2][[q.queryIdx for q in goed]], beelden[i][2][[q.trainIdx for q in goed]]
            dicht = np.abs(pj - pi_).max(1) < 1.6 / PX if len(goed) else np.zeros(0, bool)
            if dicht.sum() < 10:
                continue
            A, inl = cv2.estimateAffine2D(pj[dicht], pi_[dicht], method=cv2.RANSAC, ransacReprojThreshold=4, maxIters=4000)
            if A is None or inl.sum() < 9 or np.abs(A[:, :2] - np.eye(2)).max() > 0.2:
                continue
            paar[i, j] = A
    lagen, ligging = [], []
    if beelden:
        tel = [sum((i, j) in paar for j in range(len(beelden))) - 0.1 * i for i in range(len(beelden))]
        i = int(np.argmax(tel))
        k0, ok0 = beelden[i][:2]
        lagen, ligging = [(k0, ok0)], [np.eye(2, 3)]
        for j in range(len(beelden)):
            if (i, j) not in paar:
                continue
            A = paar[i, j]
            k = cv2.warpAffine(beelden[j][0], A, (b, h), flags=cv2.INTER_LINEAR)
            ok = cv2.warpAffine(beelden[j][1].astype(np.uint8), A, (b, h), flags=cv2.INTER_NEAREST) > 0
            samen = ok & ok0
            if samen.mean() < 0.15:
                continue
            k = k * np.clip((np.median(k0[samen], 0) + 8) / (np.median(k[samen], 0) + 8), 0.4, 2.5)
            lagen.append((k, ok))
            ligging.append(A)
        # Elke foto heeft een eigen kleine fout in de stand; de middelste ligging is de beste gok.
        if len(lagen) > 2:
            M = np.median(ligging, 0)
            terug = cv2.invertAffineTransform(M)
            lagen = [(cv2.warpAffine(k.astype(np.float32), terug, (b, h), flags=cv2.INTER_LINEAR),
                      cv2.warpAffine(o.astype(np.uint8), terug, (b, h), flags=cv2.INTER_NEAREST) > 0) for k, o in lagen]
    if not lagen:
        return None
    K = np.stack([np.where(o[..., None], k, np.nan) for k, o in lagen])
    n = np.sum([o for _, o in lagen], 0)
    if ((n > 0) & vorm).sum() < 0.5 * vorm.sum():
        return None
    ruis = 1.0
    if len(lagen) > 2:
        # De mediaan haalt auto's en takken weg; waar de foto's het eens zijn wint de scherpste.
        with np.errstate(all="ignore"):
            med = np.nanmedian(K, 0)
        af = np.nan_to_num(np.abs(K - med[None]).max(-1), nan=999)
        af = np.stack([cv2.GaussianBlur(np.minimum(a, 120).astype(np.float32), (0, 0), 7) for a in af]) + np.arange(len(af))[:, None, None] * 1.5
        eerste = np.argmin(af, 0)
        oneens = af.min(0) > 38
        uit = np.take_along_axis(K, eerste[None, ..., None], 0)[0]
        uit = np.where(np.isnan(uit), med, uit)
        ruis = float(oneens.mean())
    else:
        uit = K[0]
        for q in K[1:]:
            uit = np.where(np.isnan(uit), q, uit)
    gat = np.isnan(uit).any(-1)
    uit = np.clip(np.nan_to_num(uit), 0, 255).astype(np.uint8)
    if gat.any():
        uit = vul(uit, gat, vorm)
    f = uit.astype(np.float32)
    som = f.sum(-1) + 1
    groen = ((2 * f[..., 1] - f[..., 0] - f[..., 2]) / som > 0.09).mean()
    # Schaduwkanten ophalen: in de wereld zorgt de zon zelf voor licht en donker.
    # Schaduw kleurt blauw; dat blauw halveren we.
    med = np.median(f, (0, 1)) + 1
    if med[0] > med[2]:
        f = f * np.array([(med[2] / med[0]) ** 0.4, 1, (med[0] / med[2]) ** 0.4])
    licht = np.median(som) / 3
    f = f * np.clip((112 / licht) ** 0.7, 1, 2)  # alleen ophalen: wit stucwerk moet wit blijven
    return np.clip(f, 0, 255).astype(np.uint8), len(lagen), float(groen), ruis


# --- alles -------------------------------------------------------------------------
G = {"soort": soort}


def _stand(i):
    try:
        r = klik_vast(G["stad"], G["foto"][i], beeld(i), soort(i))
        return i, None if r is None else [r[0].tolist(), r[1], r[2], r[3]]
    except Exception as fout:
        return i, None


def _muur(k):
    m, g = G["muren"][k]
    st = [(w, G["foto"][i], (G["stand"][i][0], G["stand"][i][3])) for w, i in g if G["stand"].get(i)]
    try:
        o = gevelbeeld(m, st, beeld)
    except Exception as fout:
        print("muur", k, fout)
        return k, None
    if o is None or o[2] > 0.3 or (o[1] > 2 and o[3] > 0.3):
        return k, None
    return k, o[0]


def sleutel(m):
    c = m["r"].mean(0)
    return f"{m['pid']}_{c[0]:.0f}_{c[1]:.0f}"


def main():
    import mapbox_earcut
    from multiprocessing import get_context

    from gebied import OUT, VAK
    gebied = (122500, 403000, 125500, 406000)
    fotos = [d for d in lijst(*gebied) if d["captured_at"] > 1.7e12 and d["camera_type"] == "perspective"]
    G["stad"] = Stad(*gebied)
    G["foto"] = {d["id"]: d for d in fotos}
    G["muren"] = kies_beelden(G["stad"], fotos)
    ids = sorted({i for _, g in G["muren"] for _, i in g})
    pad = RAW / "straatfoto" / "standen2.json"
    G["stand"] = json.loads(pad.read_text()) if pad.exists() else {}
    rest = [i for i in ids if i not in G["stand"]]
    print(len(G["muren"]), "muren,", len(ids), "foto's, nog te plaatsen", len(rest), flush=True)
    for n, i in enumerate(ids, 1):
        soort(i)
        if n % 500 == 0:
            print("herkend", n, flush=True)
    cv2.setNumThreads(1)
    with get_context("fork").Pool(4) as pool:
        for n, (i, r) in enumerate(pool.imap_unordered(_stand, rest, 8), 1):
            G["stand"][i] = r
            if n % 400 == 0:
                print(n, flush=True)
                pad.write_text(json.dumps(G["stand"]))
    pad.write_text(json.dumps(G["stand"]))
    beelden = {}
    with get_context("fork").Pool(4) as pool:
        for n, (k, o) in enumerate(pool.imap_unordered(_muur, range(len(G["muren"])), 4), 1):
            if o is not None:
                beelden[k] = o
            if n % 200 == 0:
                print("muur", n, "gelukt", len(beelden), flush=True)
    # Dubbele muren (overlap tussen kaartbladen) en, na keuring op het oog, alles wat niet in tools/gevel_ja.json staat vervallen.
    ja = Path(__file__).with_name("gevel_ja.json")
    ja = set(json.loads(ja.read_text())) if ja.exists() and "--keur" not in sys.argv else None
    uniek = {}
    for k in sorted(beelden):
        q = sleutel(G["muren"][k][0])
        if q not in uniek and (ja is None or q in ja):
            uniek[q] = k
    beelden = {k: beelden[k] for k in uniek.values()}
    if "--keur" in sys.argv:
        import pickle
        (RAW / "straatfoto" / "keur.pkl").write_bytes(pickle.dumps([(sleutel(G["muren"][k][0]), len(G["muren"][k][1]), o) for k, o in sorted(beelden.items())]))
        print(len(beelden), "ter keuring")
        return
    # Steenkleur per pand, zodat muren zonder foto bij de voorgevel passen. Zelfde ophaling als in web/js/gevels.js.
    kleur = defaultdict(list)
    for k, o in beelden.items():
        h = o.shape[0]
        q = o[int(h * 0.1):int(h * (0.5 if h * PX > 5 else 0.7))].reshape(-1, 3)[:, ::-1]
        kleur[G["muren"][k][0]["pid"]].append((o.size, np.median(q, 0)))
    steen = {}
    for pid, l in kleur.items():
        c = np.average([q for _, q in l], axis=0, weights=[w for w, _ in l]) / 255
        steen[pid] = np.clip(255 * (1.4 * (c ** 2.2) ** 0.87) ** (1 / 2.2), 0, 240).round().astype(int).tolist()
    Path(__file__).with_name("gevel_steen.json").write_text(json.dumps(steen, separators=(",", ":")))
    vakken = defaultdict(list)
    for k, o in beelden.items():
        m = G["muren"][k][0]
        c = m["r"].mean(0)
        vakken[int((c[0] - OX + 200) // VAK), int((OY - c[1] + 100) // VAK)].append((k, o))
    map_ = OUT / "gevel"
    map_.mkdir(exist_ok=True)
    for oud in map_.glob("*"):
        oud.unlink()
    lijst_, tot = [], 0
    B = 2048
    for (i, j), l in sorted(vakken.items()):
        l.sort(key=lambda q: -q[1].shape[0])
        x = y = rij = 0
        plek = []
        for k, o in l:
            if o.shape[1] > B or o.shape[0] > 700:
                o = cv2.resize(o, None, fx=(f := min(B / o.shape[1], 700 / o.shape[0])), fy=f, interpolation=cv2.INTER_AREA)
            if x + o.shape[1] > B:
                x, y, rij = 0, y + rij + 2, 0
            if y + o.shape[0] > 4096:
                continue
            plek.append((k, o, x, y))
            x, rij = x + o.shape[1] + 2, max(rij, o.shape[0])
        H = y + rij
        atlas = np.zeros((H, B, 3), np.uint8)
        P, U, I, pids = [], [], [], []
        for k, o, x, y in plek:
            h, b = o.shape[:2]
            atlas[y:y + h, x:x + b] = o
            m = G["muren"][k][0]
            s = np.column_stack([m["r"][:, :2] @ m["lang"] - m["u0"], m["r"][:, 2]])
            idx = mapbox_earcut.triangulate_float64(s, np.array([len(s)], np.uint32)).reshape(-1, 3)
            if not len(idx):
                continue
            a, b_, c = s[idx[:, 0]], s[idx[:, 1]], s[idx[:, 2]]
            om = (b_[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b_[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) < 0
            idx = np.where(om[:, None], idx[:, ::-1], idx)
            n0 = sum(len(q) for q in P)
            q = m["r"][:, :2] + m["n"] * 0.035
            P.append(np.column_stack([q[:, 0] - OX, m["r"][:, 2], OY - q[:, 1]]))
            uu = np.clip(s[:, 0] / (m["u1"] - m["u0"]), 0, 1) * (b - 2) + 1
            vv = np.clip((m["z1"] - s[:, 1]) / (m["z1"] - m["z0"]), 0, 1) * (h - 2) + 1
            U.append(np.column_stack([(x + uu) / B, 1 - (y + vv) / H]))
            I.append(idx.ravel() + n0)
            pids.append(m["pid"])
        naam = f"g_{i}_{j}"
        cv2.imwrite(str(map_ / f"{naam}.jpg"), atlas, [cv2.IMWRITE_JPEG_QUALITY, 80, cv2.IMWRITE_JPEG_OPTIMIZE, 1])
        (map_ / f"{naam}.json").write_text(json.dumps(dict(p=np.concatenate(P).round(2).ravel().tolist(), u=np.concatenate(U).round(5).ravel().tolist(),
                                                           i=np.concatenate(I).tolist()), separators=(",", ":")))
        p = np.concatenate(P)
        lijst_.append([naam, *(round(float(q)) for q in (p[:, 0].min(), p[:, 2].min(), p[:, 0].max(), p[:, 2].max()))])
        tot += (map_ / f"{naam}.jpg").stat().st_size
    makers = sorted({G["foto"][i]["creator"]["username"] for k in beelden for _, i in G["muren"][k][1] if G["foto"][i].get("creator")})
    (OUT / "gevels.json").write_text(json.dumps(dict(delen=lijst_, makers=makers), separators=(",", ":")))
    print(len(beelden), "muren met echte foto,", len({G["muren"][k][0]["pid"] for k in beelden}), "panden, %.1f MB," % (tot / 1e6), "makers", makers)


if __name__ == "__main__":
    main()

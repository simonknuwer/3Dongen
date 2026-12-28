"""Bouwt per vak van 500 m een binair bestand met grond, panden, bomen en straatmeubilair.

Bestand (gzip): uint32 kopgrootte, JSON-kop, daarna de blokken die de kop noemt.
Wereldassen: x = oost, y = hoogte (NAP), z = zuid, in meters vanaf OORSPRONG.
"""
import gzip
import io
import json
import math
import sys
import zlib
from collections import defaultdict
from multiprocessing import get_context
from pathlib import Path

import mapbox_earcut
import numpy as np
import rasterio
import shapely
from PIL import Image
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon, box

from bronnen import hoogteligging, lees_bgt
from gebied import OORSPRONG, OUT, RAW, VAK, vakken
import huizen
from wegbeeld import chm as luchthoogte
from wegbeeld import monster, roodheid

OX, OY = OORSPRONG
CEL = 10
FIJN = 5

ASFALT, BETONSTEEN, KLINKER, TEGEL, BETON, GRAS, STRUIK, BOS, AKKER, WEIDE, ZAND, ERF, WATER, KUNSTGRAS, MARKERING, BAND = range(16)
BASISKLEUR = {
    ASFALT: (96, 97, 99), BETONSTEEN: (132, 126, 120), KLINKER: (136, 98, 82), TEGEL: (158, 155, 148),
    BETON: (165, 163, 157), GRAS: (104, 124, 66), STRUIK: (82, 88, 56), BOS: (84, 78, 54), AKKER: (124, 104, 78),
    WEIDE: (98, 126, 62), ZAND: (176, 160, 130), ERF: (128, 122, 104), WATER: (52, 66, 66),
    KUNSTGRAS: (70, 118, 66), MARKERING: (232, 232, 226), BAND: (178, 176, 170),
}
# Gebruiksklassen voor het rijden: wat voor ondergrond is dit?
RIJBAAN, FIETSPAD, STOEP, PARKEER, GROEN, NAT, OVERIG, DEK = 1, 2, 3, 4, 5, 6, 7, 8

W = {}  # gedeelde lagen, gevuld voor het forken


# --- lagen klaarzetten ------------------------------------------------------
def verharding(p):
    plus, fys = p.get("plus_fysiek_voorkomen"), p.get("fysiek_voorkomen")
    m = {"betonstraatstenen": BETONSTEEN, "tegels": TEGEL, "gebakken klinkers": KLINKER, "asfalt": ASFALT,
         "grasklinkers": BETONSTEEN, "sierbestrating": KLINKER, "cementbeton": BETON, "beton element": BETON,
         "gravel": ZAND, "zand": ZAND, "grind": ZAND, "puin": ZAND, "schelpen": ZAND, "boomschors": BOS,
         "kunststof": KUNSTGRAS, "gras- en kruidachtigen": GRAS}.get(plus)
    if m is not None:
        return m
    return {"gesloten verharding": ASFALT, "open verharding": BETONSTEEN, "half verhard": ZAND, "onverhard": ZAND,
            "zand": ZAND, "erf": ERF, "groenvoorziening": GRAS}.get(fys, ERF)


ROOD = (156, 84, 72)


def roodtint(kleur, foto, mat):
    """Fietspad dat op de foto rood is, ook echt rood maken; de foto is altijd wat flets."""
    r, g, b = foto
    if r < 0 or (r - (g + b) / 2) / (r + g + b) < (0.035 if mat in (ASFALT, TEGEL) else 0.06):
        return kleur
    return meng(ROOD, np.asarray(foto), 0.5)


def grondvlakken():
    """[(vlak, materiaal, klasse, opstand, stoepband?, niveau)]"""
    uit = []

    def bij(g, *rest):
        # BGT-bogen zijn opgeknipt in honderden puntjes; 2 cm nauwkeurig is genoeg.
        g = g.simplify(0.02)
        for d in getattr(g, "geoms", [g]):
            if d.geom_type == "Polygon" and d.area > 0.02:
                uit.append((d, *rest))

    for g, p in lees_bgt("wegdeel"):
        n, f, m = hoogteligging(p), p.get("functie", ""), verharding(p)
        if n < 0:
            continue
        if f.startswith("voetpad") or f in ("voetgangersgebied",):
            # Trottoir: 30 x 30 in halfsteensverband, behalve waar echt iets anders ligt.
            if m in (BETONSTEEN, ERF) or m == TEGEL:
                m = TEGEL
            bij(g, m, STOEP, 0.09, True, n)
        elif f == "fietspad":
            bij(g, m, FIETSPAD, 0.03, False, n)
        elif f == "inrit":
            bij(g, m, RIJBAAN, 0.04, False, n)
        elif f == "parkeervlak":
            bij(g, m, PARKEER, 0.0, False, n)
        else:
            bij(g, m, RIJBAAN, 0.0, False, n)
    for g, p in lees_bgt("ondersteunendwegdeel"):
        n, eiland = hoogteligging(p), p.get("functie") == "verkeerseiland"
        if n >= 0:
            m = verharding(p)
            bij(g, m, STOEP if eiland or m != GRAS else GROEN, 0.11 if eiland else 0.0, eiland, n)
    groen = {"grasland agrarisch": WEIDE, "bouwland": AKKER, "grasland overig": WEIDE, "loofbos": BOS, "houtwal": BOS,
             "gemengd bos": BOS, "naaldbos": BOS, "boomteelt": AKKER, "fruitteelt": GRAS, "struiken": STRUIK,
             "moeras": GRAS, "heide": STRUIK}
    for g, p in lees_bgt("begroeidterreindeel"):
        if hoogteligging(p) != 0:
            continue
        f, plus = p.get("fysiek_voorkomen"), p.get("plus_fysiek_voorkomen")
        if f == "groenvoorziening":
            m = {"planten": STRUIK, "heesters": STRUIK, "bodembedekkers": STRUIK, "bosplantsoen": BOS,
                 "struikrozen": STRUIK}.get(plus, GRAS)
            bij(g, m, GROEN, 0.06, True, 0)
        else:
            bij(g, groen.get(f, GRAS), GROEN, 0.0, False, 0)
    for g, p in lees_bgt("onbegroeidterreindeel"):
        if hoogteligging(p) == 0:
            m = verharding(p)
            bij(g, m, OVERIG, 0.07 if m in (ERF, TEGEL, BETONSTEEN, KLINKER) else 0.02, False, 0)
    for g, p in lees_bgt("ondersteunendwaterdeel"):
        if hoogteligging(p) == 0:
            bij(g, GRAS, GROEN, 0.0, False, 0)
    for g, p in lees_bgt("waterdeel"):
        if hoogteligging(p) == 0:
            if "droge sloot" in p.get("type", ""):
                bij(g, GRAS, GROEN, -0.35, False, 0)
            else:
                bij(g, WATER, NAT, 0.0, False, 0)
    return uit


class Raster:
    """Meterraster over het hele gebied; rij 0 ligt in het noorden."""

    def __init__(self, vs):
        self.x0, self.y0 = min(v[0] for v in vs) - VAK, min(v[1] for v in vs) - VAK
        self.x1, self.y1 = max(v[0] for v in vs) + 2 * VAK, max(v[1] for v in vs) + 2 * VAK
        self.vorm = (self.y1 - self.y0, self.x1 - self.x0)
        self.tf = from_origin(self.x0, self.y1, 1, 1)

    def venster(self, x, y, n=VAK):
        r = self.y1 - (y + n)
        return slice(r, r + n), slice(x - self.x0, x - self.x0 + n)

    def monster(self, a, x, y):
        """Bilineair, x en y in RD."""
        return nd.map_coordinates(a, [self.y1 - np.asarray(y) - 0.5, np.asarray(x) - self.x0 - 0.5], order=1, mode="nearest")


def tegel(soort, x, y, f):
    a = rasterio.open(RAW / soort / f"{x}_{y}.tif").read(1)
    a = np.where(a > 1e6, np.nan, a)[:1000, :1000]
    with np.errstate(all="ignore"):
        import warnings
        warnings.simplefilter("ignore")
        return f(a.reshape(500, 2, 500, 2), axis=(1, 3)).astype(np.float32)


def bouw_terrein(vs, vlakken):
    R = Raster(vs)
    dtm = np.full(R.vorm, np.nan, np.float32)
    dsm = dtm.copy()
    for x, y in vs:
        v = R.venster(x, y)
        dtm[v] = tegel("dtm", x, y, np.nanmean)
        dsm[v] = tegel("dsm", x, y, np.nanmax)
    leeg = np.isnan(dtm)
    i = nd.distance_transform_edt(leeg, return_distances=False, return_indices=True)
    dtm = dtm[tuple(i)]
    # Gaten (onder panden) vloeiend vullen, gemeten grond alleen licht gladstrijken.
    glad = nd.gaussian_filter(dtm, 6)
    dtm = np.where(nd.binary_dilation(leeg, iterations=1), glad, dtm)
    dtm = nd.gaussian_filter(dtm, 1.1)
    dsm = np.where(np.isnan(dsm), dtm, dsm)

    # Rijdekken van bruggen: hoogte uit het oppervlaktemodel, een stukje naar buiten doorgetrokken.
    dek = [v[0] for v in vlakken if v[5] > 0] + [g for g, p in lees_bgt("overbruggingsdeel")
                                                 if p.get("type_overbruggingsdeel") == "dek"]
    masker = rasterize([(g, 1) for g in dek], R.vorm, transform=R.tf, dtype=np.uint8, all_touched=False)
    rustig = nd.percentile_filter(dsm, 30, 5) if masker.any() else dsm
    kern = nd.binary_erosion(masker) | masker.astype(bool)
    i = nd.distance_transform_edt(~kern, return_distances=False, return_indices=True)
    dekh = nd.gaussian_filter(rustig[tuple(i)], 1.5)

    # Hoogte op een raster van 5 m; vlakke cellen van 10 m worden echt vlak, zodat
    # het driehoeksnet en de natuurkunde precies dezelfde grond zien.
    gx = np.arange(R.x0, R.x1 + 1, FIJN)
    gy = np.arange(R.y0, R.y1 + 1, FIJN)
    H = R.monster(dtm, *np.meshgrid(gx, gy))
    n10 = ((len(gy) - 1) // 2, (len(gx) - 1) // 2)
    a, b, c, d = H[:-1:2, :-1:2], H[:-1:2, 2::2], H[2::2, :-1:2], H[2::2, 2::2]
    fout = np.max(np.abs([
        H[:-1:2, 1::2] - (a + b) / 2, H[2::2, 1::2] - (c + d) / 2, H[1::2, :-1:2] - (a + c) / 2,
        H[1::2, 2::2] - (b + d) / 2, H[1::2, 1::2] - (a + b + c + d) / 4]), axis=0)
    fijn = fout > 0.09
    assert fijn.shape == n10
    # Rand tussen een grove en een fijne cel: midden op de rechte lijn, dan ontstaat er geen kier.
    links = np.pad(fijn, ((0, 0), (1, 0))) & np.pad(fijn, ((0, 0), (0, 1)))
    onder = np.pad(fijn, ((1, 0), (0, 0))) & np.pad(fijn, ((0, 1), (0, 0)))
    H[1::2, ::2] = np.where(links, H[1::2, ::2], (H[:-1:2, ::2] + H[2::2, ::2]) / 2)
    H[::2, 1::2] = np.where(onder, H[::2, 1::2], (H[::2, :-1:2] + H[::2, 2::2]) / 2)
    H[1::2, 1::2] = np.where(fijn, H[1::2, 1::2], (a + b + c + d) / 4)
    H = np.round(H, 2)
    D = np.round(R.monster(dekh, *np.meshgrid(gx, gy)), 2)
    print(f"terrein klaar; {fijn.mean():.0%} fijne cellen, dekvlakken {len(dek)}", flush=True)
    return R, dtm, dsm, H, D, fijn


def hoogte(G, x, y):
    R = W["R"]
    fx, fy = (np.asarray(x) - R.x0) / FIJN, (np.asarray(y) - R.y0) / FIJN
    i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
    u, v = fx - i, fy - j
    return ((G[j, i] * (1 - u) + G[j, i + 1] * u) * (1 - v) + (G[j + 1, i] * (1 - u) + G[j + 1, i + 1] * u) * v)


# --- net bouwen ---------------------------------------------------------------
class Net:
    def __init__(self, cx, cy, schaal=100):
        self.cx, self.cy, self.s = cx, cy, schaal
        self.p, self.k, self.i, self.n = [], [], [], 0

    def bij(self, xy, h, idx, mat, kleur):
        xy = np.asarray(xy, float)
        self.p.append(np.column_stack([xy[:, 0] - self.cx, h, self.cy - xy[:, 1], np.full(len(xy), mat / self.s)]))
        k = np.empty((len(xy), 4), np.uint8)
        k[:, :3], k[:, 3] = kleur, 255
        self.k.append(k)
        self.i.append(np.asarray(idx, np.uint32) + self.n)
        self.n += len(xy)

    def blokken(self):
        if not self.n:
            return np.zeros((0, 4), np.int16), np.zeros((0, 4), np.uint8), np.zeros(0, np.uint32)
        p = np.clip(np.round(np.concatenate(self.p) * self.s), -32768, 32767).astype(np.int16)
        return p, np.concatenate(self.k), np.concatenate(self.i)


def driehoeken(poly):
    ringen = [np.asarray(poly.exterior.coords)[:-1, :2]] + [np.asarray(r.coords)[:-1, :2] for r in poly.interiors]
    pts = np.concatenate(ringen)
    idx = mapbox_earcut.triangulate_float64(pts, np.cumsum([len(r) for r in ringen]).astype(np.uint32))
    t = idx.reshape(-1, 3)
    if len(t):
        a, b, c = pts[t[:, 0]], pts[t[:, 1]], pts[t[:, 2]]
        opp = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
        t = t[np.abs(opp) > 1e-5]
        opp = opp[np.abs(opp) > 1e-5]
        t = np.where(opp[:, None] < 0, t[:, ::-1], t)  # linksom in RD = naar boven gericht
    return pts, t.ravel()


def polys(g):
    if g.geom_type == "Polygon":
        return [g] if g.area > 1e-4 else []
    return [d for q in getattr(g, "geoms", []) for d in polys(q)]


def cellen(x, y):
    R, fijn = W["R"], W["fijn"]
    uit = []
    for cx in range(x, x + VAK, CEL):
        for cy in range(y, y + VAK, CEL):
            if fijn[(cy - R.y0) // CEL, (cx - R.x0) // CEL]:
                uit += [box(cx + a, cy + b, cx + a + FIJN, cy + b + FIJN) for a in (0, FIJN) for b in (0, FIJN)]
            else:
                uit.append(box(cx, cy, cx + CEL, cy + CEL))
    return np.array(uit), shapely.STRtree(uit)


def leg(net, poly, cel, boom, G, op, mat, kleur):
    """Vlak over het terrein leggen, in stukken per rastercel."""
    q = boom.query(poly, predicate="intersects")
    if not len(q):
        return
    for s in shapely.intersection(cel[q], poly):
        for d in polys(s):
            pts, idx = driehoeken(d)
            if len(idx):
                net.bij(pts, hoogte(G, pts[:, 0], pts[:, 1]) + op, idx, mat, kleur)


def rand(net, lijn, boven, onder, mat, kleur, stap=5):
    """Verticaal wandje langs een lijn; boven en onder zijn functies van (x, y)."""
    for l in getattr(lijn, "geoms", [lijn]):
        if l.geom_type not in ("LineString", "LinearRing") or l.length < 0.05:
            continue
        xy = np.asarray(shapely.segmentize(l, stap).coords)[:, :2]
        n = len(xy)
        i = np.arange(n - 1)
        idx = np.column_stack([i, i + n, i + 1, i + 1, i + n, i + n + 1]).ravel()
        net.bij(np.concatenate([xy, xy]), np.r_[boven(xy[:, 0], xy[:, 1]), onder(xy[:, 0], xy[:, 1])], idx, mat, kleur)


def kleurmediaan(foto, ids, n):
    """Per id de kleur uit de luchtfoto; iets boven de mediaan, zodat schaduw minder telt."""
    v = ids.ravel()
    volg = np.argsort(v, kind="stable")
    v = v[volg]
    f = foto.reshape(-1, 3)[volg]
    grens = np.searchsorted(v, np.arange(1, n + 2))
    uit = np.full((n, 3), -1.0)
    for i in range(n):
        s = f[grens[i]:grens[i + 1]]
        if len(s) >= 6:
            if len(s) > 4000:
                s = s[:: len(s) // 4000]
            licht = s.sum(1)
            a, b = np.percentile(licht, (45, 85))
            uit[i] = s[(licht >= a) & (licht <= b)].mean(0)
    return uit


def meng(basis, foto, deel):
    b = np.array(basis, float)
    return tuple(int(c) for c in np.clip(b if foto[0] < 0 else b * (1 - deel) + foto * deel, 0, 255))


# --- panden ---------------------------------------------------------------------
STEEN = {
    "oud": [(122, 70, 54), (134, 80, 62), (112, 66, 54), (146, 96, 74), (150, 108, 86), (214, 208, 196)],
    "wederopbouw": [(150, 92, 68), (160, 104, 78), (138, 86, 66), (168, 120, 90)],
    "zeventig": [(150, 118, 88), (132, 98, 74), (164, 138, 106), (118, 86, 68), (176, 156, 128)],
    "nieuw": [(140, 82, 62), (158, 112, 84), (110, 78, 66), (190, 170, 142), (96, 74, 66), (168, 128, 98)],
    "bedrijf": [(168, 172, 174), (136, 142, 148), (196, 198, 196), (110, 118, 128), (150, 144, 134)],
    "schuur": [(96, 82, 66), (120, 98, 76), (74, 68, 60), (136, 120, 100), (140, 90, 70)],
}
# Steenkleur uit straatfoto's (gevelfoto.py).
GEVELKLEUR = json.loads(q.read_text()) if (q := Path(__file__).with_name("gevel_steen.json")).exists() else {}
SCHUUR, WONING, BEDRIJF, KANTOOR, WINKEL, KAS, KALEMUUR, DAKKAPEL = range(8)


def pandsoort(b, opp, glas):
    doel = (b or {}).get("gebruiksdoel") or ""
    if glas:
        return KAS
    if not b or not b.get("aantal_verblijfsobjecten"):
        return SCHUUR if opp < 250 else BEDRIJF
    if "winkel" in doel:
        return WINKEL
    if "woon" in doel:
        return WONING
    if "industrie" in doel or "overige" in doel:
        return BEDRIJF
    return KANTOOR


def bouw_panden(x, y, cx, cy, foto):
    ruw = json.loads((RAW / "3dbag" / f"{x}_{y}.json").read_text())
    bag, vbo = W["bag"], W["vbo"]
    P, U, K, I, info, voet = [], [], [], [], [], []
    n = ni = 0
    keuze = []
    for f in ruw:
        t = f["transform"]
        v = np.array(f["vertices"], float) * t["scale"] + t["translate"]
        mid = v[:, :2].mean(0)
        if not (x <= mid[0] < x + VAK and y <= mid[1] < y + VAK):
            continue
        ouder = next(o for o in f["CityObjects"].values() if o["type"] == "Building")
        delen = [g for o in f["CityObjects"].values() for g in o.get("geometry", []) if g["lod"] == "2.2"]
        if delen:
            keuze.append((v, ouder["attributes"], delen))
    # Dakkleur per pand uit de luchtfoto.
    ringen = []
    for v, a, delen in keuze:
        grond = []
        for g in delen:
            for schil, w in zip(g["boundaries"], g["semantics"]["values"]):
                for vlak, s in zip(schil, w):
                    if g["semantics"]["surfaces"][s]["type"] == "GroundSurface":
                        r = Polygon(v[vlak[0]][:, :2])
                        grond.append(r if r.is_valid else r.buffer(0))
        ringen.append(shapely.union_all(grond) if grond else Polygon())
    schaal = foto.shape[0] / VAK
    vormen = [(g.buffer(-0.6), i + 1) for i, g in enumerate(ringen) if not g.buffer(-0.6).is_empty]
    ids = rasterize(vormen, foto.shape[:2], transform=from_origin(x, y + VAK, 1 / schaal, 1 / schaal),
                    dtype=np.int32) if vormen else np.zeros(foto.shape[:2], np.int32)
    dak = kleurmediaan(foto, ids, len(ringen))

    for nr, ((v, a, delen), grondvlak) in enumerate(zip(keuze, ringen)):
        pid = a["identificatie"].split(".")[-1]
        b = bag.get(pid)
        opp = grondvlak.area
        soort = pandsoort(b, opp, a.get("b3_is_glas_dak") or a.get("b3_kas_warenhuis"))
        jaar = int(a.get("oorspronkelijkbouwjaar") or 1980)
        z = np.random.default_rng(int(pid) % 2**32)
        groep = ("schuur" if soort == SCHUUR else "bedrijf" if soort == BEDRIJF and jaar > 1950 else
                 "oud" if jaar < 1945 else "wederopbouw" if jaar < 1968 else "zeventig" if jaar < 1990 else "nieuw")
        # Buren uit hetzelfde bouwjaar en dezelfde straat krijgen dezelfde steen.
        adres = vbo.get(pid)
        straat = adres[0] if adres else str(int(v[0, 0]) // 60)
        z2 = np.random.default_rng(abs(hash_tekst(f"{straat}{jaar}")))
        steen = np.array(STEEN[groep][z2.integers(len(STEEN[groep]))], float)
        detail = W["huizen"].get(pid)  # hiervan staan dak, voortuin en voorgevel in huizen.json
        if detail:
            steen = np.array(huizen.GEVELSTEEN, float)
        if pid in GEVELKLEUR:
            steen = np.array(GEVELKLEUR[pid], float)
        else:
            steen = steen * z.uniform(0.96, 1.04)
        steen = np.clip(steen, 0, 255).astype(np.uint8)
        dk = dak[nr] if dak[nr][0] >= 0 else np.array([95, 80, 72.0])
        dk = np.clip((dk - 100) * 1.1 + 96, 25, 235).astype(np.uint8)
        basis = a.get("b3_h_maaiveld")
        if basis is None:
            basis = v[:, 2].min()
        # Onze grond en die van 3DBAG kunnen iets schelen; begin de gevel daar vlak onder.
        grond = float(hoogte(W["H"], mid0 := v[:, 0].mean(), v[:, 1].mean())) if len(v) else basis
        i0 = ni
        for g in delen:
            sem = g["semantics"]
            for schil, waarden in zip(g["boundaries"], sem["values"]):
                for vlak, s in zip(schil, waarden):
                    soortvlak = sem["surfaces"][s]["type"]
                    if soortvlak not in ("RoofSurface", "OuterWallSurface", "WallSurface"):
                        continue
                    ring = [v[r] for r in vlak]
                    pts = np.concatenate(ring)
                    r0 = ring[0]
                    nrm = np.cross(r0, np.roll(r0, -1, 0)).sum(0)
                    m = np.linalg.norm(nrm)
                    if m < 1e-3:
                        continue
                    nrm /= m
                    as_ = int(np.argmax(np.abs(nrm)))
                    vlakjes = np.delete(pts, as_, 1)
                    idx = mapbox_earcut.triangulate_float64(vlakjes, np.cumsum([len(r) for r in ring]).astype(np.uint32))
                    if not len(idx):
                        continue
                    t = idx.reshape(-1, 3)
                    q = np.cross(pts[t[:, 1]] - pts[t[:, 0]], pts[t[:, 2]] - pts[t[:, 0]]) @ nrm
                    t = np.where(q[:, None] < 0, t[:, ::-1], t)
                    muur = soortvlak != "RoofSurface"
                    if detail and not muur:
                        continue
                    wand = soort
                    if muur:
                        langs = np.array([-nrm[1], nrm[0]])
                        lm = np.linalg.norm(langs)
                        if lm < 1e-6:
                            continue
                        u = pts[:, :2] @ (langs / lm)
                        u0 = u.min()
                        u, lang = u - u0, u.max() - u0
                        kleur = steen
                        onder, boven_ = pts[:, 2].min() - basis, pts[:, 2].max() - basis
                        if soort == WONING and onder > 3 and boven_ - onder > 0.8:
                            wand = DAKKAPEL
                        elif detail and detail[1] and nrm[:2] @ detail[0] > 0.9 and onder < 1:
                            wand = KALEMUUR
                    else:
                        # Dak: u langs de helling, voor de rijen pannen; lang = 0 bij plat dak.
                        helling = math.hypot(nrm[0], nrm[1])
                        if helling > 0.12:
                            u = pts[:, :2] @ (np.array([-nrm[1], nrm[0]]) / helling)
                            u, lang = u - u.min(), 1.0
                        else:
                            u, lang = np.zeros(len(pts)), 0.0
                        kleur = dk
                    # Muren tot onder ons maaiveld doortrekken, dan zweeft er niets.
                    zz = pts[:, 2].copy()
                    boven = zz[zz > basis + 1]
                    goot = float(boven.min() - basis) if muur and len(boven) else 0.0
                    if muur:
                        laag = zz < basis + 0.15
                        zz[laag] = np.minimum(zz[laag], grond) - 0.25
                    P.append(np.column_stack([(pts[:, 0] - cx) * 50, zz * 50, (cy - pts[:, 1]) * 50,
                                              np.full(len(pts), wand + (8 if muur else 0))]))
                    U.append(np.column_stack([u * 100, np.full(len(pts), lang * 100),
                                              np.full(len(pts), max(basis, grond) * 50), np.full(len(pts), goot * 100)]))
                    k = np.empty((len(pts), 4), np.uint8)
                    k[:, :3], k[:, 3] = kleur, int(pid) % 251
                    K.append(k)
                    I.append(t.ravel().astype(np.uint32) + n)
                    n += len(pts)
                    ni += t.size
        c = grondvlak.centroid if not grondvlak.is_empty else Point(v[:, :2].mean(0))
        info.append([pid, jaar, (b or {}).get("gebruiksdoel") or "", (b or {}).get("aantal_verblijfsobjecten") or 0,
                     round(opp), (adres[1] if adres else ""), round(float(v[:, 2].max() - basis), 1),
                     round(c.x - OX, 1), round(OY - c.y, 1), soort])
        for d in polys(grondvlak.simplify(0.08)):
            r = np.asarray(d.exterior.coords)[:-1, :2]
            voet.append([nr] + [int(round(q)) for q in np.column_stack([(r[:, 0] - cx) * 100, (cy - r[:, 1]) * 100]).ravel()])
    leeg = np.zeros((0, 4))
    f16 = lambda l: np.clip(np.round(np.concatenate(l) if l else leeg), -32768, 32767).astype(np.int16)
    return (f16(P), f16(U), np.concatenate(K) if K else np.zeros((0, 4), np.uint8),
            np.concatenate(I) if I else np.zeros(0, np.uint32), info, voet, ringen)


def parkeerplekken(g):
    """Verdeel een BGT-parkeervlak in plekken: [(x, y, hoek)]."""
    r = g.minimum_rotated_rectangle
    if r.geom_type != "Polygon" or g.area < 8:
        return []
    c = np.asarray(r.exterior.coords)
    a, b = c[1] - c[0], c[2] - c[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    lang, breed = np.hypot(*a), np.hypot(*b)
    ua, ub, m = a / lang, b / breed, np.asarray(r.centroid.coords[0])
    if breed < 1.7:
        return []
    if breed < 3.3:  # langsparkeren
        rijen, diep, maat, richting_ = [0], breed, 5.7, ua
    elif breed < 7.5:  # haaks
        rijen, diep, maat, richting_ = [0], breed, 2.5, ub
    elif breed < 13:  # twee rijen haaks tegen elkaar
        rijen, diep, maat, richting_ = [-breed / 4, breed / 4], breed / 2, 2.5, ub
    else:
        return []
    n = int(lang / maat + 0.15) or (1 if lang > 4.4 else 0)
    uit = []
    for rij in rijen:
        for i in range(n):
            p = m + ua * ((i + 0.5) / n - 0.5) * lang + ub * rij
            if g.contains(Point(p).buffer(0.8)):
                uit.append((*p, math.atan2(richting_[1], richting_[0])))
    return uit


VERSCHIL = ("gp", "gi", "pp", "pu", "pi", "hp", "hi")


def jpeg(foto):
    uit = io.BytesIO()
    Image.fromarray(foto).resize((768, 768), Image.LANCZOS).save(uit, "JPEG", quality=62)
    return uit.getvalue()


def hash_tekst(s):
    h = 2166136261
    for c in s.encode():
        h = (h ^ c) * 16777619 & 0xFFFFFFFF
    return h


# --- hagen en struiken --------------------------------------------------------------
STRUIKHOOGTE = {"planten": 0.45, "heesters": 0.9, "struikrozen": 0.7, "bodembedekkers": 0.35, "bosplantsoen": 1.3}
TREDEN = (0.4, 0.9, 1.5, 2.3, 3.2)


def chm_fijn(x, y):
    """Hoogte boven de grond op 0,5 m; onder daken en waar niets gemeten is 0."""
    s, t = (rasterio.open(RAW / l / f"{x}_{y}.tif").read(1)[:1000, :1000] for l in ("dsm", "dtm"))
    grof = np.repeat(np.repeat(W["dtm"][W["R"].venster(x, y)], 2, 0), 2, 1)
    t = np.where(t > 1e6, grof, t)
    return np.where(s > 1e6, 0, s - t).astype(np.float32)


def bouw_hagen(x, y, foto, hard, pandmask):
    """[(vlak, hoogte)] van alles wat struik of haag is, nooit op verharding."""
    vak = box(x, y, x + VAK, y + VAK)
    h = chm_fijn(x, y)
    tf = from_origin(x, y + VAK, 0.5, 0.5)
    vast = shapely.union_all(shapely.buffer(hard, 0.12)) if len(hard) else Polygon()
    uit, bezet = [], []
    for i in W["plantboom"].query(vak, predicate="intersects"):
        g, soort = W["planten"][i]
        d = shapely.intersection(g, vak).difference(vast)
        breed = 2 * g.area / g.length
        for q in polys(d):
            if q.area < 0.25 or breed > 1.6 and q.area < 1:
                continue
            m = rasterize([(q, 1)], h.shape, transform=tf, dtype=np.uint8, all_touched=breed < 1).astype(bool)
            v = h[m]
            laag = v[(v > 0.25) & (v < 2.6)]
            standaard = STRUIKHOOGTE.get(soort, 0.5)
            if breed < 1.6:  # een haag: overal even hoog
                std = max(standaard, 0.8 if soort in ("planten", "heesters") else 0)
                hh = float(np.percentile(laag, 60)) if len(laag) >= max(3, 0.15 * len(v)) else std
                uit.append((q, round(min(max(hh, 0.35), 2.2), 2)))
            else:
                uit.append((q, standaard * 0.55 if len(laag) < 0.3 * len(v) else max(0.3, round(float(np.percentile(laag, 30)), 2))))
                bezet.append((q, 1))
                continue
            bezet.append((q, 1))
    # Wat boven de beplanting uitsteekt, plus hagen in tuinen en bermen: uit de hoogtemeting.
    f = foto.astype(np.float32)
    groenig = nd.uniform_filter((2 * f[..., 1] - f[..., 0] - f[..., 2]) / (f.sum(-1) + 1), 3)
    weg = rasterize([(vast, 1)], h.shape, transform=tf, dtype=np.uint8).astype(bool) if not vast.is_empty else np.zeros(h.shape, bool)
    akker = np.isin(np.repeat(np.repeat(W["matraster"][W["R"].venster(x, y)], 2, 0), 2, 1), (AKKER, WEIDE, WATER, KUNSTGRAS))
    plant = rasterize(bezet, h.shape, transform=tf, dtype=np.uint8).astype(bool) if bezet else np.zeros(h.shape, bool)
    glad = nd.median_filter(h, 3)
    m = (glad > 0.4) & (glad < 3.2) & ~weg & ~pandmask & ~akker & ((groenig > 0.02) | plant)
    m = nd.binary_opening(m, np.ones((2, 2)))
    trede = np.digitize(glad, TREDEN) * m
    lab, n = nd.label(m)
    groot = np.bincount(lab.ravel(), minlength=n + 1) >= 6
    trede = (trede * groot[lab]).astype(np.uint8)
    # Kleine hoogtesprongen gladstrijken, anders wordt elke struik een trap.
    trede = np.where(trede > 0, nd.maximum_filter(nd.median_filter(trede, 5), 1), 0).astype(np.uint8)
    for g, t in shapes(trede, trede > 0, transform=tf):
        t = int(t)
        q = shapely.geometry.shape(g).buffer(0.3, join_style="mitre").buffer(-0.35).simplify(0.4)
        if q.is_empty:
            continue
        q = shapely.intersection(q, vak)
        if q.intersects(vast):
            q = q.difference(vast)
        uit += [(d, sum(TREDEN[t - 1:t + 1]) / 2 if t < len(TREDEN) else 2.7) for d in polys(q) if d.area > 1.2]
    return uit


def heg_net(hagen, cx, cy):
    """Uitgetrokken vlak met afgeschuinde bovenrand; vierde getal is de hoogte in de haag (0-1)."""
    P, I, n = [], [], 0
    H = W["H"]

    def punten(xy, op, ao):
        nonlocal n
        xy = np.asarray(xy, float)[:, :2]
        P.append(np.column_stack([(xy[:, 0] - cx) * 100, (hoogte(H, xy[:, 0], xy[:, 1]) + op) * 100, (cy - xy[:, 1]) * 100, np.full(len(xy), ao)]))
        n += len(xy)
        return n - len(xy)

    for g, h in hagen:
        g = shapely.geometry.polygon.orient(shapely.segmentize(g.simplify(0.06), 4))
        for r in [g.exterior, *g.interiors]:
            c = np.asarray(r.coords)
            k, i = len(c), np.arange(len(c) - 1)
            a = punten(c, -0.08, 0)
            b = punten(c, h * 0.82, 82)
            I.append(np.column_stack([a + i, a + i + 1, b + i, b + i, a + i + 1, b + i + 1]).ravel())
        kern = g.buffer(-min(0.16, g.area / g.length * 0.6), join_style="mitre")
        delen = polys(kern)
        kraag = polys(g.difference(kern)) if delen else [g]
        for d in kraag:
            pts, idx = driehoeken(d)
            if len(idx):
                binnen = shapely.distance(shapely.points(pts), g.boundary) > 0.02
                a = punten(pts, np.where(binnen, h, h * 0.82), 90)
                I.append(idx + a)
        for d in delen:
            pts, idx = driehoeken(d)
            if len(idx):
                I.append(idx + punten(pts, h, 100))
    if not I:
        return np.zeros((0, 4), np.int16), np.zeros(0, np.uint32)
    return np.clip(np.round(np.concatenate(P)), -32768, 32767).astype(np.int16), np.concatenate(I).astype(np.uint32)


# --- bomen en fietspaden --------------------------------------------------------------
# Boomvormen: 0 eik (breed rond), 1 naaldboom, 2 zuil, 3 berk, 4 roodbladig, 5 sierboom, 6 dicht en hoog, 7 licht en open, 8 wilg
NAALD = "Abies Picea Pinus Larix Taxus Metasequoia Cedrus Chamaecyparis Calocedrus Thuja Taxodium Sequoiadendron Juniperus Tsuga Pseudotsuga Cupressus".split()
SIER = "Malus Prunus Pyrus Magnolia Amelanchier Crataegus Sorbus Cornus Koelreuteria Mespilus Syringa".split()
OPEN = "Robinia Gleditsia Fraxinus Sophora Styphnolobium Ailanthus Pterocarya Ginkgo Phellodendron Juglans Populus Alnus".split()
DICHT = "Tilia Aesculus Platanus Acer Corylus Liquidambar Liriodendron Fagus Carpinus Ulmus Catalpa Castanea".split()


def boomvorm(naam):
    geslacht = naam.split(" ")[0]
    if any(k in naam for k in ("Atropunicea", "Faassen", "Crimson", "Royal Red", "Goldsworth", "Nigra'", "Purpurea", "Pissardii", "Schwedleri")):
        return 4
    if any(k in naam for k in ("Fastigiat", "Columnar", "Italica", "Frans Fontaine", "Chanticleer", "Koster", "Pyramidal", "Lobel")):
        return 2
    for lijst, v in ((NAALD, 1), (["Betula"], 3), (["Salix"], 8), (SIER, 5), (OPEN, 7), (DICHT, 6)):
        if geslacht in lijst:
            return v
    return 0


def bomenlijst():
    """BGT-bomen met hun vorm: uit de gemeentelijke lijst, anders wat er in dezelfde straat past."""
    bomen = [g if g.geom_type == "Point" else g.centroid for g, p in lees_bgt("vegetatieobject_punt")]
    P = np.array([(g.x, g.y) for g in bomen])
    bekend = [(f["geometry"]["x"], f["geometry"]["y"], boomvorm(f["attributes"]["SOORTNAAM"]))
              for f in json.loads((RAW / "bomen_soort.json").read_text())["features"] if (f["attributes"]["SOORTNAAM"] or "").strip()]
    K = np.array(bekend)
    boom = cKDTree(K[:, :2])
    d, i = boom.query(P)
    vorm = np.where(d < 1.5, K[i, 2], -1).astype(int)
    zeker = int((vorm >= 0).sum())
    vorm = np.where((vorm < 0) & (d < 30), K[i, 2], vorm).astype(int)
    aandeel = np.bincount(K[:, 2].astype(int), minlength=9) / len(K)
    straten = [(k["n"], shapely.LineString([(a + OX, OY - b) for a, b in k["p"]]))
               for k in json.loads((OUT / "net.json").read_text())["kanten"] if k.get("n") and len(k["p"]) > 1]
    sboom = shapely.STRtree([l for _, l in straten])
    pi, si = sboom.query_nearest(shapely.points(P), max_distance=25, all_matches=False)
    straat = dict(zip(pi, si))
    for j in np.flatnonzero(vorm < 0):
        toeval = np.random.default_rng(zlib.crc32(straten[straat[j]][0].encode()) if j in straat else j)
        # Per straat een of twee soorten, in de verhouding van de bomen die wel bekend zijn; verder het bosmengsel.
        if j in straat:
            keus = toeval.choice(9, 2, p=aandeel)
            vorm[j] = keus[0] if (j * 7919) % 10 < 8 else keus[1]
        else:
            vorm[j] = toeval.choice([0, 3, 6, 7], p=[0.45, 0.25, 0.15, 0.15])
    print(zeker, "bomen met soort uit de lijst van", len(bomen), "- verdeling", np.bincount(vorm, minlength=9))
    return list(zip(bomen, vorm))


def fietspadkleur(vlakken):
    """Rood of grijs per fietspadvlak; kleine en onduidelijke vlakken volgen hun buren."""
    v = [q[0] for q in vlakken if q[2] == FIETSPAD and q[5] == 0 and q[1] in (ASFALT, TEGEL)]
    maat, score, kleur = np.array([g.area for g in v]), np.zeros(len(v)), np.full((len(v), 3), np.nan)
    toeval = np.random.default_rng(1)
    for i, g in enumerate(v):
        a, b, c, d = g.bounds
        q = shapely.points(toeval.uniform(a, c, 400), toeval.uniform(b, d, 400))
        q = shapely.get_coordinates(q[shapely.contains(g.buffer(-0.3), q)])[:60]
        if len(q):
            q = q[luchthoogte(q[:, 0], q[:, 1]) < 2.2]
        if len(q) > 3:
            m = np.nanmedian(monster(q[:, 0], q[:, 1]), 0)
            kleur[i] = m
            score[i] = np.clip((roodheid(m[None])[0] - 0.043) * 40, -1, 1)
    boom = shapely.STRtree(v)
    a, b = boom.query(v, predicate="dwithin", distance=0.3)
    m = a != b
    a, b = a[m], b[m]
    s = score * np.minimum(maat, 150)
    for _ in range(12):  # laat de kleur zich langs de route uitspreiden
        som = np.bincount(a, np.clip(s[b], -150, 150), len(v)) * 0.35
        s = score * np.minimum(maat, 150) + som
    rood = s > 0
    gem = np.nanmedian(kleur[rood & (score > 0.3)], 0)
    print(int(rood.sum()), "van", len(v), "fietspadvlakken rood;", int((rood != (score > 0)).sum()), "naar hun buren gezet")
    return {id(g): [float(c) for c in gem] if r else False for g, r in zip(v, rood)}


# --- een vak ----------------------------------------------------------------------
def bouw_vak(xy):
    x, y = xy
    cx, cy = x + VAK / 2, y + VAK / 2
    R, H, D = W["R"], W["H"], W["D"]
    vak = box(x, y, x + VAK, y + VAK)
    foto = np.asarray(Image.open(RAW / "luchtfoto" / f"{x}_{y}.jpg").convert("RGB"))[::2, ::2]
    net = Net(cx, cy)
    cel, celboom = cellen(x, y)

    # Grondvlakken in dit vak
    hier = [W["vlakken"][i] for i in W["boom"].query(vak, predicate="intersects")]
    waterpeil = {}
    stukken = []
    for v in hier:
        g = shapely.intersection(v[0], vak)
        if v[1] == WATER:
            waterpeil[len(stukken)] = W["peil"][id(v[0])]
        stukken.append((g, *v[1:]))
    tf = from_origin(x, y + VAK, 0.5, 0.5)
    ids = rasterize([(g, i + 1) for i, (g, *_r) in enumerate(stukken) if _r[4] == 0 and not g.is_empty],
                    (1000, 1000), transform=tf, dtype=np.int32)
    kleuren = kleurmediaan(foto, ids, len(stukken))

    rijvlak = [g for g, m, k, *_ in stukken if k in (RIJBAAN, PARKEER, FIETSPAD) and _[-1] == 0]
    rijboom = shapely.STRtree(rijvlak)
    vakrand = vak.exterior.buffer(0.02)
    voor_rest = []
    for i, (g, mat, klasse, op, band, niveau) in enumerate(stukken):
        if niveau == 0:
            voor_rest.append(g)
        deel = {ASFALT: 0.6, WATER: 0.25, AKKER: 0.75, WEIDE: 0.65, KUNSTGRAS: 0.8, ERF: 0.7}.get(mat, 0.55)
        kleur = meng(BASISKLEUR[mat], kleuren[i], deel)
        if mat == WATER:
            peil = waterpeil[i]
            for d in polys(g):
                pts, idx = driehoeken(d)
                if len(idx):
                    net.bij(pts, np.full(len(pts), peil), idx, WATER, kleur)
                kant = d.boundary.difference(vakrand)
                rand(net, kant, lambda a, b, p=peil: np.maximum(hoogte(H, a, b), p) + 0.02,
                     lambda a, b, p=peil: np.full(len(a), p - 0.3), GRAS, (88, 92, 58))
            continue
        G = D if niveau > 0 else H
        if klasse == FIETSPAD:
            rood = W["fietsrood"].get(id(hier[i][0]) if niveau == 0 else 0)
            if rood:  # één kleur over de hele route, anders ziet elk BGT-vlak er net anders uit
                kleur = meng(meng(ROOD, np.array(rood), 0.35), np.asarray(kleuren[i], float), 0.12)
            else:
                kleur = roodtint(kleur, kleuren[i], mat) if rood is None else kleur
        if klasse in (RIJBAAN, FIETSPAD) and niveau == 0:
            rode = [W["rood"][j] for j in W["roodboom"].query(g, predicate="intersects")]
            if rode:
                rode = shapely.intersection(g, shapely.union_all(rode))
                q = np.concatenate([np.asarray(shapely.segmentize(d.representative_point().buffer(0.4), 0.2).exterior.coords) for d in polys(rode)] or [np.zeros((0, 2))])
                tint = np.nanmedian(monster(q[:, 0], q[:, 1]), 0) if len(q) else np.full(3, np.nan)
                tint = meng(ROOD, tint if np.isfinite(tint).all() else [-1] * 3, 0.45)
                for s in polys(rode):
                    leg(net, s, cel, celboom, G, op, mat, tint)
                g = g.difference(rode)
        for d in polys(g):
            if band and niveau == 0:
                buren = [rijvlak[j] for j in rijboom.query(d.buffer(0.2), predicate="intersects")]
                if buren:
                    strook = shapely.intersection(d, shapely.union_all(shapely.buffer(buren, 0.13, quad_segs=2)))
                    for s in polys(strook):
                        leg(net, s, cel, celboom, G, op + 0.005, BAND, BASISKLEUR[BAND])
                    d = d.difference(strook)
            for s in polys(d):
                leg(net, s, cel, celboom, G, op, mat, kleur)
        if op > 0.02 or niveau > 0:
            diep = 0.55 if niveau > 0 else 0.04
            for d in polys(g):
                rand(net, d.boundary.difference(vakrand), lambda a, b, G=G, op=op: hoogte(G, a, b) + op,
                     lambda a, b, G=G: hoogte(G, a, b) - diep, BAND if band else BETON if niveau else mat,
                     BASISKLEUR[BAND] if band or niveau else kleur)
    # Wat de BGT niet dekt (vooral onder panden) krijgt een vlak iets lager.
    rest = vak.difference(shapely.union_all(voor_rest)) if voor_rest else vak
    for d in polys(rest.simplify(0.05)):
        leg(net, d, cel, celboom, H, 0.0, ERF, (120, 116, 108))
    # Brugdekken en leuningen
    leuning = []
    for i in W["dekboom"].query(vak, predicate="intersects"):
        g = shapely.intersection(W["dekken"][i], vak)
        for d in polys(g):
            leg(net, d, cel, celboom, D, -0.03, BETON, BASISKLEUR[BETON])
            rand(net, d.boundary.difference(vakrand), lambda a, b: hoogte(D, a, b), lambda a, b: hoogte(D, a, b) - 0.6,
                 BETON, (150, 148, 142))
    # Markering
    for i in W["markboom"].query(vak):
        m = W["markering"][i]
        c = m.centroid
        if vak.contains(c):
            pts, idx = driehoeken(m)
            op_dek = W["dekraster"][int(R.y1 - c.y), int(c.x - R.x0)]
            if len(idx):
                net.bij(pts, hoogte(D if op_dek else H, pts[:, 0], pts[:, 1]) + 0.018, idx, MARKERING, BASISKLEUR[MARKERING])
    gp, gk, gi = net.blokken()

    # Klassenraster (1 m) voor ondergrond en oprit van de stoep
    klas = rasterize([(g, v[1]) for g, *v in stukken if v[4] == 0 and not g.is_empty] or [(vak, 0)], (VAK, VAK),
                     transform=from_origin(x, y + VAK, 1, 1), dtype=np.uint8)
    dek = [g for g, *v in stukken if v[4] > 0 and not g.is_empty]
    if dek:
        klas[rasterize([(g.buffer(0.7), 1) for g in dek], (VAK, VAK), transform=from_origin(x, y + VAK, 1, 1),
                       dtype=np.uint8) == 1] = DEK

    pp, pu, pk, pi, info, voet, ringen = bouw_panden(x, y, cx, cy, foto)

    # Hoogte boven maaiveld: bomen, struiken, heggen
    v = R.venster(x, y)
    ruim = R.venster(x - 10, y - 10, VAK + 20)
    chm = W["dsm"][ruim] - W["dtm"][ruim]
    pandmask = W["pandraster"][ruim]
    chm = np.where(nd.binary_dilation(pandmask, iterations=1), 0, chm)
    bomen = []
    bezet = np.zeros(chm.shape, bool)
    top = nd.maximum_filter(chm, 5)
    yy, xx = np.ogrid[-3:4, -3:4]
    for i in W["boomboom"].query(vak):
        p, vorm = W["bgtbomen"][i]
        if not (x <= p.x < x + VAK and y <= p.y < y + VAK):
            continue
        r, c = int(y + VAK + 10 - p.y), int(p.x - x + 10)
        h = float(top[r, c])
        h = 5.0 if h < 2.5 else min(h, 32)
        bezet[max(0, r - 3):r + 4, max(0, c - 3):c + 4] |= (xx**2 + yy**2 <= 10)[max(0, 3 - r):, max(0, 3 - c):][: bezet[max(0, r - 3):r + 4, 0:1].shape[0], : bezet[0:1, max(0, c - 3):c + 4].shape[1]]
        bomen.append((p.x, p.y, h, 5 if vorm == 0 and h < 5 else vorm))
    glad = nd.gaussian_filter(np.minimum(chm, 35), 0.8)
    piek = (glad == nd.maximum_filter(glad, 5)) & (glad > 3.5) & ~bezet
    vol = nd.uniform_filter((chm > 2).astype(np.float32), 3) > 0.7
    naald = W["naald"][ruim]
    for r, c in np.argwhere(piek & vol):
        px, py = x - 10 + c + 0.5, y + VAK + 10 - r - 0.5
        if x <= px < x + VAK and y <= py < y + VAK:
            k = klas[min(VAK - 1, int(y + VAK - py)), min(VAK - 1, int(px - x))]
            if k not in (RIJBAAN, FIETSPAD, PARKEER, NAT, DEK):
                toeval = (int(px * 2) * 7919 + int(py * 2) * 104729) % 100
                bomen.append((px, py, float(chm[r, c]), 1 if naald[r, c] and toeval < 70 else (0, 0, 3, 6, 0, 3, 7, 0, 6, 0)[toeval % 10]))
    if bomen:
        t = np.array(bomen)
        h0 = hoogte(H, t[:, 0], t[:, 1])
        # Kruinstraal: hoe ver loopt het bladerdak door rond de stam?
        rij, kol = (y + VAK + 10 - t[:, 1]).astype(int), (t[:, 0] - x + 10).astype(int)
        dist = nd.distance_transform_edt(chm > 1.8)
        straal = np.clip(np.maximum(nd.maximum_filter(dist, 3)[rij, kol], 0.16 * t[:, 2] + 0.6), 1, 0.38 * t[:, 2] + 1)
        bp = np.column_stack([(t[:, 0] - cx) * 100, h0 * 100, (cy - t[:, 1]) * 100, t[:, 2] * 100,
                              straal * 100, t[:, 3]]).round().astype(np.int16)
    else:
        bp = np.zeros((0, 6), np.int16)
    hard = [g for g, m, k, *_ in stukken if k in (RIJBAAN, FIETSPAD, PARKEER, STOEP) and _[-1] == 0 and not g.is_empty]
    fijnpand = np.repeat(np.repeat(nd.binary_dilation(pandmask, iterations=1)[10:-10, 10:-10], 2, 0), 2, 1)
    if W["voortuin"].intersects(vak):
        hard.append(W["voortuin"])
    hp, hi = heg_net(bouw_hagen(x, y, foto, hard, fijnpand), cx, cy)

    # Straatmeubilair
    dingen = []
    for i in W["dingboom"].query(vak):
        p, soort = W["dingen"][i]
        if not (x <= p.x < x + VAK and y <= p.y < y + VAK):
            continue
        j = W["rijboom"].nearest(p)
        q = shapely.shortest_line(p, W["rijlijst"][j]).coords[-1]
        a = math.atan2(q[1] - p.y, q[0] - p.x) if (q[0] - p.x) ** 2 + (q[1] - p.y) ** 2 > 1e-4 else 0
        dingen.append([soort, round(p.x - OX, 2), round(float(hoogte(H, p.x, p.y)), 2), round(OY - p.y, 2), round(a, 2)])
    parkeer = []
    for i in W["parkeerboom"].query(vak):
        px, py, a = W["parkeer"][i]
        if x <= px < x + VAK and y <= py < y + VAK:
            parkeer += [round(px - OX, 2), round(float(hoogte(H, px, py)), 2), round(OY - py, 2), round(a, 2)]
    hekken = []
    for i in W["hekboom"].query(vak, predicate="intersects"):
        g, soort = W["hekken"][i]
        g = shapely.intersection(g, vak)
        for l in getattr(g, "geoms", [g]):
            if l.geom_type == "LineString" and l.length > 0.3:
                q = np.asarray(shapely.segmentize(l.simplify(0.05), 8).coords)[:, :2]
                hh = hoogte(H, q[:, 0], q[:, 1])
                hekken.append([soort] + [round(float(c), 2) for r, h in zip(q, hh) for c in (r[0] - OX, h, OY - r[1])])
    borden = []
    for b in W["borden"]:
        bx, by = b["x"] + OX, OY - b["y"]
        if x <= bx < x + VAK and y <= by < y + VAK:
            borden.append([b["c"], b["z"], b["t"], b["x"], round(float(hoogte(H, bx, by)), 2), b["y"], b["h"]])

    j0, i0 = (y - R.y0) // FIJN, (x - R.x0) // FIJN
    n5 = VAK // FIJN + 1
    grid = lambda G: np.round(G[j0:j0 + n5, i0:i0 + n5][::-1] * 100).astype(np.int16)  # rij 0 = noord
    blokken = {"gp": gp, "gk": gk, "gi": gi, "pp": pp, "pu": pu, "pk": pk, "pi": pi, "bomen": bp,
               "H": grid(H), "klas": klas, "hp": hp, "hi": hi,
               "foto": np.frombuffer(jpeg(foto), np.uint8)}
    if (klas == DEK).any():
        blokken["D"] = grid(D)
    kop = {"x": cx - OX, "z": OY - cy, "panden": info, "voet": voet, "dingen": dingen, "parkeer": parkeer, "hekken": hekken,
           "borden": borden, "blok": {}}
    data, plek = [], 0
    for naam, a in blokken.items():
        if naam in VERSCHIL:  # verschillen met het vorige punt zijn klein en laten zich veel beter inpakken
            a = np.diff(a, axis=0, prepend=np.zeros_like(a[:1])) if len(a) else a
        b = np.ascontiguousarray(a).tobytes()
        b += b"\0" * (-len(b) % 4)
        kop["blok"][naam] = [plek, int(a.size), a.dtype.name]
        data.append(b)
        plek += len(b)
    k = json.dumps(kop, separators=(",", ":"), ensure_ascii=False).encode()
    k += b" " * (-len(k) % 4)
    inhoud = gzip.compress(len(k).to_bytes(4, "little") + k + b"".join(data), 9, mtime=0)
    naam = f"v_{(x - OX) // 100}_{(OY - y - VAK) // 100}.bin"
    (OUT / "vak" / naam).write_bytes(inhoud)
    return naam, cx - OX, OY - cy, len(inhoud), len(gi) // 3, len(pi) // 3, len(bp), len(info), len(dingen)


def main():
    vs = vakken()
    vlakken = grondvlakken()
    print(len(vlakken), "grondvlakken", flush=True)
    R, dtm, dsm, H, D, fijn = bouw_terrein(vs, vlakken)
    W.update(R=R, dtm=dtm, dsm=dsm, H=H, D=D, fijn=fijn, vlakken=vlakken, boom=shapely.STRtree([v[0] for v in vlakken]))
    peil = {}
    for v in vlakken:
        if v[1] == WATER:
            q = np.asarray(shapely.segmentize(v[0].exterior, 3).coords)
            peil[id(v[0])] = round(float(np.percentile(hoogte(H, q[:, 0], q[:, 1]), 12)) - 0.35, 2)
    W["peil"] = peil
    dekken = [d for g, p in lees_bgt("overbruggingsdeel") if p.get("type_overbruggingsdeel") == "dek" for d in polys(g)]
    W.update(dekken=dekken, dekboom=shapely.STRtree(dekken))
    W["dekraster"] = rasterize([(v[0], 1) for v in vlakken if v[5] > 0], R.vorm, transform=R.tf, dtype=np.uint8)
    W["matraster"] = rasterize([(v[0], v[1]) for v in vlakken if v[5] == 0], R.vorm, transform=R.tf, dtype=np.uint8)
    naald = [g for g, p in lees_bgt("begroeidterreindeel") if p.get("fysiek_voorkomen") in ("naaldbos", "gemengd bos")]
    W["naald"] = rasterize([(g, 1) for g in naald], R.vorm, transform=R.tf, dtype=np.uint8)
    mark = [Polygon(p) for p in json.loads((RAW / "markering.json").read_text())]
    W.update(markering=mark, markboom=shapely.STRtree(mark), borden=json.loads((RAW / "borden_wereld.json").read_text()))

    rood = [q for t in json.loads((RAW / "rood.json").read_text()) for q in polys(shapely.from_wkt(t).buffer(0))]
    planten = [(g, p.get("plus_fysiek_voorkomen") or "") for g, p in lees_bgt("begroeidterreindeel")
               if hoogteligging(p) == 0 and p.get("plus_fysiek_voorkomen") in STRUIKHOOGTE]
    planten += [(g.buffer(0.35, cap_style="flat"), "planten") for g, p in lees_bgt("vegetatieobject_lijn") if p.get("plus_type") == "haag"]
    W.update(rood=rood, roodboom=shapely.STRtree(rood), planten=planten, plantboom=shapely.STRtree([q[0] for q in planten]))

    bag, vbo, panden, adressen = {}, {}, [], defaultdict(dict)
    for x, y in vs:
        for f in json.loads((RAW / "bag_pand" / f"{x}_{y}.json").read_text()):
            bag[f["properties"]["identificatie"]] = f["properties"]
            panden.append(shapely.geometry.shape(f["geometry"]))
        for f in json.loads((RAW / "bag_vbo" / f"{x}_{y}.json").read_text()):
            p = f["properties"]
            q = f["geometry"]["coordinates"]
            adressen[p["openbare_ruimte"]][f'{p["huisnummer"]}{p["huisletter"]}'] = [round(q[0] - OX), round(OY - q[1])]
            adres = f'{p["openbare_ruimte"]} {p["huisnummer"]}{p["huisletter"]}{"-" + p["toevoeging"] if p["toevoeging"] else ""}'
            for pid in str(p["pandidentificatie"]).split(","):
                vbo.setdefault(pid.strip(), (p["openbare_ruimte"], adres))
    W.update(bag=bag, vbo=vbo)
    W["pandraster"] = rasterize([(g, 1) for g in panden], R.vorm, transform=R.tf, dtype=np.uint8, all_touched=True).astype(bool)

    W["huizen"], W["voortuin"] = huizen.bouw(W, hoogte, driehoeken)
    bomen = bomenlijst()
    W["fietsrood"] = fietspadkleur(vlakken)
    W.update(bgtbomen=bomen, boomboom=shapely.STRtree([b[0] for b in bomen]))
    dingen = []
    for laag in ("paal", "straatmeubilair", "bak", "mast"):
        for g, p in lees_bgt(laag):
            s = p.get("plus_type")
            if s and s != "kunstobject" or laag == "mast":
                dingen.append((g if g.geom_type == "Point" else g.centroid, s))
    for g, p in lees_bgt("kunstwerkdeel_vlak"):
        if p.get("type") == "hoogspanningsmast":
            dingen.append((g.centroid, "hoogspanningsmast"))
    for g, p in lees_bgt("overigbouwwerk"):
        if p.get("plus_type") == "voedersilo" or p.get("type") == "opslagtank":
            dingen.append((g.centroid, "silo"))
    W.update(dingen=dingen, dingboom=shapely.STRtree([d[0] for d in dingen]))
    rij = [v[0] for v in vlakken if v[2] in (RIJBAAN, FIETSPAD)]
    W.update(rijlijst=rij, rijboom=shapely.STRtree(rij))
    # Een haltekom staat in de BGT als parkeervlak; daar parkeert alleen de bus.
    haltes = shapely.union_all([Point(h[1] + OX, OY - h[2]).buffer(9) for h in json.loads((OUT / "ov.json").read_text())["haltes"]])
    parkeer = [q for v in vlakken if v[2] == PARKEER and v[5] == 0 and not v[0].intersects(haltes) for q in parkeerplekken(v[0])]
    W.update(parkeer=parkeer, parkeerboom=shapely.STRtree([Point(q[:2]) for q in parkeer]))
    print(len(parkeer), "parkeerplekken", flush=True)
    hekken = [(g, p.get("type") if p.get("type") != "niet-bgt" else p.get("plus_type"))
              for laag in ("scheiding_lijn", "overigescheiding") for g, p in lees_bgt(laag)]
    hekken = [(g if "Line" in g.geom_type else g.boundary, s) for g, s in hekken if s in ("hek", "muur", "geluidsscherm")]
    W.update(hekken=hekken, hekboom=shapely.STRtree([h[0] for h in hekken]))

    if len(sys.argv) > 1:
        vs = [v for v in vs if f"{v[0]}_{v[1]}" in sys.argv[1:]]
    (OUT / "vak").mkdir(parents=True, exist_ok=True)
    (OUT / "adressen.json").write_text(json.dumps(adressen, separators=(",", ":"), ensure_ascii=False, sort_keys=True))
    lijst = []
    print("vakken bouwen", flush=True)
    with get_context("fork").Pool(4) as pool:
        for i, r in enumerate(pool.imap_unordered(bouw_vak, vs), 1):
            lijst.append(r)
            if i % 20 == 0 or len(vs) < 6:
                print(i, r, flush=True)
    s = np.array([r[3:] for r in lijst])
    print("totaal: %.1f MB, %d gronddriehoeken, %d panddriehoeken, %d bomen, %d panden, %d objecten" % (s[:, 0].sum() / 1e6, *s[:, 1:].sum(0)))
    if len(sys.argv) == 1:
        # Overzichtsfoto van het hele gebied, 2 m per pixel, plus de verre omgeving.
        x0, y0, x1, y1 = R.x0 + VAK, R.y0 + VAK, R.x1 - VAK, R.y1 - VAK
        beeld = Image.open(RAW / "omgeving.jpg")
        beeld.convert("RGB").save(OUT / "omgeving.jpg", quality=72)
        px = beeld.width / 24000
        groot = beeld.crop([round((x0 - OX + 12000) * px), round((OY + 12000 - y1) * px),
                            round((x1 - OX + 12000) * px), round((OY + 12000 - y0) * px)]).resize(((x1 - x0) // 2, (y1 - y0) // 2)).convert("RGB")
        for x, y in vs:
            t = Image.open(RAW / "luchtfoto" / f"{x}_{y}.jpg").convert("RGB").resize((VAK // 2, VAK // 2), Image.LANCZOS)
            groot.paste(t, ((x - x0) // 2, (y1 - y - VAK) // 2))
        groot.save(OUT / "luchtfoto.jpg", quality=78)
        # Grof hoogteraster (50 m) voor de verte en voor vliegen buiten geladen vakken.
        gg = H[(y0 - R.y0) // FIJN:(y1 - R.y0) // FIJN + 1:10, (x0 - R.x0) // FIJN:(x1 - R.x0) // FIJN + 1:10][::-1]
        (OUT / "wereld.json").write_text(json.dumps({
            "vak": VAK, "vakken": [[r[0], r[1], r[2]] for r in sorted(lijst)],
            "foto": [x0 - OX, OY - y1, x1 - x0, y1 - y0],
            "grof": {"stap": 50, "breed": gg.shape[1], "h": [round(float(h), 1) for h in gg.ravel()]},
        }, separators=(",", ":")))


if __name__ == "__main__":
    main()

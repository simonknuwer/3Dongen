"""Wegennet voor het verkeer (OSM-topologie, BGT-maten), borden en markering.

Uit: web/data/net.json, data-raw/borden_wereld.json, data-raw/markering.json
"""
import json
from collections import Counter, defaultdict

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring

from bronnen import hoogteligging, lees_bgt
from gebied import OORSPRONG, OUT, RAW, gemeentegrens
from belijning import leg_stroken, schoon
from wegbeeld import chm, monster, roodheid

AUTO = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
        "living_street", "service", "primary_link", "secondary_link", "tertiary_link"}
FIETS = {"cycleway"}
VOET = {"footway", "pedestrian", "steps", "path", "platform"}
STANDAARD_KMH = {"primary": 80, "secondary": 80, "tertiary": 50, "unclassified": 60, "residential": 30,
                 "living_street": 15, "service": 15}


def overgangen(lijn, afst, hoek, bomen, bereik=14):
    """Dwarsdoorsnede: [(links, rechts)] afstanden waarop een vlak uit de boom wordt gesneden."""
    boom, vlakken = bomen
    p = lijn.interpolate(afst)
    nx, ny = -np.sin(hoek), np.cos(hoek)  # naar links
    dwars = LineString([(p.x + nx * bereik, p.y + ny * bereik), (p.x - nx * bereik, p.y - ny * bereik)])
    stukken = []
    for i in boom.query(dwars, predicate="intersects"):
        s = dwars.intersection(vlakken[i])
        for d in getattr(s, "geoms", [s]):
            if d.geom_type == "LineString" and d.length > 0.2:
                a, b = (bereik - dwars.project(Point(c)) for c in (d.coords[0], d.coords[-1]))
                stukken.append((max(a, b), min(a, b)))
    stukken.sort(reverse=True)
    samen = []
    for a, b in stukken:
        if samen and a >= samen[-1][1] - 0.15:
            samen[-1][1] = min(b, samen[-1][1])
        else:
            samen.append([a, b])
    return samen


def richting(lijn, afst, eps=1.0):
    a, b = lijn.interpolate(max(0, afst - eps)), lijn.interpolate(min(lijn.length, afst + eps))
    return np.arctan2(b.y - a.y, b.x - a.x)


def mediaan(v):
    return round(float(np.median(v)), 2) if v else None


def as_van(ring):
    """(midden, richting, lengte, breedte) van een streep."""
    r = np.asarray(ring)
    if len(r) != 4:
        return None
    a, b = r[1] - r[0], r[2] - r[1]
    la, lb = np.hypot(*a), np.hypot(*b)
    if la < lb:
        a, la, lb = b, lb, la
    return r.mean(0), np.arctan2(a[1], a[0]), la, lb


def kleurband(lijn, k):
    """Strook van rode klinkers langs een grijze rijloper: [(links-of-rechts, binnenkant vanaf OSM-lijn)]."""
    if lijn.length < 12:
        return []
    d = np.arange(2, lijn.length - 1, 1.0)
    hoek = np.array([richting(lijn, a) for a in d])
    p = np.array([lijn.interpolate(a).coords[0] for a in d])
    u = np.arange(-k["w"] / 2 + 0.35, k["w"] / 2 - 0.3, 0.1)
    o = k["c"] + u
    f = monster(p[:, :1] - np.sin(hoek)[:, None] * o, p[:, 1:] + np.cos(hoek)[:, None] * o)
    # Per dwarsprofiel ten opzichte van de rijloper, dan telt schaduw van een gevel niet mee.
    r = roodheid(f)
    r = r[np.isfinite(r).all(1)]
    if len(r) < 8:
        return []
    r = np.median(r - np.median(r[:, np.abs(u) < 0.7], 1)[:, None], 0)
    midden = 0
    sterk = max(np.median(r[u * kant > k["w"] / 2 - 1.1]) for kant in (1, -1)) >= 0.018
    uit = []
    for kant in (1, -1):
        band = r[(u * kant > k["w"] / 2 - 1.1)]
        if np.median(band) < (0.009 if sterk else 0.018):
            continue
        grens = (np.median(band) + midden) / 2
        v = (u[(u * kant > 0.6) & (r > grens)] * kant)
        if len(v) and 0.9 < k["w"] / 2 - v.min() < 2.5 and v.min() > 0.8:
            uit.append((kant, k["c"] + kant * v.min()))
    return uit


def zoek_streep(lijn, k, kant):
    """Zijafstand en fase van een vage streep, voor wegen waarvan RWS zegt dat er een fietsstrook ligt."""
    if lijn.length < 12:
        return None
    rand = k["w"] / 2
    d = np.arange(2, lijn.length - 1, 0.1)
    hoek = np.array([richting(lijn, a) for a in d])
    p = np.array([lijn.interpolate(a).coords[0] for a in d])
    u = np.arange(max(0.9, rand - 2.6), rand - 0.6, 0.05)
    if len(u) < 14:
        return None
    o = k["c"] + kant * u
    f = monster(p[:, :1] - np.sin(hoek)[:, None] * o, p[:, 1:] + np.cos(hoek)[:, None] * o).min(-1)
    f = f[np.isfinite(f).all(1)]
    if len(f) < 80:
        return None
    # Lichter dan 30 cm naar weerszijden, relatief, zodat schaduw niet uitmaakt.
    c = (f[:, 6:-6] - (f[:, :-12] + f[:, 12:]) / 2) / np.maximum(f[:, 6:-6], 40)
    prof = np.clip(c, -0.15, 0.25).mean(0)
    i = int(np.argmax(prof))
    if prof[i] < 0.012 or prof[i] < 2.5 * np.median(np.abs(prof - np.median(prof))):
        return None
    return k["c"] + kant * u[6 + i]


def zoek_haaientanden(lijn, d0, li, re, bereik=9):
    """Schuift langs de weg tot de lichtdonker-afwisseling van een rij tanden het sterkst is."""
    u = np.arange(re + 0.25, li - 0.25, 0.05)
    d = np.arange(max(0.3, d0 - bereik), min(lijn.length - 0.3, d0 + bereik), 0.1)
    if len(u) < 30 or len(d) < 5:
        return None
    hoek = np.array([richting(lijn, a) for a in d])
    p = np.array([lijn.interpolate(a).coords[0] for a in d])
    f = monster(p[:, :1] - np.sin(hoek)[:, None] * u, p[:, 1:] + np.cos(hoek)[:, None] * u).min(-1)
    if not np.isfinite(f).all():
        return None
    f = np.array([f[max(0, i - 2):i + 3].mean(0) for i in range(len(d))])
    glad = np.array([np.convolve(np.pad(q, 15, mode="edge"), np.ones(31) / 31, "valid") for q in f])
    q = (f - glad) / np.maximum(glad, 40)
    golf = np.abs(np.fft.rfft(q * np.hanning(len(u)), 512, axis=1)) / len(u)
    freq = np.fft.rfftfreq(512, 0.05)
    band = (freq > 1 / 1.15) & (freq < 1 / 0.42)
    kracht = golf[:, band].max(1) - 0.0008 * np.abs(d - d0)
    i = int(np.argmax(kracht))
    return (d[i], 1 / freq[band][np.argmax(golf[i, band])]) if kracht[i] > 0.022 else None


def roodmaat(g, n=80):
    """Mediane roodheid van een vlak op de foto. Grijs asfalt ligt rond 0,025, rood fietsasfalt rond 0,065."""
    toeval = np.random.default_rng(1)
    a, b, c, d = g.bounds
    q = shapely.points(toeval.uniform(a, c, 600), toeval.uniform(b, d, 600))
    q = shapely.get_coordinates(q[shapely.contains(g.buffer(-0.3), q)])[:n]
    if len(q):
        q = q[chm(q[:, 0], q[:, 1]) < 2]
    return float(np.nanmedian(roodheid(monster(q[:, 0], q[:, 1])))) if len(q) > 7 else 0.0


def fietsstroken(lijnen, wit, rood, rijbanen, rws):
    """Zoekt per wegvak de streep langs de kant en legt de fietsstrook ertussen.

    Zet k["fl"]/k["fr"] (hart van de strook, + is links van de OSM-lijn) en geeft de rode vlakken.
    """
    streep = [s for s in map(as_van, wit) if s and s[2] > 0.5 and s[3] < 0.35]
    boom = shapely.STRtree([Point(s[0]) for s in streep])
    roodboom = shapely.STRtree(rood)
    baanboom, banen = rijbanen
    rwsboom = shapely.STRtree(rws)
    nog, n = [], 0
    delen = []  # (punten langs de streep, band links; rood; straat)
    for lijn, k, w in lijnen:
        if not k["m"] & 1 or k.get("w", 0) < 4.4 or lijn.length < 6 or k["h"] in ("service", "primary"):
            continue
        t = w["tags"]
        getagd = any(v in ("lane", "shared_lane") for q, v in t.items() if q in ("cycleway", "cycleway:both", "cycleway:left", "cycleway:right"))
        for kant, naam in ((1, "fl"), (-1, "fr")):
            rand = k["c"] + kant * k["w"] / 2
            p = []
            for i in boom.query(lijn.buffer(k["w"] / 2 + 2), predicate="intersects"):
                m, h, l, _ = streep[i]
                d = lijn.project(Point(m))
                if not 0 < d < lijn.length:
                    continue
                hoek = richting(lijn, d)
                if abs(np.sin(h - hoek)) > 0.2:
                    continue
                q = lijn.interpolate(d)
                o = -(m[0] - q.x) * np.sin(hoek) + (m[1] - q.y) * np.cos(hoek)
                if 0.9 < (rand - o) * kant < 2.6 and (o - k["c"]) * kant > 0.7:
                    p.append((d, o, l))
            if len(p) < 3 or sum(q[2] for q in p) < 0.22 * lijn.length:
                nog.append((lijn, k, kant, naam, rand))
                continue
            p.sort()
            d, o, l = map(np.array, zip(*p))
            goed = np.abs(o - np.median(o)) < 0.9
            d, o, l = d[goed], o[goed], l[goed]
            if len(d) < 3 or l.sum() < 0.22 * lijn.length:
                continue
            o = np.array([np.median(o[max(0, i - 2):i + 3]) for i in range(len(o))])
            # Over de volle lengte van het wegvak; tussen de waarnemingen loopt de streep gewoon door.
            t = np.linspace(0, lijn.length, max(2, int(lijn.length / 2) + 1))
            z = np.interp(t, d, o)
            p = np.array([lijn.interpolate(a).coords[0] for a in t])
            hoek = np.array([richting(lijn, a) for a in t])
            p = p + np.column_stack([-np.sin(hoek), np.cos(hoek)]) * z[:, None]
            band = LineString(p).buffer(kant * 1.7, single_sided=True)
            deel = sum(band.intersection(rood[i]).area for i in roodboom.query(band, predicate="intersects")) / max(band.area, 0.1)
            # Warmgrijs asfalt lijkt soms rood: de strook moet roder zijn dan de rijloper ernaast.
            nx = np.column_stack([-np.sin(hoek), np.cos(hoek)]) * kant
            binnen, buiten = p + nx * 0.85, p - nx * 0.9
            verschil = np.nanmedian(roodheid(monster(binnen[:, 0], binnen[:, 1])) - roodheid(monster(buiten[:, 0], buiten[:, 1])))
            if verschil < 0.012:
                deel = 0
            if deel < 0.2 and not getagd and not len(rwsboom.query(lijn.interpolate(0.5, normalized=True), predicate="dwithin", distance=6)):
                continue
            delen.append((p[::kant], deel >= 0.2, k.get("n")))
            n += 1
            k[naam] = round(float(np.median(o) + rand) / 2, 2)
    m, gezien, geschat = 0, 0, 0
    for lijn, k, kant, naam, rand in nog:
        band = next((b for a, b in kleurband(lijn, k) if a == kant), None)
        kleur = band is not None
        if not kleur:
            punten = [lijn.interpolate(q, normalized=True) for q in (0.2, 0.5, 0.8)]
            if k["w"] < 4.8 or not all(len(rwsboom.query(q, predicate="dwithin", distance=6)) for q in punten):
                continue
            band = zoek_streep(lijn, k, kant)
            if band is None:
                # Wel een strook volgens RWS, niets te zien (bomen, schaduw): gebruikelijke maat.
                band = rand - kant * min(1.5, k["w"] / 2 - 1.4)
                geschat += 1
            else:
                gezien += 1
        m += kleur
        k[naam] = round((band + rand) / 2, 2)
        a = lijn.offset_curve(band)
        if a.geom_type != "LineString" or a.is_empty:
            continue
        p = np.asarray(a.coords)
        delen.append((p[::kant], kleur, k.get("n")))
    print(m, "extra stroken aan de kleur herkend;", gezien, "vage strepen met hulp van RWS;", geschat, "alleen volgens RWS")
    stroken, vlakken, strepen, ketens = leg_stroken(delen, banen, baanboom, wit)
    print(n, "fietsstroken gevonden, samen", ketens, "doorgaande lijnen,", len(vlakken), "rode stukken")
    return stroken, vlakken, strepen


def main():
    rd = Transformer.from_crs(4326, 28992, always_xy=True)
    ox, oy = OORSPRONG
    osm = json.loads((RAW / "osm.json").read_text())["elements"]
    buurt = gemeentegrens().buffer(500)
    shapely.prepare(buurt)

    soorten = defaultdict(list)
    for g, p in lees_bgt("wegdeel"):
        f = p.get("functie", "")
        s = ("rijbaan" if f.startswith(("rijbaan", "inrit")) else "fietspad" if f == "fietspad"
             else "voetpad" if f.startswith("voetpad") else "parkeer" if f == "parkeervlak" else "anders")
        soorten[s].append(g)
    bomen = {s: (shapely.STRtree(v), v) for s, v in soorten.items()}
    print({s: len(v) for s, v in soorten.items()})

    # --- knopen en kanten ---------------------------------------------------
    wegen = [e for e in osm if e["type"] == "way" and "highway" in e.get("tags", {})
             and e["tags"]["highway"] in AUTO | FIETS | VOET | {"track"}
             and e["tags"].get("access") not in ("private", "no") and e["tags"].get("area") != "yes"]
    telling = Counter()
    plek = {}
    for w in wegen:
        for n, q in zip(w["nodes"], w["geometry"]):
            telling[n] += 1
            if n not in plek:
                plek[n] = rd.transform(q["lon"], q["lat"])
        telling[w["nodes"][0]] += 1
        telling[w["nodes"][-1]] += 1
    seinen = {e["id"] for e in osm if e["type"] == "node" and e["tags"].get("highway") == "traffic_signals"}

    knoop, knopen, kanten, lijnen = {}, [], [], []

    def nummer(n):
        if n not in knoop:
            knoop[n] = len(knopen)
            x, y = plek[n]
            knopen.append([round(x - ox, 1), round(oy - y, 1), 0])
        return knoop[n]

    for w in wegen:
        t, h = w["tags"], w["tags"]["highway"]
        stuk = [w["nodes"][0]]
        for n in w["nodes"][1:]:
            stuk.append(n)
            if telling[n] < 2:
                continue
            xy = [plek[q] for q in stuk]
            lijn = LineString(xy)
            if lijn.length < 0.5 or not buurt.intersects(lijn):
                stuk = [n]
                continue
            auto = h in AUTO and t.get("motor_vehicle") not in ("no", "private") and t.get("motorcar") != "no"
            fiets = h in FIETS or (h in AUTO and t.get("bicycle") not in ("no", "use_sidepath")
                                   and h not in ("motorway", "trunk", "primary")) or t.get("bicycle") in ("yes", "designated")
            voet = h in VOET or h == "track"
            try:
                kmh = int(t.get("maxspeed", ""))
            except ValueError:
                kmh = STANDAARD_KMH.get(h, 25)
            k = {"a": nummer(stuk[0]), "b": nummer(stuk[-1]), "h": h, "v": kmh, "l": round(lijn.length, 1),
                 "p": [[round(x - ox, 2), round(oy - y, 2)] for x, y in xy]}
            if t.get("name"):
                k["n"] = t["name"]
            een = t.get("oneway") == "yes" or t.get("junction") == "roundabout"
            if een:
                k["een"] = 1
                if t.get("oneway:bicycle") == "no":
                    k["fe"] = 1  # fietsers mogen wel terug
            k["m"] = (1 if auto else 0) | (2 if fiets else 0) | (4 if voet else 0)
            meet = np.arange(4, max(lijn.length - 3, 4.1), 9) if lijn.length > 8 else [lijn.length / 2]
            L, R, vl, vr = [], [], [], []
            soort = "rijbaan" if h in AUTO or h == "track" else "fietspad" if h in FIETS else "voetpad"
            for d in meet:
                hoek = richting(lijn, d)
                baan = [s for s in overgangen(lijn, d, hoek, bomen[soort]) if s[0] > -1.5 and s[1] < 1.5]
                if not baan:
                    continue
                li, re = max(s[0] for s in baan), min(s[1] for s in baan)
                if li - re < 16:
                    L.append(li)
                    R.append(re)
                if h in AUTO:
                    for s in overgangen(lijn, d, hoek, bomen["voetpad"]):
                        midden = (s[0] + s[1]) / 2
                        if midden > li:
                            vl.append(midden)
                        elif midden < re:
                            vr.append(midden)
            if L:
                l, r = np.median(L), np.median(R)
                k["w"] = round(float(l - r), 2)
                k["c"] = round(float((l + r) / 2), 2)  # hart van de baan, + is links van de OSM-lijn
            for naam, v in (("vl", vl), ("vr", vr)):
                if len(v) >= max(1, 0.5 * len(meet)):
                    # Dichtstbijzijnde stoep telt, niet die aan de overkant van een plantsoen.
                    k[naam] = mediaan(sorted(v, key=abs)[: max(1, len(v) * 2 // 3)])
            kanten.append(k)
            lijnen.append((lijn, k, w))
            stuk = [n]
    for n in seinen & knoop.keys():
        knopen[knoop[n]][2] = 1
    OUT.mkdir(parents=True, exist_ok=True)
    print(len(knopen), "knopen", len(kanten), "kanten;", sum("w" in k for k in kanten), "met BGT-breedte;",
          sum("vl" in k or "vr" in k for k in kanten), "met stoep")

    # --- officiële maximumsnelheid; OSM blijft gelden voor erven en inritten ------
    wkd = json.loads((RAW / "wkd.json").read_text())
    vakgeo, snel = [shapely.from_wkt(q) for q, _ in wkd["snelheid"]], [v for _, v in wkd["snelheid"]]
    boom, anders = shapely.STRtree(vakgeo), 0
    for lijn, k, _ in lijnen:
        if not k["m"] & 1 or k["h"] in ("service", "living_street"):
            continue
        a, m, b = (lijn.interpolate(q, normalized=True) for q in (0.1, 0.5, 0.9))
        i = min(boom.query(m, predicate="dwithin", distance=8), default=None,
                key=lambda i: sum(vakgeo[i].distance(q) for q in (a, m, b)))
        if i is not None and snel[i] != k["v"]:
            k["v"] = snel[i]
            anders += lijn.length
    print(f"{anders / 1000:.1f} km met een andere maximumsnelheid dan OSM")

    # --- strepen en rood asfalt van de luchtfoto ---------------------------------
    foto = json.loads((RAW / "strepen.json").read_text())
    rood = [shapely.from_wkt(q) for q in foto["rood"]]
    stroken, rodebanden, los = fietsstroken(lijnen, foto["wit"], rood, bomen["rijbaan"],
                                            [shapely.from_wkt(q[0]) for q in wkd["stroken"]])
    # Rood dat de foto los van een fietsstrook ziet, telt alleen als een heel BGT-vlak rood is.
    # Zo krijgt een plateau of oversteek een strakke rand en blijven er geen vlekken over.
    roodboom = shapely.STRtree(rood)
    heel = []
    for g, p in lees_bgt("wegdeel"):
        if hoogteligging(p) < 0 or not p.get("functie", "").startswith("rijbaan") or g.area < 6:
            continue
        deel = sum(shapely.intersection(g, rood[i]).area for i in roodboom.query(g, predicate="intersects")) / g.area
        if deel > 0.72 and "gesloten" in p.get("fysiek_voorkomen", "") and roodmaat(g) > 0.046:
            heel.append(g)
    print(len(heel), "wegdelen helemaal rood")
    samen = shapely.union_all([g.buffer(0.02) for g in rodebanden + heel])
    (RAW / "rood.json").write_text(json.dumps([shapely.to_wkt(g, rounding_precision=2) for g in getattr(samen, "geoms", [samen])]))
    # Grillige vlekken op een parkeervlak zijn stukken auto, geen verf.
    pboom, pv = bomen["parkeer"]
    fotowit = [Polygon(q) for q in foto["wit"]]
    fotowit = [q for q in fotowit if len(q.exterior.coords) == 5 or not len(pboom.query(q.centroid.buffer(0.8), predicate="intersects"))]
    import pickle
    (RAW / "cache").mkdir(exist_ok=True)
    pickle.dump((fotowit, stroken, [(l, k) for l, k, _ in lijnen if k["m"] & 3], bomen["fietspad"][1], los), open(RAW / "cache" / "belijning.pkl", "wb"))
    fotowit = schoon(fotowit, stroken, [(l, k) for l, k, _ in lijnen if k["m"] & 3], bomen["fietspad"][1]) + los
    fotoboom = shapely.STRtree(fotowit)

    def al_gezien(x, y, straal, opp):
        return sum(fotowit[i].area for i in fotoboom.query(Point(x, y).buffer(straal), predicate="intersects")) > opp

    # --- borden ---------------------------------------------------------------
    ruw = json.loads((RAW / "borden.json").read_text())
    ruw = ruw["features"] if isinstance(ruw, dict) else ruw
    rijlijnen = [(l, k) for l, k, _ in lijnen if k["m"] & 3]
    boom = shapely.STRtree([l for l, _ in rijlijnen])
    rechts = links = 0
    borden, haaien = [], []
    for f in ruw:
        p = f["properties"]
        x, y = rd.transform(*f["geometry"]["coordinates"][:2])
        i = boom.nearest(Point(x, y))
        lijn, k = rijlijnen[i]
        d = lijn.project(Point(x, y))
        hoek = richting(lijn, d)
        kompas = np.radians(90 - (p.get("bearing") or 0))  # RD-hoek waar het bord heen kijkt
        c = np.cos(kompas - hoek)
        gezicht = hoek if c > 0 else hoek + np.pi
        if abs(c) < 0.6:  # haaks op deze weg: hoort bij de zijweg
            gezicht = kompas
        q = lijn.interpolate(d)
        rij = np.array([-np.cos(gezicht), -np.sin(gezicht)])
        kant = rij[0] * (y - q.y) - rij[1] * (x - q.x)
        if abs(c) >= 0.6 and p.get("rvvCode") in ("A1", "B1", "B6", "G11"):
            rechts += kant < 0
            links += kant > 0
        tekst = next((s["text"] for s in p.get("textSigns", []) if s.get("text")), "")
        borden.append({"c": p.get("rvvCode"), "z": p.get("blackCode") or "", "t": tekst[:40],
                       "x": round(x - ox, 2), "y": round(oy - y, 2), "h": gezicht,
                       "pl": p.get("placement")})
        if p.get("rvvCode") == "B6" and Point(x, y).distance(lijn) < 12:
            haaien.append((x, y, gezicht))
    print(len(borden), "borden; rechts van de rijrichting:", rechts, "links:", links)
    if links > rechts:
        for b in borden:
            b["h"] += np.pi
        haaien = [(x, y, g + np.pi) for x, y, g in haaien]
        print("kijkrichting omgedraaid")
    for b in borden:
        b["h"] = round(float(np.arctan2(np.sin(b["h"]), np.cos(b["h"]))), 3)
    # Een bord staat naast de weg, nooit erop: van de verharding af schuiven, met wat ruimte tot de rand.
    hard = [g for s in ("rijbaan", "fietspad", "parkeer") for g in bomen[s][1]]
    hardboom = shapely.STRtree(hard)

    def naast_de_weg(x, y, ruimte=0.45, kant=None):
        p = Point(x, y)
        nabij = [hard[i] for i in hardboom.query(p, predicate="dwithin", distance=14)]
        if not nabij:
            return x, y
        # Losse BGT-vlakken sluiten niet helemaal aan; kiertjes tellen niet als berm.
        vlak = shapely.union_all([g.buffer(0.25) for g in nabij]).buffer(ruimte - 0.25)
        if not vlak.contains(p):
            return x, y
        rand = shapely.intersection(vlak.boundary, p.buffer(12))
        if kant is not None:  # alleen aan de kant waar het bord hoort
            u = np.array(kant)
            n = np.array([-u[1], u[0]])
            helft = Polygon([np.array([x, y]) + u * a * 14 + n * b for a, b in ((-1, 14), (1, 14), (1, -0.2), (-1, -0.2))])
            deel = shapely.intersection(rand, helft)
            rand = rand if deel.is_empty else deel
        if rand.is_empty:
            return x, y
        q = shapely.shortest_line(p, rand).coords[-1]
        return q[0], q[1]

    verzet = 0
    for b in borden:
        x, y = naast_de_weg(b["x"] + ox, oy - b["y"])
        d = np.hypot(x - ox - b["x"], oy - y - b["y"])
        if 0.01 < d < 6:
            verzet += 1
            b["x"], b["y"] = round(x - ox, 2), round(oy - y, 2)
    print(verzet, "borden van de verharding af gezet")
    (RAW / "borden_wereld.json").write_text(json.dumps(borden))

    # Haltepalen: rechts van de rijrichting. De dienstregeling zegt welke kant een bus op rijdt.
    ov = json.loads((OUT / "ov.json").read_text())
    autos = [(l, k) for l, k in rijlijnen if k["m"] & 1]
    autob = shapely.STRtree([l for l, _ in autos])
    for h in ov["haltes"]:
        x, y = h[1] + ox, oy - h[2]
        lijn, k = autos[autob.nearest(Point(x, y))]
        d = lijn.project(Point(x, y))
        hoek, q = richting(lijn, d), lijn.interpolate(d)
        u = np.array([np.cos(hoek), np.sin(hoek)])
        # De haltes staan in de bron al aan hun eigen kant; het hart van de weg geeft dus de rijrichting.
        opzij = u[0] * (y - q.y) - u[1] * (x - q.x)
        if opzij > 0 and not k.get("een"):
            u = -u
        n = np.array([-u[1], u[0]])
        px, py = naast_de_weg(x, y, 0.6, np.array([-n[1], n[0]]))
        h[3:] = [round(px - ox, 2), round(oy - py, 2), round(float(np.arctan2(-u[1], -u[0])), 3)]
    (OUT / "ov.json").write_text(json.dumps(ov, separators=(",", ":"), ensure_ascii=False))

    # --- markering ------------------------------------------------------------
    wit = list(fotowit)
    bedacht = 0

    def rechthoek(cx, cy, hoek, lang, breed):
        ux, uy = np.cos(hoek), np.sin(hoek)
        a, b = lang / 2, breed / 2
        wit.append(Polygon([(cx + ux * s * a - uy * t * b, cy + uy * s * a + ux * t * b)
                            for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]))

    for lijn, k, w in lijnen:
        if not k["m"] & 1 or k.get("w", 0) < 5.2 or w["tags"].get("lane_markings") == "no":
            continue
        h, kom = k["h"], k["v"] <= 50
        hoofd = h in ("primary", "secondary", "tertiary")
        # Alleen langs de gemeten baan leggen: OSM-hart plus de BGT-verschuiving.
        hart = lijn.offset_curve(k["c"]) if abs(k["c"]) > 0.05 else lijn
        if hart.geom_type != "LineString" or hart.length < 6:
            continue
        # De foto gaat voor. Alleen onder dicht bladerdak, waar niets te zien is, een standaardprofiel.
        q = np.array([hart.interpolate(d).coords[0] for d in np.arange(1, hart.length, 3)])
        if (chm(q[:, 0], q[:, 1]) > 2.5).mean() < 0.5 or al_gezien(*hart.interpolate(0.5, normalized=True).coords[0], hart.length / 2, hart.length * 0.01):
            continue
        bedacht += 1
        if not k.get("een") and (hoofd or (not kom and k["w"] >= 5.8)):
            streep, gat = (3, 3) if kom else (3, 9)
            for d in np.arange(2.5, hart.length - streep, streep + gat):
                s = substring(hart, d, d + streep)
                p = s.interpolate(0.5, normalized=True)
                rechthoek(p.x, p.y, richting(s, s.length / 2), streep, 0.1)
        if not kom:
            for kant in (1, -1):
                rand = hart.offset_curve(kant * (k["w"] / 2 - 0.35))
                if rand.geom_type != "LineString" or rand.is_empty:
                    continue
                streep, gat = (1, 1) if k["v"] == 60 else (3, 3)
                for d in np.arange(4, rand.length - 4, streep + gat):
                    s = substring(rand, d, d + streep)
                    p = s.interpolate(0.5, normalized=True)
                    rechthoek(p.x, p.y, richting(s, s.length / 2), streep, 0.12)

    # Zebra's: OSM-oversteken met zebramarkering, en waar een L2-bord staat zonder OSM-zebra.
    autolijnen = [(l, k) for l, k, _ in lijnen if k["m"] & 1]
    autoboom = shapely.STRtree([l for l, _ in autolijnen])
    zebra = [rd.transform(e["lon"], e["lat"]) for e in osm if e["type"] == "node"
             and (e["tags"].get("crossing") in ("zebra", "marked") or e["tags"].get("crossing:markings") == "zebra"
                  or e["tags"].get("crossing_ref") == "zebra")]
    for b in borden:
        if b["c"] == "L2":
            p = (b["x"] + ox, oy - b["y"])
            if all(np.hypot(p[0] - q[0], p[1] - q[1]) > 18 for q in zebra):
                zebra.append(p)
    for x, y in zebra:
        i = autoboom.nearest(Point(x, y))
        lijn, k = autolijnen[i]
        if lijn.distance(Point(x, y)) > 10:
            continue
        d = lijn.project(Point(x, y))
        hoek = richting(lijn, d)
        baan = [s for s in overgangen(lijn, d, hoek, bomen["rijbaan"]) if s[0] > -1.5 and s[1] < 1.5]
        if not baan:
            continue
        p = lijn.interpolate(d)
        li, re = max(s[0] for s in baan), min(s[1] for s in baan)
        if li - re > 12 or al_gezien(p.x, p.y, 2.5, 2):
            continue
        for s in np.arange(re + 0.5, li - 0.2, 1.0):
            rechthoek(p.x - np.sin(hoek) * s, p.y + np.cos(hoek) * s, hoek, 4, 0.5)

    # Haaientanden op de strook die op het B6-bord af rijdt.
    gelegd, gesnapt = [], 0
    for x, y, gezicht in haaien:
        rij = gezicht + np.pi
        beste = None
        for i in boom.query(Point(x, y).buffer(9)):
            lijn, k = rijlijnen[i]
            d = lijn.project(Point(x, y))
            if not 0.5 < d < lijn.length - 0.5:
                continue
            hoek = richting(lijn, d)
            if abs(np.cos(hoek - rij)) > 0.8:
                e = lijn.distance(Point(x, y))
                if beste is None or e < beste[0]:
                    beste = e, lijn, k, d, hoek
        if not beste:
            continue
        _, lijn, k, d, hoek = beste
        voor = np.cos(hoek - rij) > 0
        if k.get("een") and not voor and not k.get("fe"):
            continue
        baan = overgangen(lijn, d, hoek, bomen["rijbaan" if k["m"] & 1 else "fietspad"])
        baan = [s for s in baan if s[0] > -1.5 and s[1] < 1.5]
        if not baan:
            continue
        li, re = min(max(s[0] for s in baan), 5), max(min(s[1] for s in baan), -5)
        midden = (li + re) / 2
        if not k.get("een") and k["m"] & 1:
            li, re = (midden - 0.1, re) if voor else (li, midden + 0.1)
        gevonden = zoek_haaientanden(lijn, d, li, re)
        steek = None
        if gevonden:
            d, steek = gevonden
            hoek = richting(lijn, d)
            gesnapt += 1
        p = lijn.interpolate(d)
        if any(np.hypot(p.x - a, p.y - b) < 3 and np.cos(rij - c) > 0.7 for a, b, c in gelegd):
            continue
        gelegd.append((p.x, p.y, rij))
        if al_gezien(p.x, p.y, 1.6, 0.5):
            continue
        maat = (0.5, 0.7) if k["m"] & 1 else (0.3, 0.45)
        ux, uy = np.cos(rij), np.sin(rij)
        for s in np.arange(re + maat[0] * 0.8, li - maat[0] * 0.5, steek or maat[0] * 1.6):
            cx, cy = p.x - np.sin(hoek) * s, p.y + np.cos(hoek) * s
            b, l = maat[0] / 2, maat[1]
            # Punt wijst naar de aankomende bestuurder.
            wit.append(Polygon([(cx - uy * b, cy + ux * b), (cx + uy * b, cy - ux * b), (cx - ux * l, cy - uy * l)]))
    print(len(zebra), "zebra's,", len(gelegd), "rijen haaientanden, waarvan", gesnapt, "op de foto teruggevonden,", len(wit), "markeringsvlakken, waarvan", len(fotowit), "van de foto;", bedacht, "wegvakken met standaardprofiel")
    (RAW / "markering.json").write_text(json.dumps(
        [[[round(a, 2), round(b, 2)] for a, b in p.exterior.coords[:-1]] for p in wit]))

    # --- voorzieningen (trekken verkeer aan, en leuk als naamkaartje) -----------
    plekken = []
    for e in osm:
        t = e.get("tags", {})
        soort = t.get("shop") or t.get("amenity") or t.get("leisure")
        if not t.get("name") or not soort or soort in ("bench", "parking"):
            continue
        if e["type"] == "node":
            lon, lat = e["lon"], e["lat"]
        else:
            b = e["bounds"]
            lon, lat = (b["minlon"] + b["maxlon"]) / 2, (b["minlat"] + b["maxlat"]) / 2
        x, y = rd.transform(lon, lat)
        if gemeentegrens().contains(Point(x, y)):
            plekken.append([t["name"], soort, round(x - ox), round(oy - y)])
    (OUT / "net.json").write_text(json.dumps(
        {"knopen": knopen, "kanten": kanten, "plekken": plekken}, separators=(",", ":"), ensure_ascii=False))
    print(len(plekken), "plekken")


if __name__ == "__main__":
    main()

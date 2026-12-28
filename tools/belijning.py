"""Maakt van wat de luchtfoto laat zien strakke belijning.

De foto bepaalt waar een lijn ligt en welk patroon hij heeft; de lijn zelf wordt opnieuw getekend:
vloeiend, met overal dezelfde breedte en een vaste steek. De maten staan in MATEN.
"""
import time
from multiprocessing import Pool

import numpy as np
import shapely
import shapely.ops
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon

from wegbeeld import chm, monster

# Breedtes en patronen in meters. Wie de CROW-publicatie bij de hand heeft, past ze hier aan.
MATEN = {
    "lengte_kom": 0.10, "lengte_buiten": 0.10, "kant_buiten": 0.15, "tussenruimte_dubbel": 0.10,
    "patronen": [(0.5, 0.5), (1, 1), (1, 3), (3, 1), (3, 3), (3, 9), (9, 3)],
    "zebra": (0.5, 0.5), "blok": 0.5, "stop": 0.3,
    "haai_rijbaan": (0.5, 0.7), "haai_fietspad": (0.3, 0.45),
}


def hoekverschil(a, b):
    return np.abs((a - b + np.pi / 2) % np.pi - np.pi / 2)


def rechthoek(cx, cy, hoek, lang, breed):
    u, n = np.array([np.cos(hoek), np.sin(hoek)]) * lang / 2, np.array([-np.sin(hoek), np.cos(hoek)]) * breed / 2
    m = np.array([cx, cy])
    return Polygon([m - u - n, m + u - n, m + u + n, m - u + n])


def gelijkmatig(p, stap):
    """Punten op gelijke afstand langs een lijn."""
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(2, int(round(s[-1] / stap)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.column_stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])])


def glad(p, sigma):
    """Vloeiende lijn door de punten; de uiteinden blijven liggen."""
    if len(p) < 3:
        return p
    q = gelijkmatig(p, 0.5)
    k = max(1, int(3 * sigma / 0.5))
    voor, na = 2 * q[0] - q[1:k + 1][::-1], 2 * q[-1] - q[-k - 1:-1][::-1]
    ruw = np.vstack([voor, q, na])
    r = gaussian_filter1d(ruw, sigma / 0.5, axis=0)
    r += gaussian_filter1d(ruw - r, sigma / 0.5, axis=0)  # zonder deze stap krimpen bochten naar binnen
    r = r[len(voor):len(voor) + len(q)]
    return np.asarray(LineString(r).simplify(0.015).coords)


def strook(p, breed, d0=None, d1=None):
    """Stukken van een lijn als even brede vlakken, hooguit 6 m per stuk."""
    l = LineString(p)
    d0, d1 = 0 if d0 is None else d0, l.length if d1 is None else d1
    uit = []
    for a in np.arange(d0, d1 - 0.02, 6):
        s = shapely.ops.substring(l, a, min(a + 6, d1))
        if s.length > 0.05:
            v = s.buffer(breed / 2, cap_style="flat", join_style="mitre")
            if v.geom_type == "Polygon":
                uit.append(v)
    return uit


def streepjes(p, streep, gat, breed, fase=0.0):
    l = LineString(p).length
    uit = []
    for d in np.arange(fase % (streep + gat) - streep, l, streep + gat):
        a, b = max(d, 0), min(d + streep, l)
        if b - a > 0.3 * streep:
            uit += strook(p, breed, a, b)
    return uit


def helder(p):
    """Zwakste kleurkanaal van de foto: wit steekt daar ook af op rode klinkers."""
    return np.nan_to_num(monster(p[..., 0], p[..., 1])).min(-1)


def wit_op(c, h, lang):
    """Hoe sterk een streep (midden c, richting h) afsteekt tegen het wegdek aan weerszijden."""
    u, n = np.array([np.cos(h), np.sin(h)]), np.array([-np.sin(h), np.cos(h)])
    langs = np.linspace(-lang * 0.4, lang * 0.4, max(3, int(lang / 0.25)))
    dwars = np.array([-0.42, -0.32, -0.04, 0, 0.04, 0.32, 0.42])
    b = helder(c + langs[:, None, None] * u + dwars[None, :, None] * n).mean(0)
    kant = max(b[:2].mean(), b[5:].mean())
    return b[2:5].mean() / max(kant, 30) - 1


def volg_streep(p, stap=0.5):
    """Verlengt een doorgetrokken streep aan beide kanten zolang de foto daar wit laat zien."""
    for _ in range(2):
        p = p[::-1]
        k = max(0, len(p) - 6)
        h = np.arctan2(*(p[-1] - p[k])[::-1])
        c, raak, erbij = p[-1], [1] * 10, []
        for _ in range(160):
            n = np.array([-np.sin(h), np.cos(h)])
            c = c + np.array([np.cos(h), np.sin(h)]) * stap
            w = [wit_op(c + n * o, h, stap) for o in (-0.08, 0, 0.08)]
            b = int(np.argmax(w))
            raak.append(w[b] > 0.1)
            if raak[-1] and b != 1:
                c = c + n * (b - 1) * 0.05
                h += (b - 1) * 0.02
            erbij.append(c)
            if sum(raak[-10:]) < 8:  # een 1-1-streep haalt dit niet
                break
        while erbij and not raak[-1]:
            erbij.pop()
            raak.pop()
        if erbij:
            p = np.vstack([p, erbij])
    return p


def volg_rij(p, streep, steek):
    """Zoekt voorbij de uiteinden van een onderbroken streep naar de volgende streepjes."""
    for _ in range(2):
        p = p[::-1]
        k = max(0, len(p) - 4)
        h = np.arctan2(*(p[-1] - p[k])[::-1])
        draai = 0
        if len(p) > 4:
            h1 = np.arctan2(*(p[-3] - p[max(0, len(p) - 6)])[::-1])
            draai = np.clip(np.arctan2(np.sin(h - h1), np.cos(h - h1)) / 2, -0.15, 0.15)
            h += draai
        c, mis, erbij = p[-1], 0, []
        for _ in range(60):
            n, u = np.array([-np.sin(h), np.cos(h)]), np.array([np.cos(h), np.sin(h)])
            c = c + u * steek
            w = [wit_op(c + n * o, h, streep) for o in (-0.15, -0.07, 0, 0.07, 0.15)]
            b = int(np.argmax(w))
            goed = w[b] > 0.1 and wit_op(c - u * steek / 2 + n * (b - 2) * 0.04, h, (steek - streep) * 0.5) < 0.6 * w[b]
            if goed:
                c = c + n * (b - 2) * 0.05
                h += (b - 2) * 0.07 / steek * 0.4 + draai * 0.5
            erbij.append(c)
            mis = 0 if goed else mis + 1
            if mis > 2:
                break
        erbij = erbij[:len(erbij) - mis]
        if erbij:
            p = np.vstack([p, erbij])
    return p


def rijen(P, volgende):
    """Ordent punten tot rijen: volgende[i] is de beste opvolger, alleen als die keuze wederzijds is."""
    vorige = {}
    for i, j in volgende.items():
        if j is not None and (j not in vorige or np.hypot(*(P[j] - P[i])) < np.hypot(*(P[j] - P[vorige[j]]))):
            vorige[j] = i
    door = {i: j for j, i in vorige.items()}
    uit, klaar = [], set()
    for start in sorted(range(len(P)), key=lambda i: i in vorige):
        if start in klaar:
            continue
        r, i = [], start
        while i is not None and i not in klaar:
            r.append(i)
            klaar.add(i)
            i = door.get(i)
        uit.append(r)
    return uit


class Vlekken:
    def __init__(self, polygonen):
        self.g = polygonen
        n = len(polygonen)
        self.P, self.H, self.L, self.B, self.vol = np.zeros((n, 2)), np.zeros(n), np.zeros(n), np.zeros(n), np.zeros(n)
        self.recht = np.zeros(n, bool)
        for i, g in enumerate(polygonen):
            r = np.asarray(g.minimum_rotated_rectangle.exterior.coords)
            a, b = r[1] - r[0], r[2] - r[1]
            if np.hypot(*a) < np.hypot(*b):
                a, b = b, a
            self.L[i], self.B[i] = np.hypot(*a), np.hypot(*b)
            self.H[i] = np.arctan2(a[1], a[0]) % np.pi
            self.P[i] = r[:4].mean(0)
            self.vol[i] = g.area / max(self.L[i] * self.B[i], 1e-3)
            self.recht[i] = len(g.exterior.coords) == 5
        self.over = np.ones(n, bool)


def koppel(V, wie, bereik, dwars, hoek, extra):
    """Beste opvolger in de lengterichting voor elk van `wie`."""
    P, H = V.P[wie], V.H[wie]
    boom = cKDTree(P)
    # Eén richting voor de hele buurt, anders lopen buren tegen elkaar in.
    uit = {}
    for i in range(len(wie)):
        u = np.array([np.cos(H[i]), np.sin(H[i])])
        beste = None
        for j in boom.query_ball_point(P[i], bereik(wie[i])):
            if j == i:
                continue
            v = P[j] - P[i]
            langs, opzij = v @ u, abs(-v[0] * u[1] + v[1] * u[0])
            if langs > 0.2 and opzij < dwars + 0.09 * langs and hoekverschil(H[i], H[j]) < hoek and extra(wie[i], wie[j], langs):
                if beste is None or langs + 3 * opzij < beste[0]:
                    beste = langs + 3 * opzij, j
        uit[i] = beste and beste[1]
    return P, uit


def zebras(V, uit):
    wie = np.flatnonzero(V.over & (V.B > 0.28) & (V.B < 0.95) & (V.L > 1.6) & (V.L < 6) & (V.vol > 0.6))
    if len(wie) < 3:
        return 0
    boom, zie, n = cKDTree(V.P[wie]), set(), 0
    for s in range(len(wie)):
        if s in zie:
            continue
        groep, rand = [], [s]
        zie.add(s)
        while rand:
            i = rand.pop()
            groep.append(i)
            h = V.H[wie[i]]
            for j in boom.query_ball_point(V.P[wie[i]], 1.7):
                v = V.P[wie[j]] - V.P[wie[i]]
                if j not in zie and hoekverschil(h, V.H[wie[j]]) < 0.2 and 0.6 < abs(-v[0] * np.sin(h) + v[1] * np.cos(h)) < 1.45 and abs(v @ [np.cos(h), np.sin(h)]) < 0.9:
                    zie.add(j)
                    rand.append(j)
        if len(groep) < 3:
            continue
        g = wie[groep]
        h0 = V.H[g[0]]
        h = h0 + np.median([(x - h0 + np.pi / 2) % np.pi - np.pi / 2 for x in V.H[g]])
        u, w = np.array([np.cos(h), np.sin(h)]), np.array([-np.sin(h), np.cos(h)])
        m = V.P[g].mean(0)
        a, b = (V.P[g] - m) @ u, (V.P[g] - m) @ w
        steek = sum(MATEN["zebra"])
        fase = np.angle(np.exp(2j * np.pi * b / steek).mean()) / 2 / np.pi * steek
        lijn = np.polyfit(b, a, 1) if np.ptp(b) > 2 else [0, a.mean()]
        lang = np.clip(np.round(np.median(V.L[g]) * 2) / 2, 2.5, 5)
        for k in range(int(np.floor((b.min() - fase) / steek + 0.4)), int(np.ceil((b.max() - fase) / steek - 0.4)) + 1):
            c = m + w * (k * steek + fase) + u * np.polyval(lijn, k * steek + fase)
            uit.append(rechthoek(*c, h, lang, MATEN["zebra"][0]))
        vlak = shapely.union_all([V.g[i] for i in g]).convex_hull.buffer(0.3)
        for i in cKDTree(V.P).query_ball_point(m, np.ptp(b) + 5):
            if vlak.contains(Point(V.P[i])):
                V.over[i] = False
        n += 1
    return n


def rij_kleintjes(V, uit, fietspad, dwars_op):
    """Rijen haaientanden en blokmarkering."""
    wie = np.flatnonzero(V.over & (V.L > 0.3) & (V.L < 1.15) & (V.B > 0.22))
    if len(wie) < 3:
        return 0, 0
    P = V.P[wie]
    boom, zie, haai, blok = cKDTree(P), set(), 0, 0
    kandidaten = []
    for i in range(len(wie)):
        buurt = np.array(boom.query_ball_point(P[i], 9))
        for j in boom.query_ball_point(P[i], 4.2):
            if j <= i:
                continue
            u = (P[j] - P[i]) / np.hypot(*(P[j] - P[i]))
            v = P[buurt] - P[i]
            m = np.abs(-v[:, 0] * u[1] + v[:, 1] * u[0]) < 0.17
            op, t = buurt[m], v[m] @ u
            o = np.argsort(t)
            op, t = op[o], t[o]
            k = int(np.argmin(np.abs(t)))
            l = r = k
            while l > 0 and t[l] - t[l - 1] < 2:
                l -= 1
            while r < len(t) - 1 and t[r + 1] - t[r] < 2:
                r += 1
            if r - l < 2:
                continue
            d = np.diff(t[l:r + 1])
            d = d[d > 0.25]
            if len(d) < 2:
                continue
            steek = float(np.median(d))
            if not 0.42 < steek < 1.3:
                continue
            f = np.exp(2j * np.pi * t[l:r + 1] / steek).mean()
            kandidaten.append((-(r - l + 1) * abs(f), tuple(op[l:r + 1]), steek))
    for score, deel, steek in sorted(kandidaten):
        deel = [q for q in deel if q not in zie]
        if len(deel) < 3 or -score < 2.4:
            continue
        g = wie[deel]
        m = P[deel].mean(0)
        _, _, vt = np.linalg.svd(P[deel] - m)
        richt = vt[0]
        n = np.array([-richt[1], richt[0]])
        h = np.arctan2(richt[1], richt[0])
        q = (P[deel] - m) @ richt
        vast = np.arange(-0.2, 0.21, 0.1)
        rooster = vast[:, None, None] * richt + vast[None, :, None] * n

        def beeld(a):
            """Contrast met de tussenruimte, en het verschil tussen beide zijden (driehoek of blok)."""
            c = m + richt * a
            b = helder(c + rooster)
            tussen = np.mean([helder(c + richt * k * steek / 2 + n * vast[:, None]).mean() for k in (-1, 1)])
            return b[1:4, 1:4].mean() / max(tussen, 30) - 1, (b[:, :2].mean() - b[:, 3:].mean()) / max(b.max() - tussen, 8)

        zie |= set(deel)
        V.over[g] = False
        fase = np.angle(np.exp(2j * np.pi * q / steek).mean()) / 2 / np.pi * steek
        a0, a1 = int(np.round((q.min() - fase) / steek)), int(np.round((q.max() - fase) / steek))
        scheef = float(np.median([beeld(a * steek + fase)[1] for a in range(a0, a1 + 1)]))
        V.log.append((scheef, float(np.median(V.vol[g])), float(V.recht[g].mean()), steek, len(g), *m, float(np.median(V.L[g]))))
        for kant in (-1, 1):
            mis = 0
            for _ in range(24):
                a = a0 - 1 - mis if kant < 0 else a1 + 1 + mis
                if beeld(a * steek + fase)[0] > 0.12:
                    a0, a1 = min(a0, a), max(a1, a)
                    mis = 0
                else:
                    mis += 1
                    if mis > 1:
                        break
        if a1 - a0 < 2:
            continue
        # Losse vlekken die de verlengde rij al dekt, niet nog eens gebruiken.
        for w in boom.query_ball_point(m, (a1 - a0 + 2) * steek):
            if abs((P[w] - m) @ n) < 0.3 and a0 * steek + fase - 0.4 < (P[w] - m) @ richt < a1 * steek + fase + 0.4:
                zie.add(w)
                V.over[wie[w]] = False
        plek = np.arange(a0, a1 + 1) * steek + fase
        # Rijen onder boomkruinen zijn meestal licht dat door de takken valt.
        if (chm(P[deel][:, 0], P[deel][:, 1]) > 2.2).mean() > 0.4 and len(deel) < 7:
            continue
        recht, maat = V.recht[g].mean(), np.median(V.L[g])
        if abs(scheef) > 0.2 or abs(scheef) > 0.07 and (recht < 0.7 or maat < 0.56):
            # Haaientanden staan dwars op de rijrichting.
            if not dwars_op(m, h):
                continue
            op_pad = len(fietspad.query(Point(m), predicate="intersects")) > 0
            b, l = MATEN["haai_fietspad" if op_pad or steek < 0.6 else "haai_rijbaan"]
            b = min(b, steek * 0.8)
            punt = n if scheef > 0 else -n  # de lichte, brede kant is de basis
            for a in plek:
                c = m + richt * a - punt * l / 2
                uit.append(Polygon([c - richt * b / 2, c + richt * b / 2, c + punt * l]))
            haai += 1
        elif recht > 0.6 and np.median(V.B[g]) > 0.3:
            z = min(MATEN["blok"] if steek > 0.75 else 0.3, steek * 0.6)
            for a in plek:
                uit.append(rechthoek(*(m + richt * a), h, z, z))
            blok += 1
    return haai, blok


def patroon(streep, steek):
    return min(MATEN["patronen"], key=lambda p: abs(np.log((p[0] + p[1]) / steek)) * 2 + abs(np.log(p[0] / streep)))


def onderbroken(V, uit, breedte):
    wie = np.flatnonzero(V.over & V.recht & (V.L > 0.45) & (V.L < 4.4) & (V.B < 0.5) & (V.L / V.B > 1.7))
    if len(wie) < 3:
        return 0
    P, op = koppel(V, wie, lambda i: max(V.L[i] * 4.4, 3), 0.12, 0.28,
                   lambda i, j, d: abs(np.log(V.L[i] / V.L[j])) < 0.4 and d > 1.25 * max(V.L[i], V.L[j]))
    werk = []
    for r in rijen(P, op):
        if len(r) < 3:
            continue
        p, g = P[r], wie[r]
        steek = float(np.median(np.hypot(*np.diff(p, axis=0).T)))
        streep, gat = patroon(np.median(V.L[g]) + 0.05, steek)
        # De gemeten steek blijft leidend zolang die bij het patroon past; anders loopt de rij uit de pas.
        echt = steek if abs(steek / (streep + gat) - 1) < 0.12 else streep + gat
        werk.append((p, streep, echt))
        V.over[g] = False
    werk.sort(key=lambda q: (q[0][0][0] // 125, q[0][0][1] // 125))
    with Pool(4) as pool:
        verlengd = pool.starmap(volg_rij, werk, chunksize=20)
    n = 0
    # De best gemeten rij gaat voor; een andere rij mag er niet nog eens overheen worden getrokken.
    gelegd = list(V.stroken)
    for p, (_, streep, echt) in sorted(zip(verlengd, werk), key=lambda q: -len(q[1][0])):
        u0, u1 = p[0] - p[1], p[-1] - p[-2]
        lang = np.vstack([p[0] + u0 / np.hypot(*u0) * streep / 2, p, p[-1] + u1 / np.hypot(*u1) * streep / 2])
        lijn = glad(lang, 5)
        s = np.array([LineString(lijn).project(Point(q)) for q in p]) - streep / 2
        fase = np.angle(np.exp(2j * np.pi * s / echt).mean()) / 2 / np.pi * echt
        heel = LineString(lijn)
        buren = [g.buffer(0.35) for g in gelegd if g.distance(heel) < 0.35]
        rest = shapely.difference(heel, shapely.union_all(buren)) if buren else heel
        for stuk in shapely.get_parts(shapely.line_merge(rest) if rest.geom_type == "MultiLineString" else rest):
            if stuk.length < streep * 0.8 or buren and stuk.length < 2 * echt:
                continue
            begin = heel.project(Point(stuk.coords[0]))
            uit += streepjes(np.asarray(stuk.coords), streep, echt - streep, breedte(p.mean(0)), fase + streep - begin)
        gelegd.append(heel)
        n += 1
        # Wat er nog aan ruis op dezelfde lijn ligt, hoort er niet bij.
        V.lijnen.append(LineString(lijn))
    dicht = shapely.STRtree(V.lijnen)
    i, _ = dicht.query(shapely.points(V.P), predicate="dwithin", distance=0.3)
    mag = V.L < 5
    V.over[[a for a in i if mag[a]]] = False
    return n


def doorgetrokken(V, uit, breedte):
    """Lange strepen: middens om de halve meter, aaneenrijgen, gladstrijken en even breed terugtekenen."""
    wie = np.flatnonzero(V.over & (V.L > 2.2) & (V.B < 1.6))
    P, H, W = [], [], []
    for i in wie:
        g = V.g[i]
        u = np.array([np.cos(V.H[i]), np.sin(V.H[i])])
        n = np.array([-u[1], u[0]])
        t = np.arange(-V.L[i] / 2 + 0.25, V.L[i] / 2, 0.5)
        c = V.P[i] + t[:, None] * u
        mid = shapely.intersection(shapely.linestrings(np.stack([c - n * V.B[i], c + n * V.B[i]], 1)), g)
        goed = ~shapely.is_empty(mid) & (shapely.length(mid) < 0.75)
        smal = shapely.length(mid) < 0.5
        if goed.sum() < 3 or smal.mean() < 0.85 or np.median(shapely.length(mid)[goed]) > 0.48:
            continue  # pijl, vlak of auto
        q = shapely.get_coordinates(shapely.centroid(mid[goed]))
        a = np.polyfit(t[goed], (q - V.P[i]) @ n, 1)[0]
        P.append(q)
        H.append(np.full(len(q), V.H[i] + np.arctan(a)))
        W.append(shapely.length(mid[goed]))
        V.over[i] = False
    if not P:
        return 0, 0
    P, H, W = np.vstack(P), np.concatenate(H) % np.pi, np.concatenate(W)
    boom, op = cKDTree(P), {}
    for i in range(len(P)):
        u = np.array([np.cos(H[i]), np.sin(H[i])])
        beste = None
        for j in boom.query_ball_point(P[i], 2.6):
            v = P[j] - P[i]
            langs, opzij = v @ u, abs(-v[0] * u[1] + v[1] * u[0])
            if langs > 0.2 and opzij < 0.1 + 0.12 * langs and hoekverschil(H[i], H[j]) < 0.35:
                k = langs + 2 * opzij
                if beste is None or k < beste[0]:
                    beste = k, j
        op[i] = beste and beste[1]
    lijnen = []
    for r in rijen(P, op):
        l = LineString(P[r]) if len(r) > 1 else None
        if l is not None and l.length > 3:
            lijnen.append((glad(P[r], 3), float(np.median(W[r]))))
    lijnen.sort(key=lambda q: (q[0][0][0] // 125, q[0][0][1] // 125))
    with Pool(4) as pool:
        lijnen = list(zip(pool.map(volg_streep, [gelijkmatig(p, 0.5) for p, _ in lijnen], chunksize=20), [w for _, w in lijnen]))
    # Uiteinden die in elkaars verlengde liggen (auto of schaduw ertussen) aan elkaar.
    while True:
        E = np.array([q for p, _ in lijnen for q in (p[0], p[-1])])
        U = np.array([(a - b) / (np.hypot(*(a - b)) + 1e-9) for p, _ in lijnen for a, b in ((p[0], p[min(6, len(p) - 1)]), (p[-1], p[max(-7, -len(p))]))])
        lang = np.array([LineString(p).length for p, _ in lijnen])
        paren = []
        for a, b in cKDTree(E).query_pairs(9):
            v = E[b] - E[a]
            d = np.hypot(*v)
            if a // 2 != b // 2 and U[a] @ U[b] < -0.97 and (d < 1.2 or min(lang[a // 2], lang[b // 2]) > 8 or d < 2.5) and abs(v[0] * U[a][1] - v[1] * U[a][0]) < 0.15 + 0.04 * d and v @ U[a] > -1:
                paren.append((d, a, b))
        bezet, nieuw = set(), []
        for d, a, b in sorted(paren):
            if a // 2 in bezet or b // 2 in bezet:
                continue
            bezet |= {a // 2, b // 2}
            p, q = lijnen[a // 2][0], lijnen[b // 2][0]
            p, q = p[::-1] if a % 2 == 0 else p, q if b % 2 == 0 else q[::-1]
            if (q[0] - p[-1]) @ (p[-1] - p[-2]) < 0 and len(q) > 4:
                q = q[3:]
            la, lb = lang[a // 2], lang[b // 2]
            nieuw.append((np.vstack([p, q]), (lijnen[a // 2][1] * la + lijnen[b // 2][1] * lb) / (la + lb)))
        if not nieuw:
            break
        lijnen = [q for i, q in enumerate(lijnen) if i not in bezet] + nieuw
    lijnen = [(glad(p, 3), w) for p, w in lijnen]
    lijnen.sort(key=lambda q: -LineString(q[0]).length)
    gelegd, dubbel = [], 0
    for p, w in lijnen:
        l = LineString(p)
        buren = [g.buffer(0.3) for g in gelegd + V.lijnen if g.distance(l) < 0.3]
        rest = shapely.line_merge(shapely.difference(l, shapely.union_all(buren))) if buren else l
        for l in getattr(rest, "geoms", [rest]):
            if l.geom_type != "LineString" or l.length < (3 if not buren else 4):
                continue
            gelegd.append(l)
            b = breedte(np.asarray(l.coords).mean(0))
            if w > 0.27 and l.length > 8:
                dubbel += 1
                for o in (1, -1):
                    q = l.offset_curve(o * (b + MATEN["tussenruimte_dubbel"]) / 2)
                    if q.geom_type == "LineString" and not q.is_empty:
                        uit += strook(np.asarray(q.coords), b)
            else:
                uit += strook(np.asarray(l.coords), b)
    V.lijnen += gelegd
    return len(gelegd), dubbel


def fietssymbool(x, y, h, lang=1.6):
    """Fiets van bovenaf op het wegdek, wielen in de rijrichting."""
    s = lang / 1.7
    u, n = np.array([np.cos(h), np.sin(h)]), np.array([-np.sin(h), np.cos(h)])
    # Het symbool staat rechtop voor wie aan komt rijden: breedte dwars, hoogte langs de weg.
    zet = lambda q: [tuple(np.array([x, y]) + (-n) * a * s + u * b * s) for a, b in q]
    uit = []
    for cx in (-0.42, 0.42):
        ring = Point(0, 0).buffer(0.3, 5).difference(Point(0, 0).buffer(0.2, 5))
        c = np.asarray(ring.exterior.coords)[:-1]
        d = np.asarray(ring.interiors[0].coords)[:-1][::-1]
        k = len(c)
        for i in range(0, k, 2):
            j = (i + 2) % k
            q = [c[i], c[(i + 1) % k], c[j]] + [d[np.argmin(np.hypot(*(d - c[m] * 2 / 3).T))] for m in (j, (i + 1) % k, i)]
            uit.append(Polygon(zet([(cx + a, -0.35 + b * 1.25) for a, b in q])))
    for a, b in (((-0.42, -0.35), (-0.2, 0.25)), ((-0.2, 0.25), (0.25, 0.25)), ((0.25, 0.25), (-0.02, -0.35)),
                 ((-0.42, -0.35), (-0.02, -0.35)), ((-0.02, -0.35), (-0.24, 0.4)), ((0.42, -0.35), (0.2, 0.5)),
                 ((0.08, 0.5), (0.24, 0.52)), ((-0.36, 0.42), (-0.14, 0.42))):
        a, b = np.array(a), np.array(b)
        v = (b - a) / np.hypot(*(b - a))
        w = np.array([-v[1], v[0]]) * 0.045
        uit.append(Polygon(zet([a - w, b - w, b + w, a + w])))
    return [q.buffer(0) for q in uit if q.is_valid and q.area > 0.002]


def pijl(x, y, h, lang, zijkant=0):
    """Voorsorteerpijl; zijkant 1 = aftakking links, -1 = rechts, 0 = alleen rechtdoor."""
    u, n = np.array([np.cos(h), np.sin(h)]), np.array([-np.sin(h), np.cos(h)])
    k = lang * 0.3
    zet = lambda q: Polygon([np.array([x, y]) + u * a + n * b for a, b in q])
    uit = [zet([(-lang / 2, -0.075), (lang / 2 - k, -0.075), (lang / 2 - k, 0.075), (-lang / 2, 0.075)]),
           zet([(lang / 2 - k, -0.3), (lang / 2, 0), (lang / 2 - k, 0.3)])]
    if zijkant:
        z, a = zijkant, -lang * 0.22
        uit += [zet([(a - 0.35, 0.05 * z), (a + 0.05, 0.05 * z), (a + 0.65, 0.4 * z), (a + 0.25, 0.4 * z)]),
                zet([(a - 0.05, 0.4 * z), (a + 1.0, 0.4 * z), (a + 0.65, 0.95 * z)])]
    return uit


def symbolen(V, uit, stroken, as_bij):
    """Losse grillige vlekken: op een fietsstrook een fiets, midden op een rijstrook een pijl, anders niets."""
    wie = np.flatnonzero(V.over & ~V.recht & (V.L > 0.5) & (V.L < 8))
    if not len(wie):
        return 0, 0
    boom, zie, f, p = cKDTree(V.P[wie]), set(), 0, 0
    hart = shapely.STRtree([l for l, _ in stroken])
    for i in range(len(wie)):
        if i in zie:
            continue
        groep = [j for j in boom.query_ball_point(V.P[wie[i]], 1.3) if j not in zie]
        zie |= set(groep)
        g = wie[groep]
        m = np.average(V.P[g], axis=0, weights=V.L[g] * V.B[g])
        opp = sum(V.g[a].area for a in g)
        V.over[g] = False
        d = hart.query(Point(m), predicate="dwithin", distance=0.75) if len(stroken) else []
        if len(d) and 0.25 < opp < 2.2:
            l, kant = stroken[d[0]]
            s = l.project(Point(m))
            q, a, b = l.interpolate(s), l.interpolate(max(0, s - 1)), l.interpolate(min(l.length, s + 1))
            # De band ligt links van deze lijn, dus het verkeer rijdt tegen de lijnrichting in.
            uit += fietssymbool(q.x, q.y, np.arctan2(a.y - b.y, a.x - b.x))
            f += 1
        else:
            a = g[np.argmax(V.L[g])]
            h = as_bij(*m)
            if 2.4 < V.L[a] < 7.6 and 0.5 < V.B[a] < 2.1 and V.vol[a] < 0.6 and h is not None and hoekverschil(h, V.H[a]) < 0.25:
                u = np.array([np.cos(V.H[a]), np.sin(V.H[a])])
                n = np.array([-u[1], u[0]])
                t = np.linspace(-0.48, 0.48, 25) * V.L[a]
                c = V.P[a] + t[:, None] * u
                snede = shapely.intersection(shapely.linestrings(np.stack([c - n * 1.5, c + n * 1.5], 1)), V.g[a])
                w = shapely.length(snede)
                # Een pijl heeft een smalle steel en aan een van beide uiteinden een brede kop.
                if np.percentile(w, 30) > 0.4 or w.max() < 0.42:
                    continue
                steel = np.nanmedian([(q.centroid.coords[0] - V.P[a]) @ n for q, b in zip(snede, w) if 0.02 < b < 0.4] or [0])
                kop = 1 if np.cos(h - V.H[a]) > 0 else -1  # een pijl wijst altijd met het verkeer mee
                r = shapely.get_coordinates(V.g[a]) - V.P[a]
                ver = (r @ n - steel) * kop
                zij = 0 if V.B[a] < 0.8 else (1 if ver.max() > -ver.min() else -1)
                uit += pijl(*(V.P[a] + n * steel), V.H[a] + (0 if kop > 0 else np.pi), min(V.L[a], 5.0 if V.L[a] < 5.6 else 7.5), zij)
                p += 1
    return f, p


def brede_strepen(V, uit, as_bij):
    """Stopstrepen en arcering van verdrijvingsvlakken."""
    wie = np.flatnonzero(V.over & (V.B > 0.2) & (V.B < 1.1) & (V.L > 1.5) & (V.L < 9) & (V.vol > 0.62))
    if not len(wie):
        return 0
    boom, n = cKDTree(V.P[wie]), 0
    for i, a in enumerate(wie):
        h = as_bij(*V.P[a])
        dwars = h is not None and hoekverschil(h, V.H[a]) > 1.35
        buren = [j for j in boom.query_ball_point(V.P[a], 3.5) if j != i and hoekverschil(V.H[wie[j]], V.H[a]) < 0.15]
        V.over[a] = False
        if dwars and V.L[a] > 1.9 or len(buren) >= 2:
            uit.append(rechthoek(*V.P[a], V.H[a], V.L[a], MATEN["stop"] if V.B[a] < 0.42 else 0.5))
            n += 1
    return n


def schoon(fotowit, stroken, rijlijnen, fietspaden):
    """fotowit: vlekken van de foto. stroken: [(hartlijn fietsstrook, streep)]. Geeft strakke vlakken."""
    boom = shapely.STRtree([l for l, _ in rijlijnen])

    def as_bij(x, y):
        i = boom.query_nearest(Point(x, y), max_distance=12)
        if not len(i):
            return None
        l = rijlijnen[i[0]][0]
        s = l.project(Point(x, y))
        a, b = l.interpolate(max(0, s - 1.5)), l.interpolate(min(l.length, s + 1.5))
        return np.arctan2(b.y - a.y, b.x - a.x)

    def dwars_op(m, h):
        """Ligt er een weg of fietspad (ongeveer) haaks op deze rij?"""
        for i in boom.query(Point(m), predicate="dwithin", distance=9):
            l = rijlijnen[i][0]
            s = l.project(Point(m))
            a, b = l.interpolate(max(0, s - 1.5)), l.interpolate(min(l.length, s + 1.5))
            if hoekverschil(np.arctan2(b.y - a.y, b.x - a.x), h) > 0.85:
                return True
        return False

    def rijrichting(x, y):
        i = boom.query_nearest(Point(x, y), max_distance=12)
        if not len(i):
            return None
        l, k = rijlijnen[i[0]]
        s = l.project(Point(x, y))
        a, b = l.interpolate(max(0, s - 1.5)), l.interpolate(min(l.length, s + 1.5))
        links = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0
        return np.arctan2(b.y - a.y, b.x - a.x) + (np.pi if links and not k.get("een") else 0)

    def breedte(p):
        i = boom.query_nearest(Point(p), max_distance=15)
        if len(i) and rijlijnen[i[0]][1]["v"] >= 60:
            l, k = rijlijnen[i[0]]
            rand = k.get("w", 0) / 2 - abs(l.distance(Point(p)))
            return MATEN["kant_buiten"] if k["v"] >= 80 and rand < 1 else MATEN["lengte_buiten"]
        return MATEN["lengte_kom"]

    V = Vlekken([g for g in fotowit if g.area > 0.03 and g.is_valid])
    V.lijnen, V.log, V.stroken = [], [], [q for _, q in stroken]
    if stroken:  # de streep van een fietsstrook wordt apart gelegd
        s = shapely.STRtree([q for _, q in stroken])
        i, _ = s.query(shapely.points(V.P), predicate="dwithin", distance=0.45)
        dicht = np.zeros(len(V.g), bool)
        dicht[i] = True
        V.over &= ~(dicht & (V.B < 0.6))
        # Een tweede rij vlak ernaast en evenwijdig is oude verf of dezelfde streep nog eens.
        i, j = s.query(shapely.points(V.P), predicate="dwithin", distance=0.8)
        for a, b in zip(i, j):
            if V.B[a] < 0.35 and 0.4 < V.L[a] < 3:
                l = stroken[b][1]
                d = l.project(Point(V.P[a]))
                u, w = l.interpolate(max(0, d - 1)), l.interpolate(min(l.length, d + 1))
                if hoekverschil(np.arctan2(w.y - u.y, w.x - u.x), V.H[a]) < 0.2:
                    V.over[a] = False
    uit = []
    klok = time.time()
    fp = shapely.STRtree(fietspaden)
    print("  zebra's", zebras(V, uit), end="; ")
    print("haaientanden %d, blokrijen %d" % rij_kleintjes(V, uit, fp, dwars_op), end="; ")
    print("%d s" % (time.time() - klok), end="; ")
    print("onderbroken lijnen", onderbroken(V, uit, breedte), end="; ")
    print("%d s" % (time.time() - klok), end="; ")
    print("brede strepen", brede_strepen(V, uit, as_bij), end="; ")
    print("doorgetrokken %d waarvan dubbel %d" % doorgetrokken(V, uit, breedte), end="; ")
    print("fietssymbolen %d, pijlen %d" % symbolen(V, uit, [(l, 0) for l, _ in stroken], rijrichting), end="; ")
    print("%d s" % (time.time() - klok), end="; ")
    print("weggelaten", int(V.over.sum()), "van", len(V.g))
    schoon.log = V.log
    return uit


def fotostreepjes(wit):
    """Middelpunt en richting van losse streepjes op de foto, als houvast voor fietsstrookstrepen."""
    uit = []
    for q in wit:
        p = np.asarray(q.exterior.coords if hasattr(q, "exterior") else q, float)
        m = p.mean(0)
        if np.ptp(p, 0).max() > 3:
            continue
        w, v = np.linalg.eigh(np.cov((p - m).T))
        langs = (p - m) @ v[:, 1]
        dwars = (p - m) @ v[:, 0]
        if 0.5 < np.ptp(langs) < 2.6 and np.ptp(dwars) < 0.45 and np.ptp(langs) > 2.2 * np.ptp(dwars):
            uit.append((*(langs.min() + langs.max()) / 2 * v[:, 1] + m, *v[:, 1]))
    return np.array(uit).reshape(-1, 4)


def trek_naar_foto(p, S, boom, ver=1.0):
    """Schuift een geschatte streep zijwaarts tot op de streepjes van de foto; zonder houvast blijft hij liggen."""
    l = LineString(p)
    t = np.linspace(0, l.length, max(2, int(l.length) + 1))
    p = shapely.get_coordinates(shapely.line_interpolate_point(l, t))
    r = np.gradient(p, axis=0)
    r /= np.hypot(r[:, 0], r[:, 1])[:, None] + 1e-9
    waar, af = [], []
    for i in sorted({j for q in boom.query_ball_point(p, ver + 0.5) for j in q}):
        d = S[i, :2] - p
        k = int(np.argmin((d ** 2).sum(1)))
        langs, zij = d[k] @ r[k], d[k] @ [-r[k][1], r[k][0]]
        if abs(langs) < 0.8 and abs(zij) < ver and abs(S[i, 2:] @ r[k]) > 0.97:
            waar.append(t[k]), af.append(zij)
    waar, af = np.array(waar), np.array(af)
    schuif = np.full(len(t), np.nan)
    for i, a in enumerate(t):
        b = af[np.abs(waar - a) < 9] if len(af) else af
        if len(b) < 4:
            continue
        # Soms liggen er twee rijen naast elkaar (oud en nieuw): neem dan de volste, dichtstbijzijnde rij.
        bij = (np.abs(b[:, None] - b) < 0.15).sum(1) * (1 - 0.35 * np.abs(b))
        rij = b[np.abs(b - b[np.argmax(bij)]) < 0.15]
        if len(rij) >= 4 and len(rij) > 0.4 * len(b):
            schuif[i] = np.median(rij)
    if np.isfinite(schuif).sum() < 3:
        return p
    goed = np.isfinite(schuif)
    schuif = np.interp(t, t[goed], schuif[goed])
    return glad(p + np.column_stack([-r[:, 1], r[:, 0]]) * schuif[:, None], 3)


def leg_stroken(delen, banen, baanboom, wit=()):
    """delen: [(punten langs de streep met de band aan de linkerkant, rood?, straat)].

    Rijgt de stukken aaneen, vult kleine gaten, en geeft [(hartlijn, streep)], rode vlakken en streepjes.
    """
    P = [np.asarray(d[0], float) for d in delen]
    eind = np.array([q for p in P for q in (p[0], p[-1])]) if P else np.zeros((0, 2))
    richt = [q for p in P for q in ((p[min(3, len(p) - 1)] - p[0]), (p[-1] - p[max(-4, -len(p))]))]
    if len(eind):
        boom = cKDTree(eind)
        gekoppeld = set()
        paren = []
        for i, j in boom.query_pairs(16):
            if i // 2 == j // 2 or i % 2 == j % 2:
                continue  # eind moet aan begin
            a, b = (i, j) if i % 2 else (j, i)  # a = eind, b = begin
            u, v, w = richt[a] / (np.hypot(*richt[a]) + 1e-9), richt[b] / (np.hypot(*richt[b]) + 1e-9), eind[b] - eind[a]
            d = np.hypot(*w)
            if u @ v < 0.8 or d > 2 and (w @ u < 0.93 * d or delen[a // 2][2] != delen[b // 2][2]) or d <= 2 and w @ u < -1.5:
                continue
            paren.append((d, a, b))
        for d, a, b in sorted(paren):
            if a in gekoppeld or b in gekoppeld:
                continue
            gekoppeld |= {a, b}
            m = (eind[a] + eind[b]) / 2
            P[a // 2][-1] = m
            P[b // 2][0] = m
            if d > 2:  # gat gevuld: het midden is dan een extra punt
                P[a // 2] = np.vstack([P[a // 2][:-1], eind[a], m])
                P[b // 2] = np.vstack([m, eind[b], P[b // 2][1:]])
    lijn = shapely.line_merge(shapely.multilinestrings([shapely.linestrings(p) for p in P]), directed=True) if P else None
    ketens = [l for l in getattr(lijn, "geoms", [lijn]) if l is not None and l.length > 4]
    rood_van = shapely.STRtree([LineString(p) for p in P]) if P else None
    stroken, rood, streep = [], [], []
    houvast = fotostreepjes(wit)
    houvastboom = cKDTree(houvast[:, :2]) if len(houvast) else None
    for l in ketens:
        p = glad(np.asarray(l.coords), 5)
        if len(houvast):
            p = trek_naar_foto(p, houvast, houvastboom)
        l = LineString(p)
        # Kleur per keten: de meerderheid beslist, dan verspringt hij niet halverwege.
        ja = nee = 0
        for i in rood_van.query(l, predicate="dwithin", distance=0.6):
            n = LineString(P[i]).length
            ja, nee = (ja + n, nee) if delen[i][1] else (ja, nee + n)
        hart = l.offset_curve(0.85)
        if hart.geom_type == "LineString" and not hart.is_empty:
            stroken.append((hart, l))
        streep += streepjes(p, 1, 1, MATEN["lengte_kom"], 0.5)
        if ja >= nee:
            band = l.buffer(2.3, single_sided=True, join_style="mitre")
            baan = shapely.union_all([banen[i] for i in baanboom.query(band, predicate="intersects")])
            band = shapely.intersection(band, baan).buffer(-0.05).buffer(0.05)
            rood += [g for g in getattr(band, "geoms", [band]) if g.geom_type == "Polygon" and g.area > 2]
    return stroken, rood, streep, len(ketens)

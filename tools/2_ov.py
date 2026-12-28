"""Snijdt de bussen door de gemeente uit de landelijke dienstregeling (GTFS) -> web/data/ov.json"""
import csv
import io
import json
import zipfile
from collections import defaultdict
from datetime import date, timedelta

import numpy as np
from pyproj import Transformer
from shapely.geometry import Point

from gebied import OORSPRONG, OUT, RAW, gemeentegrens

RAND = 900  # meter buiten de gemeente waar een bus al in beeld mag komen


def sec(t):
    u, m, s = t.split(":")
    return int(u) * 3600 + int(m) * 60 + int(s)


def main():
    z = zipfile.ZipFile(RAW / "gtfs-nl.zip")

    def lees(naam):
        return csv.DictReader(io.TextIOWrapper(z.open(naam), "utf-8-sig"))

    rd = Transformer.from_crs(4326, 28992, always_xy=True)
    grens = gemeentegrens()
    haltes = {}
    for r in lees("stops.txt"):
        lat, lon = float(r["stop_lat"]), float(r["stop_lon"])
        if not (51.55 < lat < 51.72 and 4.82 < lon < 5.06):
            continue
        x, y = rd.transform(lon, lat)
        if grens.buffer(60).contains(Point(x, y)):
            haltes[r["stop_id"]] = (r["stop_name"], x, y)
    print(len(haltes), "haltes")

    # Rijen van een rit staan bij elkaar: per rit bufferen en alleen bewaren wat hier stopt.
    ritten = {}
    with z.open("stop_times.txt") as f:
        kop = f.readline().decode("utf-8-sig").strip().split(",")
        i_rit, i_halte = kop.index("trip_id"), kop.index("stop_id")
        ids = {h.encode() for h in haltes}
        huidig, buffer, raak = None, [], False
        for regel in f:
            d = regel.split(b",")
            if d[i_rit] != huidig:
                if raak:
                    ritten[huidig.decode()] = buffer
                huidig, buffer, raak = d[i_rit], [], False
            buffer.append(regel)
            raak = raak or d[i_halte] in ids
        if raak:
            ritten[huidig.decode()] = buffer
    ritten = {k: list(csv.DictReader([",".join(kop)] + [b.decode() for b in v])) for k, v in ritten.items()}
    print(len(ritten), "ritten")

    info = {r["trip_id"]: r for r in lees("trips.txt") if r["trip_id"] in ritten}
    lijnen = {r["route_id"]: r for r in lees("routes.txt")}
    diensten = {r["service_id"] for r in info.values()}
    dagen = defaultdict(set)
    for r in lees("calendar_dates.txt"):
        if r["service_id"] in diensten and r["exception_type"] == "1":
            d = r["date"]
            dagen[r["service_id"]].add(date(int(d[:4]), int(d[4:6]), int(d[6:])))
    eerste, laatste = min(min(v) for v in dagen.values()), max(max(v) for v in dagen.values())
    print("dienstregeling", eerste, "t/m", laatste)

    vormen = {r["shape_id"] for r in info.values()}
    punten = defaultdict(list)
    ruw = {v.encode() for v in vormen}
    with z.open("shapes.txt") as f:
        kop = f.readline().decode("utf-8-sig").strip().split(",")
        for regel in f:
            if regel.split(b",", 1)[0] in ruw:
                r = dict(zip(kop, regel.decode().strip().split(",")))
                punten[r["shape_id"]].append(
                    (int(r["shape_pt_sequence"]), float(r["shape_pt_lon"]), float(r["shape_pt_lat"]))
                )

    ox, oy = OORSPRONG
    lijn_van = {}
    for vorm, p in punten.items():
        p.sort()
        x, y = rd.transform([q[1] for q in p], [q[2] for q in p])
        xy = np.column_stack([x, y])
        houd = np.r_[True, np.hypot(*np.diff(xy, axis=0).T) > 0.05]
        xy = xy[houd]
        lijn_van[vorm] = xy, np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]

    alle_haltes = {}
    nodig = {r["stop_id"] for v in ritten.values() for r in v}
    for r in lees("stops.txt"):
        if r["stop_id"] in nodig:
            x, y = rd.transform(float(r["stop_lon"]), float(r["stop_lat"]))
            alle_haltes[r["stop_id"]] = r["stop_name"], x, y

    dichtbij = grens.buffer(RAND)
    patronen, patroon_nr, uit = [], {}, []
    for tid, rijen in ritten.items():
        t = info[tid]
        if t["shape_id"] not in lijn_van:
            continue
        xy, cum = lijn_van[t["shape_id"]]
        rijen.sort(key=lambda r: int(r["stop_sequence"]))
        hier = [i for i, r in enumerate(rijen) if r["stop_id"] in haltes]
        van, tot = max(0, hier[0] - 1), min(len(rijen) - 1, hier[-1] + 1)
        # Halte op de lijn leggen, altijd vooruit zodat lussen niet terugspringen.
        afst, vloer = [], 0
        for r in rijen[: tot + 1]:
            _, hx, hy = alle_haltes[r["stop_id"]]
            a, b = xy[:-1], xy[1:]
            ab = b - a
            u = np.clip(((hx - a[:, 0]) * ab[:, 0] + (hy - a[:, 1]) * ab[:, 1]) / (ab**2).sum(1), 0, 1)
            q = a + ab * u[:, None]
            d = np.hypot(q[:, 0] - hx, q[:, 1] - hy)
            langs = cum[:-1] + u * np.sqrt((ab**2).sum(1))
            d = np.where(langs < vloer, 1e9, d)
            goed = np.flatnonzero(d < d.min() + 12)
            vloer = float(langs[goed[0]])
            afst.append(vloer)
        afst = afst[van:]
        stuk = rijen[van : tot + 1]
        begin = sec(stuk[0]["departure_time"])
        tijden = [(sec(r["arrival_time"]) - begin, sec(r["departure_time"]) - begin) for r in stuk]
        sleutel = (t["shape_id"], van, tot, tuple(tijden))
        if sleutel not in patroon_nr:
            m = (cum >= afst[0] - 1) & (cum <= afst[-1] + 1)
            pts, c = xy[m], cum[m]
            binnen = np.array([dichtbij.contains(Point(p)) for p in pts])
            if not binnen.any():
                continue
            i0, i1 = np.flatnonzero(binnen)[[0, -1]]
            pts, c = pts[i0 : i1 + 1], c[i0 : i1 + 1]
            patroon_nr[sleutel] = len(patronen)
            patronen.append({
                "pad": [[round(float(px - ox), 1), round(float(oy - py), 1)] for px, py in pts],
                "van": round(float(c[0]), 1),
                "haltes": [
                    [alle_haltes[r["stop_id"]][0], round(a, 1), *tt] for r, a, tt in zip(stuk, afst, tijden)
                ],
            })
        rt = lijnen[t["route_id"]]
        uit.append({
            "p": patroon_nr[sleutel], "t": begin, "lijn": rt["route_short_name"] or "?",
            "naar": t["trip_headsign"], "soort": int(rt["route_type"]), "s": t["service_id"],
        })

    # Per dag een lijst ritnummers; dagen met dezelfde ritten delen een schema.
    uit.sort(key=lambda r: r["t"])
    schemas, kalender, nr = [], {}, {}
    d = eerste
    while d <= laatste:
        lijst = tuple(i for i, r in enumerate(uit) if d in dagen[r["s"]])
        if lijst not in nr:
            nr[lijst] = len(schemas)
            schemas.append(lijst)
        kalender[d.isoformat()] = nr[lijst]
        d += timedelta(1)
    for r in uit:
        del r["s"]
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "ov.json").write_text(json.dumps({
        "haltes": [[n, round(x - ox, 1), round(oy - y, 1)] for n, x, y in haltes.values()],
        "patronen": patronen, "ritten": uit, "schemas": schemas, "kalender": kalender,
    }, separators=(",", ":"), ensure_ascii=False))
    print(len(patronen), "patronen,", len(uit), "ritten,", len(schemas), "dagschema's")
    for k, v in list(kalender.items())[:21]:
        print(k, date.fromisoformat(k).strftime("%a"), len(schemas[v]))
    print(sorted({(r["lijn"], r["naar"], r["soort"]) for r in uit}))


if __name__ == "__main__":
    main()

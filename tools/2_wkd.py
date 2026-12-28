"""Officiële wegkenmerken van Rijkswaterstaat (WKD bij het NWB): maximumsnelheid en fiets(suggestie)stroken.

Uit: data-raw/wkd.json {"snelheid": [[wkt, km/u]], "stroken": [[wkt, heen, terug]]}
Voor een nieuwere stand: datums hieronder aanpassen en data-raw/wkd/ leegmaken.
"""
import json
import shutil
import sqlite3
import tempfile
import urllib.request
import zipfile
from pathlib import Path

import shapely

from gebied import GEMEENTE, RAW

BASIS = "https://downloads.rijkswaterstaatdata.nl/wkd/geogegevens/Geopackage/"
SETS = {"snelheid": "Maximum%20snelheden/01-12-2026.zip", "stroken": "Fiets%28suggestie%29stroken/01-01-2026.zip"}


def lees(naam, vraag):
    pad = RAW / "wkd" / f"{naam}.zip"
    if not pad.exists():
        pad.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(BASIS + SETS[naam], timeout=120) as bron, open(pad, "wb") as doel:
            shutil.copyfileobj(bron, doel)
    with zipfile.ZipFile(pad) as z, tempfile.TemporaryDirectory() as map_:
        gpkg = Path(map_) / "d.gpkg"
        with z.open(next(n for n in z.namelist() if n.endswith(".gpkg"))) as bron, open(gpkg, "wb") as doel:
            shutil.copyfileobj(bron, doel)
        return sqlite3.connect(gpkg).execute(vraag).fetchall()


def wkt(blob):
    kop = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(blob[3] >> 1) & 7]
    return shapely.to_wkt(shapely.force_2d(shapely.from_wkb(bytes(blob[kop:]))), rounding_precision=2)


def main():
    rijen = lees("snelheid", f"select WVK_ID, MAXSHD, geom from Snelheden where GME_NAAM = '{GEMEENTE}'")
    ids = {r[0] for r in rijen}
    stroken = [r for r in lees("stroken", "select WVK_ID, FTS_SUG_H, FTS_SUG_T, geom from WKD_FIETSSTRK") if r[0] in ids]
    (RAW / "wkd.json").write_text(json.dumps({
        "snelheid": [[wkt(g), int(v)] for _, v, g in rijen if str(v).isdigit()],
        "stroken": [[wkt(g), int(h), int(t)] for _, h, t, g in stroken]}))
    print(len(rijen), "wegvakken,", len(stroken), "met fiets(suggestie)strook")


if __name__ == "__main__":
    main()

"""Haalt alle open data op naar data-raw/. Wat er al is, wordt overgeslagen."""
import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import shapely
from pyproj import Transformer
from shapely.geometry import box

from gebied import GEMEENTE, GEMEENTECODE, OORSPRONG, RAW, VAK, vakken

RD = "http://www.opengis.net/def/crs/EPSG/0/28992"
BGT = "https://api.pdok.nl/lv/bgt/ogc/v1/collections"
BGT_LAGEN = """bak bord mast paal put kast scheiding_lijn scheiding_vlak overigescheiding straatmeubilair
vegetatieobject_punt vegetatieobject_lijn wegdeel ondersteunendwegdeel begroeidterreindeel onbegroeidterreindeel
waterdeel ondersteunendwaterdeel overigbouwwerk overbruggingsdeel tunneldeel kunstwerkdeel_vlak kunstwerkdeel_lijn
gebouwinstallatie pand_nummeraanduiding weginrichtingselement_lijn openbareruimtelabel""".split()


BOMEN = ("https://services.arcgis.com/emS4w7iyWEQiulAb/arcgis/rest/services/Boom_Dongen/FeatureServer/0/query"
         "?where=1%3D1&outFields=IMGEO_LOKAALID,SOORTNAAM,SOORTNAAMNL&outSR=28992&resultRecordCount=2000&f=json")


def haal(url, data=None, pogingen=5):
    for i in range(pogingen):
        try:
            vraag = urllib.request.Request(url, data=data, headers={"User-Agent": "dongen3d/0.1"})
            return urllib.request.urlopen(vraag, timeout=120).read()
        except Exception as fout:
            if i == pogingen - 1:
                raise RuntimeError(f"{url}: {fout}") from fout
            time.sleep(2 ** (i + 1))


def bewaar(pad, maak):
    if pad.exists():
        return
    pad.parent.mkdir(parents=True, exist_ok=True)
    inhoud = maak()
    tijdelijk = pad.with_suffix(pad.suffix + ".deel")
    tijdelijk.write_bytes(inhoud)
    tijdelijk.rename(pad)


def alle_paginas(url):
    features = []
    while url:
        d = json.loads(haal(url))
        features += d["features"]
        url = next((l["href"] for l in d["links"] if l["rel"] == "next"), None)
    return features


def bgt(laag, x, y):
    f = alle_paginas(
        f"{BGT}/{laag}/items?f=json&limit=1000&bbox={x},{y},{x + VAK},{y + VAK}&bbox-crs={RD}&crs={RD}"
    )
    # De API geeft ook vervallen versies terug; alleen de actuele tellen.
    return json.dumps([v for v in f if not v["properties"].get("eind_registratie")]).encode()


def bag3d(x, y):
    url = f"https://api.3dbag.nl/collections/pand/items?bbox={x},{y},{x + VAK},{y + VAK}&limit=100"
    panden = []
    while url:
        d = json.loads(haal(url))
        # De verschuiving geldt per pagina, dus die moet mee met elk pand.
        panden += [{**f, "transform": d["metadata"]["transform"]} for f in d["features"]]
        url = next((l["href"] for l in d["links"] if l["rel"] == "next"), None)
    return json.dumps(panden).encode()


def ahn(soort, x, y):
    return haal(
        "https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage"
        f"&coverageId={soort}_05m&format=image/tiff&subset=x({x},{x + VAK})&subset=y({y},{y + VAK})"
    )


def luchtfoto(x, y):
    return haal(
        "https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0?service=WMS&version=1.3.0&request=GetMap"
        f"&layers=Actueel_orthoHR&styles=&crs=EPSG:28992&bbox={x},{y},{x + VAK},{y + VAK}"
        "&width=2000&height=2000&format=image/jpeg"
    )


def luchtfoto_hr(x, y):
    """Blokje van 125 m op de volle 8 cm: hierop zijn strepen, rood asfalt en hagen te zien."""
    return haal(
        "https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0?service=WMS&version=1.3.0&request=GetMap"
        f"&layers=Actueel_orthoHR&styles=&crs=EPSG:28992&bbox={x},{y},{x + 125},{y + 125}"
        "&width=1562&height=1562&format=image/jpeg"
    )


def bag(laag, x, y):
    """BAG-gegevens per vak; de WFS geeft hooguit 1000 per keer."""
    uit, start = [], 0
    while True:
        d = json.loads(haal(
            "https://service.pdok.nl/kadaster/bag/wfs/v2_0?service=WFS&version=2.0.0&request=GetFeature"
            f"&typeNames=bag:{laag}&outputFormat=application/json&srsName=EPSG:28992"
            f"&bbox={x},{y},{x + VAK},{y + VAK},EPSG:28992&count=1000&startIndex={start}"
        ))
        uit += d["features"]
        start += 1000
        if len(d["features"]) < 1000:
            return json.dumps(uit).encode()


def overzicht(x, y, breed, hoog, px):
    return haal(
        "https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0?service=WMS&version=1.3.0&request=GetMap"
        f"&layers=Actueel_ortho25&styles=&crs=EPSG:28992&bbox={x},{y},{x + breed},{y + hoog}"
        f"&width={px}&height={round(px * hoog / breed)}&format=image/jpeg"
    )


def osm(vs):
    t = Transformer.from_crs(28992, 4326, always_xy=True)
    xs, ys = [v[0] for v in vs], [v[1] for v in vs]
    w, z = t.transform(min(xs) - 300, min(ys) - 300)
    o, n = t.transform(max(xs) + VAK + 300, max(ys) + VAK + 300)
    vraag = f"[out:json][timeout:120][bbox:{z},{w},{n},{o}];(nwr[highway];nwr[amenity];nwr[shop];nwr[natural=tree_row];nwr[barrier=hedge];nwr[man_made];nwr[building][name];nwr[leisure];nwr[place];nwr[crossing];);out body geom;"
    data = urllib.parse.urlencode({"data": vraag}).encode()
    for server in ("https://overpass.kumi.systems", "https://overpass.private.coffee", "https://overpass-api.de"):
        try:
            return haal(f"{server}/api/interpreter", data, 2)
        except RuntimeError as fout:
            print(fout, file=sys.stderr)
    raise SystemExit("Geen Overpass-server bereikbaar")


def main():
    bewaar(
        RAW / "gemeente.json",
        lambda: haal(
            "https://api.pdok.nl/kadaster/brk-bestuurlijke-gebieden/ogc/v1/collections/gemeentegebied/items"
            f"?f=json&naam={GEMEENTE}&crs={RD}"
        ),
    )
    vs = vakken()
    print(len(vs), "vakken")
    taken = [
        (RAW / "borden.json", lambda: haal(
            "https://data.ndw.nu/api/rest/static-road-data/traffic-signs/v4/current-state"
            f"?countyCode={GEMEENTECODE}")),
        (RAW / "gtfs-nl.zip", lambda: haal("https://gtfs.ovapi.nl/nl/gtfs-nl.zip")),
        (RAW / "osm.json", lambda: osm(vs)),
        # Verre omgeving voor de horizon en vanuit de lucht: 24 x 24 km.
        (RAW / "omgeving.jpg", lambda: overzicht(OORSPRONG[0] - 12000, OORSPRONG[1] - 12000, 24000, 24000, 2048)),
    ]
    for x, y in vs:
        naam = f"{x}_{y}.json"
        taken += [(RAW / "bgt" / l / naam, lambda l=l, x=x, y=y: bgt(l, x, y)) for l in BGT_LAGEN]
        taken += [
            (RAW / "bag_pand" / naam, lambda x=x, y=y: bag("pand", x, y)),
            (RAW / "bag_vbo" / naam, lambda x=x, y=y: bag("verblijfsobject", x, y)),
            (RAW / "3dbag" / naam, lambda x=x, y=y: bag3d(x, y)),
            (RAW / "dtm" / f"{x}_{y}.tif", lambda x=x, y=y: ahn("dtm", x, y)),
            (RAW / "dsm" / f"{x}_{y}.tif", lambda x=x, y=y: ahn("dsm", x, y)),
            (RAW / "luchtfoto" / f"{x}_{y}.jpg", lambda x=x, y=y: luchtfoto(x, y)),
        ]
    taken = [t for t in taken if not t[0].exists()]
    draai(taken)
    # Pas na de BGT is bekend waar wegen liggen; alleen daar is de scherpe foto nodig.
    from bronnen import lees_bgt
    boom = shapely.STRtree([g for g, _ in lees_bgt("wegdeel")])
    blokken = [(x + a, y + b) for x, y in vs for a in range(0, VAK, 125) for b in range(0, VAK, 125)
               if len(boom.query(box(x + a, y + b, x + a + 125, y + b + 125), predicate="intersects"))]
    draai([t for t in ((RAW / "luchtfoto_hr" / f"{x}_{y}.jpg", lambda x=x, y=y: luchtfoto_hr(x, y)) for x, y in blokken)
           if not t[0].exists()])
    # Gemeentelijke bomenlijst met soortnamen (openbare dienst op ArcGIS Online).
    draai([(pad, lambda: haal(BOMEN))] if not (pad := RAW / "bomen_soort.json").exists() else [])
    print("klaar")


def draai(taken):
    fouten = 0
    with ThreadPoolExecutor(12) as pool:
        klussen = [pool.submit(bewaar, *t) for t in taken]
        for i, k in enumerate(klussen, 1):
            if k.exception():
                fouten += 1
                print(k.exception(), file=sys.stderr)
            if i % 250 == 0:
                print(f"{i}/{len(taken)}", flush=True)
    if fouten:
        raise SystemExit(f"{fouten} downloads mislukt; draai dit script nog eens")


if __name__ == "__main__":
    main()

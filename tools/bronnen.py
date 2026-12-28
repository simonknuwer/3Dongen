"""Inlezen van de ruwe BGT, ontdubbeld over de vakken heen."""
import json
import pickle

import shapely
from shapely.geometry import shape

from gebied import RAW, vakken


def lees_bgt(laag):
    """[(geometrie, eigenschappen)] van een hele laag; elk object een keer."""
    cache = RAW / "cache" / f"{laag}.pickle"
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    gezien = {}
    for x, y in vakken():
        for f in json.loads((RAW / "bgt" / laag / f"{x}_{y}.json").read_text()):
            p = f["properties"]
            sleutel = p.get("lokaal_id") or f["id"]
            if sleutel in gezien or not f["geometry"]:
                continue
            g = shape(f["geometry"])
            if not g.is_valid:
                g = shapely.make_valid(g)
            gezien[sleutel] = (g, {k: v for k, v in p.items() if v and "codespace" not in k and "leeg" not in k})
    uit = list(gezien.values())
    cache.parent.mkdir(exist_ok=True)
    cache.write_bytes(pickle.dumps(uit))
    return uit


def hoogteligging(p):
    return int(p.get("relatieve_hoogteligging") or 0)

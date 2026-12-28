"""Gedeelde instellingen: welk gebied, welke vakken."""
import json
from pathlib import Path

from shapely.geometry import box, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data-raw"
OUT = ROOT / "web" / "data"

GEMEENTE = "Dongen"
GEMEENTECODE = "GM0766"
VAK = 500  # meter, zijde van een kaartvak
# RD-coördinaat die in de wereld (0, 0) wordt: ongeveer het Wilhelminaplein.
OORSPRONG = (123700, 404400)


def gemeentegrens():
    d = json.loads((RAW / "gemeente.json").read_text())
    return shape(d["features"][0]["geometry"])


def vakken():
    """Linksonderhoeken (RD) van alle vakken die de gemeente raken."""
    g = gemeentegrens()
    x0, y0, x1, y1 = g.bounds
    return [
        (x, y)
        for x in range(int(x0 // VAK) * VAK, int(x1) + 1, VAK)
        for y in range(int(y0 // VAK) * VAK, int(y1) + 1, VAK)
        if g.intersects(box(x, y, x + VAK, y + VAK))
    ]

"""Knipt de verkeersborden uit het vectorboekje van het ministerie en zet ze op één plaat.

Bron: "Road Traffic Signs and Regulations in the Netherlands", bijlage 1 (RVV 1990).
Gebruik: python3 -I tools/5_borden.py boekje.pdf web/data
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image
from scipy import ndimage as nd

CEL, KOL = 128, 16
pdf, uit = pymupdf.open(sys.argv[1]), Path(sys.argv[2])
gevonden = {}
for blad in range(60, 72):
    p = pdf[blad]
    vormen = [d["rect"] for d in p.get_drawings() if d["rect"].width < 80 and d["rect"].height < 80]
    vormen += [pymupdf.Rect(b["bbox"]) for b in p.get_image_info()]
    for b in p.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            t = "".join(s["text"] for s in l["spans"]).strip()
            if not re.fullmatch(r"[A-L]\d{1,2}[a-c]?", t):
                continue
            x, y = (l["bbox"][0] + l["bbox"][2]) / 2, l["bbox"][1]
            deel = [r for r in vormen if abs((r.x0 + r.x1) / 2 - x) < 34 and y - 75 < r.y0 and r.y1 < y + 2]
            if not deel:
                continue
            # Van onder naar boven aaneengesloten, zodat het bord van de rij erboven niet meekomt.
            deel.sort(key=lambda r: -r.y1)
            vak = pymupdf.Rect(deel[0])
            for r in deel[1:]:
                if r.y1 > vak.y0 - 2.5:
                    vak |= r
            if vak.width < 12 or vak.height < 5:
                continue
            gevonden.setdefault(t, (blad, vak))

codes = sorted(gevonden)
plaat = Image.new("RGBA", (CEL * KOL, CEL * (len(codes) // KOL + 1)))
lijst = {}
for i, c in enumerate(codes):
    blad, vak = gevonden[c]
    zoom = 4 * CEL / max(vak.width, vak.height)
    ruim = vak + (-1, -1, 1, 1)
    pix = pdf[blad].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=ruim, alpha=False)
    a = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3)
    # Het papier rondom het bord doorzichtig; daarna de dunne druklijn langs de rand eraf.
    wit = (a > 243).all(-1)
    lab, _ = nd.label(wit)
    rand = np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    bord = nd.binary_fill_holes(~np.isin(lab, rand[rand > 0]))
    bord = nd.binary_erosion(bord, iterations=5)
    r, k = np.nonzero(bord)
    if not len(r):
        continue
    b = np.dstack([a, (bord * 255).astype(np.uint8)])[r.min():r.max() + 1, k.min():k.max() + 1]
    b[..., :3][b[..., 3] == 0] = b[..., :3][b[..., 3] > 0].reshape(-1, 3)[0]
    m = Image.fromarray(b).resize((CEL - 4, CEL - 4), Image.LANCZOS)  # vult de cel; de verhouding staat in de lijst
    plaat.paste(m, (i % KOL * CEL + 2, i // KOL * CEL + 2))
    lijst[c] = [i, round(b.shape[1] / b.shape[0], 3)]
plaat.quantize(256, method=Image.Quantize.FASTOCTREE).save(uit / "borden.png", optimize=True)
(uit / "borden.json").write_text(json.dumps(lijst, separators=(",", ":")))
print(len(lijst), "borden,", (uit / "borden.png").stat().st_size // 1024, "kB")
print(" ".join(f"{c}:{v[1]}" for c, v in lijst.items()))

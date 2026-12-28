# Dongen in 3D

Rijden, fietsen, lopen en vliegen door Dongen, gebouwd uit Nederlandse open data. Persoonlijk project, geïnspireerd op rijdendoor.nl.

## Starten

Er is geen server of buildstap; alleen een webserver voor de bestanden:

```
cd web && python3 -m http.server 8123
```

Open http://localhost:8123. Handig in de adresbalk: `?t=2027-06-08T08:15:00` (tijd), `m=auto|fiets|voet|vlieg`, `x=` en `z=` (plek), `weer=regen`.

## Opnieuw bouwen

Nodig: Python 3.11+ en `pip install -r tools/requirements.txt`. De stappen op volgorde:

| Stap | Doet |
|---|---|
| `tools/1_ophalen.py` | Haalt BGT, BAG, 3DBAG, AHN, OSM en luchtfoto's op naar `data-raw/` |
| `tools/2_ov.py` | Buslijnen, haltes en ritten uit de landelijke dienstregeling |
| `tools/2_wkd.py` | Maximumsnelheden en fietsstroken van Rijkswaterstaat |
| `tools/2_strepen.py` | Leest wegmarkering en rood asfalt van de luchtfoto (8 cm per pixel) |
| `tools/3_wegennet.py` | Wegennet, borden, zebra's, haaientanden, fietsstroken; `belijning.py` trekt de strepen strak in één lijn met vaste maten |
| `tools/gevelfoto.py` | Legt straatfoto's van Mapillary op de muren van 3DBAG en maakt er rechte gevels van (`web/data/gevel/`). Vraagt een sleutel in `MAPILLARY_TOKEN` en duurt lang |
| `tools/4_wereld.py` | Bouwt alle vakken in `web/data/vak/`; `huizen.py` maakt daarbij de De Ruyterstraat per huis |
| `tools/5_borden.py` | Verkeersborden uit de [RVV-brochure van het ministerie](https://www.eur.nl/sites/corporate/files/Booklet_Road_traffic_signs_and_regulations_in_the_Netherlands.pdf); zelf downloaden, dan `python3 tools/5_borden.py brochure.pdf web/data` |

Eén vak opnieuw: `python3 tools/4_wereld.py 123500_404000` (linksonder, RD).

`data-raw/` staat niet in git; stap 1 haalt het opnieuw op. De bussen rijden volgens de dienstregeling van de dag waarop stap 2 is gedraaid, dus draai `2_ov.py` af en toe opnieuw.

## Eigen verkeerstellingen

De drukte in `web/verkeer.json` is een **schatting** per wegtype. Heb je echte tellingen, zet ze per straat in `straten` (etmaal, werkdag):

```json
"straten": { "Middellaan": { "auto": 6200, "fiets": 1100, "voet": 200 } }
```

Opnieuw bouwen hoeft daarvoor niet.

## Aannames

- De maten van de markering staan in `MATEN` in `tools/belijning.py`. Ze zijn niet naast CROW-publicatie 207 gelegd.
- Van 976 van de 22.302 bomen in het gebied is de soort bekend. De rest is geschat, per straat dezelfde soort.
- De Ruyterstraat (`tools/huizen.py`): goothoogte, daken, dakkapellen, voortuinen en steenkleur komen uit 3DBAG, het kadaster en de luchtfoto. Er zijn geen straatfoto's van, dus de indeling van ramen en deuren is aan de even kant en op de verdieping geschat.
- Gevels uit straatfoto's zijn van 2024. Wat er toen voor stond, zoals een haag of auto, kan op de gevel te zien zijn.

## Bronnen

- BGT, BAG, AHN, luchtfoto: PDOK / Kadaster / Beeldmateriaal.nl (CC0, CC BY 4.0)
- Straatfoto's op gevels: Mapillary (CC BY-SA 4.0, bewerkt); `web/data/gevel/` valt onder dezelfde licentie. De makers staan in `web/data/gevels.json`
- 3DBAG: tudelft3d en 3DGI (CC BY 4.0)
- Wegen en borden: © OpenStreetMap-bijdragers (ODbL)
- Wegkenmerken (WKD): Rijkswaterstaat
- Verkeersborden: NDW (plek), ministerie van Infrastructuur en Waterstaat (vormgeving)
- Boomsoorten: publieke kaartlaag [Boom_Dongen](https://services.arcgis.com/emS4w7iyWEQiulAb/arcgis/rest/services/Boom_Dongen/FeatureServer), zonder vermelde licentie
- Dienstregeling: OVapi / NDOV
- Three.js: MIT, zie `web/vendor/LICENSE-three.txt`

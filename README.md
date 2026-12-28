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
| `tools/3_wegennet.py` | Wegennet, borden, zebra's, haaientanden, fietsstroken |
| `tools/4_wereld.py` | Bouwt alle vakken in `web/data/vak/` |

Eén vak opnieuw: `python3 tools/4_wereld.py 123500_404000` (linksonder, RD).

`data-raw/` staat niet in git; stap 1 haalt het opnieuw op. De bussen rijden volgens de dienstregeling van de dag waarop stap 2 is gedraaid, dus draai `2_ov.py` af en toe opnieuw.

## Eigen verkeerstellingen

De drukte in `web/verkeer.json` is een **schatting** per wegtype. Heb je echte tellingen, zet ze per straat in `straten` (etmaal, werkdag):

```json
"straten": { "Middellaan": { "auto": 6200, "fiets": 1100, "voet": 200 } }
```

Opnieuw bouwen hoeft daarvoor niet.

## Bronnen

- BGT, BAG, AHN, luchtfoto: PDOK / Kadaster / Beeldmateriaal.nl (CC0, CC BY 4.0)
- 3DBAG: tudelft3d en 3DGI (CC BY 4.0)
- Wegen en borden: © OpenStreetMap-bijdragers (ODbL)
- Wegkenmerken (WKD): Rijkswaterstaat
- Dienstregeling: OVapi / NDOV
- Three.js: MIT, zie `web/vendor/LICENSE-three.txt`

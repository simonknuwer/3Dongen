# Hoe rijdendoor.nl in elkaar zit

Gebaseerd op wat de site openbaar naar de browser stuurt. De API zelf is niet aangeroepen: `robots.txt` sluit `/api/` uit. Wat hieronder "waarschijnlijk" heet, is afgeleid en niet gezien.

## Voorkant

- Three.js op WebGL, gebundeld met Vite.
- De wereld komt in vooraf berekende stukken van een eigen CDN (`kaart.rijdendoor.nl`): verre weergave, zoekindex, detail per kilometervak, fietsnetwerk.
- Web Workers bouwen de vakken op, zodat het beeld doorloopt.

## Achterkant

- ASP.NET achter Cloudflare, met een dunne API: OV (elke 30 seconden), NDW-verkeer, vluchten (ADS-B), schepen (AIS), weer (KNMI), route en spelers.
- Multiplayer via WebSocket. Gesprekken met bewoners gaan via een taalmodel.
- Het zware rekenwerk gebeurt waarschijnlijk vooraf in een datastraat; de server geeft vooral bestanden en actuele gegevens door.

## Bronnen

BGT, BAG, AHN, 3DBAG, NWB, NDW, OVapi, OSM, CBS, RDW en KNMI.

## Waar de fouten vandaan komen

Heel Nederland moet automatisch. Buiten de gedetailleerde gebieden zijn panden blokken met een geschatte hoogte, en wegmarkering staat in geen enkele landelijke dataset, dus die moet je raden.

## Wat deze versie anders doet

| | rijdendoor.nl | Deze versie |
|---|---|---|
| Gebied | Nederland | Gemeente Dongen |
| Wegmarkering | niet in open data | afgelezen van de luchtfoto, 8 cm per pixel |
| Fietsstroken | | luchtfoto, aangevuld met Rijkswaterstaat |
| Hagen | | BGT-plantvakken met hoogte uit AHN |
| Achterkant | API, CDN, multiplayer | geen; alleen bestanden |
| Bussen | actueel | volgens dienstregeling |

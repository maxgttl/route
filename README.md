# Route

Verbindungen von Ort zu Ort (zu Fuß, Rad, Straßenbahn, Zug) als kleine Web-App für Familie und
Freunde. Nicht kommerziell. Entstanden aus der Route-Seite des Hobbyprojekts E.V.

**Stand:** läuft lokal, noch nicht veröffentlicht und nicht gehostet.

## Entwicklung

```bash
uv sync
(cd frontend && npm install && npm run build)
uv run python -m route.api --demo          # http://127.0.0.1:8766 mit erfundenen Daten
uv run python -m unittest discover -s tests
(cd frontend && npm test)
```

Echte Daten brauchen `DB_CLIENT_ID` und `DB_API_KEY` (DB API Marketplace: OpenBoards, OpenStation).
Vorher die offenen Punkte zu den Nutzungsbedingungen in [ADR 0001](docs/adr/0001-web-app.md) und
[ADR 0002](docs/adr/0002-open-source.md) lesen.

## Struktur

```text
src/route/
  api.py                     /api/status, /api/journey/places, /api/journeys, /api/trains, /api/map
  journey.py, transitous.py  Route von Ort zu Ort: Kern (Reiter, Vorschlag) und Adapter für Transitous
  trains.py, db_openboards.py, station_list.py   Zugtafel und Bahnhofsliste der DB
  transit.py                 Liniennetz (bisher nur Demo)
  demo.py                    erfundene Daten
frontend/src/
  views/                     TravelView (Route), MapView (Liniennetz)
  components/                Search, Trip, HaltStrip, JourneyMap, TransitMap, trains
```

## Plan

1. ~~Repo und Regeln~~
2. ~~Route-Teile aus E.V. übernehmen, Demo läuft~~
3. Ohne Gedächtnis auf dem Server: Orte vollständig vom Browser mitschicken, "Zuhause" und zuletzt
   gesuchte Orte in `localStorage`
4. Zwischenspeichern über `Cache-Control`
5. Zugangscode (Cookie)
6. Vercel (Region Frankfurt), Manifest und Icons für den iPhone-Home-Bildschirm

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Für die Daten gelten die Bedingungen der Quellen.

## Quellen

Verbindungen: [Transitous](https://transitous.org/) ([Datenquellen](https://transitous.org/sources/)).
Zugtafel: Deutsche Bahn (OpenBoards, OpenStation).
Karte: [OpenFreeMap](https://openfreemap.org/), Daten © [OpenStreetMap](https://www.openstreetmap.org/copyright).

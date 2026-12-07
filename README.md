# umweg (Repository: route)

Verbindungen von Ort zu Ort (zu Fuß, Rad, Straßenbahn, Zug) als kleine Web-App für Familie und
Freunde. Nicht kommerziell. Entstanden aus der Route-Seite des Hobbyprojekts E.V.

**Stand:** läuft lokal und ist für Vercel vorbereitet, aber noch nicht gehostet.

## Entwicklung

```bash
uv sync
(cd frontend && npm install && npm run build)
uv run python -m route.api --demo          # http://127.0.0.1:8766 mit erfundenen Daten
uv run python -m unittest discover -s tests
(cd frontend && npm test)
```

`ACCESS_CODES=test:erfundener-code uv run python -m route.api --demo` zeigt auch die Code-Eingabe.
Echte Daten brauchen `DB_CLIENT_ID` und `DB_API_KEY` (DB API Marketplace: OpenBoards, OpenStation).
Die Bahnhofsliste liegt bei (`src/route/stations.json`, DB OpenStation, CC0); erneuern mit
`uv run python -m route.station_list`.

## Hosting (Vercel, noch nicht ausgeführt)

`app.py` und `vercel.json` sind vorbereitet (Region Frankfurt). Im Vercel-Projekt drei
Umgebungsvariablen setzen:

| Name | Inhalt |
|---|---|
| `ACCESS_CODES` | ein Code je Person, z. B. `anna:…,ben:…` (siehe unten) |
| `DB_CLIENT_ID` | aus dem DB API Marketplace |
| `DB_API_KEY` | aus dem DB API Marketplace |

**Zugangscodes** (ADR 0004): je Person ein zufälliger Code, erzeugt mit `openssl rand -hex 8`.
Die Namen sind nur zum Verwalten da. Zugang entziehen: Eintrag löschen und neu deployen.
Neue Person: Eintrag ergänzen und neu deployen. Ist ein Eintrag fehlerhaft (ohne Namen, unter
8 Zeichen, doppelt), bleibt alles gesperrt.

Ohne `ACCESS_CODES` bleibt die API gesperrt. Vorher die offene Frage zur DB-Tafel in
[ADR 0001](docs/adr/0001-web-app.md) klären.

## Struktur

```text
src/route/
  api.py                     /api/login, /api/status, /api/journey/places, /api/journeys, /api/trains, /api/map
  journey.py, transitous.py  Route von Ort zu Ort: Kern (Reiter, Vorschlag) und Adapter für Transitous
  trains.py, db_openboards.py, station_list.py   Zugtafel und Bahnhofsliste der DB
  transit.py                 Liniennetz (bisher nur Demo)
  demo.py                    erfundene Daten
frontend/src/
  views/                     TravelView (Route), MapView (Liniennetz)
  components/                Search, Trip, HaltStrip, JourneyMap, TransitMap, trains
```

## Plan

1. ~~Repo und Regeln, Route-Teile aus E.V. übernehmen~~
2. ~~Server ohne Gedächtnis, "Zuhause" und letzte Orte im Browser~~
3. ~~Zugangscode, Vercel-Dateien, iPhone-Icon~~
4. Offene Frage zur DB klären, dann erstes Deployment und auf echten Geräten prüfen

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Für die Daten gelten die Bedingungen der Quellen.

## Quellen

Verbindungen: [Transitous](https://transitous.org/) ([Datenquellen](https://transitous.org/sources/)).
Zugtafel: Deutsche Bahn (OpenBoards, OpenStation).
Karte: [OpenFreeMap](https://openfreemap.org/), Daten © [OpenStreetMap](https://www.openstreetmap.org/copyright).

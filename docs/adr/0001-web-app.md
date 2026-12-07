# ADR 0001: Route als eigene Web-App ohne Datenbank

Status: angenommen (2026-12-07); "privates Repository" ersetzt durch [ADR 0002](0002-open-source.md)

## Kontext

Die Route-Seite aus E.V. soll Familie und Freunde im Browser und auf dem iPhone nutzen können,
nicht kommerziell. E.V. läuft nur auf dem eigenen Rechner.

## Entscheidung

- Eigenes privates Repository mit neuer Historie. Auf GitHub erst nach ausdrücklicher Bestätigung.
- Die Oberfläche (React, Vite) wird statisch ausgeliefert, die API (FastAPI) läuft als
  Python-Funktion bei Vercel in der Region Frankfurt. Konto und Deployment brauchen Zustimmung.
- Keine Datenbank. "Zuhause" und zuletzt gesuchte Orte bleiben im Browser (`localStorage`).
- Zwischenspeichern über `Cache-Control`, nicht im Arbeitsspeicher: Eine Funktion behält zwischen
  zwei Aufrufen nichts verlässlich. Tageslimit oder Redis erst bei Bedarf.
- Zugang über einen gemeinsamen Zugangscode, gemerkt als Cookie. (Ersetzt durch 0004: ein Code je Person.)
- Secrets nur in Umgebungsvariablen. Keine Suchtexte in Logs.
- Ehrlicher User-Agent gegenüber Transitous.

## Übernommen aus E.V.

Journey-Port und Kern, Transitous-Adapter, `net.py`, DB-Tafel, Bahnhofsliste, Demo und die
Route-Oberfläche (Entscheidungen dort: ADR 0010, 0011, 0013).

## Noch nicht passend für eine Funktion (kommende Schritte)

- Die API merkt sich gesuchte Orte im Arbeitsspeicher; die Oberfläche schickt nur IDs.
- Transitous-Adapter und DB-Adapter haben Zwischenspeicher und Tageslimit im Arbeitsspeicher.
- Die Bahnhofsliste wird im Hintergrund geladen und unter `~/.cache` abgelegt.
- Suchtexte stehen in der Adresse (`?q=`). Lokal ist das Zugriffsprotokoll aus; bei einem Hoster
  stünden sie in dessen Anfrageprotokollen.
- Die API nimmt nur Anfragen an `localhost` an.

## Offen: Nutzungsbedingungen (gelesen am 2026-12-07, keine Rechtsberatung)

**Transitous** (<https://transitous.org/api/>)

- Erlaubt für Projekte, die **Open Source**, nicht kommerziell und sparsam sind. Quellcode unter
  Open-Source-Lizenz; leichtes Testen eines Prototyps vorher ist in Ordnung.
  **Eine gehostete App aus einem privaten Repository fällt nicht darunter.**
- User-Agent bei jeder Anfrage mit Name, Version und Kontakt (E-Mail oder Webseite). Der Kontakt fehlt noch.
- Mehr als etwa 720 Wegsuchen am Tag vorher absprechen. Link auf <https://transitous.org/sources/>.

**DB OpenBoards und OpenStation** (DB API Marketplace)

- OpenStation: CC0, 7.500 Abrufe am Tag. OpenBoards: kostenlos, 10 Anfragen je Sekunde.
- Für OpenBoards gelten die Bedingungen der Web-Bahnhofstafel; die allgemeinen Bedingungen
  verbieten die Weitergabe an Unbefugte ohne Erlaubnis der DB. Eine App für Familie und Freunde
  ist **nicht ausdrücklich geregelt**; sicher wäre eine schriftliche Bestätigung der DB.

Vor dem ersten Deployment ist beides zu entscheiden. Bis dahin: Demo-Daten und einzelnes Testen lokal.

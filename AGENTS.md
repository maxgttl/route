# Regeln für Entwicklungsagenten

Gilt für Claude Code und Codex. Vor der Arbeit [README.md](README.md) und [docs/adr/](docs/adr/) lesen.

## Zusammenarbeit

- Mit dem Nutzer auf Deutsch sprechen.
- Lernprojekt: Entscheidungen und neue Konzepte (z. B. API, Cache, Cookie) kurz erklären,
  mit kleinem Beispiel und wie die Teile zusammenhängen.
- Schrittweise arbeiten, nur im Umfang der aktuellen Mission.
- Immer nur ein Agent schreibt gleichzeitig am Repository.

## Zustimmung erforderlich

- Neue Abhängigkeiten (mit Begründung vorschlagen)
- Kostenpflichtige oder neue externe Dienste
- Veröffentlichen auf GitHub, Anlegen eines Vercel-Kontos, jedes Deployment
- Eine Kontaktangabe im User-Agent (nie eine E-Mail-Adresse ungefragt)
- Änderungen an einer angenommenen Architekturentscheidung (neues ADR)

## Code

- Python mit `uv`; Oberfläche mit React und TypeScript. Kein prettier.
- Externe Systeme (Orte, Verbindungen, Züge) nur hinter Schnittstellen.
- Neues Verhalten bekommt Tests. Tests laufen ohne Netzwerk.
  Python: `uv run python -m unittest discover -s tests`. Oberfläche: `cd frontend && npm test`
  (Vitest, für Logik ohne Browser; Testdaten in `src/test/fixtures.ts`).

## Oberfläche

- Vor jeder Arbeit an der Oberfläche [docs/design.md](docs/design.md) lesen und einhalten.
- Zum Entwickeln und Testen den Demo-Modus nutzen (`python -m umweg.api --demo`), nie echte Daten.

## Datenschutz und Sicherheit

- Keine echten Orte, Strecken oder Zugangsdaten im Repository, in Tests oder Logs. Testdaten sind erfunden.
- Suchtexte und gewählte Orte nie protokollieren.
- Secrets nur in Umgebungsvariablen (lokal in `.env`, nicht versioniert).
- Die API liest nur; sie speichert nichts über Nutzer.

# ADR 0002: Der Code wird Open Source (MIT)

Status: angenommen (2026-12-07), ersetzt in ADR 0001 den Punkt "privates Repository"

## Kontext

Transitous erlaubt seine API nur Projekten, die Open Source, nicht kommerziell und sparsam sind.

## Entscheidung

- Der Code wird unter der MIT-Lizenz veröffentlicht: kurz, überall bekannt, jeder darf ihn nutzen,
  solange der Lizenztext dabeibleibt.
- Veröffentlicht wird erst nach ausdrücklicher Bestätigung, und vorher wird die Historie auf
  persönliche Angaben geprüft.
- Die App bleibt nicht kommerziell und nur für Familie und Freunde (Zugangscode).

## Folgen

- Alles im Repository und in seiner Historie ist öffentlich. Zugangsdaten und Zugangscode stehen
  nur in Umgebungsvariablen.
- Offen bleiben: der Kontakt im User-Agent (die Adresse des öffentlichen Repositorys bietet sich an)
  und die Frage zur DB-Tafel aus ADR 0001.

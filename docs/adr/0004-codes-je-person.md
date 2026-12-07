# 0004: Ein Zugangscode je Person

Status: angenommen (7.12.2026). Ersetzt den gemeinsamen Zugangscode aus 0001.

## Anlass

Die App ist nur für die engsten Leute gedacht. Ein gemeinsamer Code lässt sich weitergeben, und
sperren kann man dann nur alle auf einmal.

## Entscheidung

- Die Umgebungsvariable `ACCESS_CODES` enthält je Person `name:code`, durch Kommas getrennt.
- Das Cookie enthält wie bisher einen aus dem Code berechneten Wert (HMAC). Wird ein Eintrag
  gelöscht, ist genau diese Person abgemeldet.
- Keine Datenbank, keine Konten, keine Protokolle darüber, wer wann etwas nutzt.

## Folgen

- Weitergeben wird nicht verhindert und nicht bemerkt; ein Code gilt auf beliebig vielen Geräten.
- Änderungen an den Codes wirken erst nach einem neuen Deployment.
- Falls das nicht reicht: Einmal-Einladungen (brauchen eine Datenbank, neues ADR).

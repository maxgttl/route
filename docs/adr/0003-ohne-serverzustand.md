# ADR 0003: Server ohne Gedächtnis, Suchtexte nicht in der Adresse

Status: umgesetzt (2026-12-07), vom Nutzer noch zu bestätigen

## Kontext

ADR 0001 verlangt zwei Dinge, die sich bei der Suche widersprechen: Zwischenspeichern über
`Cache-Control` (wirkt nur bei GET, also mit allem in der Adresse) und keine Suchtexte in Logs
(ein Hoster protokolliert Adressen). Außerdem würde ein gemeinsamer Zwischenspeicher vor der
Funktion Antworten auch ohne Zugangscode ausliefern.

## Entscheidung

- Ortssuche und Verbindungen sind POST-Anfragen; Text und Orte stehen im Anfragetext.
- Der Browser schickt jeden Ort vollständig mit; der Server merkt sich keine Orte.
- `Cache-Control: private, max-age=60` nur für die Zugtafel (Bahnhofsnummern); sonst `no-store`.
- Die Adapter behalten ihre Zwischenspeicher und das Tageslimit im Arbeitsspeicher. Sie wirken nur,
  solange dieselbe Funktion weiterläuft, und sind kein verlässlicher Schutz. Ihre Schlüssel hängen
  an dem, was abgefragt wird, nicht an IDs vom Browser.
- Die Bahnhofsliste liegt im Repository statt zur Laufzeit geladen zu werden.
- Zugangscode: Das Cookie enthält einen aus dem Code berechneten Wert (HMAC). Ein neuer Code meldet
  alle ab. Gegen Durchprobieren hilft nur eine Sekunde Pause und ein langer Code.

## Folgen

- Fragen mehrere Leute dasselbe, gehen mehr Anfragen an Transitous als mit einem gemeinsamen
  Zwischenspeicher. Für Familie und Freunde ist das wenig; sonst Redis (ADR 0001).

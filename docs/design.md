# Design: schlicht wie macOS und iOS

Übernommen aus E.V. (nur die Teile für die Route). Die verbindlichen Werte stehen in
[`tokens.css`](../frontend/src/tokens.css); Komponenten verwenden nur Tokens.

## Grundidee

- Ordnung durch Typografie, Abstände und feine Linien, nicht durch Kästen. Keine Schatten-Karten,
  keine Verläufe, kein Glas, keine Hintergrundbilder, keine Effekte, die "nach KI" aussehen.
- Systemschrift von Apple (`-apple-system`), große Zahlen für Uhrzeiten und Temperaturen
  (`tabular-nums`), Grautöne für Nebensächliches.
- Hell und dunkel: Standard ist die Einstellung des Systems, der Schalter oben rechts
  überschreibt sie (gemerkt im Browser).

## Name und Logo

Die App heißt "umweg" ("Direkter als gedacht."). Der Schriftzug (`components/Logo.tsx`) steht oben links.
Das App-Symbol (`public/favicon.svg`) ist das "u" aus dem Schriftzug, weiß auf Schwarz, mit dem pinken
Punkt daneben: "u.". Es steht mit Schriftzug und Spruch vor der Code-Eingabe. Das Pink (`--brand`, #ff6b9d)
trägt der Punkt, und in derselben Farbe fahren die Straßenbahnen. Die PNG-Symbole entstehen aus derselben
Zeichnung ohne runde Ecken (iOS rundet selbst).

Beim Öffnen zeichnet sich auf schwarzem Grund das weiße "u", dann erscheint der Punkt (`index.html`,
`splash.ts`). Nach 1,6 s blendet er aus; Antippen überspringt, bei `prefers-reduced-motion` gibt es keine
Wartezeit. Die App lädt währenddessen.

## Aufbau

- Eine Seite "Route", dazu das Liniennetz als Unterseite. Keine Seitenleiste.
- Oben rechts "Demo-Daten" (nur im Demo-Modus), Aktualisieren und Hell/Dunkel.
- Auf dem iPhone ist das eine feste Leiste mit Hintergrund und feiner Linie; Tippflächen 44 px.
  Die Abstände berücksichtigen den Rand des Bildschirms (`env(safe-area-inset-top)`).
- Abschnitte haben eine kleine graue Überschrift. Flächen (`--fill`) nur für Knöpfe und Umschalter.

## Gespeicherte Orte und Zugang

- Ein angetipptes Feld zeigt "Zuhause" und die letzten fünf Orte; rechts "Als Zuhause" bzw. "Entfernen"
  als blauer Text. Gespeichert wird nur im Browser.
- Ohne gültiges Cookie steht nur die Code-Eingabe da: Titel, Feld, blauer Knopf "Öffnen".

## Startseite

Solange keine Strecke gewählt ist (Mockups A und B kombiniert):

- Oben eine Karte mit dem eigenen Standort (Punkt im Akzent) und rundem Standort-Knopf; darüber ein
  Blatt mit runden Ecken: "Von" und "Wohin?", Favoriten, Zuletzt. Keine Überschrift.
  Die Standort-Symbole sind blau.
- Der Standort wird erst nach einem Tipp erfragt, danach beim Öffnen von selbst. Er wird nie
  gespeichert. Ist "Von" leer, gilt er. Solange die App offen ist, läuft er mit (im Hintergrund nicht);
  ein neuer gilt erst ab 100 m. Steht "Mein Standort" in der Strecke, sucht umweg ab 300 m von dort neu,
  höchstens alle zwei Minuten (Anfragen an Transitous sind begrenzt).
- Ein Tipp auf einen Favoriten oder letzten Ort zeigt gleich die Verbindung dorthin; "‹ Start" führt zurück.
- Favoriten: nur das Liniensymbol in Textfarbe, ohne Kachel und Farbe. Zum Hinzufügen ein blaues Plus.
  "Favorit hinzufügen" fragt Ort, Name und Symbol; unter "Bearbeiten" ändert ein Tipp auf die Zeile
  Name und Symbol, "Entfernen" löscht.
- Suchtreffer: Bahnhöfe mit Zug-Symbol, alles andere mit Stecknadel.
- Suche auf dem iPhone: Ein Tipp in "Von" oder "Wohin?" öffnet eine eigene Ansicht über der ganzen Seite,
  das Feld oben mit "Abbrechen", die Treffer darunter bis zur Tastatur. Oben stehen Mein Standort, Zuhause,
  Favoriten und die letzten Orte; beim Tippen die passenden davon sofort, die Suche ergänzt darunter.
  Auf dem Mac bleibt die Liste unter dem Feld.
- Steht Text im angetippten Feld, löscht ein graues X rechts (Kreis wie auf dem iPhone) alles auf einmal;
  das Feld bleibt aktiv, die Tastatur offen.

## Schwarz und Weiß

Wie in einem schlichten Laden: Grund reinweiß bzw. reinschwarz, Felder und Knöpfe mit 1-px-Rand in
Textfarbe, Ecken 4 px, der Hauptknopf voll in Textfarbe. Farbe bleibt für Bedeutung (und das Logo).

## Regeln

- Farbe nur für Bedeutung: Akzent (Blau) für Auswahl und "jetzt", Grün pünktlich, Rot
  Verspätung (ab 3 Minuten) und Ausfall.
- Echte Icons (Linien, 1.6px) statt Zeichen. Runde Knöpfe 32px auf dem Mac, Tippflächen auf
  dem iPhone mindestens 44px.
- Text hält 4.5:1 Kontrast, in beiden Modi.
- Demo-Daten sind sichtbar als "Demo-Daten" gekennzeichnet.
- Lade- und Fehlerzustände jedes Abschnitts sichtbar machen.
- Animationen kurz und dezent; `prefers-reduced-motion` beachten.
- Bibliotheken für Animationen oder Icons sind neue Abhängigkeiten und brauchen Zustimmung.

## Route (Routenplaner von Ort zu Ort)

Alles rund ums Fahren auf einer Seite ("Tür zu Tür").
Leitfrage: Was brauche ich in diesem Moment? Jede Ansicht zeigt nur das.

- "Route" hat keinen sichtbaren Titel (nur für Screenreader): Die zwei Felder "Von" und "Bis" sind der
  Kopf der Seite (auf der Startseite im Blatt unter der Karte), wie in Apple Karten, dazwischen der Knopf zum Tauschen: ein voller Kreis in Textfarbe mit Pfeilen in Grundfarbe, nutzbar,
  sobald eines der Felder gewählt ist. Auf dem Mac nebeneinander
  (Symbol ⇄), auf dem iPhone untereinander (Symbol ⇅): Die Pfeile zeigen immer auf die Felder. Kein
  Beispieltext (nur "Wohin?" auf der Startseite). Nichts wird geladen, bis beide gewählt sind.
- Die Felder sind Boxen mit Rand (`--field-border`: hell schwarz, dunkel weiß) auf `--field`, 44 px hoch;
  beim Tippen wird der Rand doppelt so stark. Vorn ein kleines Icon wie auf
  der Karte: "Von" ein Ring mit Punkt im Akzent, "Bis" eine Stecknadel in Textfarbe.
- Sind Von und Bis derselbe Ort (auch zwei Treffer keine 150 m auseinander, etwa Bahnhof und
  Bahnhofsgebäude), sucht E.V. nichts und sagt das: "Von und Bis sind derselbe Ort".
- Von und Bis suchen Orte: Bahnhof, Haltestelle, Adresse oder "Zuhause". Die Liste
  nennt, was ein Ort ist ("Haltestelle · Musterstadt"). Erst ab 3 Zeichen, nach einer kurzen Pause.
- Nach der Wahl darunter die Reiter (wie man fährt).
  - Nur passende Reiter:
    - "Alle" gibt es immer.
    - "Zug" nur, wenn beide Orte Bahnhöfe der DB sind.
    - Zu Fuß, Rad und Straßenbahn nach Luftlinie (bis 4, 15 bzw. 25 km).
    - Bei nur einem Reiter entfällt die Leiste.
  - Vorgewählt ist "Zug", wenn es ihn gibt (günstig, genaue DB-Daten), sonst "Alle".
  - Solange eine Strecke gewählt und die Seite offen ist, lädt die Ansicht jede Minute still nach.
- Tür zu Tür (Alle, Straßenbahn, Zu Fuß, Rad):
  - Links groß im Akzent, wann man los muss ("Losgehen", "Losfahren" oder "Abfahrt"), dazu Ankunft,
    Dauer und Umstiege. Darunter der Ablauf: jeder Abschnitt mit Uhrzeit; Linien als Pille in der
    Farbe ihrer Art, mit Richtung und Zahl der Halte. Bei Zügen direkt nach der Pille das Gleis
    ("Gl. 5", kräftig), sofern Transitous es kennt; bei einem Gleiswechsel orange mit dem alten
    Gleis durchgestrichen, wie in der Tafel.
  - Unter jeder Linie die Halte als Achse (siehe "Halte als Achse").
  - Rechts die Karte; auf dem iPhone steht sie oben. Darunter Links zu Apple Karten und zum Liniennetz.
  - Zeitstrahl über dem Ablauf, wenn es mehrere Verbindungen gibt: eine Zeile je Verbindung auf
    derselben Achse, "jetzt" als kurzer Strich.
    - Je Zeile: Linien als farbige Pillen ("4 → 1"), rechts fett die Dauer und blass Ab – An.
    - Jeder Abschnitt in der Farbe seiner Art; die gewählte Zeile ist leicht hinterlegt und kräftig,
      die anderen blasser. Ein Klick wählt eine andere Verbindung.
    - Vorschlag: früheste Ankunft, bei Gleichstand spätestes Losgehen. Er trägt "Am schnellsten da";
      ist eine andere Verbindung kürzer unterwegs, trägt sie "Kürzeste Fahrt".
  - "Alle" vergleicht die durchgehenden Verbindungen mit zu Fuß und Rad. Arten ohne Treffer stehen klein darunter.
  - "Später" blättert stundenweise. Früher als jetzt gibt es nur bei der Zugtafel.
  - Verspätung aus der Echtzeit (Transitous): Ab 3 Minuten stehen die Zeiten rot (im Zeitstrahl, groß
    oben mit "+4 Min", im Ablauf), im Zeitstrahl dazu eine kleine volle rote Marke "+4" neben der Linie.
    Sonst "pünktlich" in Grün. Ohne Echtzeit steht nichts dabei. Nie die ganze Zeile einfärben.
- Wann: Unter Von und Bis links ein schlichtes "Jetzt ▾" (danach "Ab 07:45", "An morgen 07:45"), schon auf
  der Startseite, damit die erste Suche gleich zur richtigen Zeit läuft; mit Strecke rechts daneben die Reiter.
  Ein Tipp öffnet ein Blatt von unten: Abfahrt/Ankunft als Umschalter, die Uhrzeit groß und dünn
  (`<input type="time">`, auf dem iPhone das Rad des Systems), die Tage als Textzeile (Jetzt, Heute,
  Morgen, zwei Wochentage, ›  für jeden anderen Tag) und "Fertig". Bei Ankunft zeigt umweg die letzten
  Verbindungen, die bis dahin ankommen; die Zugtafel beginnt dann zwei Stunden früher. Die Zeit bleibt,
  bis man "Jetzt" wählt.
- Zug (DB-Tafel): der nächste Zug groß, darunter seine Halte als Achse, darunter die Tafel.
  - Ein Zug der Tafel lässt sich antippen (Zeile mit kleinem Winkel rechts, beim Überfahren hinterlegt):
    Er steht dann oben ("Zug um 12:12"), seine Zeile in der Tafel ist hinterlegt und im Akzent.
  - Die Halte kommen sofort aus der DB-Tafel (nur Namen; Ein- und Ausstieg mit Zeit). Ist der Zug
    unterwegs, zeigt ein Punkt im Akzent, wo er jetzt ist; die Simulation pausiert so lange (nie zwei Punkte).
  - Statt des Countdowns steht "unterwegs" bzw. "abgefahren". Abgefahren ist ein Zug erst eine Minute nach
    der erwarteten Abfahrt, oben und in der Tafel gleich.
  - iPhone: jede Zeile der Tafel zweizeilig, oben die Linie, darunter Ziel und Grund über die ganze Breite;
    der Status des Zuges ("+7") oben rechts.
  - Der runde Knopf "Karte und genaue Zeiten" (mit Kartensymbol, unter der Achse) holt denselben Zug einmal bei Transitous: dann jeder Halt mit Uhrzeit und
    die Karte. Findet Transitous den Zug nicht, bleiben die Halte aus der Tafel mit einem kurzen Hinweis.
  - "Alle Abfahrten" zeigt alle Züge ab dem Startbahnhof.
  - Zeit, Linie, Gleis, Ankunft und Status. Ab 3 Minuten Verspätung rot, Ausfälle rot und durchgestrichen.
  - Die Tafel beginnt "ab jetzt"; Früher, Jetzt und Später blättern stundenweise. Abgefahrene Züge sind
    blass, der Countdown erscheint nur für die nächste Stunde.
- Linien in der Tafel als kleine Pille: Fernverkehr gefüllt, Nahverkehr mit Rand.

### Halte als Achse

Für Straßenbahn, Bus und Zug, im Ablauf und beim Zug der Tafel (`HaltStrip`).

- In Fahrtrichtung von links nach rechts: Linie in der Farbe der Art, Halte als Ringe, ohne Pfeile.
  Einstieg und Ausstieg groß und fett darüber, mit Uhrzeit; die Halte dazwischen klein und grau darunter.
- Die Achse liegt immer quer, auf dem Mac wie auf dem iPhone.
- Mit genug Platz (ab etwa 100 px je Abschnitt) stehen die Namen der Halte dazwischen darunter.
- Sonst nur Punkte: Unter der Achse steht dann nur der Name des Halts, an dem die Simulation gerade
  ist, und wandert mit dem Punkt mit (vorne links-, hinten rechtsbündig, damit er nicht übersteht).
- Darunter links "Nächster Halt Name Uhrzeit", solange der Zug unterwegs ist; rechts der Knopf "3 Halte"
  mit Winkel, der alle Halte als Liste aufklappt: Linie links, Name, Uhrzeit rechts; Ein- und Ausstieg,
  der Halt der Simulation und der nächste Halt fett.

### Simulation

- Die Simulation läuft von selbst: Ein Punkt in der Farbe der Linie fährt von Halt zu Halt (gleitet
  knapp 1 Sekunde, hält kurz), am Ziel eine Pause, dann von vorn. Achse und Karte zeigen denselben
  Schritt; der gefahrene Teil der Linie ist kräftig, der Rest blass.
- Sie ist immer als Simulation erkennbar: Auf der Karte steht oben links
  "Simulation · Uhrzeit · Linie → Ziel · Halt". Die echte Lage eines Zuges ist ein Punkt im Akzent.
- Es gibt keinen Schalter dafür. Bei `prefers-reduced-motion` läuft sie nicht.
- Geplant (Mockup Runde 6): Uhr über den Zeilen des Zeitstrahls und "Was wäre wenn"-Knöpfe.

### Farben der Verkehrsarten

Die Farbe bedeutet die Art und steht überall gleich: auf der Karte, im Zeitstrahl und in den Pillen.
Die Werte stehen in `tokens.css`.

- Zu Fuß: Akzent (Blau), gepunktet.
- Straßenbahn und Bus: Pink wie der Punkt im Logo (`--mode-tram`), Schrift darauf dunkel.
- Rad: Petrol (`--mode-bike`).
- Zug: Textfarbe (`--mode-train`). Rot bleibt für Ausfälle reserviert.

### Karten

- Runde Ecken, kein Rahmen. Kartenstil passend zum Thema: Positron (hell) und Dark (dunkel) von
  OpenFreeMap, Namen auf Deutsch. Quellenhinweis eingeklappt ("i"), Zoomknöpfe in den Farben von E.V.
- Verbindungen in den Farben der Verkehrsarten: Linien durchgezogen mit Rand in Hintergrundfarbe,
  Fußwege gepunktet; andere Verbindungen grau darunter.
  - Start als Punkt im Akzent, Ziel in Textfarbe, beide mit Namen.
  - Haltestellen als Ringe in der Farbe ihrer Linie: Ein- und Ausstieg groß und beschriftet, die Halte
    dazwischen klein und grau beschriftet (Namen fallen weg, wo es zu eng wird). Ein Klick zeigt den Namen.
- Das Liniennetz ist eine Unterseite ohne eigenen Eintrag: Linien als Liste, eine gewählte Linie
  bleibt blau, die anderen werden grau; Haltestellen als Ringe.
- Die Simulation (siehe oben) fährt auf der Karte entlang der Linie von Halt zu Halt. Die Richtung
  zeigt allein der wandernde Punkt, Pfeile gibt es keine.

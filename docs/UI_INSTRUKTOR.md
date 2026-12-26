# Aussehen des Instruktors – verbindliche Referenz

Dieses Dokument beschreibt, wie die Instruktor-App aussieht: Farben (hell und dunkel), Schrift, Formen und jeden Baustein.
**Jede Änderung an der Oberfläche hält sich daran.** Soll etwas anders aussehen, wird zuerst dieses Dokument geändert,
dann der Code. Die Werte stehen in `apps/instructor/index.html` (`:root` = hell, `:root[data-theme=dark]` = dunkel).

Der Unit-Test `apps/instructor/test/styleguide.test.ts` vergleicht die Farbtabellen mit dem Code und lässt nur die hier
genannten Größen, Stärken und Radien zu. Die Browser-Suite `theme` prüft Kontrast und Schriftgrößen in allen Ansichten.

## 1. Grundsätze

1. **Eine Frage je Bildschirm:** Was läuft gerade, was hat das Team getan, wie geht es weiter? Alles andere liegt eine Ebene tiefer
   in einer Seitenleiste und stört nicht.
2. **Übung ohne Scrollen:** Kopfzeile, Maßnahmen und Fußleiste passen in allen 75 Szenarien auf den Bildschirm. Listen, Seitenleisten,
   Abgleich und Nachbesprechung dürfen scrollen.
3. **Schmale Kopfzeile, sonst kein Header:** Fall, Fortschritt, Uhr und **Mehr**, höchstens 62 px. Kein Logo, keine Reiter.
4. **Nichts springt:** weder beim Antippen noch beim Scrollen, bei laufenden Werten oder wenn sich ein Status ändert.
   Platz wird vorab reserviert, die Fußleiste behält bei jeder Meldung ihre Höhe, Ziffern sind gleich breit, Schalter flackern nicht.
5. **Abhaken genügt:** Eine abgehakte Gabe ist gegeben und wirkt. Jeder solche Schritt lässt sich in der Fußleiste mit **Rückgängig**
   zurücknehmen; Nachfragen gibt es nur, wenn Daten verloren gehen.
6. **Was der Monitor selbst erkennt, tippt niemand ab:** Es steht gesammelt in der Zeile „Vom Monitor erkannt“.
7. **Fläche statt Linie:** Bereiche trennt die Helligkeit (Grund → Karte), nicht Rahmen oder Schatten.
8. **Dunkelblau rahmt, Hell arbeitet:** Kopfzeile und Fußleiste sind dunkelblau (Farbe des M im Logo).
9. **Orange = Auswahl, Fortschritt, Hauptaktion** (Farbe des J). Text auf Orange ist dunkelblau. Je Ansicht höchstens eine Hauptaktion;
   der nächste Schritt wird erst orange, wenn nur ein Weg bleibt und nichts mehr offen ist.
10. **Rot nur für Alarm, Gefahr, Fehler.** Gelb = vorgemerkt, noch nicht gesendet. Grün = an, läuft, erledigt.
11. **Kurz:** keine Zusatztexte für etwas, das Ort, Farbe oder Zeit schon zeigen.
12. **Eine Sache sieht überall gleich aus:** vorhandenen Baustein aus Abschnitt 5 nehmen, keinen neuen erfinden.

## 2. Farben

Im CSS stehen Farben nur als Variable, nie als Hex-Wert (Ausnahme: `#fff` auf dunkler oder farbiger Fläche).

### 2.1 Flächen, Text und Zustände

| Variable | Hell | Dunkel | Verwendung |
|---|---|---|---|
| `--strip` | `#01152a` | `#22384f` | Farbe der Browserleiste |
| `--bg` | `#e4e6e9` | `#0a1420` | Grund von Fenstern und Teilnehmeransicht |
| `--tile` | `#f4f5f6` | `#132030` | Fläche in Fenstern |
| `--tile2` | `#ffffff` | `#1e2f42` | Karte, Listenzeile, Pille |
| `--line` | `#d5d8dc` | `#34485d` | Trennlinie, Feldrand |
| `--ink` | `#23272b` | `#e9eef3` | Text |
| `--ink2` | `#3d444b` | `#c6d1dc` | Text, etwas leiser |
| `--muted` | `#535a61` | `#a6b4c2` | Nebentext, Beschriftung |
| `--faint` | `#697077` | `#9aa9b8` | schwacher Text, Nebenwert |
| `--amber2` | `#fff3cc` | `#4d4014` | Fläche „vorgemerkt“ |
| `--green` | `#1f7f45` | `#217d47` | an, erledigt |
| `--blue` | `#2f6fd6` | `#6ea3f5` | Marker, Tastaturfokus |
| `--ctl` | `#d5d9dd` | `#2b3e53` | Taste, Spur des Umschalters |
| `--ctl2` | `#e3e6ea` | `#31465c` | kleine Taste, Marke |
| `--track` | `#c9cdd2` | `#4b6179` | Spur von Regler und Schalter |
| `--side` | `#eceef0` | `#0e1a28` | Grund der Seite und der Seitenleisten |
| `--raised` | `#fff` | `#4c657f` | gewähltes Feld im Umschalter |
| `--field` | `#fff` | `#0d1926` | Eingabefeld, Auswahlliste |
| `--edge` | `#bcc2c8` | `#5f768e` | kräftiger Rand (Kästchen, Punkte) |
| `--okBg` | `#e6f4ea` | `#173a2a` | Fläche gut |
| `--ok` | `#1a7f37` | `#63d18a` | gut |
| `--badBg` | `#fce8e6` | `#48222b` | Fläche schlecht, gefährlich |
| `--badInk` | `#a3121f` | `#ffa3a3` | Text auf dieser Fläche |
| `--bad` | `#c5221f` | `#ff7f78` | schlecht, Fehler |
| `--warnInk` | `#6b5300` | `#f3d77f` | Warntext |
| `--infoBg` | `#e8eefb` | `#1d3556` | Fläche Information |
| `--infoInk` | `#1f5aa8` | `#a5caff` | Text Information, Link |
| `--accentInk` | `#b34d00` | `#ffa15c` | oranger Text |
| `--mark` | `#01152a` | `#4a637d` | erledigte Phase, „Ende …“ |
| `--mark2` | `#10263d` | `#4a637d` | dasselbe gedrückt |
| `--toast` | `#10263d` | `#3a5068` | Kurzmeldung |
| `--scrim` | `rgba(1,21,42,.55)` | `rgba(0,0,0,.6)` | Abdunklung hinter Fenstern |

### 2.2 In beiden Designs gleich

| Variable | Wert | Verwendung |
|---|---|---|
| `--bar` | `#01152a` | Fußleiste |
| `--bar2` | `#10263d` | Kopfzeile |
| `--red` | `#d6283a` | Alarm, Zähler, Löschen |
| `--amber` | `#f2c94c` | Rahmen „vorgemerkt“, Zähler |
| `--navy` | `#01152a` | Logo-Dunkelblau, Text auf Orange |
| `--orange` | `#fe6e01` | Logo-Orange: Auswahl, Fortschritt, Hauptaktion |
| `--accent` | `var(--orange)` | = Orange |
| `--dotOk` | `#3a9a5e` | Punkt gut, leicht |
| `--dotBad` | `#d23c4a` | Punkt schlecht, schwer |
| `--dotWarn` | `#e5ab00` | Punkt Alarm mittel |
| `--dotInfo` | `#3aa0e0` | Punkt Alarm niedrig, Gerät |
| `--dotOff` | `#9aa1a8` | Punkt neutral, aus |
| `--barInk` | `#dfe6ed` | Text auf Leiste |
| `--barInk2` | `#aeb9c5` | Nebentext auf Leiste |
| `--barKey` | `#24405f` | Taste in Kopf- und Fußleiste |
| `--barKeyOn` | `#345677` | dieselbe gedrückt |
| `--barBad` | `#ff9a9a` | aus, getrennt, Aufnahme |
| `--barWarn` | `#ffd37a` | vorgemerkt auf Leiste |
| `--barWarnBg` | `#6b5a1e` | Senden bei ausgeschaltetem Monitor |
| `--screen` | `#111` | Grund von Bild und Kurve |

Das gespiegelte Monitorbild und die Kurvenfelder behalten in beiden Designs ihre eigenen Farben.

## 3. Schrift

`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`, Zeilenhöhe 1,35. Zahlen mit `tabular-nums`. Keine Großschrift-Titel.

| Größe | Stärke | Verwendung |
|---|---|---|
| 12 px | 400 | Uhrzeit im Journal, Name unter Kurvenbildern, Hinweise in Fenstern |
| 13 px | 400 | Beschriftung über Messwerten und Kennzahlen, Art in der Zeitachse |
| 14 px | 400 / 600 | zweite Zeile einer Taste, Nebentext, Gruppentitel |
| 15 px | 400 / 600 | Fließtext, Pillen, Umschalter, Meldung der Fußleiste |
| 16 px | 400 / 600 / 700 | Maßnahmen, Tasten, Listenzeilen, Zwischentitel; Text in Eingabefeldern (sonst zoomt iOS) |
| 17 / 18 px | 400 / 600 / 700 | Lage der Phase, Leitfragen, Befunde, Name des Falls, „Merken“ und Wege |
| 20 / 22 px | 700 | Titel von Seitenleiste und Vorschau, Stichwort der Einsatzmeldung, Messwerte |
| 26 px | 700 | Titel der Phase oder des Schritts, Uhr, PIN-Eingabe |
| 28 px | 700 | Stichwort der Einsatzmeldung, wenn sie dem Team gezeigt wird |

Stärken: **400, 600, 700** – keine anderen.

## 4. Formen und Abstände

| Radius | Verwendung |
|---|---|
| 2 px | dünne Balken und Linien |
| 4 px | kleine Marken im Text, Vorschaubilder, gewähltes Feld in einem Umschalter |
| 5 px | Spur des Reglers |
| 6 px | **Standard:** Karte, Taste, Pille, Feld, Auswahlliste, Kurzmeldung |
| 12 px | Fenster |
| 16 px | Schalter |
| 50 % | Punkt, Reglergriff |

- Abstände: **4 / 6 / 7 / 8 / 10 / 12 / 14 px**; zwischen Maßnahmen 7 px, zwischen den Spalten 14 px.
- Schatten nur bei Reglergriff, Schalterknopf und gewähltem Feld eines Umschalters. Keine Verläufe.
- **Für den Finger am iPad gebaut:** Tippflächen mindestens 44 px hoch, Maßnahmen 52 px, „Merken“ und Wege 70 px (niedrig 62 px,
  Handy 60 px). Prüfung: Suite `touch`.
- **Ränder, die dem iPad gehören:** Im Safari-Vollbild (`body[data-fs]`) bleiben oben 26 px und links oben 92 px für das ✕ frei. Die
  untersten rund 20 px sind die Wischzone von iPadOS: dort nie etwas zum Ziehen, sonst schiebt das iPad die App weg.
- Schieberegler folgen dem Finger ab der ersten Berührung (`packages/web-shared/src/slider.ts`).

## 5. Bausteine

| Baustein | Klasse | Aussehen |
|---|---|---|
| Kopfzeile | `#head` | `--bar2`, 62 px: Name des Falls 17 / 700, darunter Fortschritt, rechts Uhr 26 / 700 und **Mehr**; Verbindung nur, wenn etwas fehlt |
| Fortschritt | `.prog` | ein Strich je Phase, 5 px: vorbei hell, jetzt Orange, kommend dunkel |
| Fußleiste | `.foot` | `--bar`: links **Merken**, Mitte Meldung (`.strip`), rechts die Wege (`.ways`) |
| Merken | `.merk` | 124 × 70 px, 18 / 700; hält den Zeitpunkt fest, die Bedeutung folgt danach |
| Meldung | `.strip` | eine Aussage und höchstens vier Pillen; feste Höhe, langer Text wird vorher gekürzt (`briefNote`), der volle steht im Journal |
| Weg | `.go` | Ziel fett, darunter wann es weitergeht; `.hot` Orange, `.armed` = gilt beim Einschalten, `.discard` = Verwerfen |
| Taste | `.key` | `--tile2`, 52 px, 16 / 600, zweite Zeile 14 px `--muted`; `.hot` Orange, `.pend` vorgemerkt gelb, `.it` linksbündig, gewählt 2 px Orange |
| Pille | `.pill` | `--ctl`, 44 px, 15 / 600; gewählt `--mark` |
| Maßnahme | `.chk` | Karte 52 px mit Kästchen 28 px; erledigt = grünes Kästchen mit Haken, Text leiser, Szenariozeit rechts |
| Offenes von früher | `.old` | Zwischenzeile in `--muted`, darunter die Maßnahmen früherer Phasen; Abgehaktes bleibt an seinem Platz |
| Zeile zum Nachsehen | `.line` | Text ohne Fläche, 52 px mit Platz für die zweite Zeile, die beim Antippen erscheint |
| Befunde | `.facts` | 18 / 700 unter der Lage: GCS, Blutzucker, Schmerz |
| Patient am Monitor | `.mon` | Kurve auf `--screen`, darunter HF, SpO₂, RR, etCO₂; grau = am Monitor noch nicht gemessen, rot = der Monitor alarmiert deswegen; öffnet das Monitorbild |
| HLW | `.hlw` | Taste mit Stand rechts („läuft“/„aus“), an = Grün; nur im Kreislaufstillstand sichtbar, der Platz bleibt frei |
| Wert mit − und + | `.v` | Name und Einheit, Wert 22 / 700, zwei Tasten 54 × 46; vorgemerkt = gelber Grund am Wert |
| Seitenleiste | `#sheet .shBox` | von rechts, 480 px (Handy ganze Breite), `--side`, Titel 20 / 700, ✕ und bei Bedarf ‹; Hauptaktion klebt unten (`.push`) |
| Zum Herzeigen | `.shBox.wide`, `.present` | ganzer Bildschirm, Text 18 px, ohne Inhalte für den Instruktor |
| Szenariozeile | `.libRow` | `--tile2`, Name 16 / 600, darunter Stichwort und Patient; gewählt 2 px Orange |
| Einsatzmeldung | `.dispatch` | Karte mit 2 px Rahmen in Orange, überall gleich |
| Abgleich | `.ab` | Karte mit Text links und zwei Pillen rechts („Gemacht“, „Nicht gemacht“) |
| Umschalter | `.seg` | Spur `--ctl`, Innenabstand 3 px; gewählt `--raised` / 600 |
| Schalter | `.sw` | Zeile 50 px, Schalter 50 × 30, an = `--green` |
| Einstellungsgruppe | `.group`, `.row` | `--tile2`, Zeilen 52 px durch 1 px `--line` getrennt |
| Regler | `input[type=range]` | Spur 10 px, weißer runder Griff 36 px mit orangem Ring |
| Auswahlliste, Eingabefeld | `select`, `input`, `textarea` | `--field`, 1 px `--line`, Radius 6, 46 px hoch, Text 16 px |
| Rhythmuskarte | `.rk` | Name und Kurvenbild |
| Journalzeile | `.ev` | `--tile2`, Zeit, Punkt in der Farbe der Art, Text; Marken mit Bedeutung auf `--okBg` oder `--badBg` |
| Zeitachse | `.dbTimeline` | Zeit, Punkt mit Art, Text; Phasen fett auf `--tile2` |
| Aufklappen | `.dbFold` | `--tile2`, Zeile 46 px, Pfeil rechts |
| Beobachtung vom Handy | `.obsNote` | Maßnahme mit Szenariozeit, daneben „Ausblenden“; ausgeblendet bleibt die Zeile blass an ihrem Platz |
| Status | `.tone`, Punkt vor Text | 8 px Punkt **und** Wort, keine gefärbte Kachel |
| Fenster | `#modal .box` | `--bg`, Radius 12, nur für Rückfragen und den Editor; dunkel mit 1 px Rand |
| Kurzmeldung | `#toast` | `--toast`, nur wo es keine Fußleiste gibt |

### Jede Bedienung an einer Stelle

| Ort | Inhalt |
|---|---|
| Übung | Lage, Maßnahmen, HLW, Merken, Wege |
| **Patient ändern** | Verlauf (Leichter, Schwerer, andere Phase) · Werte (HF, RR, SpO₂, etCO₂, AF) · Rhythmus · Selten (auch Temperatur, Atemweg, Perfusion) |
| Monitorfeld | Livebild, Alarme |
| **Mehr** (Übung) | Fall nachlesen, Phase wählen, Störung einspielen, Sensoren, Journal und Ausdrucke, Durchsage, Aufnahme, beenden |
| **Einrichten** (Auswahl) | Module, Sensoren, Funknetz, Monitorbild, Aufnahme, Durchsage, Hell und Dunkel |

Werte aus „Patient ändern“ werden vorgemerkt und erst mit **Senden** gültig; HLW, Verlauf und die Tasten unter „Sofort“ wirken gleich
und lassen sich zurücknehmen. Die Rettungsanker heißen nach ihrer Wirkung „Leichter“ (Life-Saver) und „Schwerer“ (Szenario-Saver).

## 6. Anordnung

Der Weg ist immer derselbe: **Auswahl → Vorbereitung → Übung → Abgleich → Nachbesprechung → Auswahl.**

| Anordnung | Wann | Aufbau |
|---|---|---|
| `wide` | iPad quer, Laptop | Arbeit links (1,75 Teile), Patient rechts (1 Teil), Fußleiste in einer Zeile |
| `tall` | iPad hoch | Patient oben, Maßnahmen darunter; die Meldung hat in der Fußleiste eine eigene Zeile |
| `phone` | Handy | eine Spalte, Kurve klein, Wege unter der Meldung |

`body[data-short]` (iPad in Safari mit Leisten) verkleinert Abstände und Kurve, nie die Tippflächen unter 44 px.

## 7. Hell, Dunkel, System

- Standard ist **Hell**. Gewählt wird unter **Einrichten** (Hell · Dunkel · System); die Wahl bleibt je Gerät gespeichert.
- Jede neue Farbe bekommt sofort beide Werte und einen Eintrag in Abschnitt 2. Kontrast von Text mindestens 4,5 : 1.
- Im Dunkeln sind Karten heller als der Grund; Kopfzeile und Fußleiste bleiben dunkelblau.

## 8. Sprache und Symbole

- Deutsch, Anrede „Sie“, kurz. Das simulierte Gerät heißt in Beschriftungen „Monitor“.
- Einfarbige Strichsymbole aus `apps/instructor/src/dom.ts` (`icon()`), keine Emojis.

## 9. Prüfliste vor jedem Abschluss

- [ ] Nur Variablen aus Abschnitt 2, nur Größen und Radien aus Abschnitt 3 und 4
- [ ] Vorhandener Baustein aus Abschnitt 5 verwendet
- [ ] Hell und dunkel angesehen, `wide`, `tall` und `phone`
- [ ] Am iPad mit dem Finger bedienbar: Größen aus Abschnitt 4, ✕ und Wischzone frei
- [ ] Nichts springt (Antippen, Scrollen, laufende Werte, Statuswechsel), nichts abgeschnitten, in der Übung nichts zu scrollen
- [ ] Dieses Dokument angepasst, falls sich das Aussehen absichtlich geändert hat

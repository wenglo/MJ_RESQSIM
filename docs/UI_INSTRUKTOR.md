# Aussehen des Instruktors – verbindliche Referenz

Dieses Dokument beschreibt, wie die Instruktor-App aussieht: Farben (hell und dunkel), Schrift, Formen und jeden Baustein.
**Jede Änderung an der Oberfläche hält sich daran.** Soll etwas anders aussehen, wird zuerst dieses Dokument geändert,
dann der Code. Die Werte stehen in `apps/instructor/index.html` (`:root` = hell, `:root[data-theme=dark]` = dunkel).

Der Unit-Test `apps/instructor/test/styleguide.test.ts` vergleicht die Farbtabellen mit dem Code und lässt nur die hier
genannten Größen, Stärken und Radien zu. Die Browser-Suite `theme` prüft Kontrast und Schriftgrößen in allen Ansichten.

## 1. Grundsätze

1. **Alles auf einen Blick:** Hauptansichten ohne Scrollen, kein Seitenkopf, keine abgeschnittenen Texte mit „…“.
2. **Nichts springt:** weder beim Antippen noch beim Scrollen, bei laufenden Werten oder wenn sich ein Status ändert.
   Platz wird vorab reserviert (feste Breiten für wechselnde Beschriftungen, feste Höhe für Hinweise), Ziffern sind gleich
   breit, Schalter flackern nicht, Listen federn am Ende nicht nach.
3. **Fläche statt Linie:** Bereiche trennt die Helligkeit (Grund → Kachel → weiße Karte), nicht Rahmen oder Schatten.
4. **Dunkelblau rahmt, Hell arbeitet:** Reiterstreifen, Trennbalken und Fußleiste sind dunkelblau (Farbe des M im Logo).
5. **Orange = Auswahl, Fortschritt, Hauptaktion** (Farbe des J). Text auf Orange ist dunkelblau. Je Ansicht eine Hauptaktion.
6. **Rot nur für Alarm, Gefahr, Fehler.** Gelb = vorgemerkt, noch nicht gesendet. Grün = an, läuft, erledigt.
7. **Kurz:** keine Zusatztexte für etwas, das Symbol, Farbe oder Zeit schon zeigen.
8. **Eine Sache sieht überall gleich aus:** vorhandenen Baustein aus Abschnitt 5 nehmen, keinen neuen erfinden.

## 2. Farben

Im CSS stehen Farben nur als Variable, nie als Hex-Wert (Ausnahme: `#fff` auf dunkler oder farbiger Fläche).

### 2.1 Flächen, Text und Zustände

| Variable | Hell | Dunkel | Verwendung |
|---|---|---|---|
| `--strip` | `#01152a` | `#22384f` | Reiterstreifen, Trennbalken |
| `--bg` | `#e4e6e9` | `#0a1420` | Grund, Fenster |
| `--tile` | `#f4f5f6` | `#132030` | Kachel, Seite |
| `--tile2` | `#ffffff` | `#1e2f42` | Karte, Listenzeile, Pille |
| `--line` | `#d5d8dc` | `#34485d` | Trennlinie, Feldrand |
| `--ink` | `#23272b` | `#e9eef3` | Text |
| `--ink2` | `#3d444b` | `#c6d1dc` | Text, etwas leiser |
| `--muted` | `#535a61` | `#a6b4c2` | Nebentext, Beschriftung |
| `--faint` | `#697077` | `#9aa9b8` | schwacher Text, Nebenwert |
| `--amber2` | `#fff3cc` | `#4d4014` | Fläche „vorgemerkt“ |
| `--active` | `#efe2bd` | `#4a4224` | aktive Karte |
| `--green` | `#1f7f45` | `#217d47` | an, erledigt |
| `--blue` | `#2f6fd6` | `#6ea3f5` | Marker, Tastaturfokus |
| `--ctl` | `#d5d9dd` | `#2b3e53` | Taste, Spur des Umschalters |
| `--ctl2` | `#e3e6ea` | `#31465c` | kleine Taste, Marke |
| `--track` | `#c9cdd2` | `#4b6179` | Spur von Regler und Schalter |
| `--side` | `#eceef0` | `#0e1a28` | Grund der rechten Spalte |
| `--key` | `#33383d` | `#30455b` | dunkle Taste (Sofort) |
| `--raised` | `#fff` | `#4c657f` | gewähltes Feld im Umschalter |
| `--field` | `#fff` | `#0d1926` | Eingabefeld, Auswahlliste |
| `--edge` | `#bcc2c8` | `#5f768e` | kräftiger Rand (Kästchen, Punkte) |
| `--okBg` | `#e6f4ea` | `#173a2a` | Fläche gut |
| `--okInk` | `#1f6b38` | `#93dfae` | Text auf Fläche gut |
| `--ok` | `#1a7f37` | `#63d18a` | gut |
| `--badBg` | `#fce8e6` | `#48222b` | Fläche schlecht, gefährlich |
| `--badInk` | `#a3121f` | `#ffa3a3` | Text auf dieser Fläche |
| `--bad` | `#c5221f` | `#ff7f78` | schlecht, Fehler |
| `--warnInk` | `#6b5300` | `#f3d77f` | Warntext |
| `--infoBg` | `#e8eefb` | `#1d3556` | Fläche Information |
| `--infoInk` | `#1f5aa8` | `#a5caff` | Text Information, Link |
| `--accentInk` | `#b34d00` | `#ffa15c` | oranger Text |
| `--accentBg` | `#fff0e3` | `#46301f` | orange Fläche, gedrückt |
| `--mark` | `#01152a` | `#4a637d` | erledigte Phase, „Ende …“ |
| `--mark2` | `#10263d` | `#4a637d` | dasselbe gedrückt |
| `--dialBg` | `#fafafa` | `#0f1b29` | Drehregler: Grund |
| `--dialRing` | `#f0f1f3` | `#26384b` | Drehregler: Ring |
| `--dialOk` | `#d9dce0` | `#3d5268` | Drehregler: erlaubter Bereich |
| `--dialFill` | `rgba(1,21,42,.13)` | `rgba(255,255,255,.2)` | Drehregler: Füllung |
| `--dialLo` | `#01152a` | `#dfe7ef` | Drehregler: zweiter Griff |
| `--dialNow` | `#6b7178` | `#b6c2ce` | Drehregler: Wert am Monitor |
| `--toast` | `#10263d` | `#3a5068` | Kurzmeldung |
| `--scrim` | `rgba(1,21,42,.55)` | `rgba(0,0,0,.6)` | Abdunklung hinter Fenstern |

### 2.2 In beiden Designs gleich

| Variable | Wert | Verwendung |
|---|---|---|
| `--bar` | `#01152a` | Fußleiste |
| `--bar2` | `#10263d` | Leiste, zweite Stufe |
| `--red` | `#d6283a` | Alarm, Zähler, Löschen |
| `--amber` | `#f2c94c` | Rahmen „vorgemerkt“, Zähler |
| `--navy` | `#01152a` | Logo-Dunkelblau, Text auf Orange |
| `--orange` | `#fe6e01` | Logo-Orange: Auswahl, Fortschritt, Hauptaktion |
| `--accent` | `var(--orange)` | = Orange |
| `--dotOk` | `#3a9a5e` | Punkt gut, leicht |
| `--dotMid` | `#e08a1e` | Punkt mittel |
| `--dotBad` | `#d23c4a` | Punkt schlecht, schwer |
| `--dotWarn` | `#e5ab00` | Punkt Alarm mittel |
| `--dotInfo` | `#3aa0e0` | Punkt Alarm niedrig, Gerät |
| `--dotOff` | `#9aa1a8` | Punkt neutral, aus |
| `--barInk` | `#dfe6ed` | Text auf Leiste |
| `--barInk2` | `#aeb9c5` | Nebentext auf Leiste |
| `--barInk3` | `#8c9aa8` | gesperrt auf Leiste |
| `--barTab` | `rgba(255,255,255,.1)` | Reiter, nicht gewählt |
| `--barKey` | `#24405f` | Taste der Fußleiste |
| `--barKeyOn` | `#345677` | dieselbe gedrückt |
| `--barEdge` | `#56718d` | Rand der Taste |
| `--barEdgeOff` | `#34495f` | Rand gesperrt |
| `--barOk` | `#7fe0a3` | läuft, ein |
| `--barBad` | `#ff9a9a` | aus, getrennt, Aufnahme |
| `--barWarn` | `#ffd37a` | vorgemerkt auf Leiste |
| `--barWarnBg` | `#6b5a1e` | Senden bei ausgeschaltetem Monitor |
| `--screen` | `#111` | Grund von Bild und Kurve |

Das gespiegelte Monitorbild und die Kurvenfelder behalten in beiden Designs ihre eigenen Farben.

## 3. Schrift

`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`, Zeilenhöhe 1,35. Zahlen mit `tabular-nums`. Keine Großschrift-Titel.

| Größe | Stärke | Verwendung |
|---|---|---|
| 12 px | 400 | Hinweise, Einheiten, Uhrzeiten, kleine Beschriftungen |
| 13 px | 400 / 600 | Nebentext, Gruppentitel, Pillen |
| 14 px | 400 / 600 | Text, Tasten, Reiter, Auswahllisten |
| 16 px | 600 / 700 | Überschriften, Kacheltitel, Listentitel; Text in Eingabefeldern (sonst zoomt iOS) |
| 18 px | 700 | Seitentitel, Stichwort der Einsatzmeldung, „Szenario starten“ |
| 20 / 28 px | 700 | nur Messwerte |
| 15, 17, 20, 22, 26 px | – | nur Zeichen und Symbole (+, −, ‹, Symbole); 26 px auch die PIN-Eingabe |

Stärken: **400, 600, 700** – keine anderen.

## 4. Formen und Abstände

| Radius | Verwendung |
|---|---|
| 2 px | dünne Balken und Linien |
| 4 px | kleine Marken im Text, Vorschaubilder, gewähltes Feld in einem Umschalter |
| 6 px | **Standard:** Kachel, Karte, Taste, Feld, Auswahlliste, Reiter (nur oben), Seite, Kurzmeldung |
| 12 px | Fenster |
| 16 px | Pille |
| 50 % | Punkt, runde Nummer, Reglergriff |

- Abstände: 2–3 px in dichten Listen, **4 / 6 / 8 / 10 / 12 px** sonst; zwischen Kacheln 8 px, Innenabstand 8–12 px.
- Schatten nur bei Reglergriff, Schalterknopf und gewähltem Feld eines Umschalters. Keine Verläufe.
- **Für den Finger am iPad gebaut:** Tippflächen mindestens 44 px hoch, Tabs 48 px, Hauptaktion 48–60 px. Nur wo eine Ansicht sonst
  scrollen müsste (`data-short`, lange Szenarien, Marker-Fenster), 40 px, in dichten Listen 38 px; die Ablauf-Ansicht verkleinert ihre
  Tasten dafür in zwei Stufen (`low1`, `low2`; reicht auch das nicht, entfällt mit `low3` die Phasennummer neben der Beschreibung), gleich für alle Phasen eines Szenarios. Das Handy hat eigene Maße. Prüfung: Suite `touch`.
- **Ränder, die dem iPad gehören:** Im Safari-Vollbild (`body[data-fs]`) bleiben oben 26 px und links oben 92 px für das ✕ frei. Die
  untersten rund 20 px sind die Wischzone von iPadOS: dort nie etwas zum Ziehen, sonst schiebt das iPad die App weg.
- Schieberegler folgen dem Finger ab der ersten Berührung (`packages/web-shared/src/slider.ts`).

## 5. Bausteine

| Baustein | Klasse | Aussehen |
|---|---|---|
| Reiterstreifen | `.tabs`, `.rtabs` | durchgehend `--strip`, 54 px (niedrig 50 px, im Vollbild 48 px ohne Rand oben; Handy 45 px), bleibt beim Scrollen stehen |
| Reiter | `.tabs button` | 16 px / 600 (rechte Spalte 14 px), `--barTab` mit `--barInk`; gewählt: Farbe der Fläche darunter, oben 3 px Orange |
| Vitalkachel | `.tile.big` | links der runde Regler (höchstens 150 px), rechts Zeilen „Name − +“ (60 px, niedrig 44–48 px), darunter die Sensor-Pillen |
| Trennbalken | `#right` | 6 px `--strip` zwischen großer Anzeige und rechter Spalte |
| Seite | `.page` | `--tile`, Radius 6, Innenabstand 10–12 px |
| Kachel | `.tile` | `--tile`; Titel 16 / 600 `--muted` links, Messwert 28 / 700 rechts, Nebenwert 20 px `--faint` |
| Karte, Listenzeile | `.card`, `.libRow`, `.iCard` | `--tile2`, Radius 6; gewählt: 2 px Rahmen (Orange, vorgemerkt Gelb), aktiv `--active` |
| Einsatzmeldung | `.alarm` | Karte mit 2 px Rahmen in Orange, überall gleich groß |
| Überschrift | `.secHead` | 16 / 700, daneben 12 px Hinweis, optional „?“ |
| Gruppentitel | `.sectionTitle` | 13 / 600 `--muted` |
| Taste | `.mbtn` | `--ctl`, 14 / 600, Radius 6; `.primary` Orange, `.danger` rötlich, `.finBtn` dunkelblau |
| Kleine Taste | `.textBtn` | `--ctl2`, 14 px, 44 px hoch |
| Pille | `.chip` | `--tile2`, 13 / 600, Radius 16; an = Grün, vorgemerkt = gelber Innenrand; Punkt davor = Zustand |
| Umschalter | `.seg` | Spur `--ctl`, Innenabstand 3 px; gewählt `--raised` / 600 |
| Schalter | `.sw` | Zeile `--tile2`, Schalter 50 × 30, an = `--green`; in den Einstellungen zwei nebeneinander (`.group.pair`) |
| Regler | `input[type=range]` | Spur 10 px, weißer runder Griff mit orangem Ring (36 px, Leiste 40 px, EKG-Zeilen 28–32 px) |
| Auswahlliste | `select` | `--field`, 1 px `--line`, Radius 6, 44 px hoch, 14 px, Pfeil `--arrow` rechts – überall dieselbe |
| Rhythmuswahl | `.rhythmBtn` | wie Auswahlliste mit demselben Pfeil, öffnet ein Fenster mit Kurvenbildern |
| Eingabefeld | `input`, `textarea` | wie Auswahlliste, Text 16 px; Beschriftung darüber (`.field`, 14 px `--muted`) |
| Plus/Minus | `.steps button` | `--tile2`, Radius 6, Zeichen 22–26 px |
| Maßnahme | `.chk` | Karte mit Kästchen 26 px; erledigt = grünes Kästchen mit ✓ |
| Beobachtung vom Handy | `.obsNote` | Maßnahme (`.chk`, Grund `--tile`) mit Szenariozeit, daneben kleine Taste „Ausblenden“; ausgeblendet bleibt die Zeile blass an ihrem Platz |
| Phasenleiste | `.track`, `.dbStepper` | runde Nummern 26 px, Linie 3 px; aktuell Orange, erledigt `--mark` |
| Journalzeile | `.ev` | `--tile2`, links 4 px Rand in der Farbe der Art, Uhrzeit 12 px |
| Aufklappen | `.dbFold` | `--tile2`, Zeile 40 px, ▸ / ▾ rechts |
| Status | `.dot`, Punkt vor Text | 8–10 px Punkt **und** Wort, keine gefärbte Kachel |
| Hilfe | `.helpBtn` | rundes „?“ neben der Überschrift, öffnet ein Fenster |
| Fenster | `#modal .box` | `--bg`, Radius 12, höchstens 520 px (breit 960 px), Titel 16 / 700, Tasten rechts unten; dunkel mit 1 px Rand |
| Kurzmeldung | `#toast` | `--toast` mit weißem Text über der Fußleiste, höchstens eine Aktion in Orange |
| Mehr-Menü | `.libMore`, `.dbMore` | Pille „…“, öffnet ein Fenster mit Tasten untereinander |

### Fußleiste

- `--bar`, 86 px (niedrig 84 px), damit der Regler über der Wischzone endet; hoch 116 px (niedrig 112 px) in zwei Zeilen: oben der
  Regler über die ganze Breite, darunter die Tasten. Reihenfolge: Szenariozeit · Aufnahme · Marker · Durchsage ·
  Monitor-Status · Übergangsregler · Verwerfen · Senden.
- Tasten sind gefüllt (`--barKey`, Rand `--barEdge`), gesperrte nur Umriss, Anzeigen haben keinen Rahmen.
- Der Regler reicht vom Monitor-Status bis „Verwerfen“; darüber links „Übergang“, mittig „Zuletzt gesendet“, rechts die Zeit.
- Übergang, Verwerfen und Senden erscheinen nur mit Entwurf oder während ein Übergang läuft; ihr Platz bleibt frei, nichts springt.
- „Zuletzt gesendet“ zeigt nur die Zeit („vor 0:04“); was gesendet wurde, steht im Hinweis der Taste und im Journal.
- Beschriftung einer Taste ist ein Wort; den Stand zeigen Symbol, Farbe und Zeit.

### Rechte Spalte

Drei Reiter: **Monitor · Journal · Einstellungen**. Einstellungen in vier Seiten (Sensoren, IBD, Technik, Leitstelle),
auf dem iPad quer im Vollbild jede ohne Scrollen, hochkant in zwei Spalten. In der Zeile `.segRow` steht der Name neben dem Umschalter.

Im Debriefing (`wide`) bleiben von der rechten Spalte nur die Reiter (`body.sideShut`): Gespräch, Daten und Zeitachse nutzen die ganze
Breite. Ein Reiter öffnet die Spalte, nochmal antippen schließt sie. Die Reiter bleiben dabei an ihrem Platz.

### Jede Bedienung an einer Stelle

| Reiter | Inhalt |
|---|---|
| Vitalwerte | HF, Blutdruck, SpO₂, etCO₂ · AF, Sensoren |
| EKG | Sofort-Tasten („ohne ‚Senden‘“), Rhythmus („wird vorgemerkt“), VF-Amplitude, VES, ST-Hebung, HLW-Frequenz und -Tiefe, Schrittmacher, nächster Schock |
| EKG → „Weitere Werte“ (Fenster) | selten Geändertes: Temperatur, Perfusion, Atemweg (Obstruktion), Störungen im EKG, ZVD, Hirndruck, implantierter Schrittmacher |
| Szenarien (Ablauf) | Phase, nächster Schritt, Maßnahmen, Vitalwerte zum schnellen Ändern (einklappbar) |

Die Taste **HLW** gibt es im EKG und im Ablauf: gleicher Name, gleicher Zustand („läuft“/„aus“), wirkt sofort.
Im Ablauf ist „Weiter zu Phase …“ die Hauptaktion (Orange), „Ende …“ und „Infos …“ sind ruhige Pillen, die Rettungsanker heißen nach
ihrer Wirkung „Leichter“ (Life-Saver) und „Schwerer“ (Szenario-Saver).

## 6. Anordnung

| Anordnung | Wann | Aufbau |
|---|---|---|
| `wide` | iPad quer, Laptop | große Anzeige links, rechte Spalte 376 px (ab 1300 px Breite 445 px), Fußleiste |
| `tall` | iPad hoch | große Anzeige oben, rechte Spalte darunter, Fußleiste |
| `phone` | Handy | eine Ansicht zur Zeit, Umschalter „Patient · Monitor“ oben |

## 7. Hell, Dunkel, System

- Standard ist **Hell**. Gewählt wird unter Einstellungen → Technik (Hell · Dunkel · System), auch beim Zuschauen; die Wahl bleibt je Gerät gespeichert.
- Jede neue Farbe bekommt sofort beide Werte und einen Eintrag in Abschnitt 2. Kontrast von Text mindestens 4,5 : 1.
- Im Dunkeln sind Reiterstreifen und Trennbalken heller als die Flächen, damit die Trennung sichtbar bleibt.

## 8. Sprache und Symbole

- Deutsch, Anrede „Sie“, kurz. Das simulierte Gerät heißt in Beschriftungen „Monitor“.
- Einfarbige Strichsymbole aus `apps/instructor/src/dom.ts` (`icon()`), keine Emojis.

## 9. Prüfliste vor jedem Abschluss

- [ ] Nur Variablen aus Abschnitt 2, nur Größen und Radien aus Abschnitt 3 und 4
- [ ] Vorhandener Baustein aus Abschnitt 5 verwendet
- [ ] Hell und dunkel angesehen, `wide`, `tall` und `phone`
- [ ] Am iPad mit dem Finger bedienbar: Größen aus Abschnitt 4, ✕ und Wischzone frei
- [ ] Nichts springt (Antippen, Scrollen, laufende Werte, Statuswechsel), nichts abgeschnitten, nichts zu scrollen
- [ ] Dieses Dokument angepasst, falls sich das Aussehen absichtlich geändert hat

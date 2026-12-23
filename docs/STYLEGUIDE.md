# MJ_RESQSIM – Styleguide für Bedienoberflächen

**Für den Instruktor gilt [`UI_INSTRUKTOR.md`](UI_INSTRUKTOR.md)** (hell und dunkel, Stand Dezember 2026), nicht dieses Dokument.
Die folgenden Regeln beschreiben die übrigen Seiten, vor allem die Zentrale; Vorbild war eine frühere Instruktor-Ansicht.
Jede neue oder überarbeitete Bedienseite (Zentrale, Einrichtung, Dialoge …) folgt diesem Dokument.
Ausnahmen: der **Monitor selbst** (bildet das echte corpuls C3 nach) und die **Publikums-/Bühnenansicht**
(dunkle Videobühne) – sie haben eigene Vorgaben.

## 1. Grundhaltung

- **Werkzeug für den Einsatz im Training:** ruhig, hell, gut lesbar auf dem Tablet am Rand der Übung. Nichts blinkt,
  ohne dass es einen Grund hat.
- **Fingerbedienung zuerst:** iPad quer, iPad hoch und iPhone sind gleichwertige Ziele, der Laptop kommt dazu.
- **Fläche statt Linie:** Bereiche werden durch **Helligkeitsstufen** getrennt (grauer Grund → weiße Kachel),
  kaum durch Rahmen oder Schatten.
- **Farbe hat Bedeutung:** Rot = Hauptaktion/Alarm/Wert, Grün = läuft/an/ok, Gelb = ausgewählt/ausstehend/Warnung,
  Blau = Marker/Information/Link. Keine Deko-Farben.
- **Dunkle Leisten rahmen, helle Flächen arbeiten:** Kopfzeilen der Spalten und die Fußleiste sind dunkelgrau,
  alles Bedienbare liegt auf hellem Grund.

## 2. Farben (Design-Tokens)

Immer über CSS-Variablen, nie Hex-Werte verstreut im Code.

```css
:root {
  --bar: #2a2e33;   /* Fußleiste, dunkle Kopfzeile der Seite, theme-color */
  --bar2: #353a40;  /* Spaltenköpfe (.colHead), Reiterleiste, Handy-Navigation */
  --bg: #e4e6e9;    /* Seitengrund, Dialoghintergrund */
  --col: #eceef0;   /* Grund von Seitenspalten (links/rechts) */
  --tile: #f4f5f6;  /* Kachel, Zeilengruppe, Formular-Kasten */
  --tile2: #ffffff; /* Karte, Knopf auf Kachel, Eingabefeld */
  --line: #d5d8dc;  /* Trennlinien, Eingaberahmen */
  --ink: #23272b;   /* Text */
  --muted: #5a6168; /* Nebentext, Beschriftungen */
  --red: #d6283a;   /* Primäraktion, Vitalwerte, aktiver Reiter, Alarm hoch */
  --amber: #f2c94c; /* Auswahl-Rahmen, ausstehende Änderung, Warnung */
  --amber2: #fff3cc;/* Fläche „ausstehend“ */
  --active: #efe2bd;/* aktiver Zustand einer Karte */
  --green: #1f7f45; /* an / läuft / erledigt */
  --blue: #2f6fd6;  /* Marker, Information, Links */
}
```

Weitere feste Töne aus dem Vorbild:

| Zweck | Wert |
|---|---|
| Neutraler Knopf (`.mbtn`), Segment-Spur, inaktiver Punkt | `#d5d9dd` |
| Inaktiver Reiter | `#cdd1d6` (Text `#4b5259`) |
| Schalter-/Schieberegler-Spur aus | `#c9cdd2` |
| Grüne Fläche „aktiv/erledigt“ | `#e3f1e8` / `#e4f4e9`, Text `#1f6b38` / `#2c5a3a` |
| Rote Fläche „Fehler/gefährlich“ | `#fbe3e5`, Text `#a3121f` |
| Gelbe Fläche „Warnung“ | `--amber2`, Text `#6b5300` |
| Warntext im Fließtext | `#a3461f` |
| Blaue Fläche „Rolle/Info“ | `#eef4fb` mit 4 px Rand `--blue` |
| Instruktor-Notiz (lila) | `#8b6fd6`, Fläche `#f3f0fb` |
| Text auf dunkler Leiste | `#fff`, Nebentext `#aeb4bb` / `#b8bec5` |
| Status-Punkt auf dunkler Leiste | an `#46d07a`, startet `--amber`, aus `#8a8f95`, Fehler `#ff5a5a` |
| Alarmstufen | hoch `#d6283a`, mittel `#f2b70c`, niedrig `#3aa0e0`, Erinnerung `#9aa0a6` |

**Statusfarben (überall gleich):** ok → `--green`, wartet/startet → `--amber`, Fehler → `--red`, absichtlich aus → grau.
Auf hellem Grund zeigt man Status als **farbigen Punkt** oder **4–5 px farbigen linken Rand** (wie `.ev`, `.phaseBox`),
nicht als vollflächig gefärbte Kachel.

## 3. Schrift

- Schriftfamilie: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`, Grundgröße **15 px / 1.3**.
- Zahlen, Zeiten, Messwerte: immer `font-variant-numeric: tabular-nums`.

| Rolle | Stil |
|---|---|
| Abschnittstitel (`.sectionTitle`, `.groupHead`) | 12 px, GROSSBUCHSTABEN, `letter-spacing: .5–.6px`, `--muted` |
| Spaltenkopf (`.colHead`) | 15 px, 600, weiß auf `--bar2`, Höhe 40 px |
| Kachel-/Kartentitel | 14–17 px, 600 |
| Großer Messwert (`.val`) | 28 px, 700, `--red` (Nebenwert 20 px `#8d949b`) |
| Statuswert in Kachel | 16–17 px, 600–700, `--ink` |
| Fließtext | 14–15 px; Nebentext 12–13 px `--muted` |
| Dialogtitel | 17 px, 600 |

## 4. Formen und Abstände

- Radien: **6 px** Kachel, Karte, Reiter, kleine Knöpfe · **8 px** Knöpfe (`.mbtn`), Kästen, Felder ·
  **12 px** Dialog · **16 px** Chips (Pillenform) · **50 %** Punkte, Rundknöpfe.
- Abstände: 4–6 px zwischen Listeneinträgen, **8 px** zwischen Kacheln, 10–12 px Innenabstand von Kacheln.
- Schatten nur für Schwebendes: Dialog, Seitenleiste (`0 4px 24px rgba(0,0,0,.25)`), Schieberegler-Knopf,
  aktives Segment (`0 1px 2px rgba(0,0,0,.15)`).
- Keine Verläufe, keine Glas-Effekte.

## 5. Seitenaufbau

- `body` als **CSS-Grid über die volle Höhe** (`100dvh`, kein Scrollen der ganzen Seite in App-Ansichten);
  gescrollt wird innerhalb der Spalten (`overflow: auto; min-height: 0`).
- Spalten mit dunklem, klebendem Kopf (`.colHead`, `position: sticky`), darunter heller Inhalt auf `--col`.
- **Fußleiste** (`--bar`, Höhe `--botH: 62px`) für dauerhaften Status (Uhr, Alarm, Szenario) und die Hauptaktion
  ganz rechts (rot, z. B. „Senden“).
- Layout per `body[data-layout=wide|tall|phone]`, gesetzt aus JS anhand der Fenstergröße:
  - **wide** (iPad quer/Desktop): drei Spalten `228px | 1fr | 336px` (ab 1300 px: `250 | 1fr | 380`).
  - **tall** (iPad hoch): Hauptbereich oben, Seitenleiste als ausfahrende Schublade mit Abdunklung.
  - **phone**: eine Ansicht zur Zeit, Umschaltung über Navigationsleiste oben (`#nav`, weiß hinterlegter aktiver Eintrag).
- Übersichts-/Einrichtungsseiten (z. B. Zentrale) dürfen normal scrollen: dunkle Kopfzeile oben (klebend),
  darunter Abschnitte als weiße Kästen mit dunklem Kopf auf `--bg`.
- `env(safe-area-inset-*)` an Rändern und Fußleiste berücksichtigen.

## 6. Bausteine

Namen wie im Vorbild verwenden, damit Code und Aussehen wiedererkennbar bleiben.

| Baustein | Aussehen |
|---|---|
| `.mbtn` | Knopf, 8 px Radius, `10px 16px`, 15 px/600, Grund `#d5d9dd`, ohne Rahmen. `.primary` rot/weiß, `.danger` `#fbe3e5`/`#a3121f`, `.wide` volle Breite |
| `.textBtn` / `.iconBtn` | Knopf auf dunkler Leiste: `rgba(255,255,255,.12)`, weiß, min. 36 px hoch |
| `.tabs button` | Reiter `#cdd1d6`, oben 6 px gerundet; aktiv weiß mit **rotem** Text |
| `.seg` | Segmentschalter: Spur `#d5d9dd`, 3 px Innenabstand, aktiv weiß + Schatten + 600 |
| `.sw` | Ein/Aus-Schalter 50×30, an = `--green` |
| `.chip` | Pille weiß, 13 px/500; `.on` grün, `.warn` rot, `.pend` gelber Innenrand |
| `.card` | weiße Karte, 2 px transparenter Rand; `.sel` gelber Rand, `.active` `--active` |
| `.tile` | Kachel `--tile`, Titel links, großer roter Wert rechts |
| `.rows` / `.row` | Zeilengruppe auf `--tile`, Trennlinien `--line`, Wert rechts fett |
| `.ev` | Verlaufseintrag weiß mit 4 px linkem Rand in Ereignisfarbe |
| `.issues > .error/.warn/.ok` | Meldungskästen in den Flächenfarben aus Abschnitt 2 |
| `.hint` | 13 px `--muted` |
| `.empty` | zentrierter Platzhaltertext `--muted` |
| `.badge` | Zähler gelb (`--amber`, Text `#3a3000`) |
| `.dot` / `.pwr` | 9 px Statuspunkt |
| `#toast` | dunkle Meldung über der Fußleiste, 10 px Radius, blendet ein/aus |
| `#modal .box` | Dialog auf `--bg`, 12 px Radius, max. 520 px (`.wideBox` 960 px), Aktionen rechts unten |
| `.field` | Beschriftung 14 px `--muted` über weißem Feld (8 px Radius, `--line`-Rand, 10 px Innenabstand) |

Ausstehende (noch nicht gesendete) Änderungen werden **gelb** markiert (`--amber2` + Innenrand `--amber`),
bis sie übernommen sind.

## 7. Bedienung mit Finger und Maus

- Tippziele mindestens **40 px**, wichtige Aktionen **48–58 px** hoch.
- Eingabefelder mindestens **16 px** Schrift (sonst zoomt iOS hinein).
- `touch-action: manipulation`, `-webkit-tap-highlight-color: transparent`, kein Textmarkieren außer in Eingaben.
- Rückmeldung bei Druck: `:active` mit `transform: scale(.94)` oder etwas dunklerem Grund.
- `:focus-visible` sichtbar lassen (3 px blauer Rand).
- Deaktiviert: `opacity: .35–.45`, kein eigener Farbton.
- Gefährliche Aktionen (Beenden, Löschen, Neustart) brauchen eine Bestätigung.

## 8. Sprache und Symbole

- Alle Texte **Deutsch**, Zahlen- und Datumsformat `de-AT`.
- Kurz und handlungsorientiert: „Tunnel starten“, nicht „Hier können Sie den Tunnel starten“.
- Auf schmalen Bildschirmen Langtexte durch Kurzformen ersetzen (`.long` / `.short`).
- Symbole als Unicode-Zeichen statt Bildschriften: `▶ ■ ↻ ↗ ✓ ✕ ▾ ●`.
  Emoji nur sparsam, wo sie eindeutig sind (🎙, 🎧).

## 9. Prüfliste vor dem Abschluss

- [ ] Nur Tokens aus Abschnitt 2, keine neuen Grundfarben.
- [ ] Status überall in denselben vier Farben.
- [ ] Seite funktioniert in den Layouts wide, tall und phone (bzw. bei 1400, 900 und 390 px Breite).
- [ ] Tippziele ≥ 40 px, Eingaben ≥ 16 px.
- [ ] Zahlen mit `tabular-nums`.
- [ ] Texte Deutsch, kurz, ohne Fachjargon für Teilnehmende.

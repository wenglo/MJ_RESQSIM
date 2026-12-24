# explainer – Simulationsraum in Einzelteilen

Interaktive 3D-Erklärseite des ganzen Aufbaus (Three.js/WebGL): startet zusammengebaut, zerlegt sich in neun Teile;
jedes Teil lässt sich antippen, drehen, zoomen und wird mit Animation, Sprecherstimme und mitlaufendem Text erklärt.
Die Geräte sind den tatsächlich verwendeten nachgebaut, ohne Herstellerlogos; der Untertitel nennt das Modell. Eigenständig: Hub und
die anderen Apps brauchen die Seite nicht.

## Geräte und woher ihre Form kommt
| Teil | Vorbild | Grundlage |
|---|---|---|
| Patientenmonitor | iPad 10,9"/11" im gedruckten corpuls3-Gehäuse (295 × 305 × 120 mm), Zubehörtaschen links und rechts | Die ganze Front mit Tasten und Drehrad ist Bild auf dem iPad: breite Anordnung aus `apps/monitor/src/front.ts`, Display = echter Simulator. Taschen nach GAN S. 8 und 16 und Foto im Schulungsdokument; Maße der Taschen und Rückseite `ANNAHME` |
| Patient | Laerdal Resusci Anne (75 × 38 × 21 cm) | Herstellermaße und -bilder |
| Übungsleitung | iPad (248,6 × 179,5 × 7 mm) | echte Bildschirme der Instruktor-App, gespiegelter Monitor live |
| Netzwerk | TP-Link Archer AX53 (260 × 135 × 42 mm); PoE-Switch | Herstellermaße und -bilder; Switch neutral, `ANNAHME` |
| Zentrale | Lenovo ThinkPad P16v Gen 2 (365 × 262 × 25 mm) | Datenblatt (PSREF) |
| Kamera | Annke C300 (139 × 61 × 58 mm) | nur Datenblatt, genaue Form `ANNAHME` |
| Ton | Raspberry Pi 4, Creative Pebble V2, Funk-Ansteckmikrofone (2 Sender mit Fellwindschutz, USB-Empfänger) | Herstellermaße und Produktbilder; Größe der Mikrofone `ANNAHME` |

Bildschirme der Instruktor-App nach Änderungen an der App neu aufnehmen (≈ 1,5 min, eigener Server, keine Aufnahme am Hub):
```
node apps/explainer/tools/make-screens.mjs    # im Repo-Ordner → src/instructor/
```

## Jakob und Markus
Zwei stilisierte Figuren neben dem Aufbau. Antippen (Figur oder Name) führt nah heran; noch einmal, Esc oder der Regler führt
zurück. Gesichter nach Fotos modelliert (`FACES` in `src/people.ts`); die Fotos selbst liegen nicht im Repo und nicht in der Seite.
Uniform des Roten Kreuzes Salzburg nach den Herstellerzeichnungen von Jacke und Hose. `ANNAHME`: Vorname auf dem dunklen
Brustschild, schwarze Schuhe, weißes Shirt.

## Benutzen
```
npm run build:explainer    # → dist/explainer/index.html
```
Eine einzige Datei (≈ 5 MB) mit Ton und Schrift, läuft per Doppelklick und ohne Internet. Braucht WebGL 2.

Tasten: Leertaste Pause/Weiter · R von vorn · M stumm · ←/→ voriges/nächstes Teil · Esc zurück. Ein Satz im Text ist
antippbar und springt an diese Stelle.

## Aufbau
| Datei | Inhalt |
|---|---|
| `src/script.json` | Sprechertext je Teil, einzige Quelle für Anzeige und Aufnahme |
| `voice/` | Aufnahmen (MP3) und Wortzeiten (JSON) |
| `src/parts.ts` | die neun Teile: Form, Lage (zusammen, zerlegt, im Fokus), Animation je Satz |
| `src/device.ts` | corpuls3 mit echtem Simulator und echter Displayzeichnung (`sim-core`, `apps/monitor`) |
| `src/instructor/` | Bildschirme der Instruktor-App (WebP) und Lage der Bedienelemente |
| `src/sculpt.ts` | Übungspuppe (Distanzfeld → Netz) |
| `src/people.ts` | Jakob und Markus als stilisierte Figuren in der neuen Uniform |
| `src/screens.ts` | Inhalte der übrigen Bildschirme (Instruktor, Laptop, Leinwand) |
| `src/stage.ts`, `src/materials.ts` | Studio, Licht, Material |
| `src/narration.ts` | Uhr für Text und Animation = die Tondatei |

## Text ändern, andere Stimme
Nach jeder Änderung an `src/script.json` neu aufnehmen, sonst schlägt `test/voice.test.ts` fehl:
```
pip install piper-tts faster-whisper
python tools/make-voice.py de_DE-thorsten-high.onnx [teil …]
```
Das spricht Piper „Thorsten“ (Datensatz CC0, https://huggingface.co/rhasspy/piper-voices), ganz lokal. Das Skript lässt jede
fertige MP3 von Whisper zurückschreiben, vergleicht mit dem Text und legt daraus die Wortzeiten ab.

**Aktuelle Stimme:** ElevenLabs „KonradKlar“ (`NlRO8ABjJNJNYaRaLiPJ`), Modell `eleven_v4`, über das ElevenCreative-MCP. Vor jedem
Text steht `[calm] [deep voice] [slowly]`, zwischen den Sätzen `[pause]`. Aufgenommen im Gratis-Tarif: keine
kommerzielle Nutzung, Nennung nötig (steht in der Fußzeile); Bedingungen vor einer Veröffentlichung prüfen. Neue Aufnahmen als `<teil>.mp3` in einen Ordner legen, dann
`python tools/make-voice.py --align <ordner> [teil …]` und neu bauen. Die Animationen richten sich nach den gesprochenen
Wörtern (`said()` in `src/narration.ts`).

## Prüfen
`npm run check:explainer` baut die Seite und prüft im Browser je Teil: Klick auf das 3D-Objekt, auf die Beschriftung und in
der Liste, Freistellen, Text = Skript, Hervorhebung je Satz, Pause, von vorn, stumm, zurück; dazu Regler, Drehen, Zoomen und die Nahansicht von Jakob und Markus.

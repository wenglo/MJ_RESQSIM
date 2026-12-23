# explainer – Simulationsraum in Einzelteilen

Interaktive 3D-Erklärseite des ganzen Aufbaus (Three.js/WebGL): startet zusammengebaut, zerlegt sich in neun Teile;
jedes Teil lässt sich antippen, drehen, zoomen und wird mit Animation, Sprecherstimme und mitlaufendem Text erklärt.
Ohne Marken und Logos. Eigenständig: Hub und die anderen Apps brauchen sie nicht.

## Benutzen
```
npm run build:explainer    # → dist/explainer/index.html
```
Eine einzige Datei (≈ 3 MB) mit Ton und Schrift, läuft per Doppelklick und ohne Internet. Braucht WebGL 2.

Tasten: Leertaste Pause/Weiter · R von vorn · M stumm · ←/→ voriges/nächstes Teil · Esc zurück. Ein Satz im Text ist
antippbar und springt an diese Stelle.

## Aufbau
| Datei | Inhalt |
|---|---|
| `src/script.json` | Sprechertext je Teil, einzige Quelle für Anzeige und Aufnahme |
| `voice/` | Aufnahmen (MP3) und Wortzeiten (JSON) |
| `src/parts.ts` | die neun Teile: Form, Lage (zusammen, zerlegt, im Fokus), Animation je Satz |
| `src/sculpt.ts` | Übungspuppe (Distanzfeld → Netz) |
| `src/screens.ts` | Inhalte der Bildschirme; Kurven aus `packages/sim-core` |
| `src/stage.ts`, `src/materials.ts` | Studio, Licht, Material |
| `src/narration.ts` | Uhr für Text und Animation = die Tondatei |

## Text ändern, andere Stimme
Nach jeder Änderung an `src/script.json` neu aufnehmen, sonst schlägt `test/voice.test.ts` fehl:
```
pip install piper-tts faster-whisper
python tools/make-voice.py de_DE-thorsten-high.onnx [teil …]
```
Läuft lokal. Stimme: Piper „Thorsten“ (Datensatz CC0, https://huggingface.co/rhasspy/piper-voices). Das Skript lässt jede
fertige MP3 von Whisper zurückschreiben, vergleicht mit dem Text und legt daraus die Wortzeiten ab.

Aufnahmen aus einer anderen Quelle (z. B. ElevenLabs): als `voice/<teil>.wav` ablegen, dann
`python tools/make-voice.py --align [teil …]`. Danach neu bauen.

## Prüfen
`npm run check:explainer` baut die Seite und prüft im Browser je Teil: Klick auf das 3D-Objekt, auf die Beschriftung und in
der Liste, Freistellen, Text = Skript, Hervorhebung je Satz, Pause, von vorn, stumm, zurück; dazu Regler, Drehen, Zoomen.

---
name: design-instructor-ui
description: Verwenden, bevor in der RESQSIM-Instruktor-App (apps/instructor) etwas Sichtbares geändert wird, also Layout, Tasten, Regler, Kacheln, Listen, Fenster, Fußleiste, Farben, dunkles Design, Schrift, Symbole oder Beschriftungen, und wenn dort etwas springt, flackert, abgeschnitten ist, scrollt oder am iPad schlecht zu treffen ist. Nicht für Monitor, Zentrale oder Publikumsansicht.
---

# Instruktor-Oberfläche gestalten

Die App wird während einer laufenden Übung auf dem iPad mit dem Finger bedient. Der Blick gehört dem Team, nicht dem Tablet: Auf dem Bildschirm steht, was gerade gebraucht wird, und es bleibt an seinem Platz. Seltenes liegt eine Ebene tiefer in einer Seitenleiste.

**Grundregel:** `docs/UI_INSTRUKTOR.md` ist verbindlich. Lies es vor der ersten Änderung. Soll etwas anders aussehen, änderst du zuerst dieses Dokument und dann den Code. Allgemeine Gestaltungsskills treten dahinter zurück.

## Wo was liegt

| Was | Ort |
|---|---|
| Farben, gesamtes CSS | `apps/instructor/index.html` (`:root` hell, `:root[data-theme=dark]` dunkel) |
| Zustand und Verbindung zum Gerät · Zusammenbau der Seite | `src/app.ts` · `src/instructor.ts` |
| Auswahl und Vorbereitung · Editor | `src/library.ts` · `src/scenarioEditor.ts` |
| Übung · Fußleiste (Merken, Meldung, Wege) | `src/runView.ts` · `src/foot.ts` |
| „Patient ändern“: Werte, Rhythmus, Selten | `src/values.ts` |
| Livebild, Journal, Sensoren, Einrichten | `src/deviceUi.ts` |
| Nachbesprechung | `src/debriefUi.ts` |
| Seitenleiste: `openSheet()`, `item()`, `choice()` | `src/sheet.ts` |
| Elemente bauen: `h()`, `btn()`, `icon()` | `src/dom.ts` |
| Fenster, Rückfrage, Kurzmeldung, Hilfe: `openModal()`, `confirmDo()`, `askText()`, `toast()`, `toastAction()`, `helpBtn()` | `src/modal.ts` |
| Schieberegler | `packages/web-shared/src/slider.ts` |

## Ablauf

### 1. Einordnen

- **Gibt es die Bedienung schon?** Jede hat genau eine Stelle (Tabelle in Abschnitt 5 des Dokuments). Keine zweite anlegen.
- **Welcher Baustein passt?** Einen aus Abschnitt 5 nehmen. Einen neuen nur, wenn keiner passt, und dann zuerst dort eintragen.
- **Was ist die Hauptaktion der Ansicht?** Nur sie ist orange. Rot bleibt Alarm, Gefahr und Fehler, Gelb bedeutet vorgemerkt.

### 2. Bauen

- **Platz vorab reservieren.** Feste Breite für wechselnde Beschriftungen, feste Höhe für Hinweise, `visibility: hidden` statt Entfernen, wenn die Nachbarn sonst rücken.
- **Laufende Werte flackerfrei schreiben:** mit `setText()`, `setCls()` und `show()` aus `dom.ts`. Sie ändern das DOM nur bei echter Änderung. Ganze Bereiche nicht im Takt neu aufbauen; das unterbricht auch eine Berührung.
- **Schalter zeigen sofort den gewählten Zustand** und springen nicht zurück, während die Bestätigung vom Gerät noch unterwegs ist.
- **Passt etwas nicht,** zuerst Text kürzen, dann Nebensächliches in eine Seitenleiste verschieben. Schrift und Tippflächen nicht unter die Stufen des Dokuments verkleinern, in der Übung keine Scrollfläche einführen.
- **Farben nur als Variable.** Eine neue bekommt sofort einen hellen und einen dunklen Wert und eine Zeile in Abschnitt 2.
- **Texte** deutsch, „Sie“, kurz. Das simulierte Gerät heißt „Monitor“. Symbole aus `icon()`, keine Emojis.
- **Bedienbar ohne Maus:** nichts nur über Hover zeigen, Symboltasten brauchen einen zugänglichen Namen.

### 3. Ansehen

Betrachte jede geänderte Ansicht selbst, hell und dunkel, in allen drei Anordnungen. Dafür eine Hilfssuite `e2e/suites/_look.mjs` anlegen:

```js
export default async ({ page, sleep }) => {
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true, dpr: 2 });
  for (const [w, h, layout] of [[1180, 820, 'wide'], [820, 1180, 'tall'], [390, 844, 'phone']]) {
    await ins.resize(w, h);
    for (const theme of ['light', 'dark']) {
      // ?start=frei = freie Übung; andere Ansichten vorher mit ins.press('<Selektor>', '<Beschriftung>') öffnen
      await ins.eval(`document.documentElement.dataset.theme = '${theme}'`);
      await sleep(500);
      await ins.shot(`look-${layout}-${theme}.png`); // → e2e/out/
    }
  }
};
```

Aufruf: `npm run e2e -- _look`. Danach die Bilder öffnen und die Datei löschen, sie wird nicht committet. Startet Chromium in einer Cloud-Sitzung nicht, hilft `CHROME=/opt/pw-browsers/chromium CHROME_ARGS=--no-sandbox` davor.

Zeige dem Nutzer bei sichtbaren Änderungen die Bilder.

### 4. Prüfen

1. `npm test -w apps/instructor`: `styleguide.test.ts` vergleicht Farben, Schriftgrößen, Stärken und Radien mit dem Dokument. Schlägt er an, die Abweichung beheben und nicht die erlaubten Werte erweitern.
2. Browser-Suites nach der Tabelle in `verify-change-before-commit`; bei Layoutänderungen mindestens `stable layout touch`, bei Farben `theme`.
3. Die Prüfliste in Abschnitt 9 des Dokuments durchgehen.
4. Einen behobenen Anzeigefehler in der passenden Suite absichern, z. B. Springen in `stable`, Abgeschnittenes in `layout`.

## Häufige Fehler

| Fehler | Stattdessen |
|---|---|
| Hinweis wird eingeblendet und schiebt den Inhalt nach unten | Zeile mit fester Höhe oder `toast()` |
| Taste wird breiter, wenn ihr Text wechselt | Breite für den längsten Text reservieren (`altLabel()` in `dom.ts`) |
| Zweite orange Taste in einer Ansicht | nur die Hauptaktion orange, der Rest `.key` oder `.pill` |
| Nur `wide` angesehen | auch `tall`, `phone` und wenig Höhe (`data-short`) |
| Regler oder Ziehfläche am unteren Rand | über der Wischzone von iPadOS enden lassen |
| Browser-Dialog (`alert`, `confirm`) | `confirmDo()` oder `openModal()` |

## Bericht

Nenne kurz: was sich sichtbar geändert hat, ob das Dokument angepasst wurde, welche Prüfungen bestanden sind und was nur am echten iPad geprüft werden kann. Danach folgt `verify-change-before-commit`.

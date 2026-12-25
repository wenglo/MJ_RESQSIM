# TEST_PLAN – Teststrategie corpuls3-Simulation

Stand: 2026-12-24 · Status: Abschnitt 0 aktuell, Abschnitte 1–3 Entwurf mit offenen Punkten

> Abschnitte 1–3 sind der Entwurf vom 2026-12-08. Was tatsächlich läuft, steht in **Abschnitt 0**.

## 0. Ist-Stand (2026-12-24)

| Ebene | Werkzeug | Umfang | Aufruf |
|---|---|---|---|
| Unit sim-core | Vitest | Gerät, Menüs, Dialoge, Alarme, Physiologie, Messwerte, R-EKG, Ausdrucke, Journal, Datenmanagement, Eingabeprüfung (347 Tests) | `npm test` |
| Unit web-shared, monitor, instructor, audience | Vitest | Steuerprotokoll, Relay, Vollbild, Schieberegler, Instruktor-Modell, UI-Referenz, Szenarien (Ablauf, Auslöser, **Altersgrenzen und Indikationen der AML**, keine doppelte Gabe, Gerätekopplung), Debriefing, HLW-Zeiten, Beobachter, Medikamentenwirkung, PDF, Audio, Front, Beobachter-Seite (46 + 7 + 378 + 20 Tests) | `npm test` |
| Unit center, explainer | Vitest | Zentrale: Lageplan, Suche, Netz-Mikrofone, Raspberry Pi, Durchsage, Sichtbarkeit der Zugänge (57 Tests); Erklärseite: Bildschirme, gespiegelter Monitor, Puppe, Text = Aufnahme, Figuren, Mundbewegung, Fingerhaltung, leichter Modus (109 Tests) | `npm test` |
| Unit Hub | unittest | Zugang und Rollen, Steuerung, Medienserver, Sender, Abgleich, USB-Kameras, Netzwerk-Auswertung, Kameraliste, Aufnahmen, Szenen, Export und Eingabeprüfung der API, Relay-Robustheit, Tunnel, Netz-Mikrofone, Raspberry Pi, Durchsage, Beobachterrollen, Start und Aufräumen (220 Tests) | `npm run test:py` |
| Statisch | TypeScript strict (+ `noUnused*`), ESLint, Ruff | ganzes Repo | `npm run check` |
| Browser | eigener Treiber über Chrome DevTools Protocol (`e2e/`), headless Chrome | 29 Suites, deutlich über 30 min (`fit` und `stable` allein bis 25 bzw. 15 min) | `npm run e2e`, einzeln `npm run e2e -- scenario fit` |
| Erklärseite | Chrome über CDP, braucht Grafikkarte | jedes Teil: Anklicken, Ton, Text, Animation, laufender kleiner Monitor auf Tablet und Leinwand, sprechende Figur daneben | `npm run check:explainer` |
| CI | GitHub Action „Prüfung“ (Windows) | `npm run check` bei jedem Push; Browser-Tests von Hand (workflow_dispatch) | `.github/workflows/check.yml` |

**Browser-Suites:** `dial` (Drehregler: Anfassen ändert nichts) · `mirror` (Live-Bild im Instruktor) · `keys` (gehaltene Tasten bei Fensterwechsel) · `rekg` (R-EKG-Vorschau ruhig, R-Zacken) · `pacer` (Schrittmacher-Spikes) · `a11y` (Tastaturbedienung der Regler) · `markers` (Marker-Dialog, Chips) · `jump` (Entwurf springt nicht zurück) · `restart` (Neuladen, Abschließen ohne Gerät) · `two-devices` (zwei Geräte, kein Hin- und Herspringen) · `printouts` (Ausdrucke beim Instruktor) · `retarget` (neues Ziel während eines Übergangs) · `transitions` (Übergänge ohne EKG-Lücke) · `control` (Instruktor steuert das Gerät) · `screens` (Bildvergleich von 33 Zuständen des Gerätebildschirms mit Sollbildern in `e2e/screens/`, neu schreiben mit `E2E_UPDATE=1`; liegen Original-Screenshots in `reference/gan-screenshots/<name>.png`, wird die Abweichung zum Original zusätzlich gemessen) · `scenario` (Szenariotraining komplett) · `debrief` (Debriefing, Teilnehmeransicht, PDF) · `video` (Video-Debriefing gegen einen echten Hub, nur mit `BASE`: Aufnahme mit dem Szenario, Szenen, Wiedergabe am Beamer) · `observers` (Beobachterrollen am Handy gegen einen echten Hub, nur mit `BASE`: Rollen, Einträge ohne Verbindung, HLW-Uhr, Debriefing, nichts davon beim Publikum) · `layout` (keine Kopfleiste, Fußleiste ohne Überlappung) · `stable` (ein Tipp verschiebt nichts) · `fit` (alle Szenarien ohne Scrollen, quer und hoch) · `perf` (Bildrate, Speicher) · `monkey` (Zufallsbedienung) · `built` (Offline-Einzeldatei) · `usability` (Rückgängig, Gerätestatus, Zeitmarke, „Zuletzt gesendet“) · `declutter` (nichts abgeschnitten, Fußleiste ohne Entwurf leer, jede Bedienung an einer Stelle, Debriefing über die ganze Breite) · `theme` (helles und dunkles Design, Kontrast, Schriftgrößen) · `touch` (Tippflächen und Regler am iPad) · `center` (Netzwerk-Band der Zentrale ohne Überlappung).

Noch offen aus dem Entwurf: WebKit/Safari automatisiert, Bildvergleich mit Original-Screenshots (die Sollbilder stammen vom Simulator), zeitlicher und vollständiger akustischer Originalvergleich, 4-h-Langzeitlauf, Teile der Hardwaretests (Abschnitt 2).

Getestet wird mit eigenem Treiber statt Playwright; wo Abschnitt 1 Playwright, pixelmatch oder librosa nennt, ist das der ursprüngliche Vorschlag.

## 1. Testebenen

| Ebene | Werkzeug | Gegenstand | Wann |
|---|---|---|---|
| Unit | Vitest | Input Engine (Kurz-/Langdruck-Schwellen), Zustandsautomaten (Laden → Bereit → Timeout 30 s), Alarm-Engine (Priorität, Sortierung, Verzögerung), Waveform-Generatoren (Zeitbeziehungen, Frequenz) | jeder Commit |
| Zustandsübergänge | Vitest, Tabellen aus MENU_TREE/VALIDATION_MATRIX | jede dokumentierte Transition als Testfall (Given Zustand, When Eingabe, Then Zustand + Events) | jeder Commit |
| Integration | Vitest | Physio → Waveform → Alarm → Event-Log | jeder Commit |
| E2E | Playwright (Chromium, Firefox, **WebKit**) | Bedienabläufe: Einschalten, Menüpfade, AED komplett, Manuell, Pacer | jeder PR |
| Visuelle Regression | Playwright-Screenshot des 640 × 480-Canvas + pixelmatch | Vergleich mit freigegebenen Soll-Bildern | jeder PR |
| **Originalvergleich visuell** | Overlay-Tool im Dev-Panel + pixelmatch gegen CF-Screenshots (R-01) | Position, Farben, Schrift; Ziel: Abweichung pro Ansicht dokumentiert, Schwelle je Ansicht festgelegt | pro Ansicht vor Status „validiert“ |
| **Originalvergleich akustisch** | Spektrogramm/Onset-Analyse (Python, librosa) Original-Aufnahme vs. Simulation | Frequenz, Dauer, Abstand, Reihenfolge | pro Signal |
| **Originalvergleich zeitlich** | Video beider Geräte nebeneinander, Frame-Zählung | Ladezeit, Ansagen, Timeouts | pro Ablauf |
| Hardware | echte iPads (Zielmodell), Windows-Edge/Chrome/Firefox | Vollbild, Audio-Freischaltung, Rotation, Guided Access, HTTPS-Zertifikat | pro Release |
| Performance | Performance-Overlay im Dev-Panel (fps, Frame-Zeiten, Heap) | Zielwerte aus REQUIREMENTS | pro Release |
| Langzeit | 4-h-Lauf mit Szenario-Skript | Speicher, Uhr-Drift, Audio-Aussetzer | pro Release |
| Netzwerk | Server stoppen, WLAN trennen für 5 s / 30 s / 5 min | Weiterlauf, Reconnect, Event-Vollständigkeit | pro Release |

## 2. Hardwaretests (Pflicht vor Abnahme)

| ID | Test | Gerät | Stand 2026-12-24 |
|---|---|---|---|
| B-01 | Start im Vollbild, keine Browserleisten | iPad-Zielmodell | in drei Testrunden geprüft (bis 2026-12-18); nach dem Umbau vom 2026-12-23 wiederholen |
| B-02 | Audio nach dem Einschalt-Tap ohne Verzögerung; Alarmton bei gesperrtem Bildschirm? | iPad | kein Ergebnis dokumentiert |
| B-03 | Sicherer Zugang (HTTPS) für Mikrofon und Kamera | iPad, Windows | über Cloudflare-Tunnel statt eigener CA; kein Service Worker |
| B-04 | Kalibrierung: Lineal-Testbild 100 mm horizontal/vertikal ± 0,5 mm | iPad im Gehäuse | offen, Testbild fehlt (Q-012) |
| P-01 | 60 fps bei 6 Kurven + 13 Parametern + Menü offen | iPad | offen; Suite `perf` misst nur am Desktop (mind. 30 fps) |
| P-02 | Eingabelatenz Touch und Netzwerk-Encoder | iPad + ESP32 | offen, keine Hardware-Bedienelemente |

## 3. Abnahme einer Funktion
1. Implementiert und Unit-/Zustandstests grün
2. E2E-Ablauf grün auf WebKit
3. Visueller, akustischer und zeitlicher Vergleich mit dem Original durchgeführt, Abweichungen in VALIDATION_MATRIX eingetragen
4. Fachliche Durchsicht durch eine am corpuls3 eingewiesene Person (RS/NFS)
5. Erst dann Status „Am Originalgerät validiert“

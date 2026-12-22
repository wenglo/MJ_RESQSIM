# TEST_PLAN – Teststrategie corpuls3-Simulation

Stand: 2026-12-08 · Status: Entwurf

> Abschnitte 1–3 sind der Entwurf vom 2026-12-08. Was tatsächlich läuft, steht in **Abschnitt 0**.

## 0. Ist-Stand (2026-12-17)

| Ebene | Werkzeug | Umfang | Aufruf |
|---|---|---|---|
| Unit sim-core | Vitest | Gerät, Menüs, Dialoge, Alarme, Physiologie, Messwerte, R-EKG, Ausdrucke, Journal (337 Tests) | `npm test` |
| Unit web-shared, monitor, instructor | Vitest | Steuerprotokoll, Relay, Instruktor-Modell, Szenarien (Ablauf, Auslöser, **Altersgrenzen und Indikationen der AML**, keine doppelte Gabe, Gerätekopplung), Debriefing, Medikamentenwirkung, PDF, Audio (330 Tests) | `npm test` |
| Unit Hub | unittest | Zugang und Rollen, Steuerung, Medienserver, Sender, Abgleich, USB-Kameras, Netzwerk-Auswertung, Kameraliste, Aufnahmen, Szenen, Export und Eingabeprüfung der API, Relay-Robustheit (71 Tests) | `npm run test:py` |
| Statisch | TypeScript strict (+ `noUnused*`), ESLint, Ruff | ganzes Repo | `npm run check` |
| Browser | eigener Treiber über Chrome DevTools Protocol (`e2e/`), headless Chrome | 23 Suites, gut 30 min | `npm run e2e`, einzeln `npm run e2e -- scenario fit` |
| CI | GitHub Action „Prüfung“ (Windows) | `npm run check` bei jedem Push; Browser-Tests von Hand (workflow_dispatch) | `.github/workflows/check.yml` |

**Browser-Suites:** `dial` (Drehregler: Anfassen ändert nichts) · `mirror` (Live-Bild im Instruktor) · `keys` (gehaltene Tasten bei Fensterwechsel) · `rekg` (R-EKG-Vorschau ruhig, R-Zacken) · `pacer` (Schrittmacher-Spikes) · `a11y` (Tastaturbedienung der Regler) · `markers` (Marker-Dialog, Chips) · `jump` (Entwurf springt nicht zurück) · `restart` (Neuladen, Abschließen ohne Gerät) · `two-devices` (zwei Geräte, kein Hin- und Herspringen) · `printouts` (Ausdrucke beim Instruktor) · `retarget` (neues Ziel während eines Übergangs) · `transitions` (Übergänge ohne EKG-Lücke) · `control` (Instruktor steuert das Gerät) · `screens` (Bildvergleich von 32 Zuständen des Gerätebildschirms mit Sollbildern in `e2e/screens/`, neu schreiben mit `E2E_UPDATE=1`; liegen Original-Screenshots in `reference/gan-screenshots/<name>.png`, wird die Abweichung zum Original zusätzlich gemessen) · `scenario` (Szenariotraining komplett) · `debrief` (Debriefing, Teilnehmeransicht, PDF) · `video` (Video-Debriefing gegen einen echten Hub, nur mit `BASE`: Aufnahme mit dem Szenario, Szenen, Wiedergabe am Beamer) · `layout` (keine Kopfleiste, Fußleiste ohne Überlappung) · `stable` (ein Tipp verschiebt nichts) · `fit` (alle Szenarien ohne Scrollen, quer und hoch) · `perf` (Bildrate, Speicher) · `monkey` (Zufallsbedienung) · `built` (Offline-Einzeldatei).

Noch offen aus dem Entwurf: WebKit/Safari automatisiert, visuelle Regression gegen Soll-Bilder, akustischer und zeitlicher Originalvergleich, Hardwaretests (Abschnitt 2).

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

| ID | Test | Gerät |
|---|---|---|
| B-01 | PWA installieren, Start im Vollbild, keine Browserleisten | iPad-Zielmodell |
| B-02 | Audio nach dem Einschalt-Tap ohne Verzögerung; Alarmton bei gesperrtem Bildschirm? | iPad |
| B-03 | HTTPS mit lokaler CA, Service Worker aktiv, offline startbar | iPad, Windows |
| B-04 | Kalibrierung: Lineal-Testbild 100 mm horizontal/vertikal ± 0,5 mm | iPad im Gehäuse |
| P-01 | 60 fps bei 6 Kurven + 13 Parametern + Menü offen | iPad |
| P-02 | Eingabelatenz Touch und Netzwerk-Encoder | iPad + ESP32 |

## 3. Abnahme einer Funktion
1. Implementiert und Unit-/Zustandstests grün
2. E2E-Ablauf grün auf WebKit
3. Visueller, akustischer und zeitlicher Vergleich mit dem Original durchgeführt, Abweichungen in VALIDATION_MATRIX eingetragen
4. Fachliche Durchsicht durch eine am corpuls3 eingewiesene Person (RS/NFS)
5. Erst dann Status „Am Originalgerät validiert“

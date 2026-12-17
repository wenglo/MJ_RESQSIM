# CHANGELOG

## [Unreleased]
### Hinzugefügt
- Start aus Startmenü und Taskleiste: `npm run shortcut` (`scripts/install-shortcut.ps1`) legt „RESQSIM“ und „RESQSIM beenden“ mit MJ-Symbol (`scripts/resqsim.ico`) an. Das Startskript öffnet nur die Zentrale, wenn RESQSIM schon läuft, zeigt Fehler als Meldungsfenster und baut die Weboberfläche nur noch bei Änderungen (`scripts/build-web.mjs`, Stempel in `dist/web`) – der Start ohne Änderungen spart den Bau
- Start räumt Reste eines früheren Laufs auf (Fenster mit X geschlossen, Absturz): hängender Hub, MediaMTX, Tunnel und Aufnahme-ffmpeg – nur Prozesse von RESQSIM, erkannt an Datenordner bzw. Port (`scripts/cleanup-resqsim.ps1`, auch von „RESQSIM beenden“ genutzt; vorher beendete das alle MediaMTX/cloudflared des Laptops). „RESQSIM beenden“ ist damit nicht mehr nötig
- Startmenü-Eintrag automatisch: der Start legt „RESQSIM“ an bzw. richtet ihn auf den aktuellen Ordner aus (`install-shortcut.ps1 -IfMissing`) – andere Benutzer und Laptops brauchen nur einmal `RESQSIM_starten.cmd`; nach `-Remove` nicht mehr. README: Anleitung „Einrichten auf einem Laptop“
- Zentrale: **Lageplan** statt Startklar-Kacheln und vier Bereichen nebeneinander – der Aufbau (Trainingsraum · Zentrale & Netz · Instruktion & Publikum) mit einer Karte je Komponente, der Zentrale (dieser Laptop) als Rahmen um den RESQSIM-Hub, je einer eigenen Leitung zum Hub in den Zustandsfarben, gestapelten Kameras und Mikrofonen; Klick öffnet daneben den passenden Bereich (Geräte verbinden, Kameras, Mikrofone, Netzwerk, Hub, Aufnahme). Neu: Schritt **Patient** mit Abhakliste (Puppe herrichten bzw. Figurant einweisen). Die Startklar-Leiste führt durch alle Schritte; Zustände rein in `apps/center/src/planModel.ts` (Unit-Tests in `apps/center/test`)
- `docs/CHECKLISTE_GERAETETERMIN.md`: Abhakliste für den Abgleich am Original (Screenshots unter den Namen der Suite `screens`, Zeiten, Verhalten, Töne, Ausdrucke) – jede Zeile mit der Simulator-Stelle, die sie belegt
- Browser-Suite `screens`: Bildvergleich des Gerätebildschirms (11 Zustände: Monitor, Hauptmenü, AED, Manuell, Kinderpads, Schrittmacher, NIBD, Trend, Alarm) mit Sollbildern in `e2e/screens/`. Grundlage ist `__still` auf der Geräteseite: eigene Simulation mit fester Zeit und Uhr, daher pixelgenau wiederholbar. Optionaler Abgleich mit lokalen Original-Screenshots (`reference/gan-screenshots/`)
- Szenario „Ballschuss gegen die Brust“ (`c-arrest`): Kinderreanimation, 7 Jahre/20 kg, Commotio cordis mit Kammerflimmern, nach AML II S. 18 (5 initiale Beatmungen, 15:2, Kinderpads, Adrenalin 0,2 mg und Amiodaron 100 mg nach dem 3. Schock); Life-Saver ROSC, Szenario-Saver Asystolie
- Kinder-Klebeelektroden (corPatch easy Pediatric): im Instruktor als „Kinder-Pads“ wählbar, neue automatische Maßnahme „Kinder-Pads am Patienten“. Das Gerät erkennt sie (GAN S. 65) und begrenzt die Energie auf 100 J (S. 83): AED mit „Auto Energie AED Kind“, Manuell mit „Auto Energie Man. Kind“ und Softkeys 50/100 J (Tab. A-23); Wechsel der Elektroden im Einsatz stellt die Energie um
- GitHub Action „Prüfung“ (`.github/workflows/check.yml`): `npm run check` bei jedem Push und Pull Request auf Windows; Browser-Tests von Hand startbar
### Geändert
- `apps/c3-device` in einzelne Apps aufgeteilt (wie in `RESQSIM_overview_v3.drawio`): `apps/monitor` (corpuls3-Gerät, Spiegelung, Abgleich-Blinken), `apps/instructor` (Instruktor, Szenarien, Debriefing), `apps/center` (Zentrale), `apps/audience` (Publikum, Kamera-Seite); gemeinsamer Browser-Code (Steuerprotokoll, Relay, Hub-Verbindung, Streams, Abgleich, Ton, DOM-Helfer, RESQSIM-Logos) im neuen Paket `packages/web-shared`. Apps importieren sich nicht gegenseitig (`pickMime` dafür von `mirror.ts` nach `stream.ts`). Eine `vite.config.ts` im Repo-Ordner baut alle Seiten unter den bisherigen Adressen (`/`, `/monitor`, `/instructor.html`, `/center.html`, `/audience.html`, `/camera.html`); Ausgabe jetzt `dist/monitor` (Offline-Einzeldatei) und `dist/web` (Hub). Browser-Tests unter `e2e/`, README auf Monitor, Instruktor und e2e aufgeteilt.
- Hub: `app.py` (1166 Zeilen) aufgeteilt in `context.py` (gemeinsamer Zustand, Hintergrund-Schleifen), `guard.py` (Zugangsprüfung) und Router unter `routes/` (live, system, recordings, cameras); Routen und Verhalten unverändert
- sim-core: `device.ts` (2596 Zeilen) aufgeteilt; `Device` bleibt die Schnittstelle (öffentliche Methoden unverändert), die Teilsysteme liegen unter `src/device/`: `menus` (Menüs, Softkeys), `dialogs` (Konfiguration, Kontextmenüs), `rekg` (Ruhe- und Langzeit-EKG), `therapy` (Defi, Schrittmacher), `cpr` (Metronom, CPR-Auswertung), `lists` (Listenfenster), `telemetry` (Telemetrie, Bluetooth, webMessage), dazu `types`, `contextMenu` und `util`
- c3-device: Quelltexte in Ordnern: `src/device` (Gerät: main, render, front, panel, printout, audio, ticker), `src/instructor` (Instruktor, Szenarien, Debriefing, Medikamente, PDF), `src/av/camera.ts`; gemeinsam bleiben `src/control.ts` und `src/dom.ts`. Die Szenarien stehen jetzt in `src/instructor/scenarios.ts`
- c3-device: `render.ts` (2020 Zeilen) aufgeteilt; `ScreenRenderer` behält Grundfunktionen und Bildaufbau, die Bereiche liegen unter `src/device/screen/`: `status`, `params`, `curves`, `panels`, `overlays`, dazu `style` (Geometrie, Farben, Schriften)
- Browser-Tests: `finishExercise()` auf der Instruktor-Seite schließt die Übung aus jedem Zustand ab (kein Zustand wandert in den nächsten Abschnitt); die Zusammenfassung von `npm run e2e` listet die fehlgeschlagenen Prüfungen je Suite
- TypeScript: strengere Prüfungen (`noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noImplicitOverride`); ungenutzter Code entfernt
- Instruktor: Dialoge und Toast (`instructor/modal.ts`) sowie Kurven-Vorschaubilder (`instructor/waveImage.ts`) aus `instructor.ts` herausgelöst
- c3-device: `printout.ts` (1335 Zeilen) aufgeteilt: `device/print/paper.ts` (Papier, Raster, Schrift, Kurvenstücke, Seitenaufbau), `device/print/rekg.ts` (Ruhe-EKG-Ausdruck mit Glasgow/HES); `PrinterView` bleibt in `printout.ts`
- `.gitattributes`: Zeilenenden LF, Windows-Skripte (`.cmd`, `.ps1`) CRLF
- Instruktor: Szenario-Editor aus `scenarioUi.ts` herausgelöst (`scenarioEditor.ts`, Zugriff auf die eigenen Szenarien über eine kleine Schnittstelle); `stateLine` nach `scenarioModel.ts`
- sim-core: belegte Werte nur noch an einer Stelle – Wiederholung der Alarmtöne aus `ALARM_SOUND` (GAN Tab. A-12) statt fester Zahlen, Werkseinstellung manuelle Energie aus `DEFAULT_MANUAL_ENERGY_J` (Anhang D), Metronom-Modi aus `METRONOME_MODES`; entfernt: ungenutzte `ctxItems`, `ALL_LEADS`, `REKG_LIMB/REKG_CHEST` und die veraltete Tabelle `SOFTKEYS` (die Belegung steht in `MenuUnit.softkeyLabels`, nach Fotos des Geräts). Test: Alarmtöne der Audio-Engine passen zu Tab. A-12
- GitHub Action: Actions auf Node-24-Versionen (checkout v5, setup-node v5, setup-python v6)
- Doku: `TEST_PLAN.md` mit Ist-Stand (Testebenen, Umfang, alle Browser-Suites); jede Browser-Suite hat eine Kopfzeile mit ihrem Zweck
- Doku: `ARCHITECTURE.md` mit Ist-Stand (Bausteine, Dateien, Abweichungen von der ursprünglichen Empfehlung)
### Behoben
- Öffentlicher Zugang: Legt Cloudflare einen Quick Tunnel nur halb an (cloudflared verbunden, Adresse ohne DNS-Eintrag, über die Edge 530), wartete der Hub 2 Minuten („Öffentliche Adresse wird eingerichtet …“) und gab dann die tote Adresse weiter. Jetzt: nach 90 s ohne DNS-Eintrag automatisch ein neuer Tunnel mit neuer Adresse, höchstens 3 Versuche, danach eine klare Meldung in der Zentrale statt einer toten Adresse. Die DNS-Prüfung fragt direkt bei den zuständigen Nameservern von Cloudflare (merken sich nichts): vorher fragte sie sofort bei 1.1.1.1, deren gemerktes „gibt es nicht“ (60 s) erklärte auch funktionierende Adressen für gescheitert
- Start (`RESQSIM_starten.cmd`) brach mit Node 20.0 erst beim Bauen ab („does not provide an export named 'styleText'“). Das Startskript prüft jetzt die Mindestversion (`engines.node` in `package.json`, ≥ 22.12 für Vite/Rolldown/Vitest; `scripts/check-node.mjs`), holt Node 22 über nvm bzw. winget und nennt sonst klar, was zu tun ist
- Schrittmacher-Intensität nach GAN statt Annahme: 0, dann 10 mA, danach 5-mA-Schritte (Tab. 3-2 „minimal 10 mA, Schrittweite 5 mA“, S. 89, Tab. A-24); vorher 1-mA-Schritte zwischen 0 und 10 mA
- NIBD-Grenzwertalarm nach höchstens 1,5 s (GAN Tab. A-36) statt nach der allgemeinen Verzögerung von 5 s
- Geräteuhr: `clockDate` rechnete bei jedem Aufruf mit `Date.now()` – liefen Simulation und Wanduhr verschieden schnell, verschoben sich Uhrzeiten vergangener Ereignisse (CPR summary: Beginn/Ende beim zweiten Ausdruck eine Minute anders; Test schlug je nach Uhrzeit fehl). Die Uhr wird jetzt beim ersten Takt einmal an die Wanduhr gebunden und läuft mit der Simulationszeit
- Schrittmacher: Jede Bedienung ohne Stimulation (Wechsel in den Modus, Moduswahl bei 0 mA) plante den Eigenrhythmus neu – ein Schlag fiel aus, PP fiel für einige Sekunden auf ≈ 62/min bei HF 72
- HF/PP kurz nach dem Start der Simulation: Ohne Schlaghistorie meldete die Detektion 0 (Asystolie); beim Einschalten direkt nach dem Laden stand ein HF-Wert 0 im Trend. Jetzt „kein Wert“, bis ein volles Messfenster (8 s) vorliegt
- Trendgrafik: Kurvenname und Höchstwert der Skala überdeckten sich, der jüngste Wert überschrieb die Zeitspanne „30 min“
- Debriefing: Das Gesprächsthema „Hypotonie“ galt fest ab sys < 90 mmHg – bei Kindern wurde ein normaler Blutdruck als Hypotonie besprochen. Jetzt nach Alter aus der Alarmkarte (ERC PLS 2021: Neugeborene 60, Säuglinge 70, 1–10 Jahre 70 + 2 × Alter, sonst 90 mmHg)
- Gerät: „Auto Energie AED Kind“ war wirkungslos – das Kind-Kennzeichen des Defibrillators wurde nie gesetzt, Kinder wurden mit der Erwachsenen-Energie (200 J) defibrilliert. Konfiguration „Auto Energie Kind“ (AED und Manuell) ließ bis 200 J zu, laut GAN Tab. 7-15 nur bis 100 J
- Hub, Export: unbekannte Aufnahme ergibt 404 auch ohne installiertes ffmpeg (vorher 409 „ffmpeg nicht gefunden“; GitHub Action rot, weil der Runner kein ffmpeg hat)
- Hub, Relay: scheiterte die Übernahme eines Gerätezustands in die laufende Aufnahme (Platte voll, unbrauchbares Ereignis), brach die Verbindung zum Gerät ab – mitten im Training. Jetzt wird der Fehler protokolliert, das Gerät bleibt verbunden; unbrauchbare Ereignisse werden übergangen
- Hub: Szene mit Start/Ende „inf“ oder NaN schrieb `Infinity` in `session.json` – die Aufnahme ließ sich danach nicht mehr laden (Serverfehler bei jeder Abfrage). Kamera-Abgleich mit `Infinity` gab 500. Beides jetzt 400
- Hub, Kameras: ein ungültiger ONVIF-Port (Text, 0, über 65535) gab einen Serverfehler bzw. wurde ungeprüft verwendet; jetzt 400 mit Hinweis. Blitz-Abgleich mit ungültiger Dauer nimmt 10 s
- Hub: Löschen eines Exports mit ungültiger Aufnahme-Kennung gab einen Serverfehler (500) statt 400; Test für ungültige Kennungen in der Aufnahme-API
- Hub, Export: eine unbekannte Tonspur in der Auswahl des Clients brach den Export mit leerer Fehlermeldung ab (`StopIteration`); jetzt zählen nur Spuren der Aufnahme. Neue Tests für den Export (Auftrag, Wahl der Spurteile, Filtergraph)
- Szenarien „Druck hinter dem Brustbein“, „Langsamer Puls und Schwäche“, „Herzrasen an der Bushaltestelle“: „Pads geklebt“ war nicht mit dem Gerät gekoppelt – geklebte Pads hakten die Maßnahme nicht ab. Test: Pads, Sensoren, 12-Kanal-EKG und Kapnografie sind in allen Szenarien gekoppelt
- Szenarien „Wespenstich beim Kaffee“, „Krampfanfall im Wohnzimmer“, „Krampfanfall in der Schwangerschaft“: Ein höheres Team musste beide Alternativen geben (Adrenalin-Autoinjektor AML I **und** 0,5 mg i.m. AML II bzw. Diazepam rektal **und** Midazolam i.v.) – entgegen „keine Wiederholung“ (AML I S. 7, 12). Neue Obergrenze `bis` je Maßnahme: die AML-I-Alternative entfällt, sobald die Stufe der AML-II-Gabe mitspielt; im Editor als „nur NFS“, „NFS–NKA“, „nur NKA“ wählbar. „Ausschlag nach dem Kindergeburtstag“ (8 Jahre): für NKA Adrenalin 0,3 mg i.m. nach AML II S. 14 statt Autoinjektor. Test: keine doppelte Gabe einer Wirkstoffgruppe je Phase und Stufe
- Szenario „Heißer Tee vom Tisch gezogen“ (Kleinkind, 2 Jahre): erwartete Paracetamol Supp. gegen Schmerzen. Laut AML I (S. 11) nur bei Fieber mit Krampfanfall; Analgesie i.v. erst ab dem 6. vLJ (AML II S. 22). Jetzt: Schmerz kindgerecht erheben und ohne Arzneimittel lindern. Neuer Test prüft in allen Szenarien Altersgrenzen und Indikationen der AML (Paracetamol Supp., Venenzugang/i.v. ab 6, ASS/Urapidil/Methoxyfluran ab 18, Erwachsenendosen ab 14, Berodualin)
- Instruktor, Szenario-Startseite: Nach dem Antippen eines Szenarios standen bis zu 500 ms die Bibliothek bzw. die unverdichtete Ablaufliste mit Scrollbalken da, danach sprang die Seite um. Ursache: Umschalten und Einpassen liefen erst im nächsten Animationsbild, das der Browser im Hintergrund drosselt. Die Startseite wird jetzt sofort umgeschaltet und eingepasst; die Browser-Suite „fit“ misst direkt nach dem Antippen
- Hub-Tests (`test_access`) liefen nur, wenn vorher `npm run build:web` gelaufen war – in der GitHub Action (frischer Checkout) schlugen 7 Tests mit 404 fehl. Die Tests nehmen jetzt die Seiten aus den Quellen

## [0.1.0] – 2026-12-16
Erster zusammengefasster Stand (Git-Tag `v0.1.0`).

### Hinzugefügt
- Phase 1.1 Referenzanalyse corpuls3: `DEVICE_REFERENCE.md`, `MENU_TREE.md`, `reference/ALARM_CATALOG.md`
- `REQUIREMENTS.md`, `VALIDATION_MATRIX.md` (102 Anforderungen)
- `ARCHITECTURE.md` (Empfehlung: TypeScript-Monorepo, Canvas 640 × 480, lokaler Node-Server, iPad- und Hardwarekonzept)
- `OPEN_QUESTIONS.md`, `TEST_PLAN.md`, `PROJECT_STATE.md` inkl. Entwicklungsplan M0–M8
- Monorepo mit `packages/sim-core` und `apps/c3-device`: Simulationskern, Renderer nach Original-Screenshots, Audio, Instruktor-/Testoberfläche
- Instruktor-App mit Szenariotraining (mitgelieferte Bibliothek, Startseite, Ablauf, erwartete Maßnahmen nach Team RS/NFS/NKA/NKV, Medikamentenwirkung), Debriefing und Protokoll (PDF)
- `apps/resqsim-hub`: Server für den Einsatz mit Relay, Zentrale, Publikumsansicht, Kameras, Aufnahme, Export und Cloudflare-Tunnel
- Lint: ESLint (typescript-eslint) für TypeScript/JavaScript, Ruff für den Hub; `npm run check` prüft Typen, Lint und alle Unit-Tests (auch Python)
- `CLAUDE.md` mit Aufbau, Befehlen und Projektregeln; Projekt-Skills für Claude Code unter `.claude/skills` (Fertig-Prüfung, Medizin-Check, Szenario erstellen)

### Geändert
- Dunkles Farbschema: NIBD-Panel und alle blauen Menüflächen (Meldungszeile, Code-Eingabe, Dialogtitel, Übersichten, R-EKG-Leiste) im Cyan der Softkey-Leiste; Schrift dort und in der Leiste schwarz
- Softkey-Leiste in AED/Manuell/Schrittmacher (rot/grün) auch im dunklen Farbschema mit weißer Schrift
- Alarm quittieren: keine Meldung in der Meldungszeile (auch nicht „Alarm nicht quittierbar“); mit dem letzten Alarm schließt sich die Alarmhistorie
- Instruktor-Fußleiste zeigt nur noch den Gerätezustand, keine Alarme
- Ein/Aus wirkt auch während der Code-Eingabe für den manuellen Modus
- AED: [Abbr.] startet das Tortendiagramm nur, wenn Analyse/Laden abgebrochen wurde oder der CPR-Zyklus schon läuft
- [Analyse] und [Laden] wechseln nicht mehr den Modus – nur die Tasten AED und Manuell
- Alarmunterdrückung (Alarm lang): unterdrückt alle Alarme (Ton, Drehrad-Leuchte, Alarmmeldung, Alarmfarbe der Felder); Anzeige „Alarm unterdrückt: … s“ mit durchgestrichenem Dreieck in der Statuszeile (Foto Mattsee), Schrift passt vor die Uhr, keine Meldung unten
- Medikamentenwirkung auch in der freien Übung (bisher nur im laufenden Szenario)
- Herstellerunterlagen und Rohaufnahmen liegen nur noch unter `reference/` (nicht im Git); `.gitignore` bereinigt
- Vite-Konfiguration nutzt `import.meta.dirname` statt `__dirname` (keine Warnung mehr bei Tests und Build)

### Behoben
- Hub: Hintergrund-Tasks (Export, Aufnahme fertigstellen, Tunnel-Ansage) halten eine Referenz und können nicht mehr vom Garbage Collector abgeräumt werden
- Hub: MediaMTX-Neustart ließ jedes Mal einen Log-Datei-Handle offen
- Browser-Test „scenario“: Nach dem Adrenalin-Test in der freien Übung wird die Übung abgeschlossen. Vorher begann die Bibliothek mit Tachykardie, und „Gerät vor dem Start unverändert“ schlug fehl. Zusätzlich wird jetzt geprüft, dass „Übung abschließen“ die Medikamentenwirkung zurücksetzt

# Checkliste Gerätetermin – Abgleich am Original-corpuls3 (M8)

Stand: 2026-12-22. Zum Ausdrucken und Abhaken am Mattseer Gerät. Jede Zeile nennt, **was** am Gerät zu tun ist,
**was** festgehalten wird und **welche Stelle** im Simulator damit belegt oder korrigiert wird (`ANNAHME` im Code).
Nach dem Termin: Ergebnisse in die genannten Stellen übernehmen, `ANNAHME` durch die Quelle („Gerät Mattsee, Datum“) ersetzen,
Regressionstest dazu.

## 0. Vorbereitung

- [ ] Gerät außer Dienst verfügbar (Q-033), Akkus voll, Papier eingelegt, CF-Karte mit ≥ 50 MB frei
- [ ] BETREIBER-Code der Dienststelle (Werkseinstellung 2-2-2-2, GAN S. 175) und Code MAN. DEFI
- [ ] Patientensimulator bzw. EKG-Simulator mit einstellbarer HF; SpO₂-Simulator, falls vorhanden
- [ ] Übungselektroden **corPatch easy Erwachsene und Pediatric** (für die Elektrodenerkennung)
- [ ] NIBD-Manschette Erwachsene, Stoppuhr (Handy), Stativ, Video mit Ton (60 fps), leiser Raum
- [ ] Zuerst Hauptmenü ► System ► Info fotografieren (alle Seiten): Softwareversion, Optionen (Q-001, Q-003); Typenschilder (Q-002)

## 1. Screenshots für den automatischen Bildvergleich

Mit **Drucken lang (≥ 3 s)** auf die CF-Karte, danach mit corpuls.manager auslesen. Die Dateien unter genau diesen Namen nach
`reference/gan-screenshots/` legen (nie committen). `npm run e2e -- screens` misst dann die Abweichung jedes Simulatorbilds zum
Original und schreibt Differenzbilder nach `e2e/out/screens/`.

| Datei | Zustand am Gerät |
|---|---|
| [ ] `monitor-ansicht1.png` | eingeschaltet, Monitor, Ansicht 1, Sinusrhythmus 72/min, SpO₂ angelegt |
| [ ] `hauptmenue.png` | wie oben, Drehrad gedrückt (Hauptmenü offen, „Alarme“ markiert) |
| [ ] `aed-pads-lose.png` | Taste AED ohne angelegte Elektroden |
| [ ] `aed.png` | Taste AED mit corPatch Erwachsene am Simulator |
| [ ] `aed-kinderpads.png` | Taste AED mit **corPatch Pediatric** |
| [ ] `manuell.png` | Taste Manuell (nach Code), corPatch Erwachsene |
| [ ] `manuell-kinderpads.png` | Taste Manuell mit **corPatch Pediatric** |
| [ ] `schrittmacher.png` | Taste Schrittmacher, Platzierungsbild mit OK geschlossen |
| [ ] `nibd.png` | Monitor, Softkey NIBD (NIBD-Fenster) |
| [ ] `trend.png` | Monitor, Softkey Trend (Trendgrafik) |
| [ ] `alarm-tachykardie.png` | HF 165/min am Simulator, Alarm „HF > 140/min“ aktiv |
| [ ] `alarmhistorie.png` | wie oben, dann einmal Taste Alarm (Alarmhistorie offen) |
| [ ] `alarm-kammerflimmern.png` | Kammerflimmern am Simulator, Alarm „VT/VF möglich“ aktiv |
| [ ] `invertiert.png` | Monitor, Taste Monitor lang (≥ 3 s): Farben invertiert |
| [ ] `ansichten-liste.png` | Monitor, Softkey Ansichten zweimal kurz hintereinander (Liste offen, zweiter Eintrag markiert) |
| [ ] `ansicht2.png` | Monitor, Ansicht 2 gewählt (Liste nach 2 s zu) |
| [ ] `lz-ekg.png` | Monitor, Softkey LZ-EKG |
| [ ] `rekg-start.png` | Monitor, Softkey R-EKG (Vorschau vor dem Start, Brustwandableitungen ohne Signal) |
| [ ] `einsatz.png` | Monitor, Taste Einsatz lang (Einsatz-Übersicht) |
| [ ] `ereignisse.png` | Monitor, Taste Ereignis lang (Liste „Manuelles Ereignis hinzufügen“) |
| [ ] `dialog-alarmgrenzen.png` | Hauptmenü ► Alarme ► Grenzen |
| [ ] `dialog-ekg.png` | Hauptmenü ► EKG ► Einstellungen |
| [ ] `dialog-oximetrie.png` | Hauptmenü ► Oximetrie ► Einstellungen (**Layout ANNAHME**, `config.ts`) |
| [ ] `dialog-co2.png` | Hauptmenü ► CO2 ► Einstellungen (**Layout ANNAHME**) |
| [ ] `dialog-nibd.png` | Hauptmenü ► NIBD ► Einstellungen |
| [ ] `dialog-defi.png` | Hauptmenü ► Defi ► Einstellungen (**Layout ANNAHME**) |
| [ ] `dialog-system.png` | Hauptmenü ► System ► Einstellungen (**Layout ANNAHME**) |
| [ ] `dialog-patient.png` | Hauptmenü ► Patient ► Einstellungen (**Layout ANNAHME**) |
| [ ] `manuell-code.png` | Taste Manuell ohne vorherige Code-Eingabe (Code-Eingabe offen) |
| [ ] `manuell-sync.png` | Manuell, Softkey Sync |
| [ ] `manuell-schockbereit.png` | Manuell 200 J, Taste Laden, Gerät schockbereit |
| [ ] `aed-schock-empfohlen.png` | AED, Kammerflimmern am Simulator, Taste Analyse: nach der Analyse „Schock abgeben“ |
| [ ] `schrittmacher-modus.png` | Schrittmacher, Platzierungsbild mit OK geschlossen, Softkey Modus (FIX/DEMAND/OVR) |

Dazu die übrigen Ansichten aus R-01 (OPEN_QUESTIONS B): Untermenüs des Hauptmenüs, Trend-Tabelle, R-EKG-Ergebnis, Nacht, Sperre.

## 2. Zeiten (Video, Stoppuhr)

| | Messen | Simulator |
|---|---|---|
| [ ] | Hochfahren über Ein/Aus bis Monitorbild; über AED bzw. Manuell | `device.ts` Hochfahrzeit (6 s bzw. 3,5 s) |
| [ ] | Ausschalten: Dauer des Bildschirms „Shutdown…“ | `profile.ts` `shutdownMs` (3 s) |
| [ ] | Anzeigedauer einer Hinweismeldung (z. B. „Therapieelektroden lose“) | `profile.ts` `messageMs` (3 s) |
| [ ] | Taste Home halten: ab wann wirkt das Halten | `profile.ts` `homeHoldMs` (3 s) |
| [ ] | NIBD Erwachsene: Start → Ende Aufpumpen → Ergebnis (3 Messungen); Initialdruck der ersten Messung ablesen | `monitor.ts` `NIBD_RATES`: Aufpumpen 12 mmHg/s aus `NIBD.m4a` (13,2 s, bei 160 mmHg angenommen), Ablassen 6 mmHg/s (ANNAHME) |
| [ ] | NIBD: Initialdruck der zweiten Messung nach einer ersten mit sys 120 | `monitor.ts` Initialdruck sys + 30 mmHg (Empfehlung GAN Kap. 6.8.3; Rundung ANNAHME) |
| [ ] | CO₂ angeschlossen, Atmung am Simulator stoppen: Zeit bis „CO2-Apnoe“ | `alarms.ts` `ALARM_DELAY_S.apnea` (20 s) |
| [ ] | AED: Analyse-Taste → Ergebnisansage (VF und Sinusrhythmus) | `therapy.ts` Analyse 8 s (Training: 8–12 s) |

## 3. Verhalten

| | Am Gerät ausprobieren | Simulator |
|---|---|---|
| [ ] | **Elektrodenerkennung:** corPatch Pediatric stecken – AED-Energie? Manuell: Softkeys 50/100 J? Drehrad über 100 J möglich? | `device.ts` `syncPadsType`, `menus.ts` Softkeys |
| [ ] | Elektroden während „Schockbereit“ tauschen (Erw. → Pediatric): interne Entladung? Welche Energie danach? | `device.ts` `syncPadsType` (ANNAHME) |
| [ ] | Manuell, schockbereit: Energie am Drehrad ändern – entlädt das Gerät? | `device.ts` Drehrad (ANNAHME) |
| [ ] | Alarme ► Auto. Grenzen bei HF 80, SpO₂ 97, PP 80, etCO₂ 38, AF 14, NIBD 120/80: alle Grenzen notieren (Foto) | `alarms.ts` Auto. Grenzen (Faktoren ANNAHME) |
| [ ] | „Alarm AUS“: Wie sieht „nicht konfiguriert“ im Konfigurationsdialog aus? (Werte perm., 15–120 s und Voraussetzung sind laut GAN Tab. 7-17/Kap. 7.4.6 umgesetzt) | `config.ts` `alarmOffS` („--“ ANNAHME) |
| [ ] | Sensor nach dem Einschalten anschließen (z. B. CO₂): an welcher Stelle erscheint die Kurve? | `device.ts` automatische Kurve (ANNAHME) |
| [ ] | Nur Elektrode N lösen: Ableitungen sichtbar oder „Elektrode lose“? | `monitor.ts` (ANNAHME) |
| [ ] | Metronom „kontinuierlich“: Beatmungssignal alle 6 s? | `cpr.ts` (ANNAHME 10/min) |
| [ ] | Drucker ► CPR summary nach 2 min HLW: Ausdruck fotografieren | `cpr.ts` Inhalt (ANNAHME) |
| [ ] | Zugangscode SCHRITTM.: wird beim Start des Schrittmachers ein Code verlangt? | `types.ts` Zugangscodes |
| [ ] | NIBD bei sys über dem Initialdruck (Simulator 220): wird nachgepumpt, auf welchen Druck? | `monitor.ts` Nachpumpen (ANNAHME) |
| [ ] | Kontextmenü HF: Position der Zeile VT/VF-Alarm | `contextMenu.ts` (ANNAHME) |
| [ ] | Absolute Arrhythmie am Simulator: angezeigte HF über 1 min mitschreiben | `physio.ts` HF-Mittelung (ANNAHME „ausgewählt“) |
| [ ] | SpO₂-Simulator mit sinkendem Perfusionsindex: ab welchem PI erscheint „Oxi: niedrige Perfusion“? | `monitor.ts` Schwelle PI (ANNAHME 0,3 %) |
| [ ] | NIBD bei Schock (sys < 50 mmHg am Simulator): Ergebnis oder Fehlermeldung? | `monitor.ts` kleine Oszillationen (ANNAHME) |
| [ ] | Hauptmenü ► NIBD ► Test: Ablauf und Anzeige fotografieren | `monitor.ts` NIBD-Funktionstest (ANNAHME) |
| [ ] | IBD angeschlossen: Auto. Grenzen notieren (wie bei HF ±20/25 %?) | `alarms.ts` IBD-Auto-Grenzen (ANNAHME) |
| [ ] | IBD-Kabel lösen: Meldung und Kurve | `monitor.ts` IBD-Kabel lose (ANNAHME) |
| [ ] | Einsatz-Übersicht ► LZ-EKG: wie weit zurück ist das Langzeit-EKG eines langen Einsatzes abrufbar? | `physio.ts` Historie (ANNAHME 4 h) |
| [ ] | Patient ► Daten: Startwerte für Größe/Gewicht beim neuen Einsatz | `lists.ts` Startwert (ANNAHME typischer Erwachsener) |
| [ ] | Telemetrie bzw. Bluetooth: Dauer bis „verbunden“, Liste bei [Scan], Inhalt der Bluetooth-Seite | `comms.ts`, `telemetry.ts` (ANNAHME) |
| [ ] | Texteingabe (Patienten-ID, Ans. bearb.): verfügbare Zeichen, auch Ziffern? | `comms.ts` Zeichenvorrat (ANNAHME Ziffern) |
| [ ] | HLW mit Feedback-Sensor bei zu tiefer Kompression: Druckkurve und Anzeige | `physio.ts` Kompressionstiefe (ANNAHME linear, max. 120 %) |
| [ ] | R-EKG mit Linksherzhypertrophie (falls Simulator das kann): Befundtext und LVH-Wert | `rekgAnalysis.ts` LVH-Score (ANNAHME) |

Drehrad und Bedienung (OPEN_QUESTIONS C): V-MENU-01…03, V-SK-01, V-ENC-01 (Beschleunigung, Anschlag oder Umlauf), V-WAVE-01.

## 4. Töne (Aufnahme 30 cm, R-03)

- [ ] Metronom (Erwachsene 30:2, Kind 15:2, kontinuierlich) – `audio.ts` (nicht aufgenommen)
- [ ] Alarm niedriger Priorität (z. B. Papier prüfen) – `audio.ts` `low` (nach GAN Tab. A-12, noch nicht aufgenommen)
- [ ] Hochladeton, Bereitton, Diskonnektion, Tastenton
- [ ] Ton, der im Video nicht hörbar war – `audio.ts` (ANNAHME, Zeile mit „im Video nicht hörbar“)

## 5. Ausdrucke (Scan 600 dpi, R-08)

- [ ] Protokoll eines kurzen Einsatzes mit Schock: Schreibweise der Platzhalter, Impedanz, abgegebene Energie – `journal.ts`
- [ ] Länge zwischen zwei Faltmarken, Vorschub gespeicherter Daten – `print/paper.ts` (200 mm, 50 mm/s)
- [ ] R-EKG-Ausdruck: Seitennummern – `print/rekg.ts`

## 6. Darstellung (Fotos frontal, falls kein Screenshot möglich)

- [ ] Trendgrafik: Lage von Kurvenname, Skala und Zeitspanne – `screen/panels.ts` (ANNAHME)
- [ ] Wortlaut der Modusanzeige im AED und Manuell – `render.ts`
- [ ] NIBD-Kurve: Skala bei 120/80 – `screen/curves.ts`
- [ ] Farben IBD je Messort, Nachtmodus (laut GAN S. 42 invertiert für Nachtsichtgeräte, Farbwerte ANNAHME), gesperrte Tasten – `screen/params.ts`, `screen/style.ts`
- [ ] Farbe eines Alarms niedriger Priorität (blau oder gelb?) – `alarms.ts` (ANNAHME Blau wie Gelb)
- [ ] Beschriftung der Defi-Tastatur (deutsch: „Manuell“/„Laden“ oder englisch) – `front.ts` (ANNAHME deutsch, Q-005)

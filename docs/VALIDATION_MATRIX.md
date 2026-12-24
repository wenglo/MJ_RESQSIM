# VALIDATION_MATRIX – Anforderungs- und Validierungsmatrix corpuls3

Stand: 2026-12-24 (Status und Tests mit Code und Testdateien abgeglichen) · SW-Bezug vorläufig **4.3 (GAN)** bis zur Klärung von Q-001.

Statuskategorien: Nicht analysiert → Analysiert → Spezifiziert → In Entwicklung → Implementiert → Getestet → **Am Originalgerät validiert**. Eine Funktion gilt erst nach dem letzten Status als originalgetreu.

Spalte „Impl.“ = Status. **Getestet** heißt: Mindestens ein benannter automatischer Test prüft den Kern der Funktion, nicht jede Einzelheit. Tests ohne Zusatz liegen in `packages/sim-core/test`, „Suite“ meint eine Browser-Suite in `e2e/suites`. Am Original validiert ist noch nichts (Termin nach [CHECKLISTE_GERAETETERMIN.md](CHECKLISTE_GERAETETERMIN.md)).

| ID | Bereich | Funktion | SW | Referenz | Erwartetes Originalverhalten | Simulationsverhalten | Impl. | Test | Abweichungen | Offene Fragen | Verifikationsbedarf |
|---|---|---|---|---|---|---|---|---|---|---|---|
| GEN-001 | Allgemein | Referenzgerät festgelegt (Variante, SW, Optionen, Konfig) | 4.3* | OPEN_QUESTIONS A | Gerät eindeutig identifiziert | Fotos, Videos und Töne des Geräts Mattsee eingearbeitet; Version, Variante und Optionen offen | In Entwicklung | – | – | Q-001..Q-006 | ja (Original) |
| GEN-002 | Allgemein | Simulationskennzeichnung dauerhaft sichtbar, ohne Originalbereich zu verdecken | 4.3* | Masterprompt §3 | einzige zulässige Abweichung | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – | Position mit Gehäuse abstimmen | Zielhardware |
| GEN-003 | Allgemein | Offline-Betrieb ohne Internet | 4.3* | Masterprompt §8 | alle Assets lokal | Offline-Einzeldatei `dist/monitor`; im Einsatz über den Hub im lokalen Netz | Getestet | Suite `built` | – |  | Zielhardware |
| DSP-001 | Display | Logische Auflösung 640×480, 4:3 | 4.3* | GAN S.309 Tab. A-13 | VGA | siehe Code (sim-core / monitor) | Getestet | Suite `screens` | – |  | ja (Original) |
| DSP-002 | Display | Physische Größe 171×128 mm (kalibrierbar) | 4.3* | GAN S.309 | sichtbarer Bereich | – | Analysiert | – | – | Q-012 | ja (Original) |
| DSP-003 | Display | Grundaufbau: Status-/Alarmzeile, Parameter, Kurven, Nachricht, Softkeys | 4.3* | GAN S.39 Bild 4-2 | 5 Zonen | siehe Code (sim-core / monitor) | Getestet | Suite `screens` | – | Pixelmaße aus R-01 | ja (Original) |
| DSP-004 | Display | Parameterbereich horizontal / horizontal+vertikal | 4.3* | GAN S.41 Bild 4-3 | Modus konfigurierbar | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| DSP-005 | Display | Farbschemata Standard / Invertiert / Nacht | 4.3* | GAN S.41–42 | Monitor lang = invertieren | siehe Code (sim-core / monitor) | Implementiert | Suite `screens` (Standard, Invertiert) | Nachtmodus: Farbwerte `ANNAHME` | Farben aus R-01 | ja (Original) |
| DSP-006 | Display | Status-/Alarmzeile: Name, Uhrzeit/Einsatzzeit im 5-s-Wechsel, Telemetrie, Akku/Restlaufzeit, Modulstatus | 4.3* | GAN S.39 | 5-s-Wechsel | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| DSP-007 | Display | Modulverbindungssymbole (8 Zustände, Blinken beim Verbinden) | 4.3* | GAN S.39–40 Tab. 4-2 | siehe Tabelle | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – | R-05 | ja (Original) |
| DSP-008 | Display | Bis zu 6 Kurven, 13 Parameter | 4.3* | GAN S.40, SW31 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| DSP-009 | Display | Vital View Big4/Big6/Big8 | 4.3* | SW31 Ansichten | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – | Darstellung R-01 | ja (Original) |
| DSP-010 | Display | Startbildschirm / Hochfahren | 4.3* | GAN S.47 | nicht dokumentiert | Ein- und Ausschaltbildschirm nach Fotos Mattsee | Implementiert | – | Dauer `ANNAHME` | V-BOOT-01, R-02 | ja (Original) |
| DSP-011 | Display | Schriftarten und Ziffern pixelgenau | 4.3* | Masterprompt §10 | – | DejaVu Sans eingebettet (`assets/fonts.ts`) | Implementiert | Suite `screens` | – | – | ja (Original) |
| INP-001 | Bedienung | Taste Alarm: kurz Historie/bestätigen, lang (3 s) Unterdrückung | 4.3* | GAN S.38, 30 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-002 | Bedienung | Taste Ereignis: kurz Ereignis, lang Ereignisliste | 4.3* | GAN S.38, 198 | „Ereignis aufgezeichnet“ | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-003 | Bedienung | Taste Ein/Aus inkl. Sicherheitsabfrage (10 s Timeout), Notaus ≥ 8 s | 4.3* | GAN S.47–49 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-004 | Bedienung | AED-Taste (auch Einschalten) | 4.3* | GAN S.37, 47 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-005 | Bedienung | Analyse-Taste | 4.3* | GAN S.37 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-006 | Bedienung | Manuell/Energie-Taste (auch Einschalten, reaktiviert Drehrad-Energiewahl) | 4.3* | GAN S.37, 80 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – | Q-005 | ja (Original) |
| INP-007 | Bedienung | Laden-Taste | 4.3* | GAN S.37 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-008 | Bedienung | Schock-Taste halten bis Abgabe | 4.3* | GAN S.74 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| INP-009 | Bedienung | Monitor-Taste kurz/lang | 4.3* | GAN S.37, 41 | lang = Farben | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| INP-010 | Bedienung | Pacer-Taste (ggf. PIN) | 4.3* | GAN S.37, 85 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| INP-011 | Bedienung | Einsatz-Taste kurz Protokoll / lang Übersicht | 4.3* | GAN S.37 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – | Q-010 | ja (Original) |
| INP-012 | Bedienung | Zurück-Taste | 4.3* | GAN S.38 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-013 | Bedienung | Home-Taste kurz / halten = Eingabesperre | 4.3* | GAN S.38 | Paddles ausgenommen | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| INP-014 | Bedienung | Drucken kurz Echtzeit/Abbruch, lang Screenshot | 4.3* | GAN S.38, 204 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| INP-015 | Bedienung | 7 Softkeys kontextabhängig | 4.3* | GAN S.38 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `system.test` | – | V-SK-01 | ja (Original) |
| INP-016 | Bedienung | Dreh-/Drückrad: Navigation, Werte, Bestätigung, Wertebereiche | 4.3* | GAN S.37, 51–53 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `system.test` | – | V-ENC-01, V-MENU-01 | ja (Original) |
| INP-017 | Bedienung | Kein Touch beim corpuls3 (nur 3T) | 4.3* | GAN S.43 | – | – | Analysiert | – | – | Q-002 | ja (Original) |
| INP-018 | Bedienung | Schockpaddle-Tasten (Laden, Analyse, Schock, Energie ±) | 4.3* | GAN S.75–76, 81 | – | Paddles als Elektrodentyp wählbar, Schock-Taste der Monitoreinheit dann gesperrt | Analysiert | – | Tasten an den Paddles fehlen |  | ja (Original) |
| INP-019 | Bedienung | Eingabearchitektur für physische Bedienelemente | 4.3* | Masterprompt §9 | source-Abstraktion | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | Zielhardware |
| MEN-001 | Menü | Hauptmenü 13 Einträge in Originalreihenfolge | 4.3* | GAN S.52 Bild 4-17 | – | siehe Code (sim-core / monitor) | Getestet | `system.test` | – |  | ja (Original) |
| MEN-002 | Menü | Untermenüs Ebene 2 vollständig | 4.3* | SW31, GAN | MENU_TREE §2 | siehe Code (sim-core / monitor) | Getestet | `system.test` | – | V-MENU-02/03 | ja (Original) |
| MEN-003 | Menü | Konfigurationsdialoge mit Reitern, OK/Abbr. | 4.3* | GAN S.53 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `system.test` | Layout Oximetrie, CO2, Defi, System, Patient `ANNAHME` | Felder Ebene 3 | ja (Original) |
| MEN-004 | Menü | Parameter-/Kurvenkontextmenüs | 4.3* | GAN S.51–52 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `system.test` | – |  | ja (Original) |
| MEN-005 | Menü | Softkey-Kontextmenüs QRS/PT, Ansichten, Trend, Metronom | 4.3* | GAN S.50 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| MEN-006 | Menü | Anwenderebenen und PIN-Anmeldung | 4.3* | GAN S.176 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – | Q-006 | ja (Original) |
| MEN-007 | Menü | Einstellungen gelten nur für den Einsatz ohne Speicherrecht | 4.3* | GAN S.31, SW31 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| MEN-008 | Menü | Bildschirmtastatur (ab 4.1) | 4.3* | GAN S.44 | – | – | Analysiert | – | – | Q-001 | ja (Original) |
| MOD-001 | Module | Drei logische Module mit eigenem Akku, Ein/Aus, LEDs | 4.3* | GAN S.9 ff. | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| MOD-002 | Module | Kompakt / teilmodular / modular, IR ↔ Funk | 4.3* | GAN S.9–11 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| MOD-003 | Module | Pairing / Ad-hoc | 4.3* | GAN S.11–12 | – | Menüpunkt Pairing mit Meldung (`device/menus.ts`) | Implementiert | – | Ablauf vereinfacht |  | ja (Original) |
| MOD-004 | Module | Verbindungsabbruch, „Defibrillator n.v.“, „P-Box n.v.“, „Schrittmacher prüfen“ | 4.3* | GAN S.92, Kap.11 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| MOD-005 | Module | P-Box-Display und Multifunktionstaste | 4.3* | GAN S.44–45 | – | – | Analysiert | – | – |  | ja (Original) |
| MOD-006 | Module | Akku-Restlaufzeit, Ladestand, Akku-Alarme | 4.3* | GAN S.32–34 | – | Ladestand je Modul, Restlaufzeit in der Statuszeile, Alarm „Ladestand niedrig“ unter 20 % | Implementiert | – | Ladestand kommt vom Instruktor |  | ja (Original) |
| MON-001 | Monitoring | EKG-Ableitungen 4-pol., DE, II/DE auto | 4.3* | GAN S.108–114 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `medical.test` | – |  | ja (Original) |
| MON-002 | Monitoring | EKG-Farbkodierung Ableitungen | 4.3* | GAN S.109 | – | – | Nicht analysiert | – | – |  | ja (Original) |
| MON-003 | Monitoring | HF-Berechnung und QRS-Ton | 4.3* | GAN S.114 | – | siehe Code (sim-core / monitor) | Getestet | `monitor.test` | – |  | ja (Original) |
| MON-004 | Monitoring | Ruhe-EKG 12-Kanal, Vorschau, Ausdruck 2×6 | 4.3* | GAN S.115–127 | – | Vorschau, Aufzeichnung, Vermessung, Ausdruck (`rekgAnalysis.ts`, `print/rekg.ts`) | Getestet | `core.test`, `rekg.test`, `medical.test`, Suite `rekg` | vereinfachte Auswertung, kein zertifiziertes Verfahren | Q-021 | ja (Original) |
| MON-005 | Monitoring | Langzeit-EKG | 4.3* | GAN S.128–129 | – | LZ-EKG mit Zeitachse, Zoom und Druck | Getestet | `core.test`, `monitor.test` | Historie 4 h `ANNAHME` |  | ja (Original) |
| MON-006 | Monitoring | SpO₂, PP, Pi, Pleth, Sensorzustände | 4.3* | GAN S.130–135 | – | siehe Code (sim-core / monitor) | Getestet | `monitor.test`, `artifacts.test` | – | Q-003 | ja (Original) |
| MON-007 | Monitoring | CO₂, etCO₂, AF, Apnoe | 4.3* | GAN S.136–142 | – | siehe Code (sim-core / monitor) | Getestet | `monitor.test` | Apnoe nach 20 s `ANNAHME` | Q-003 | ja (Original) |
| MON-008 | Monitoring | NIBD Einzel/Intervall, Messablauf, Fehler | 4.3* | GAN S.143–149 | – | siehe Code (sim-core / monitor) | Getestet | `monitor.test`, `core.test` | Ablassgeschwindigkeit `ANNAHME` | Q-003 | ja (Original) |
| MON-009 | Monitoring | IBD P1–P4 | 4.3* | GAN S.150–152 | – | P1–P4 mit Messort, Nullkalibrierung, Skalen und Alarmen | Getestet | `ibp.test` | – | Q-003 | ja (Original) |
| MON-010 | Monitoring | Temperatur T1/T2 | 4.3* | GAN S.153–154 | – | T1/T2, Messbereich 12–50 °C, „T1-Sensor lose“ | Getestet | `artifacts.test` | – | Q-003 | ja (Original) |
| MON-011 | Monitoring | CPR-Feedback primeCPR | 4.3* | GAN S.99–102 | – | Frequenz und Tiefe aus dem CPR-Sensor, CPR summary | Getestet | `core.test`, `monitor.test` | Inhalt der CPR summary `ANNAHME` | Q-003 | ja (Original) |
| MON-012 | Monitoring | Trends grafisch/tabellarisch | 4.3* | GAN S.50, 107 | Auto, 30–480 min | siehe Code (sim-core / monitor) | Getestet | `monitor.test`, `core.test` | Layout der Trendgrafik `ANNAHME` |  | ja (Original) |
| MON-013 | Monitoring | Patientenzustand ≠ Anzeige (Sensor fehlt, Messdauer, Artefakte) | 4.3* | Masterprompt §13 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `monitor.test`, `artifacts.test` | – |  | ja (Original) |
| PHY-001 | Physiologie | Rhythmuskatalog (Sinus … Asystolie, AV-Blöcke, Extrasystolen, Pacer) | 4.3* | Masterprompt §14 | fachlich zu validieren | siehe Code (sim-core / monitor) | Getestet | `medical.test`, `core.test` | – | fachliche Abnahme | ja (Original) |
| PHY-002 | Physiologie | PEA als elektrischer Rhythmus ohne Kreislauf | 4.3* | Masterprompt §14 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| PHY-003 | Physiologie | Konsistenz EKG ↔ Pleth ↔ CO₂ ↔ IBD | 4.3* | Masterprompt §14 | – | siehe Code (sim-core / monitor) | Getestet | `medical.test`, `monitor.test`, `ibp.test` | – |  | ja (Original) |
| PHY-004 | Physiologie | Artefakte (Bewegung, Muskel, Elektrode, CPR, Baseline) | 4.3* | Masterprompt §14 | – | siehe Code (sim-core / monitor) | Getestet | `artifacts.test` | – |  | ja (Original) |
| THR-001 | Therapie | AED-Ablauf mit szenariogesteuertem Analyseergebnis | 4.3* | GAN S.70–76 | 30 s Bereitschaft | siehe Code (sim-core / monitor) | Getestet | `core.test` | Analysedauer 8 s | V-AED-01 | ja (Original) |
| THR-002 | Therapie | AED Autostart-Option, Energiefeineinstellung | 4.3* | GAN S.72 | werksseitig aus | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| THR-003 | Therapie | Manuelle Energie 2,3,4,5,10…200 J | 4.3* | GAN S.315 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| THR-004 | Therapie | Laden ca. 5 s, Bereitton, 30 s Bereitschaft, [Abbr.] intern entladen | 4.3* | GAN S.80 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – | R-02 | ja (Original) |
| THR-005 | Therapie | Sync-Modi Auto Sync / Sync / Async, QRS-Dreiecke | 4.3* | GAN S.78 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| THR-006 | Therapie | CPR-Timer (Start durch Analyse/Laden, Reset), Tortendiagramm 2/3 min | 4.3* | GAN S.72, 79 | ab SW 3.2 | siehe Code (sim-core / monitor) | Getestet | `core.test` | – | Q-001 | ja (Original) |
| THR-007 | Therapie | Erinnerung „Rhythmuskontrolle durchführen“ | 4.3* | GAN S.80 | Option | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| THR-008 | Therapie | Schrittmacher DEMAND/FIX/OVERDRIVE, Grenzwerte, Abfragen | 4.3* | GAN S.85–92 | Start 0 mA/70/min | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| THR-009 | Therapie | Pacer-Spikes grün + Raute, „STIM“ blinkend/stehend | 4.3* | GAN S.86–87 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, Suite `pacer` | – |  | ja (Original) |
| THR-010 | Therapie | Elektrische/mechanische Capture szenariogesteuert | 4.3* | Masterprompt §15 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `medical.test` | – |  | ja (Original) |
| THR-011 | Therapie | Metronom 6 Modi, 100/min, letzte 5 Töne höher | 4.3* | GAN S.93–94 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | Klang `ANNAHME` | R-03 | ja (Original) |
| THR-012 | Therapie | Im Defi-Modus keine physiologischen Alarme | 4.3* | GAN S.30 | – | siehe Code (sim-core / monitor) | Getestet | `core.test` | – |  | ja (Original) |
| THR-013 | Therapie | Elektrodentyp-abhängige Energiebegrenzung | 4.3* | GAN S.65, 315 | – | corPatch Pediatric: höchstens 100 J, Voreinstellung 50 J | Getestet | `core.test` | Verhalten beim Elektrodenwechsel während der Ladung `ANNAHME` |  | ja (Original) |
| ALM-001 | Alarme | 3 Prioritäten, Farben, Ausrufezeichen | 4.3* | GAN S.28–29 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, Suite `screens` | Farbe niedriger Priorität `ANNAHME` |  | ja (Original) |
| ALM-002 | Alarme | Alarmhistorie 256 / 8 sichtbar, Sortierung, rote nicht löschbare | 4.3* | GAN S.29 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `system.test` | – |  | ja (Original) |
| ALM-003 | Alarme | Invertiertes Parameterfeld | 4.3* | GAN S.29 | – | siehe Code (sim-core / monitor) | Getestet | `monitor.test`, Suite `screens` | – |  | ja (Original) |
| ALM-004 | Alarme | Drehrad-Alarmleuchte Farbe/Blinken | 4.3* | GAN S.30, 308 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| ALM-005 | Alarme | Akustik laut Tab. A-12 | 4.3* | GAN S.308 | – | hoch und mittel nach Aufnahme Mattsee, niedrig nach GAN Tab. A-12 | Getestet | `audio.test` (monitor) | – | – | ja (Original) |
| ALM-006 | Alarme | Alarmverzögerungen 5 s / 30 s | 4.3* | GAN S.309 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `artifacts.test` | – |  | ja (Original) |
| ALM-007 | Alarme | Unterdrückung, Covert Mode, Klinik-Modus | 4.3* | GAN S.28, 30 | – | siehe Code (sim-core / monitor) | Implementiert | `core.test` (nur Unterdrückung) | – |  | ja (Original) |
| ALM-008 | Alarme | Alarmkatalog 146 Meldungen | 4.3* | GAN Kap.11.1 | ALARM_CATALOG | physiologische, technische und Systemalarme des Funktionsumfangs (`alarms.ts`) | In Entwicklung | `artifacts.test`, `ibp.test`, `datamgmt.test`, `monitor.test` | nicht alle 146 Meldungen gegengeprüft | Gegenprüfung | ja (Original) |
| ALM-009 | Alarme | Hinweistexte Nachrichtenzeile | 4.3* | GAN Kap.11.3 S.272–286 | – | Hinweise der umgesetzten Abläufe | In Entwicklung | `core.test` | kein vollständiger Abgleich mit Kap. 11.3 |  | ja (Original) |
| AUD-001 | Audio | QRS-/Pulston Ton1–4, Lautstärke, dynamisch | 4.3* | GAN S.50, Anhang D | – | 430 Hz nach Aufnahme Mattsee | Implementiert | – | Ton 1, 3, 4 nicht aufgenommen | R-03 | ja (Original) |
| AUD-002 | Audio | Hochladeton, Bereitton, Tastentöne, Diskonnektionssignal | 4.3* | GAN S.71, Anhang D | – | Tasten-, Lade- und Bereitton nach Aufnahmen | Implementiert | – | Diskonnektion nicht aufgenommen | R-03 | ja (Original) |
| AUD-003 | Audio | Sprachansagen AED/CPR | 4.3* | GAN S.72–76 | – | fünf Ansagen als Geräteaufnahme, sonst männliche Systemstimme | Getestet | `audio.test` (monitor) | – | R-03 | ja (Original) |
| AUD-004 | Audio | iOS-Audiofreischaltung durch Nutzergeste | 4.3* | Masterprompt §17 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | Zielhardware |
| DOC-001 | Dokumentation | Ereignisse, Einsatzprotokoll, Einsatz-Übersicht | 4.3* | GAN Kap.8 | – | siehe Code (sim-core / monitor) | Getestet | `core.test`, `datamgmt.test` | – |  | ja (Original) |
| DOC-002 | Dokumentation | Virtueller Drucker (Echtzeit, Protokoll, Schockprotokoll, R-EKG, Screenshot), Papiermangel | 4.3* | GAN S.161–166, 204 | als Simulation gekennzeichnet | siehe Code (sim-core / monitor) | Getestet | `core.test`, Suite `printouts` | Seitenlänge und Vorschub `ANNAHME` |  | ja (Original) |
| SYS-001 | System | Demo-Modus (Original) nachbilden | 4.3* | GAN S.191 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| SYS-002 | System | Pairing-Menü und -Meldungen | 4.3* | GAN S.12 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| SYS-003 | System | Telemetrie/BT/KVK: Menüs sichtbar, Funktion „nicht verbunden“ | 4.3* | GAN Kap.9 | – | Telemetrie, Bluetooth und webMessage mit Funktion laut GAN (`comms.ts`, Entscheidung 2026-12-10); KVK und ECGmax ohne Lizenz | Getestet | `datamgmt.test` | Aufbauzeiten `ANNAHME` | – | ja (Original) |
| CFG-001 | Konfiguration | Werkseinstellungen Anhang D als Default-Profil | 4.3* | GAN S.296–305 | – | siehe Code (sim-core / monitor) | Implementiert | kein eigener Test zugeordnet | – |  | ja (Original) |
| CFG-002 | Konfiguration | Betreiberkonfiguration Mattsee | 4.3* | – | – | Ansichten, Alarmgrenzen, Alarm AUS, NIBD-Initialdruck und Code MAN. DEFI nach Fotos | In Entwicklung | `core.test` | übrige Dialoge offen | Q-004 | ja (Original) |
| CFG-003 | Konfiguration | Kalibrierung Display/Gehäuse | 4.3* | Masterprompt §9 | – | – | Spezifiziert | – | – | Q-012 | Zielhardware |
| PLT-001 | Plattform | Safari iPadOS, Edge/Chrome/Firefox Windows | 4.3* | Masterprompt §7 | – | drei Testrunden am iPad (bis 2026-12-18) | In Entwicklung | Browser-Suites (nur Chrome) | Safari nicht automatisiert; Umbau vom 2026-12-23 am iPad nicht dokumentiert geprüft |  | Zielhardware |
| PLT-002 | Plattform | PWA Vollbild, Guided Access, Rotation gesperrt | 4.3* | Masterprompt §7 | – | Vollbild beim ersten Antippen, Bildschirm bleibt wach, Zoom gesperrt | Implementiert | `fullscreen.test`, `wake.test` (web-shared), Suite `fit` | kein Service Worker; Geführter Zugriff wird am iPad eingestellt |  | Zielhardware |
| PLT-003 | Plattform | 60 fps Kurven, mehrstündiger Betrieb | 4.3* | Masterprompt §24 | – | Untergrenze der Suite: 30 Bilder/s | In Entwicklung | Suite `perf` (Desktop) | iPad und mehrstündiger Betrieb nicht gemessen |  | Zielhardware |
| PLT-004 | Plattform | Lokales HTTPS mit eigener CA | 4.3* | Masterprompt §8 | – | ersetzt: HTTPS über Cloudflare-Tunnel des Hubs | Spezifiziert | – | keine eigene CA; Tunnel braucht Internet |  | Zielhardware |

Summe: 102 Anforderungen · Nicht analysiert: 1 · Analysiert: 5 · Spezifiziert: 2 · In Entwicklung: 6 · Implementiert: 31 · Getestet: 57 · Am Originalgerät validiert: 0

\* vorläufig, siehe Q-001

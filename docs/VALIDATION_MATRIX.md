# VALIDATION_MATRIX – Anforderungs- und Validierungsmatrix corpuls3

Stand: 2026-12-08 (Update 19:10, Implementierungsstand eingetragen) · SW-Bezug vorläufig **4.3 (GAN)** bis zur Klärung von Q-001.

Statuskategorien: Nicht analysiert → Analysiert → Spezifiziert → In Entwicklung → Implementiert → Getestet → **Am Originalgerät validiert**. Eine Funktion gilt erst nach dem letzten Status als originalgetreu.

„Status“ in der Spalte Impl. bezeichnet den Analysestatus; Simulationsverhalten und Test sind leer, solange nichts implementiert ist.

| ID | Bereich | Funktion | SW | Referenz | Erwartetes Originalverhalten | Simulationsverhalten | Impl. | Test | Abweichungen | Offene Fragen | Verifikationsbedarf |
|---|---|---|---|---|---|---|---|---|---|---|---|
| GEN-001 | Allgemein | Referenzgerät festgelegt (Variante, SW, Optionen, Konfig) | 4.3* | OPEN_QUESTIONS A | Gerät eindeutig identifiziert | – | Nicht analysiert | – | – | Q-001..Q-006 | ja (Original) |
| GEN-002 | Allgemein | Simulationskennzeichnung dauerhaft sichtbar, ohne Originalbereich zu verdecken | 4.3* | Masterprompt §3 | einzige zulässige Abweichung | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Position mit Gehäuse abstimmen | Zielhardware |
| GEN-003 | Allgemein | Offline-Betrieb ohne Internet | 4.3* | Masterprompt §8 | alle Assets lokal | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | Zielhardware |
| DSP-001 | Display | Logische Auflösung 640×480, 4:3 | 4.3* | GAN S.309 Tab. A-13 | VGA | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| DSP-002 | Display | Physische Größe 171×128 mm (kalibrierbar) | 4.3* | GAN S.309 | sichtbarer Bereich | – | Analysiert | – | – | Q-012 | ja (Original) |
| DSP-003 | Display | Grundaufbau: Status-/Alarmzeile, Parameter, Kurven, Nachricht, Softkeys | 4.3* | GAN S.39 Bild 4-2 | 5 Zonen | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Pixelmaße aus R-01 | ja (Original) |
| DSP-004 | Display | Parameterbereich horizontal / horizontal+vertikal | 4.3* | GAN S.41 Bild 4-3 | Modus konfigurierbar | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| DSP-005 | Display | Farbschemata Standard / Invertiert / Nacht | 4.3* | GAN S.41–42 | Monitor lang = invertieren | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Farben aus R-01 | ja (Original) |
| DSP-006 | Display | Status-/Alarmzeile: Name, Uhrzeit/Einsatzzeit im 5-s-Wechsel, Telemetrie, Akku/Restlaufzeit, Modulstatus | 4.3* | GAN S.39 | 5-s-Wechsel | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| DSP-007 | Display | Modulverbindungssymbole (8 Zustände, Blinken beim Verbinden) | 4.3* | GAN S.39–40 Tab. 4-2 | siehe Tabelle | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | R-05 | ja (Original) |
| DSP-008 | Display | Bis zu 6 Kurven, 13 Parameter | 4.3* | GAN S.40, SW31 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| DSP-009 | Display | Vital View Big4/Big6/Big8 | 4.3* | SW31 Ansichten | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Darstellung R-01 | ja (Original) |
| DSP-010 | Display | Startbildschirm / Hochfahren | 4.3* | GAN S.47 | nicht dokumentiert | – | Nicht analysiert | – | – | V-BOOT-01, R-02 | ja (Original) |
| DSP-011 | Display | Schriftarten und Ziffern pixelgenau | 4.3* | Masterprompt §10 | – | – | Nicht analysiert | – | – | R-04 | ja (Original) |
| INP-001 | Bedienung | Taste Alarm: kurz Historie/bestätigen, lang (3 s) Unterdrückung | 4.3* | GAN S.38, 30 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-002 | Bedienung | Taste Ereignis: kurz Ereignis, lang Ereignisliste | 4.3* | GAN S.38, 198 | „Ereignis aufgezeichnet“ | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-003 | Bedienung | Taste Ein/Aus inkl. Sicherheitsabfrage (10 s Timeout), Notaus ≥ 8 s | 4.3* | GAN S.47–49 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-004 | Bedienung | AED-Taste (auch Einschalten) | 4.3* | GAN S.37, 47 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-005 | Bedienung | Analyse-Taste | 4.3* | GAN S.37 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-006 | Bedienung | Manuell/Energie-Taste (auch Einschalten, reaktiviert Drehrad-Energiewahl) | 4.3* | GAN S.37, 80 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-005 | ja (Original) |
| INP-007 | Bedienung | Laden-Taste | 4.3* | GAN S.37 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-008 | Bedienung | Schock-Taste halten bis Abgabe | 4.3* | GAN S.74 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-009 | Bedienung | Monitor-Taste kurz/lang | 4.3* | GAN S.37, 41 | lang = Farben | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-010 | Bedienung | Pacer-Taste (ggf. PIN) | 4.3* | GAN S.37, 85 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-011 | Bedienung | Einsatz-Taste kurz Protokoll / lang Übersicht | 4.3* | GAN S.37 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-010 | ja (Original) |
| INP-012 | Bedienung | Zurück-Taste | 4.3* | GAN S.38 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-013 | Bedienung | Home-Taste kurz / halten = Eingabesperre | 4.3* | GAN S.38 | Paddles ausgenommen | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-014 | Bedienung | Drucken kurz Echtzeit/Abbruch, lang Screenshot | 4.3* | GAN S.38, 204 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| INP-015 | Bedienung | 7 Softkeys kontextabhängig | 4.3* | GAN S.38 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | V-SK-01 | ja (Original) |
| INP-016 | Bedienung | Dreh-/Drückrad: Navigation, Werte, Bestätigung, Wertebereiche | 4.3* | GAN S.37, 51–53 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | V-ENC-01, V-MENU-01 | ja (Original) |
| INP-017 | Bedienung | Kein Touch beim corpuls3 (nur 3T) | 4.3* | GAN S.43 | – | – | Analysiert | – | – | Q-002 | ja (Original) |
| INP-018 | Bedienung | Schockpaddle-Tasten (Laden, Analyse, Schock, Energie ±) | 4.3* | GAN S.75–76, 81 | – | – | Analysiert | – | – |  | ja (Original) |
| INP-019 | Bedienung | Eingabearchitektur für physische Bedienelemente | 4.3* | Masterprompt §9 | source-Abstraktion | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | Zielhardware |
| MEN-001 | Menü | Hauptmenü 13 Einträge in Originalreihenfolge | 4.3* | GAN S.52 Bild 4-17 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MEN-002 | Menü | Untermenüs Ebene 2 vollständig | 4.3* | SW31, GAN | MENU_TREE §2 | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | V-MENU-02/03 | ja (Original) |
| MEN-003 | Menü | Konfigurationsdialoge mit Reitern, OK/Abbr. | 4.3* | GAN S.53 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Felder Ebene 3 | ja (Original) |
| MEN-004 | Menü | Parameter-/Kurvenkontextmenüs | 4.3* | GAN S.51–52 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MEN-005 | Menü | Softkey-Kontextmenüs QRS/PT, Ansichten, Trend, Metronom | 4.3* | GAN S.50 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MEN-006 | Menü | Anwenderebenen und PIN-Anmeldung | 4.3* | GAN S.176 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-006 | ja (Original) |
| MEN-007 | Menü | Einstellungen gelten nur für den Einsatz ohne Speicherrecht | 4.3* | GAN S.31, SW31 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MEN-008 | Menü | Bildschirmtastatur (ab 4.1) | 4.3* | GAN S.44 | – | – | Analysiert | – | – | Q-001 | ja (Original) |
| MOD-001 | Module | Drei logische Module mit eigenem Akku, Ein/Aus, LEDs | 4.3* | GAN S.9 ff. | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MOD-002 | Module | Kompakt / teilmodular / modular, IR ↔ Funk | 4.3* | GAN S.9–11 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MOD-003 | Module | Pairing / Ad-hoc | 4.3* | GAN S.11–12 | – | – | Analysiert | – | – |  | ja (Original) |
| MOD-004 | Module | Verbindungsabbruch, „Defibrillator n.v.“, „P-Box n.v.“, „Schrittmacher prüfen“ | 4.3* | GAN S.92, Kap.11 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MOD-005 | Module | P-Box-Display und Multifunktionstaste | 4.3* | GAN S.44–45 | – | – | Analysiert | – | – |  | ja (Original) |
| MOD-006 | Module | Akku-Restlaufzeit, Ladestand, Akku-Alarme | 4.3* | GAN S.32–34 | – | – | Nicht analysiert | – | – |  | ja (Original) |
| MON-001 | Monitoring | EKG-Ableitungen 4-pol., DE, II/DE auto | 4.3* | GAN S.108–114 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MON-002 | Monitoring | EKG-Farbkodierung Ableitungen | 4.3* | GAN S.109 | – | – | Nicht analysiert | – | – |  | ja (Original) |
| MON-003 | Monitoring | HF-Berechnung und QRS-Ton | 4.3* | GAN S.114 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MON-004 | Monitoring | Ruhe-EKG 12-Kanal, Vorschau, Ausdruck 2×6 | 4.3* | GAN S.115–127 | – | – | Nicht analysiert | – | – | Q-021 | ja (Original) |
| MON-005 | Monitoring | Langzeit-EKG | 4.3* | GAN S.128–129 | – | – | Nicht analysiert | – | – |  | ja (Original) |
| MON-006 | Monitoring | SpO₂, PP, Pi, Pleth, Sensorzustände | 4.3* | GAN S.130–135 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-003 | ja (Original) |
| MON-007 | Monitoring | CO₂, etCO₂, AF, Apnoe | 4.3* | GAN S.136–142 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-003 | ja (Original) |
| MON-008 | Monitoring | NIBD Einzel/Intervall, Messablauf, Fehler | 4.3* | GAN S.143–149 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-003 | ja (Original) |
| MON-009 | Monitoring | IBD P1–P4 | 4.3* | GAN S.150–152 | – | – | Nicht analysiert | – | – | Q-003 | ja (Original) |
| MON-010 | Monitoring | Temperatur T1/T2 | 4.3* | GAN S.153–154 | – | – | Nicht analysiert | – | – | Q-003 | ja (Original) |
| MON-011 | Monitoring | CPR-Feedback primeCPR | 4.3* | GAN S.99–102 | – | – | Nicht analysiert | – | – | Q-003 | ja (Original) |
| MON-012 | Monitoring | Trends grafisch/tabellarisch | 4.3* | GAN S.50, 107 | Auto, 30–480 min | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| MON-013 | Monitoring | Patientenzustand ≠ Anzeige (Sensor fehlt, Messdauer, Artefakte) | 4.3* | Masterprompt §13 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| PHY-001 | Physiologie | Rhythmuskatalog (Sinus … Asystolie, AV-Blöcke, Extrasystolen, Pacer) | 4.3* | Masterprompt §14 | fachlich zu validieren | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| PHY-002 | Physiologie | PEA als elektrischer Rhythmus ohne Kreislauf | 4.3* | Masterprompt §14 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| PHY-003 | Physiologie | Konsistenz EKG ↔ Pleth ↔ CO₂ ↔ IBD | 4.3* | Masterprompt §14 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| PHY-004 | Physiologie | Artefakte (Bewegung, Muskel, Elektrode, CPR, Baseline) | 4.3* | Masterprompt §14 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-001 | Therapie | AED-Ablauf mit szenariogesteuertem Analyseergebnis | 4.3* | GAN S.70–76 | 30 s Bereitschaft | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | V-AED-01 | ja (Original) |
| THR-002 | Therapie | AED Autostart-Option, Energiefeineinstellung | 4.3* | GAN S.72 | werksseitig aus | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-003 | Therapie | Manuelle Energie 2,3,4,5,10…200 J | 4.3* | GAN S.315 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-004 | Therapie | Laden ca. 5 s, Bereitton, 30 s Bereitschaft, [Abbr.] intern entladen | 4.3* | GAN S.80 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | R-02 | ja (Original) |
| THR-005 | Therapie | Sync-Modi Auto Sync / Sync / Async, QRS-Dreiecke | 4.3* | GAN S.78 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-006 | Therapie | CPR-Timer (Start durch Analyse/Laden, Reset), Tortendiagramm 2/3 min | 4.3* | GAN S.72, 79 | ab SW 3.2 | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | Q-001 | ja (Original) |
| THR-007 | Therapie | Erinnerung „Rhythmuskontrolle durchführen“ | 4.3* | GAN S.80 | Option | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-008 | Therapie | Schrittmacher DEMAND/FIX/OVERDRIVE, Grenzwerte, Abfragen | 4.3* | GAN S.85–92 | Start 0 mA/70/min | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-009 | Therapie | Pacer-Spikes grün + Raute, „STIM“ blinkend/stehend | 4.3* | GAN S.86–87 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-010 | Therapie | Elektrische/mechanische Capture szenariogesteuert | 4.3* | Masterprompt §15 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-011 | Therapie | Metronom 6 Modi, 100/min, letzte 5 Töne höher | 4.3* | GAN S.93–94 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | R-03 | ja (Original) |
| THR-012 | Therapie | Im Defi-Modus keine physiologischen Alarme | 4.3* | GAN S.30 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| THR-013 | Therapie | Elektrodentyp-abhängige Energiebegrenzung | 4.3* | GAN S.65, 315 | – | – | Nicht analysiert | – | – |  | ja (Original) |
| ALM-001 | Alarme | 3 Prioritäten, Farben, Ausrufezeichen | 4.3* | GAN S.28–29 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| ALM-002 | Alarme | Alarmhistorie 256 / 8 sichtbar, Sortierung, rote nicht löschbare | 4.3* | GAN S.29 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| ALM-003 | Alarme | Invertiertes Parameterfeld | 4.3* | GAN S.29 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| ALM-004 | Alarme | Drehrad-Alarmleuchte Farbe/Blinken | 4.3* | GAN S.30, 308 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| ALM-005 | Alarme | Akustik laut Tab. A-12 | 4.3* | GAN S.308 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | V-ALARM-01 | ja (Original) |
| ALM-006 | Alarme | Alarmverzögerungen 5 s / 30 s | 4.3* | GAN S.309 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| ALM-007 | Alarme | Unterdrückung, Covert Mode, Klinik-Modus | 4.3* | GAN S.28, 30 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| ALM-008 | Alarme | Alarmkatalog 146 Meldungen | 4.3* | GAN Kap.11.1 | ALARM_CATALOG | – | Analysiert | – | – | Gegenprüfung | ja (Original) |
| ALM-009 | Alarme | Hinweistexte Nachrichtenzeile | 4.3* | GAN Kap.11.3 S.272–286 | – | – | Nicht analysiert | – | – |  | ja (Original) |
| AUD-001 | Audio | QRS-/Pulston Ton1–4, Lautstärke, dynamisch | 4.3* | GAN S.50, Anhang D | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | R-03 | ja (Original) |
| AUD-002 | Audio | Hochladeton, Bereitton, Tastentöne, Diskonnektionssignal | 4.3* | GAN S.71, Anhang D | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | R-03 | ja (Original) |
| AUD-003 | Audio | Sprachansagen AED/CPR | 4.3* | GAN S.72–76 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – | R-03 | ja (Original) |
| AUD-004 | Audio | iOS-Audiofreischaltung durch Nutzergeste | 4.3* | Masterprompt §17 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | Zielhardware |
| DOC-001 | Dokumentation | Ereignisse, Einsatzprotokoll, Einsatz-Übersicht | 4.3* | GAN Kap.8 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| DOC-002 | Dokumentation | Virtueller Drucker (Echtzeit, Protokoll, Schockprotokoll, R-EKG, Screenshot), Papiermangel | 4.3* | GAN S.161–166, 204 | als Simulation gekennzeichnet | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| SYS-001 | System | Demo-Modus (Original) nachbilden | 4.3* | GAN S.191 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| SYS-002 | System | Pairing-Menü und -Meldungen | 4.3* | GAN S.12 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| SYS-003 | System | Telemetrie/BT/KVK: Menüs sichtbar, Funktion „nicht verbunden“ | 4.3* | GAN Kap.9 | – | – | Spezifiziert | – | – | Q-020 | ja (Original) |
| CFG-001 | Konfiguration | Werkseinstellungen Anhang D als Default-Profil | 4.3* | GAN S.296–305 | – | siehe Code (sim-core / c3-device) | Implementiert | Unit-Test teilw. | – |  | ja (Original) |
| CFG-002 | Konfiguration | Betreiberkonfiguration Mattsee | 4.3* | – | – | – | Nicht analysiert | – | – | Q-004 | ja (Original) |
| CFG-003 | Konfiguration | Kalibrierung Display/Gehäuse | 4.3* | Masterprompt §9 | – | – | Spezifiziert | – | – | Q-012 | Zielhardware |
| PLT-001 | Plattform | Safari iPadOS, Edge/Chrome/Firefox Windows | 4.3* | Masterprompt §7 | – | – | Spezifiziert | – | – |  | Zielhardware |
| PLT-002 | Plattform | PWA Vollbild, Guided Access, Rotation gesperrt | 4.3* | Masterprompt §7 | – | – | Spezifiziert | – | – |  | Zielhardware |
| PLT-003 | Plattform | 60 fps Kurven, mehrstündiger Betrieb | 4.3* | Masterprompt §24 | – | – | Spezifiziert | – | – |  | Zielhardware |
| PLT-004 | Plattform | Lokales HTTPS mit eigener CA | 4.3* | Masterprompt §8 | – | – | Spezifiziert | – | – |  | Zielhardware |

Summe: 102 Anforderungen · Analysiert: 64 · Nicht analysiert: 22 · Spezifiziert: 16

\* vorläufig, siehe Q-001

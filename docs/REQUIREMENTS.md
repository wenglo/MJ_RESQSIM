# REQUIREMENTS – Anforderungen Phase 1 (corpuls3-Simulation)

Stand: 2026-12-08. Verbindliche Grundlage ist der Masterprompt (Projektauftrag) und die Referenzanalyse (DEVICE_REFERENCE.md). Die vollständige Liste mit Status und Fundstellen steht in VALIDATION_MATRIX.md. Hier stehen die Grundsätze und die Gruppierung.

## Grundsätze (nicht verhandelbar)
1. Originaltreue vor Geschwindigkeit, Design, Vereinfachung und Zusatzfunktionen.
2. Kein erfundenes Geräteverhalten. Was nicht belegt ist, wird als Verifikationspunkt geführt und **nicht** implementiert.
3. Keine funktionslosen Attrappen. Nicht umgesetzte Funktionen bleiben am originalen Ort und zeigen ein originalgetreues Verhalten (z. B. „nicht verbunden“). Wo es das nicht gibt, sind sie im Dev-Modus sichtbar markiert.
4. Einzige Abweichung: dauerhafte Kennzeichnung als Simulations- und Ausbildungsgerät (Anzeige, Ausdrucke, Gehäuse).
5. Kein Bezug zu realen Patienten, keine Ansteuerung realer Geräte, keine echte Signalanalyse für Therapieentscheidungen.
6. Gerätefunktion und didaktische Bewertung sind getrennt.

## Anforderungsgruppen

### Allgemein (3)
- **GEN-001** Referenzgerät festgelegt (Variante, SW, Optionen, Konfig) — _OPEN_QUESTIONS A_
- **GEN-002** Simulationskennzeichnung dauerhaft sichtbar, ohne Originalbereich zu verdecken — _Masterprompt §3_
- **GEN-003** Offline-Betrieb ohne Internet — _Masterprompt §8_

### Display (11)
- **DSP-001** Logische Auflösung 640×480, 4:3 — _GAN S.309 Tab. A-13_
- **DSP-002** Physische Größe 171×128 mm (kalibrierbar) — _GAN S.309_
- **DSP-003** Grundaufbau: Status-/Alarmzeile, Parameter, Kurven, Nachricht, Softkeys — _GAN S.39 Bild 4-2_
- **DSP-004** Parameterbereich horizontal / horizontal+vertikal — _GAN S.41 Bild 4-3_
- **DSP-005** Farbschemata Standard / Invertiert / Nacht — _GAN S.41–42_
- **DSP-006** Status-/Alarmzeile: Name, Uhrzeit/Einsatzzeit im 5-s-Wechsel, Telemetrie, Akku/Restlaufzeit, Modulstatus — _GAN S.39_
- **DSP-007** Modulverbindungssymbole (8 Zustände, Blinken beim Verbinden) — _GAN S.39–40 Tab. 4-2_
- **DSP-008** Bis zu 6 Kurven, 13 Parameter — _GAN S.40, SW31_
- **DSP-009** Vital View Big4/Big6/Big8 — _SW31 Ansichten_
- **DSP-010** Startbildschirm / Hochfahren — _GAN S.47_
- **DSP-011** Schriftarten und Ziffern pixelgenau — _Masterprompt §10_

### Bedienung (19)
- **INP-001** Taste Alarm: kurz Historie/bestätigen, lang (3 s) Unterdrückung — _GAN S.38, 30_
- **INP-002** Taste Ereignis: kurz Ereignis, lang Ereignisliste — _GAN S.38, 198_
- **INP-003** Taste Ein/Aus inkl. Sicherheitsabfrage (10 s Timeout), Notaus ≥ 8 s — _GAN S.47–49_
- **INP-004** AED-Taste (auch Einschalten) — _GAN S.37, 47_
- **INP-005** Analyse-Taste — _GAN S.37_
- **INP-006** Manuell/Energie-Taste (auch Einschalten, reaktiviert Drehrad-Energiewahl) — _GAN S.37, 80_
- **INP-007** Laden-Taste — _GAN S.37_
- **INP-008** Schock-Taste halten bis Abgabe — _GAN S.74_
- **INP-009** Monitor-Taste kurz/lang — _GAN S.37, 41_
- **INP-010** Pacer-Taste (ggf. PIN) — _GAN S.37, 85_
- **INP-011** Einsatz-Taste kurz Protokoll / lang Übersicht — _GAN S.37_
- **INP-012** Zurück-Taste — _GAN S.38_
- **INP-013** Home-Taste kurz / halten = Eingabesperre — _GAN S.38_
- **INP-014** Drucken kurz Echtzeit/Abbruch, lang Screenshot — _GAN S.38, 204_
- **INP-015** 7 Softkeys kontextabhängig — _GAN S.38_
- **INP-016** Dreh-/Drückrad: Navigation, Werte, Bestätigung, Wertebereiche — _GAN S.37, 51–53_
- **INP-017** Kein Touch beim corpuls3 (nur 3T) — _GAN S.43_
- **INP-018** Schockpaddle-Tasten (Laden, Analyse, Schock, Energie ±) — _GAN S.75–76, 81_
- **INP-019** Eingabearchitektur für physische Bedienelemente — _Masterprompt §9_

### Menü (8)
- **MEN-001** Hauptmenü 13 Einträge in Originalreihenfolge — _GAN S.52 Bild 4-17_
- **MEN-002** Untermenüs Ebene 2 vollständig — _SW31, GAN_
- **MEN-003** Konfigurationsdialoge mit Reitern, OK/Abbr. — _GAN S.53_
- **MEN-004** Parameter-/Kurvenkontextmenüs — _GAN S.51–52_
- **MEN-005** Softkey-Kontextmenüs QRS/PT, Ansichten, Trend, Metronom — _GAN S.50_
- **MEN-006** Anwenderebenen und PIN-Anmeldung — _GAN S.176_
- **MEN-007** Einstellungen gelten nur für den Einsatz ohne Speicherrecht — _GAN S.31, SW31_
- **MEN-008** Bildschirmtastatur (ab 4.1) — _GAN S.44_

### Module (6)
- **MOD-001** Drei logische Module mit eigenem Akku, Ein/Aus, LEDs — _GAN S.9 ff._
- **MOD-002** Kompakt / teilmodular / modular, IR ↔ Funk — _GAN S.9–11_
- **MOD-003** Pairing / Ad-hoc — _GAN S.11–12_
- **MOD-004** Verbindungsabbruch, „Defibrillator n.v.“, „P-Box n.v.“, „Schrittmacher prüfen“ — _GAN S.92, Kap.11_
- **MOD-005** P-Box-Display und Multifunktionstaste — _GAN S.44–45_
- **MOD-006** Akku-Restlaufzeit, Ladestand, Akku-Alarme — _GAN S.32–34_

### Monitoring (13)
- **MON-001** EKG-Ableitungen 4-pol., DE, II/DE auto — _GAN S.108–114_
- **MON-002** EKG-Farbkodierung Ableitungen — _GAN S.109_
- **MON-003** HF-Berechnung und QRS-Ton — _GAN S.114_
- **MON-004** Ruhe-EKG 12-Kanal, Vorschau, Ausdruck 2×6 — _GAN S.115–127_
- **MON-005** Langzeit-EKG — _GAN S.128–129_
- **MON-006** SpO₂, PP, Pi, Pleth, Sensorzustände — _GAN S.130–135_
- **MON-007** CO₂, etCO₂, AF, Apnoe — _GAN S.136–142_
- **MON-008** NIBD Einzel/Intervall, Messablauf, Fehler — _GAN S.143–149_
- **MON-009** IBD P1–P4 — _GAN S.150–152_
- **MON-010** Temperatur T1/T2 — _GAN S.153–154_
- **MON-011** CPR-Feedback primeCPR — _GAN S.99–102_
- **MON-012** Trends grafisch/tabellarisch — _GAN S.50, 107_
- **MON-013** Patientenzustand ≠ Anzeige (Sensor fehlt, Messdauer, Artefakte) — _Masterprompt §13_

### Physiologie (4)
- **PHY-001** Rhythmuskatalog (Sinus … Asystolie, AV-Blöcke, Extrasystolen, Pacer) — _Masterprompt §14_
- **PHY-002** PEA als elektrischer Rhythmus ohne Kreislauf — _Masterprompt §14_
- **PHY-003** Konsistenz EKG ↔ Pleth ↔ CO₂ ↔ IBD — _Masterprompt §14_
- **PHY-004** Artefakte (Bewegung, Muskel, Elektrode, CPR, Baseline) — _Masterprompt §14_

### Therapie (13)
- **THR-001** AED-Ablauf mit szenariogesteuertem Analyseergebnis — _GAN S.70–76_
- **THR-002** AED Autostart-Option, Energiefeineinstellung — _GAN S.72_
- **THR-003** Manuelle Energie 2,3,4,5,10…200 J — _GAN S.315_
- **THR-004** Laden ca. 5 s, Bereitton, 30 s Bereitschaft, [Abbr.] intern entladen — _GAN S.80_
- **THR-005** Sync-Modi Auto Sync / Sync / Async, QRS-Dreiecke — _GAN S.78_
- **THR-006** CPR-Timer (Start durch Analyse/Laden, Reset), Tortendiagramm 2/3 min — _GAN S.72, 79_
- **THR-007** Erinnerung „Rhythmuskontrolle durchführen“ — _GAN S.80_
- **THR-008** Schrittmacher DEMAND/FIX/OVERDRIVE, Grenzwerte, Abfragen — _GAN S.85–92_
- **THR-009** Pacer-Spikes grün + Raute, „STIM“ blinkend/stehend — _GAN S.86–87_
- **THR-010** Elektrische/mechanische Capture szenariogesteuert — _Masterprompt §15_
- **THR-011** Metronom 6 Modi, 100/min, letzte 5 Töne höher — _GAN S.93–94_
- **THR-012** Im Defi-Modus keine physiologischen Alarme — _GAN S.30_
- **THR-013** Elektrodentyp-abhängige Energiebegrenzung — _GAN S.65, 315_

### Alarme (9)
- **ALM-001** 3 Prioritäten, Farben, Ausrufezeichen — _GAN S.28–29_
- **ALM-002** Alarmhistorie 256 / 8 sichtbar, Sortierung, rote nicht löschbare — _GAN S.29_
- **ALM-003** Invertiertes Parameterfeld — _GAN S.29_
- **ALM-004** Drehrad-Alarmleuchte Farbe/Blinken — _GAN S.30, 308_
- **ALM-005** Akustik laut Tab. A-12 — _GAN S.308_
- **ALM-006** Alarmverzögerungen 5 s / 30 s — _GAN S.309_
- **ALM-007** Unterdrückung, Covert Mode, Klinik-Modus — _GAN S.28, 30_
- **ALM-008** Alarmkatalog 146 Meldungen — _GAN Kap.11.1_
- **ALM-009** Hinweistexte Nachrichtenzeile — _GAN Kap.11.3 S.272–286_

### Audio (4)
- **AUD-001** QRS-/Pulston Ton1–4, Lautstärke, dynamisch — _GAN S.50, Anhang D_
- **AUD-002** Hochladeton, Bereitton, Tastentöne, Diskonnektionssignal — _GAN S.71, Anhang D_
- **AUD-003** Sprachansagen AED/CPR — _GAN S.72–76_
- **AUD-004** iOS-Audiofreischaltung durch Nutzergeste — _Masterprompt §17_

### Dokumentation (2)
- **DOC-001** Ereignisse, Einsatzprotokoll, Einsatz-Übersicht — _GAN Kap.8_
- **DOC-002** Virtueller Drucker (Echtzeit, Protokoll, Schockprotokoll, R-EKG, Screenshot), Papiermangel — _GAN S.161–166, 204_

### System (3)
- **SYS-001** Demo-Modus (Original) nachbilden — _GAN S.191_
- **SYS-002** Pairing-Menü und -Meldungen — _GAN S.12_
- **SYS-003** Telemetrie/BT/KVK: Menüs sichtbar, Funktion „nicht verbunden“ — _GAN Kap.9_

### Konfiguration (3)
- **CFG-001** Werkseinstellungen Anhang D als Default-Profil — _GAN S.296–305_
- **CFG-002** Betreiberkonfiguration Mattsee — _–_
- **CFG-003** Kalibrierung Display/Gehäuse — _Masterprompt §9_

### Plattform (4)
- **PLT-001** Safari iPadOS, Edge/Chrome/Firefox Windows — _Masterprompt §7_
- **PLT-002** PWA Vollbild, Guided Access, Rotation gesperrt — _Masterprompt §7_
- **PLT-003** 60 fps Kurven, mehrstündiger Betrieb — _Masterprompt §24_
- **PLT-004** Lokales HTTPS mit eigener CA — _Masterprompt §8_

## Nicht-funktionale Zielwerte (messbar, auf Zielhardware zu prüfen)
- Kurvendarstellung ≥ 58 fps im Mittel, kein Frame > 50 ms über 30 min (iPad-Zielmodell)
- Eingabe bis sichtbarer Reaktion ≤ 50 ms (Touch), ≤ 80 ms (Netzwerk-Hardware)
- Ton synchron zum sichtbaren Ereignis ± 30 ms (QRS-Ton zur R-Zacke)
- 4 h Dauerbetrieb ohne Speicherwachstum > 50 MB und ohne Drift der Simulationsuhr > 100 ms
- WLAN-Unterbrechung bis 30 s: Gerät läuft weiter, Neuverbindung automatisch, Event-Log ohne Verlust


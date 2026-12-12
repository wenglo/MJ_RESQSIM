# DEVICE_REFERENCE – Referenzanalyse corpuls3

Stand: 2026-12-08 · Phase 1.1 (Referenzanalyse) · Status dieses Dokuments: **Analysiert, nicht am Originalgerät verifiziert**

Dieses Dokument ist die Geräte- und Funktionsinventur des corpuls3 aus den vorliegenden Unterlagen. Es fasst zusammen und verweist auf die Fundstellen. Es ersetzt die Herstellerunterlagen nicht und gibt sie nicht wieder.

## 0. Quellen und Kürzel

| Kürzel | Dokument | Stand | Software |
|---|---|---|---|
| **GAN** | Gebrauchsanweisung corpuls3, GER V4.3, Art.-Nr. 04130.1 (385 S.) | 2023-01-20 | 4.3.x |
| **SW31** | Produkttraining corpuls3 SW 3.1 (137 Folien, GS intern) | Feb. 2019 | 3.1 |
| **KA** | Kurzanleitung / Checkliste corpuls3, RK Mattsee (3 S.) | 28.3.2023 | – |

Seitenangaben „GAN S. x“ beziehen sich auf die **gedruckte** Seitenzahl (PDF-Seite = gedruckte Seite + 14).

**Wichtig:** GAN (SW 4.3) und SW31 (SW 3.1) beschreiben unterschiedliche Softwarestände. Welche Version auf dem Mattseer Gerät läuft, ist noch offen (siehe OPEN_QUESTIONS Q-001). Bis dahin gilt: **GAN 4.3 ist Arbeitsgrundlage**, Abweichungen zu SW31 werden markiert.

---

## 1. Hardware- und Softwareversionen (Inventur Punkt 2)

### 1.1 Produktvarianten

| Merkmal | Varianten laut Unterlagen | Quelle | Relevanz für die Simulation |
|---|---|---|---|
| Gerät | **corpuls3** (Monitoreinheit 04100, P-Box 04200, Defi 04300/04301) oder **corpuls3T** (04101/04201/04302, Touchscreen ab SW 4.0) | GAN S. 9–10, 43 | 3T hat Touchbedienung. Beim corpuls3 ist **Touch ausdrücklich nicht** nachzubilden. |
| Defi/Schrittmacher | Standard (04300, Bildschirm 30° schwenkbar) oder **SLIM** (04301, nicht schwenkbar) | GAN S. 9, 18 | Gehäuseform, Maße (siehe 1.3) |
| Funkmodul | 1. Gen (bis 07/2011), 2. Gen (ab 07/2011), 3. Gen HW (ab 07/2017), gekennzeichnet durch Ziffernsymbol | GAN S. 11 | Symbolik, Pairing-Verhalten |
| Defi-Tastatur | Varianten „AED / Analyse / Manuell / Laden / Schock“ bzw. „Energie“ statt „Manuell“; Ergänzungsblatt „Neue Defi-Tastatur“ (05/2010) | GAN S. 37 (Tab. 4-1, „Abweichungen möglich“), S. v | **Tastenbeschriftung am Referenzgerät verifizieren** |
| Display | 8,4″ transflektiv (Standard) bzw. kapazitives Touch-TFT (3T); NVG/NVIS-Variante | GAN S. 42, 309 | Farbschema „Nacht“ nur bei NVG relevant |
| CPR-Sensor | corPatch CPR (Geräte bis 11.6.2022) oder **primeCPR** | GAN S. 95–102 | KA nennt primeCPR-Sensor → vermutlich primeCPR |
| HBO | Variante corpuls3 HYPERBARIC | GAN S. 354 | nicht relevant |

### 1.2 Softwarestände
Laut Versionstabelle GAN S. iv gibt es Software 1.0 (2006) bis 4.3.x (2023). Funktionen mit Versionsbindung, die die Simulation betreffen:

| Funktion | ab SW | Quelle |
|---|---|---|
| CPR-Timer mit Tortendiagramm, Softkey [Verbinden] (corpuls cpr) | 3.2 | GAN S. 72, 79 |
| RTD-Track-Aufzeichnung | 3.0 | GAN S. 204 |
| Touchscreen (nur 3T) | 4.0 | GAN S. 43 |
| Bildschirmtastatur | 4.1 | GAN S. 44 |
| Kompressionssynchronisierte Therapie (corpuls cpr ≥ 1.2.0) | 4.0 | GAN S. v, 103 |

→ Die tatsächliche Version zeigt **Hauptmenü ► System ► Info** (GAN S. 33). Außerdem steht sie auf jedem Screenshot-Ausdruck (GAN S. 204).

### 1.3 Physische Kenngrößen (für Gehäuse und Kalibrierung)

| Größe | Wert | Quelle |
|---|---|---|
| Bildschirmauflösung | **640 × 480 px (VGA, 4:3)** | GAN S. 309 (Tab. A-13) |
| Sichtbarer Bildschirm | **171 × 128 mm** (Touch-Variante 171 × 129,8 mm) | GAN S. 309 |
| Diagonale / Typ | 8,4″, transflektiv, 800 cd/m² | GAN S. 309 |
| Physische Pixelgröße | ≈ 0,267 mm (≈ 95 ppi) – *berechnet* | aus Tab. A-13 |
| Monitoreinheit H × B × T | 29,5 × 30,5 × 12 cm | GAN S. 306 (Tab. A-8) |
| Kompaktgerät / Kompakt SLIM | 36 × 30,5 × 23 cm / 29,6 × 30,5 × 19,5 cm | GAN S. 306 |
| Patientenbox | 13,5 × 26,5 × 5,5 cm | GAN S. 306 |
| Gewicht Monitoreinheit | 2,7 kg (3T: 2,79 kg) | GAN S. 306 |
| Kurven gleichzeitig | bis 6, im Ruhe-EKG 12 | GAN S. 309 |
| Parameter gleichzeitig | bis 13 | SW31 Folie „Monitoreinheit“ |
| Schreibgeschwindigkeiten | EKG/Pleth/IBD 12,5 / 25 / 50 mm/s; CO₂ 3,13 / 6,25 / 12,5 mm/s | GAN S. 309 |
| Drucker | Thermo, 106 mm Papier, 8 px/mm × 16 px/mm, 6,25–50 mm/s, 1–6 Kurven | GAN S. 309 (Tab. A-15) |

---

## 2. Gerätearchitektur (modular)

Drei logisch und physisch getrennte Module: **Monitoreinheit**, **Patientenbox (P-Box)**, **Defibrillator/Schrittmacher** (GAN S. 9 ff.).

- Verbindung **mechanisch → Infrarot**, getrennt → **Funk** (bis 10 m im Freien) (GAN S. 9)
- Betriebsarten: Kompaktgerät, teilmodular (2 Varianten), modular. Als reiner Monitor: Kompaktmonitor, modular, P-Box allein (GAN S. 10–11, Bild 3-3/3-4)
- **Pairing** vs. **Ad-hoc-Verbindung**. Während Ad-hoc ist kein Funk möglich (GAN S. 11–12)
- Verbindungszustand als Symbol rechts oben in der Status-/Alarmzeile, **8 dokumentierte Zustände**. Wellen- oder Balkensymbol blinkt beim Verbindungsaufbau (GAN S. 39–40, Tab. 4-2)
- P-Box-Display: Verbindungszustand, Restlaufzeit, ein umschaltbarer Vitalparameter (GAN S. 44)
- Alarmierung: optisch an Monitor und P-Box; akustisch nur am Monitor, solange verbunden (GAN S. 29–31)
- Ein/Aus-Logik je Betriebsart, Ausschalt-Sicherheitsabfrage, Notabschaltung ≥ 8 s, „Module überprüfen“ (GAN S. 47–49)

**Für die Simulation:** Module als eigene logische Komponenten mit Verbindungszustand, Akku und Fehlerzuständen modellieren (vgl. ARCHITECTURE.md).

---

## 3. Bedienelemente und Tastenbelegungen (Inventur Punkt 3)

### 3.1 Monitoreinheit (GAN S. 36–38, Bild 4-1)

| ID | Element | Kurz drücken | Lang drücken (≥ 3 s) | Weitere Belegung | Quelle |
|---|---|---|---|---|---|
| BTN-ALARM | Taste **Alarm** | 1. Druck: Alarmhistorie öffnen; jeder weitere Druck: obersten Alarm bestätigen | physiologische Alarme unterdrücken (bis 120 s oder permanent, je nach Konfiguration); erneut lang: aufheben | technische Alarme sind ausgenommen | GAN S. 38, 30 |
| BTN-EVENT | Taste **Ereignis** | Zeitstempel/Ereignis speichern, Meldung „Ereignis aufgezeichnet“ | Ereignis-Liste mit vorkonfigurierten Ereignissen | optional Screenshot/Tonaufzeichnung | GAN S. 38, 198 |
| BTN-POWER | Taste **Ein/Aus** + LED Betriebszustand | Einschalten / Ausschalten mit Sicherheitsabfrage ([OK]/[Abbr.], Timeout ca. 10 s) | ≥ 8 s: Notabschaltung bei Absturz | Logik abhängig von Modulverbund und Schrittmacherstatus | GAN S. 37, 47–49 |
| LED-PWR | LED Energieversorgung/Ladestand | grün = voll/Netz; orange = lädt | – | – | GAN S. 37 |
| BTN-AED | Taste **AED** (rot) | AED-Modus; schaltet das Gerät auch ein | – | – | GAN S. 37 |
| BTN-ANALYSE | Taste **Analyse** (rot) | AED-Modus wählen bzw. EKG-Analyse starten | – | startet CPR-Timer | GAN S. 37, 72 |
| BTN-MANUAL | Taste **Manuell** bzw. **Energie** (grau) | manueller Defi-Modus; schaltet das Gerät ein; reaktiviert Energiewahl per Drehrad | – | **Variante verifizieren** | GAN S. 37, 80 |
| BTN-CHARGE | Taste **Laden** | manuellen Modus wählen bzw. Laden starten | – | gesperrt bei Paddles | GAN S. 37, 76 |
| BTN-SHOCK | Taste **Schock** | **gedrückt halten** bis zur Schockabgabe | – | gesperrt bei „Kein Schock empfohlen“ und bei Paddles | GAN S. 37, 74 |
| ENC | **Dreh-/Drückrad** mit Alarmleuchte | Drücken: Hauptmenü bzw. Kontextmenü öffnen, Auswahl bestätigen | – | Drehen: Fokus/Wert. Alarmleuchte blau/gelb/rot (ältere Geräte nur rot), Blinkfrequenz je Priorität | GAN S. 37, 30, 51–53 |
| BTN-MONITOR | Taste **Monitor** | Monitormodus | Bildschirm invertieren („Farben“) | – | GAN S. 37, 41 |
| BTN-PACER | Taste **Pacer** | Schrittmachermodus (ggf. PIN) | – | – | GAN S. 37, 85 |
| BTN-EINSATZ | Taste **Einsatz** | Protokoll drucken | Einsatz-Übersicht | – | GAN S. 37, 200 |
| BTN-BACK | Taste **Zurück** | eine Menüebene zurück / letzte Auswahl rückgängig | – | – | GAN S. 38 |
| BTN-HOME | Taste **Home** | Grundzustand des Modus, verlässt alle Menüebenen | gedrückt halten: „Eingabegerät sperren?“ → [Alle]/[Touch]; Entsperren | Sperre gilt nicht für Paddle-Tasten | GAN S. 38 |
| BTN-PRINT | Taste **Drucken** | Echtzeitausdruck starten; erneuter Druck bricht jeden Druck ab | Screenshot drucken und auf CF-Karte speichern | Auto-Stop konfigurierbar | GAN S. 38, 204 |
| SK-1…SK-7 | **7 Softkeys** | kontextabhängig, Belegung in Softkey-Zeile | teils Softkey-Kontextmenüs (QRS, Ansichten, Trend, Metronom) | – | GAN S. 38, 50; SW31 |
| KVK | Krankenversichertenkartenleser (Option) | – | – | in AT irrelevant, *zu prüfen* | GAN S. 204 |

> ⚠ **Widerspruch KA ↔ GAN:** In der Kurzanleitung stehen „Lang: Screenshot“ und „Lang: Einsatzarchiv“ möglicherweise bei vertauschten Tasten (Layoutfrage). GAN ist eindeutig: Einsatz lang = Einsatz-Übersicht, Drucken lang = Screenshot. → OPEN_QUESTIONS Q-010.

### 3.2 Schockpaddles (Zubehör)
APEX- und STERNUM-Taste. Beide gleichzeitig = Schock. Eine Taste = Laden bzw. Analyse. Bei kurzgeschlossenen Paddles: APEX = Energie −, STERNUM = Energie + (5-J-Schritte). Bei Paddles sind Laden/Schock an der Monitoreinheit gesperrt (GAN S. 75–76, 81).

### 3.3 Patientenbox (GAN S. 44–45)
Ein/Aus (3 s halten bei Einzelbetrieb), LED Ladestand, Multifunktions-LED (blinkt im HF-Takt, Alarm), **Multifunktionstaste** (nächster Parameter / Alarm bestätigen).

### 3.4 Defibrillator/Schrittmacher (GAN S. 46)
Ein/Aus (3 s halten), Status-LED, LED Ladestand.

---

## 4. Bildschirmansichten (Inventur Punkt 5)

Grundaufbau (GAN S. 39, Bild 4-2): **Status-/Alarmzeile · Parameterbereich · Kurven- und Anzeigebereich · Nachrichtenzeile · Softkey-Zeile**. Parameterbereich horizontal oder horizontal + vertikal (GAN S. 41).

| ID | Ansicht | Quelle |
|---|---|---|
| SCR-BOOT | Startbildschirm / Hochfahren (Inhalt **nicht dokumentiert** → Aufnahme nötig) | GAN S. 47 |
| SCR-OFF | Ausschalt-Sicherheitsabfrage, Upload-Bildschirm, „Module überprüfen“ | GAN S. 48–49 |
| SCR-MON | Monitormodus mit Ansichten 1–6 (vorkonfiguriert lt. Tab. A-7), Vital View Big4/Big6/Big8 | GAN S. 157 ff., 305; SW31 |
| SCR-MON-INV / NIGHT | Farben Standard / Invertiert / Nacht | GAN S. 41–42 |
| SCR-MENU | Hauptmenü (13 Einträge, rechts eingeblendet) | GAN S. 52 (Bild 4-17) |
| SCR-CTX | Parameter-, Kurven- und Softkey-Kontextmenü | GAN S. 50–52 |
| SCR-CFG | Konfigurationsdialog mit Reitern (Softkeys), [OK]/[Abbr.] | GAN S. 53 |
| SCR-ALHIST | Alarmhistorie (letzte 8 sichtbar, max. 256) | GAN S. 29 |
| SCR-TREND-G / -T | Trend grafisch (bis 6 Kurven, Auto oder 30–480 min) / tabellarisch | GAN S. 50, 107 |
| SCR-LZEKG | Langzeit-EKG mit Zoom | GAN S. 128 |
| SCR-REKG | Ruhe-EKG (12 Kurven), Vermessung, repräsentativer Schlag, Vorschau | GAN S. 115–127 |
| SCR-AED | AED-Eingangsbildschirm (15 Elemente, Bild 5-3) | GAN S. 70 |
| SCR-MAN | Manuelle Defibrillation (15 Elemente, Bild 5-8) | GAN S. 77 |
| SCR-PACER | Schrittmacher-Eingangsbildschirm (Bild 5-15), Elektrodenplatzierung (Bild 5-14), Intensität, OVERDRIVE | GAN S. 88–91 |
| SCR-CPR | CPR-Feedback, primeCPR-Auswertung, CPR summary | GAN S. 95–102 |
| SCR-EINSATZ | Einsatz-Übersicht (Browser): Protokoll, LZ-EKG, R-EKG, CPR summary | GAN S. 200–202; SW31 |
| SCR-PIN | Code-Eingabe in der Nachrichtenzeile | GAN S. 39 (Bild 4-2), 176 |
| SCR-KBD | Bildschirmtastatur (ab 4.1) | GAN S. 44 |
| SCR-PAIR | Pairing-Meldungen / Ad-hoc | GAN S. 12 |
| SCR-LOCK | Eingabegerät-Sperre | GAN S. 38 |
| SCR-DEMO | Demo-Modus | GAN S. 191 |
| PBOX-SCR | P-Box-Display (Parameter, Alarm, Verbindung, Restlaufzeit) | GAN S. 44, 31 |

---

## 5. Betriebsmodi (Inventur Punkt 6)

| ID | Modus | Einstieg | Besonderheiten | Quelle |
|---|---|---|---|---|
| MODE-OFF | Aus | – | Taste AED/Manuell schaltet direkt in den Therapiemodus ein | GAN S. 47 |
| MODE-MON | Monitor | Taste Monitor / Standard nach Einschalten | physiologische Alarme aktiv; Schrittmacher läuft weiter | GAN S. 87 |
| MODE-AED | AED | Taste AED / Analyse | physiologische Alarme **aus**, nur technische; fixe Kurve IIauto/DEauto, 10 mm/mV, kein Autogain | GAN S. 70–76, 30 |
| MODE-MAN | Manuelle Defibrillation | Taste Manuell / Laden | Sync-Modi Auto Sync / Sync / Async; physiologische Alarme aus | GAN S. 77–84 |
| MODE-PACER | Schrittmacher | Taste Pacer (ggf. PIN) | DEMAND (Start) / FIX / OVERDRIVE | GAN S. 85–92 |
| MODE-REKG | Ruhe-EKG | Softkey [R-EKG] | 12 Kanäle, Vermessung und Interpretation (Option) | GAN S. 115 |
| MODE-DEMO | Demo | System ► Demo (BETREIBER) | Kurven „aus dem Speicher“; Verlassen nur mit Ausschalten | GAN S. 191 |
| SUB-COVERT | Covert Mode | Betreiber | alle akustischen und optischen Ausgaben aus | GAN S. 28 |
| SUB-CLINIC | Klinik-Modus | Betreiber | Alarme niedriger Priorität alle 30 s wiederholen | GAN S. 28 |
| SUB-LOCK | Eingabesperre | Home lang | – | GAN S. 38 |

**Anwenderebenen** (GAN S. 176; SW31 „System>Anmelden“): STANDARD, BETREIBER (Geräteverantwortliche), SERVICE, HERSTELLER. Benutzereinstellungen gelten nur für den laufenden Einsatz, außer der Benutzer hat Speicherrechte (GAN S. 31; SW31).

---

## 6. Monitoringfunktionen (Inventur Punkt 7)

| ID | Funktion | Option? | Kernpunkte für die Simulation | Quelle |
|---|---|---|---|---|
| MON-ECG | Monitoring-EKG 4-polig (I, II, III, aVR, aVL, aVF, −aVR), DE über Therapieelektroden, II/DE auto | – | Farbkodierung Ableitungen, Amplitude, QRS-Marke, Elektroden-lose-Alarme, Schrittmacher-Spike-Erkennung, Filter 0,5–25 Hz (Monitoring) / 150 Hz (Diagnose), Netzfilter 50 Hz | GAN S. 108–114, 296 ff. |
| MON-HR | Herzfrequenz / QRS-Ton | – | QRS/PT-Softkey-Kontextmenü, Lautstärke, Ton2 / Ton4 | GAN S. 50, 114 |
| MON-12 | Ruhe-EKG 12-Kanal, Vermessung, Interpretation (Glasgow / corpuls ACS), repräsentativer Schlag | Teilweise Option | Ausdruck 2×6, 50 mm/s; ACS-Alarme | GAN S. 115–127 |
| MON-LZ | Langzeit-EKG | – | Zoom, Zeitachse | GAN S. 128 |
| MON-SPO2 | Pulsoximetrie (Masimo rainbow SET lt. SW31), PP, Pi, SpCO/SpHb/SpMet (erweitert), Atemfrequenz aus Pleth | **Option** | Sensorstatus, Perfusion, Interferenz, Demo-Sensor, Mittelung 8 s, FastSat | GAN S. 130–135 |
| MON-CO2 | Kapnografie, etCO₂, AF, Apnoe | **Option** | Skala 0–60, 6,25 mm/s, mmHg/kPa | GAN S. 136–142 |
| MON-NIBD | NIBD Einzel- und Intervallmessung | **Option** | Messablauf, Initialdruck Erw./Kind/Neo 180/120/90 mmHg, Fehlerbilder, Anzeige sys/dia (MAD) mit Zeitstempel | GAN S. 143–149 |
| MON-IBD | IBD P1–P4 | **Option** | Kalibrierung (Nullabgleich) | GAN S. 150–152 |
| MON-TEMP | Temperatur T1/T2 | **Option** | – | GAN S. 153 |
| MON-CPR | CPR-Feedback (primeCPR / corPatch CPR) | **Option** | Frequenz, Tiefe, Entlastung, Meldungen („Fester drücken“, „Ganz entlasten“, „Druckmassage gut“) | GAN S. 95–102 |
| MON-TREND | Trends grafisch/tabellarisch | – | Intervall, Mittelwert | GAN S. 107 |
| MON-ALIM | Alarmgrenzen manuell/automatisch | – | Werkseinstellungen Tab. A-6 | GAN S. 173–175, 305 |

**Laut KA am Mattseer Gerät in Gebrauch:** Monitoring-EKG, Diagnose-EKG, SpO₂, CPR (primeCPR), CO₂, NIBD. **IBD und Temperatur werden nicht erwähnt** → Ausstattung verifizieren (Q-003).

---

## 7. Therapiefunktionen – nur simuliert (Inventur Punkt 8)

| ID | Funktion | Kernparameter | Quelle |
|---|---|---|---|
| THR-AED | AED-Modus | Analyse über Taste oder Autostart (3 s Vorwarnung, Option); bei schockbarem Rhythmus wird schon während der Analyse geladen, Abbruch und interne Entladung möglich; Schockbereitschaft 30 s; Auto-Energie Erw. 200 J / Kind 50 J; „Kein Schock empfohlen“ sperrt Schock; Schockprotokoll-Druck; CPR-Timer 2/3 min | GAN S. 70–76, 296 ff. |
| THR-MAN | Manuelle Defibrillation | Energie 2, 3, 4, 5, 10, 15 … 200 J (5-J-Schritte); Laden ca. 5 s; „Bereit zum Schock“ + Bereitton; 30 s Bereitschaft; [Abbr.] = interne Entladung; Erinnerung Rhythmuskontrolle 2/3 min | GAN S. 77–84, 315 |
| THR-SYNC | Kardioversion | Auto Sync (1 s ohne QRS → asynchron) / Sync / Async; QRS-Dreiecke | GAN S. 78 |
| THR-PACE | Schrittmacher | Start in DEMAND, 0 mA, 70/min; Frequenz 30–150/min in 5er-Schritten; Intensität 0–10 mA, dann 5-mA-Schritte bis 150 mA; FIX; OVERDRIVE (bis 300/min lt. SW31); [Pause]/[Stimulation fortsetzen]/[Aus] mit Rückfrage; „STIM“ blinkt/steht; Spikes grün + Raute; ohne EKG-Kabel kein DEMAND → Rückfrage FIX (10 s Timeout) | GAN S. 85–92 |
| THR-METRO | Metronom | Aus, Erw. 30:2, Erw. kont., Kind 30:2, Kind 15:2, Kind kont.; 100/min; letzte 5 Kompressionstöne höher | GAN S. 93–94 |
| THR-PRESHOCK | preShock CPR | – | GAN S. 102 |
| THR-CPRDEV | Steuerung corpuls cpr | **außerhalb des Referenzumfangs vorschlagen** | GAN S. 103–106 |
| THR-ELEC | Elektrodentypen | corPatch easy (Erw., Pediatric, Pediatric ext., pre-connected), Paddles, Schocklöffel; Energiebegrenzung über Elektrodenkodierung | GAN S. 65–68; SW31 |

**Sicherheitsprinzip:** Alle Therapiefunktionen sind reine Zustandsmaschinen. Ob ein Rhythmus schockbar ist, entscheidet **das Szenario bzw. der Instruktor**, nie eine Signalanalyse.

---

## 8. Alarme und Audiosignale (Inventur Punkt 9)

### 8.1 Alarmsystem (GAN S. 28–31)
- 3 Prioritäten: hoch (!!!, rot), mittel (!!, gelb), niedrig (!, blau). Typen: physiologisch, technisch (Patient), System
- Aktive und nicht aktive Alarme; Sortierung aktiv vor inaktiv, dann Priorität, dann Zeit absteigend
- Historie bis 256 Einträge, die letzten 8 sichtbar. Bestimmte technische Alarme in roter Schrift, nicht löschbar
- Parameterfeld bleibt invertiert, solange der Grenzwert verletzt ist, auch nach Bestätigung
- Alarm AUS je Parameter wird wieder aktiv, wenn das Feld aus der Ansicht verschwindet
- Im Defi-Modus keine physiologischen Alarme (weder angezeigt noch gespeichert)
- Maximale Alarmverzögerung: 5 s (EKG, SpO₂, NIBD, IBD, CO₂), 30 s ± 3 s (Temperatur, Pi), 30 s bei losen Elektroden (GAN S. 309)

### 8.2 Akustische Alarmsignale – **technisch spezifiziert** (GAN S. 308, Tab. A-12)

| Merkmal | Hoch | Mittel | Niedrig | Erinnerung |
|---|---|---|---|---|
| Impulse | 10 | 3 | 2 | 1 |
| Impulsdauer | 90 ms | 130 ms | 190 ms | 110 ms |
| Impulsabstand | 50 ms (190 ms) | 250 ms | 250 ms | – |
| Frequenzen | 523 / 659 / 784 / 1047 Hz | 523 / 659 / 784 Hz | 523 / 659 Hz | 3,5 kHz |
| Wiederholung | 10 s | 20 s | – | 60 s |
| LED-Farbe / Blinken | rot 2 Hz, 40 % | gelb 0,5 Hz, 40 % | türkis dauernd | weiß 110 ms |

→ Damit lassen sich die Alarmtöne **synthetisch nachbauen**. Klangfarbe, Hüllkurve, genaue Reihenfolge der Töne und Lautstärke müssen trotzdem per Aufnahme verifiziert werden. Lautstärkestufen 3–10 (hoch 62–86 dB, mittel 55–81 dB, niedrig 50–75 dB) (GAN S. 305).

### 8.3 Alarmkatalog
**146 Alarmmeldungen** wurden automatisch aus GAN Kap. 11.1 (S. 245–260) extrahiert, mit Langtext, Kurztext, Typ und Priorität → `docs/reference/ALARM_CATALOG.md` (Status: automatisch extrahiert, manuell gegenzuprüfen).

### 8.4 Weitere Töne und Sprachausgaben (Inventar, **ohne Spezifikation** → Aufnahme nötig)
QRS-/Pulston (Ton1–4, dynamisch), Tastentöne, Hochladeton (ansteigend, konfigurierbar), Bereitton, Schock-Bestätigungston an den Paddles, Diskonnektionssignal (Ton1, Lautstärke 7), Metronom (Kompressions- und Beatmungston), Start-up-Ton, Sprachansagen AAM (z. B. „Patienten nicht berühren – Herzrhythmus wird analysiert“, „Schock empfohlen“, „Kein Schock empfohlen“, „Schock abgeben“, CPR-Feedback-Ansagen). Quellen: GAN S. 28, 71–76, 93, 296 ff.

---

## 9. Dokumentation, Druck, Datenhaltung

Echtzeitdruck, Protokoll (Taste Einsatz), Schockprotokoll, R-EKG-Ausdruck, Trendseite, CPR summary, Screenshot (Ausdruck + CF-Karte), Ereignisse (manuell und vorkonfiguriert), Einsatz-Übersicht, Stammdaten, Patientendaten (anonymisierbar). Quellen: GAN Kap. 7.1.3, 8 (S. 161–166, 197–205).

**Datenmanagement und Kommunikation (Entscheidung Auftraggeber 2026-12-10, Q-020): jeder Menüpunkt hat die Funktion laut GAN.** Telemetrie (Verbinden/Trennen mit Statussymbol, Dienste, Netzwerke, Telefonbuch, R-EKG-Versand, Einsatz-Upload mit Protokoll und Abschaltung, Offline-Modus), Bluetooth (Ziel wählen/Scan, Verbindungen, Erkennung mit PIN, Trennen, [Verbinden] im Defi-Modus), webMessage (Eingang als Alarm niedriger Priorität, Öffnen/Blättern/Drucken), Patientendaten, Ansichtsnamen, RTD-Aufzeichnung, NIBD-Test, CPR-Test, CPR summary – `packages/sim-core/src/comms.ts`, Tests `datamgmt.test.ts`. Gegenstellen gibt es nicht: Verbindungen gelingen nach fester Aufbauzeit (ANNAHME). Ohne Beleg im GAN und daher ANNAHME: Ablauf NIBD-Test, Inhalt Bluetooth-Seite und CPR summary. KVK-Leser und ECGmax/CEB bleiben ohne Lizenz (ausgegraut).

---

## 10. Zentrale Fundstücke für die Referenzbeschaffung

1. **Screenshot-Funktion des Originals:** Drucken ≥ 3 s speichert eine Bildschirmkopie auf der CF-Karte (GAN S. 204). Die Auflösung ist identisch zur Simulation (640 × 480). Damit sind **pixelgenaue Referenzbilder ohne Kamera** möglich, auszulesen mit corpuls.manager REVIEW.
2. **Demo-Modus des Originals** (System ► Demo, BETREIBER) zeigt Kurven und Parameter ohne Patienten. Ideal für Referenzaufnahmen und Bedienabläufe (GAN S. 191).
3. **Alarmton-Spezifikation** (Tab. A-12) ist präzise genug für eine synthetische Erstumsetzung.
4. **Werkseinstellungen** (Anhang D, GAN S. 296–305) liefern die Default-Konfiguration für das Configuration Management.

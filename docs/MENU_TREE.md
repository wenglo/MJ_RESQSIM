# MENU_TREE – Menübaum corpuls3

Stand: 2026-12-08 · Status: **Analysiert (Ebene 1–2 vollständig belegt, Ebene 3 teilweise)**

Quellen: GAN = Gebrauchsanweisung V4.3 (gedruckte Seiten), SW31 = Produkttraining SW 3.1 (Abschnitt „Menüführung“), D = GAN Anhang D Werkseinstellungen (S. 296–305).

## 0. Menüarten und Navigation (GAN S. 50–53)

| Menüart | Öffnen | Navigation | Schließen |
|---|---|---|---|
| **Softkey-Kontextmenü** | Softkey [QRS/PT], [Ansichten], [Trend] (Monitor) bzw. [Metronom] (Defi) | QRS: Lautstärke durch mehrfaches Drücken durchschalten | Home / Zurück |
| **Parameter-/Kurvenkontextmenü** | Drehrad drehen → Feld wird farbig markiert → drücken | erste Zeile markiert; drehen/drücken; Wertänderung durch erneutes Drücken + Drehen + Drücken | **Home** |
| **Hauptmenü** | Drehrad drücken (ohne markiertes Feld) – beim 3T **nur** per Drehrad | Eintrag drehen/drücken → Untermenü drehen/drücken | Zurück / Home |
| **Konfigurationsdialog** | aus dem Untermenü | Feld markieren (drehen), auswählen (drücken), Wert ändern; Reiter über Softkeys; änderbar = farbig hinterlegt bzw. fett | [OK] speichert, [Abbr.] verwirft |

Beim Auswählen einer neuen Kurve im Kurvenkontextmenü werden die Kurven automatisch aufsteigend sortiert (GAN S. 52).
**Offen (V-MENU-01):** Wie wird zwischen „Kontextmenü öffnen“ und „Hauptmenü öffnen“ unterschieden, wenn ein Feld markiert ist? (Vermutung: Fokus-Zyklus enthält die Felder; Drücken ohne Fokus = Hauptmenü.) **Nicht implementieren, bevor das am Gerät geprüft ist.**

## 1. Softkey-Zeile je Modus

| Modus | Softkeys (Reihenfolge laut Abbildung) | Quelle | Status |
|---|---|---|---|
| Monitor | `QRS/PT` · `Ansichten` · `Trend` · `LZ-EKG` · `R-EKG` · `NIBD` · (7. Softkey: ?) | GAN S. 52 Bild 4-17; KA | Analysiert, 7. Softkey offen |
| AED | `Energie` (wenn freigeschaltet) · `Metronom` · `Verbinden` · `Abbr.` / Upload-Abbruch | GAN S. 70 Bild 5-3 | Positionen offen |
| Manuell | `Sync` · `Metronom` · `Verbinden` · `CPR fort.` · `Abbr.` · Energie-Softkeys | GAN S. 77 Bild 5-8, 80 | Positionen offen |
| Schrittmacher | `Modus` → (`FIX`, `OVR`, …) · `Freq.` · `Intens.` · `Pause` / `Stimulation fortsetzen` · `Aus` | GAN S. 89–91 | Positionen offen |
| Abfragen | `OK` / `Abbr.`, `Ja` / `Nein`, `Start`, `Jetzt`, `Alle` / `Touch` / `Entsperren` | GAN S. 12, 38, 48–49, 88 | Analysiert |
| Code-Eingabe | `0` `1` `2` `3` `4` `→` `Abbr.` | GAN S. 39 Bild 4-2 | Analysiert |

## 2. Hauptmenü (Ebene 1 → 2)

Reihenfolge Ebene 1 laut GAN S. 52 (Bild 4-17): **Alarme, Signale, Drucker, Telemetrie, Bluetooth, EKG, Oximetrie, CO2, NIBD, IBD, Defi, Patient, System.**
Ebene 2 laut SW31 „Menüführung“, ergänzt um Fundstellen in GAN.

```
Hauptmenü
├── Alarme
│   ├── Grenzen                         SW31 · GAN 7.3.3 S.174
│   ├── Auto. Grenzen                   SW31 · GAN S.175–176
│   └── Einstellungen                   SW31 · GAN S.173, 184 (Betreiber-Teil)
├── Signale
│   ├── Kurven                          GAN S.158
│   ├── Parameter                       GAN S.159
│   ├── Ansichten                       GAN S.160, 186
│   ├── Ans. bearb.                     GAN S.187 (nur Betreiber speichert)
│   ├── Trend                           SW31
│   └── Aufzeichnung                    GAN S.204 (RTD-Tracks, ab SW 3.0)
├── Drucker
│   ├── Kurven                          GAN S.161
│   ├── Trend                           GAN S.163
│   ├── R-EKG                           GAN S.164
│   ├── Einstellungen                   GAN S.166, 196
│   ├── Patientendaten                  SW31
│   ├── Trendseite                      GAN S.108, 164
│   ├── Bluetooth-Seite                 SW31
│   ├── webMessage                      GAN S.225
│   └── CPR summary                     SW31
├── Telemetrie
│   ├── Verbinden                       GAN S.220
│   ├── Verbindung trennen              GAN S.217
│   ├── Einstellungen                   GAN S.207–209
│   ├── Dienste                         GAN S.211, 213
│   ├── Netzwerke                       GAN S.215
│   ├── Verbindungen                    GAN S.210
│   ├── Einsatz-Upload                  GAN S.219 (nicht in SW31 → SW-abhängig?)
│   └── Offline-Modus                   GAN S.225
├── Bluetooth
│   ├── Verbinden                       GAN S.223
│   ├── Verbindung trennen              SW31
│   ├── Einstellungen                   GAN S.221
│   ├── Verbindungen                    GAN S.222–223
│   ├── Erkennung                       GAN S.220
│   └── Offline-Modus                   SW31
├── EKG
│   └── Einstellungen                   GAN S.167, 183
├── Oximetrie
│   └── Einstellungen                   GAN S.168
├── CO2
│   └── Einstellungen                   GAN S.170
├── NIBD
│   ├── Start                           SW31
│   ├── Einstellungen                   GAN S.195
│   └── Test                            SW31
├── IBD
│   ├── Kalibrierung P1 … P4            GAN S.151, 172
│   └── Einstellungen                   GAN S.151, 171
├── Defi
│   ├── Einstellungen                   GAN S.182
│   ├── CPR                             GAN S.97, 101, 172, 193
│   └── CPR-Test                        SW31
├── Patient
│   ├── Daten bearbeiten                GAN S.197, 200
│   ├── Einstellungen                   GAN S.192
│   └── Daten löschen                   GAN S.205
└── System
    ├── Einstellungen                   GAN S.155–157, 176–187 (u. a. Stammdaten)
    ├── Info                            GAN S.33 (Softwareversion!)
    ├── Ereignisse                      GAN S.180
    ├── Demo                            GAN S.191 (Betreiber)
    ├── Anmelden                        GAN S.176 (STANDARD / BETREIBER / SERVICE / HERSTELLER)
    └── Pairing starten                 GAN S.12
```

**Abhängigkeiten:** Einträge für nicht installierte Optionen (z. B. IBD) sind am Original vermutlich ausgegraut oder fehlen → **V-MENU-02**. Ob Untermenüs je Anwenderebene unterschiedlich sind → **V-MENU-03**.

## 3. Ebene 3 – Konfigurationsfelder (Auszug aus Werkseinstellungen, Anhang D)

Die vollständige Feldliste je Dialog wird in Phase 1.1b aus GAN Kap. 7 (S. 155–196) und den Konfigurations-Screenshots (Bilder 7-x) erstellt. Bereits aus Anhang D belegt:

| Dialog | Gruppe | Felder (Werkseinstellung) |
|---|---|---|
| System ► Einstellungen | System | Sprache (Englisch) · Zeit/Datum · Autom. Sommerz. (aus) |
| | Bildschirm | Helligkeit (7) · Sparbetrieb (3) · Sparb. nach (5 min) · Farben (Standard / Invertiert / Nacht) |
| | Manuelles Ereignis | Tonaufzeichnung (aus) · Screenshot (aus) |
| | Zugangscodes | Export (aus) |
| | Zugriffsrecht | Man. Defi. (aus) · Schrittm. (aus) |
| | Netzfilter | Frequenz (50 Hz) |
| Signale ► Kurven | | DE, I, II, **II/DE ✓**, **III ✓**, aVR, aVL, aVF, −aVR, V1–V6, **Pleth ✓**, **CO2 ✓**, CPR, P1–P4 · Zeilen (4) |
| Signale ► Parameter | | **HF ✓ SpO2 ✓ PP ✓** Pi, SpCO/SpHb, SpMet, **CO2 ✓**, AF, CPR-Freq., **NIBD ✓**, NIBD sys/MAD/dia, P1 (sys/MAD/dia) … P4, T1, T2, Uhrzeit, Stoppuhr, mCPR-Freq./-Tiefe/-Modus/-Akku · Modus (Horizontal) |
| EKG ► Einstellungen | Bildschirm | Geschwindigkeit (25 mm/s) · Amplitude (×1) · QRS-Marke (an) · Auto Kurve (aus) |
| | QRS-/Pulston | Aktiv (an) · Dynamisch (aus) · Lautstärke (4) · QRS-Ton (Ton2) |
| | Monitoring | Tiefpass 25 Hz · Hochpass 0,5 Hz · 20-Hz-Filter (aus) |
| | Diagnose | Tiefpass 150 Hz |
| Oximetrie ► Einstellungen | | Kurve 25 mm/s, Auto Kurve · Pulston Ton4, Lautst. 4 · AF-Priorität CO2, Mittelung langs. · FastSat (aus), Mittelung 8 s, Sensitivität Normal · SpHb g/dl |
| CO2 ► Einstellungen | | 6,25 mm/s · Skala 0–60 · Auto Kurve · mmHg · AF-Priorität CO2 |
| NIBD ► Einstellungen | | Intervall 5 min · Automatisch (aus) · Anfangsmodus Erw. · Initialdruck 180/120/90 mmHg · RMT (an) |
| IBD ► Einstellungen | | 12,5 mm/s · Skala Auto · Auto Kurve |
| Defi ► Einstellungen | | Auto Energie Man. Erw. 200 J / Kind 50 J · Erinnerung Man. · Analyse · Auto Sync (an) · Auto Energie AED 200/50 J, Gesperrt (an) · preShock CPR · Aufzeichnung AED/Man. (aus) · Autostart Analyse (aus) · Schock-Protokoll (an) · Diskonn.-Signal (aus, 7, Ton1) · Hochladeton AED/Man. (aus) · mCPR-Steuerung |
| Defi ► CPR | | Kompress. 100/min · Beatm. 30:2 / 15:2 4 s · Intervall 2 min · CPR-Zyklus · CPR-Tiefe cm · Entlasten · CPR summary · Audio AAM … · Metronom-Lautstärken 10 · Autostart Metr. AED/Man. (aus) |
| Alarme ► Einstellungen | | Alarm AUS 120 s · Ereignis erzeugen · Erinnerungssignal · Lautstärke 3–10 · Min. Lautst. · Covert Mode (aus) · Klinik-Modus (aus) · VT/VF-Alarm (an) |
| Alarme ► Grenzen | | HF 50/120 · SpO2 90/– · PP 50/120 · SpCO –/10 · SpHb 10/17 g/dl · SpMet –/3 · CO2 30/50 · AF 8/18 · NIBD sys 80–200, dia 40–100 · P1–P4 sys 80–180, dia 50–100 · T1/T2 34,0/39,0 °C |

**Hinweis:** Die Werkseinstellungen sind **nicht** die Konfiguration des Mattseer Geräts. Die Betreiberkonfiguration (z. B. Sprache Deutsch, Auto-Energie, Ansichten) muss erfasst werden (Q-004).

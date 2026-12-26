# PROJECT_STATE – Projektstand MJ_RESQSIM

**Stand:** 2026-12-24 (Version 0.1.0) · **Phase:** M1–M7 in erster Ausbaustufe implementiert, Validierung am Original (M8) offen

## Zusammenfassung
- Referenzunterlagen analysiert: GAN V4.3 (385 S.), Produkttraining SW 3.1 (137 Folien), Kurzanleitung Mattsee
- Ergebnis: DEVICE_REFERENCE, MENU_TREE (Ebene 1–2 vollständig), ALARM_CATALOG (146 Meldungen), VALIDATION_MATRIX (102 Anforderungen, Stand 2026-12-24: 57 getestet, 31 implementiert, 6 in Entwicklung, keine am Original validiert), ARCHITECTURE (Empfehlung), OPEN_QUESTIONS, TEST_PLAN
- **Wichtigster Befund:** Das Original hat 640 × 480 Pixel und kann Screenshots auf die CF-Karte speichern (Drucken lang). Damit sind pixelgenaue Referenzen und automatische Pixelvergleiche möglich. Zusätzlich gibt es einen eingebauten Demo-Modus für Referenzaufnahmen.
- **Offen für M8:** Referenzgerät nur teilweise beschrieben. Fotos, Videos und Tonaufnahmen des Geräts Mattsee (Dezember 2026) sind eingearbeitet; Softwareversion, Variante, Optionen und vollständige Betreiberkonfiguration fehlen → OPEN_QUESTIONS A

## Implementierungsstand (`main`, 2026-12-24)
- **Referenzbasis:** Fotos, Videos und Tonaufnahmen des Geräts Mattsee (Dezember 2026); 26 native 640×480-Screenshots und 37 weitere Bildschirmabbildungen aus der GAN (nicht im Git; auf diesem Rechner fehlt `reference/gan-screenshots/`, dort liegen nur Tonaufnahmen, Frontbild und Herstellerunterlagen). Die Gerätesoftware nutzt DejaVu Sans; die Schrift ist eingebettet.
- **sim-core:** `physio.ts` (14 Rhythmen, 12 Ableitungen + DE, PEA, VES, ST, Artefakte, CPR, Pacing/Capture), `monitor.ts` (Sensoren, HF/PP, SpO₂-Mittelung, NIBD-Ablauf, Trends), `alarms.ts` (Tab. A-6/A-12, Kap. 11.1), `config.ts` (17 Konfigurationsdialoge als Daten), `device.ts` mit Teilsystemen in `device/` (Menüs, Kontextmenüs, Dialoge, Anwenderebenen, AED nach Anhang H, Manuell/Sync, Pacer, Metronom, CPR-Timer, Module, Drucker, Einsatz, Demo).
- **monitor** (`apps/monitor`): Renderer nach vermessenen Screenshots, Audio Engine (Alarmtöne nach Tab. A-12, Sprachansagen aus Geräteaufnahmen), Testoberfläche mit Referenz-Overlay, Ausdrucke (Drucker, R-EKG).
- **Instruktor-App:** ein Weg von der Auswahl bis zur Nachbesprechung, in der Übung nur Maßnahmen, Patient und nächster Schritt (alles Seltene hinter „Mehr“ und „Patient ändern“), Szenariotraining (Bibliothek in `scenarios.ts` mit 56 Bibliotheksszenarien, alle mit Verlauf am Gerät, dazu Kern-, Einstiegs- und Kinderszenarien; Ablauf mit Phasen und Auslösern nach Gerätezeit, erwartete Maßnahmen nach Team RS/NFS/NKA/NKV, Medikamentenwirkung nach AML I/II), Debriefing mit Protokoll (PDF) und Beobachtungen vom Handy, Durchsage, helles und dunkles Design. Aussehen verbindlich nach [UI_INSTRUKTOR.md](UI_INSTRUKTOR.md).
- **iPad:** drei Testrunden am Gerät eingearbeitet (Vollbild, breite Monitor-Anordnung, Safari-Ränder, Zoomsperre); danach Instruktor für Fingerbedienung überarbeitet (2026-12-23).
- **resqsim-hub:** Python/FastAPI-Server für den Einsatz: Relay, Zentrale, Publikumsansicht, IP-Kameras und Mikrofone, Durchsage über Lautsprecher am Raspberry Pi, Aufnahme, Export, Cloudflare-Tunnel, Zugangsstufen.
- **Erklärseite** (`apps/explainer`): 3D-Modell des ganzen Aufbaus, Jakob und Markus erklären jedes Teil mit Stimme und Gesten, eine Offline-Datei.
- **Qualität:** `npm run check` (Typen, ESLint, Ruff, Unit-Tests) lokal und als GitHub Action bei jedem Push.
- **Tests:** Stand 2026-12-25: 964 Vitest-Tests (instructor 378, sim-core 347, center 57, explainer 109, web-shared 46, audience 20, monitor 7) und 220 Hub-Tests, `npm run check` grün; 29 Browser-Suites in `e2e/` (`npm run e2e`, bei dieser Aktualisierung nur ein Teil ausgeführt), darunter `screens`: 33 Gerätebilder gegen Sollbilder des Simulators. Der Abgleich mit Original-Screenshots fehlt noch.
- **Bekannte Lücken / Annahmen:** Hochfahr- und Ausschaltdauer, Metronomklang, ein Teil der Sprachansagen, Originalsymbole, Beschleunigung des Drehrads, Auto-Grenzen-Algorithmus, NIBD-Ablassgeschwindigkeit, Layouts nicht abgebildeter Dialoge (Oximetrie, CO2, Defi, System, Patient). Im Code als ANNAHME markiert, vollständig in der [Checkliste](CHECKLISTE_GERAETETERMIN.md).
- **Nächste Schritte:** siehe unten.

## Ursprüngliche Begründung für den späten Code-Start (historisch)
Masterprompt §31 verlangt vor jeder Oberfläche die Referenzanalyse. Die erste belastbare Programmierarbeit (M1 unten) hängt nicht vom Referenzgerät ab und kann sofort nach Freigabe der Architektur (Q-030) beginnen.

## Entwicklungsplan mit Meilensteinen

| M | Inhalt | Abnahmekriterium (überprüfbar) | Abhängig von |
|---|---|---|---|
| **M0** Referenzgerät | Q-001…Q-006 beantwortet; R-01 (Screenshots aller Ansichten), R-02 (Videos), R-03 (Audio) erhoben | DEVICE_REFERENCE §1 ausgefüllt, Referenzordner mit ≥ 80 Screenshots, Ton- und Videoliste vollständig | Termin am Gerät |
| **M1** Fundament | Monorepo, sim-core mit Simulationsuhr, Input Engine (alle Tasten inkl. Kurz/Lang/Halten, Encoder), Event Engine, Geräteprofil + Werkseinstellungen (Anhang D) als Daten, Dev-Panel-Grundgerüst, CI mit Tests | Unit-Tests für alle INP-xxx grün; Langdruck-Schwellen testbar; `pnpm dev` startet Gerät + Dev-Panel im LAN | Q-030 |
| **M2** Display-Gerüst | Canvas 640 × 480, Kalibrierung (mm/ganzzahlig), Zonen-Layout aus R-01 vermessen, Bitmap-Font, Status-/Alarmzeile, Softkey-Zeile, Overlay-Vergleichswerkzeug | Overlay mit Original-Screenshot „Monitor Ansicht 1 leer“: Zonengrenzen ± 1 px | M0, M1 |
| **M3** Menüsystem | Hauptmenü, alle Untermenüs, Konfigurationsdialoge, Kontextmenüs, Anwenderebenen, Speichern nur mit Recht | jeder Pfad aus MENU_TREE als E2E-Test; Pixelvergleich je Dialog | M2, V-MENU-01…03 |
| **M4** Monitoring | Physio Engine (Rhythmus-Grundkatalog), Waveform Engine (EKG-Ableitungen, Pleth, CO₂), Parameterfelder, Sensorzustände, NIBD-Messablauf, Trends | Rhythmen fachlich abgenommen (RS/NFS + Arzt), 60 fps auf iPad, Konsistenztests HF ↔ Pleth ↔ PP | M2 |
| **M5** Alarme + Audio | Alarm Engine komplett, Alarmtöne nach Tab. A-12, QRS-Ton, Drehrad-Leuchte | akustischer Vergleich mit R-03; Alarmkatalog-Einträge des Referenzumfangs implementiert | M4, R-03 |
| **M6** Therapie | AED, Manuell, Sync, Pacer, Metronom, CPR-Timer, Schockprotokoll (virtuell) | Video-Vergleich der Abläufe (Timing ± 200 ms), alle THR-xxx getestet | M5, R-02 |
| **M7** Module + Zusatz | Modulverbund, Funk/IR, Akku, P-Box-Display, Drucker, Einsatz-Übersicht, Ereignisse, Demo-Modus | Fehlerzustände aus Kap. 11 im Umfang auslösbar | M6 |
| **M8** Validierung | vollständiger Abgleich, iPad-Hardwaretests, Langzeit, Abweichungsdokumentation, Abnahme | Definition of Done (Masterprompt §29) | alle |

Parallel und unabhängig davon möglich: Gehäusekonstruktion (braucht R-06 + iPad-Wahl), Hardware-Prototyp Encoder + Taster an ESP32 (braucht Q-013).

## Nächste konkrete Schritte
1. **Repo-Sichtbarkeit (Markus):** Das GitHub-Repo ist öffentlich und enthält Geräteansagen, corpuls-Logo und Fachunterlagen → privat stellen oder Rechte klären (Q-031, Q-032)
2. **Generalprobe:** alle Browser-Suites, danach ein ganzes Training mit iPads, Kameras, Mikrofonen und Leinwand vom Aufbau bis zum Debriefing; dabei WLAN-Ausfall und Langzeitlauf prüfen (TEST_PLAN Abschnitt 2)
3. **Gerätetermin (Markus & Jakob):** Abgleich am Mattseer corpuls3 mit BETREIBER-Zugang nach [CHECKLISTE_GERAETETERMIN.md](CHECKLISTE_GERAETETERMIN.md), zuerst System ► Info
4. **Fachliche Abnahme:** Rhythmen, R-EKG-Befundtexte und Szenarien durch Ausbildungsleitung bzw. Arzt/Ärztin
5. **Dienststelle:** Herstellerfreigabe schriftlich ablegen, Umfang für Audio und GAN-Inhalte klären (Q-031); Symbole und Maßzeichnung anfragen (R-05, R-06)

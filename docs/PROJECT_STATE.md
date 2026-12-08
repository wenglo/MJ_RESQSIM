# PROJECT_STATE – Projektstand MJ_RESQSIM

**Stand:** 2026-12-08 · **Phase:** 1.1 Referenzanalyse (erster Durchlauf abgeschlossen) · **Code:** noch keiner (bewusst, siehe unten)

## Zusammenfassung
- Referenzunterlagen analysiert: GAN V4.3 (385 S.), Produkttraining SW 3.1 (137 Folien), Kurzanleitung Mattsee
- Ergebnis: DEVICE_REFERENCE, MENU_TREE (Ebene 1–2 vollständig), ALARM_CATALOG (146 Meldungen), VALIDATION_MATRIX (102 Anforderungen: 64 analysiert, 16 spezifiziert, 22 nicht analysiert), ARCHITECTURE (Empfehlung), OPEN_QUESTIONS, TEST_PLAN
- **Wichtigster Befund:** Das Original hat 640 × 480 Pixel und kann Screenshots auf die CF-Karte speichern (Drucken lang). Damit sind pixelgenaue Referenzen und automatische Pixelvergleiche möglich. Zusätzlich gibt es einen eingebauten Demo-Modus für Referenzaufnahmen.
- **Blocker für Phase 1.2:** Referenzgerät nicht identifiziert (SW-Version, Variante, Optionen, Betreiberkonfiguration) → OPEN_QUESTIONS A

## Warum noch kein Code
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
1. **Markus & Jakob:** Termin am Mattseer corpuls3 mit BETREIBER-Zugang: System ► Info fotografieren, Typenschilder, Front, dann systematisch Screenshots (Drucken lang) nach Liste R-01, Videos R-02
2. **Dienststelle:** Umfang der Herstellerfreigabe schriftlich (Q-031) und Anfrage an GS nach Font, Symbolen, Audio-/Sprachdateien, Maßzeichnung (R-03…R-06)
3. **Entscheidung:** Architektur freigeben (Q-030), iPad-Modell (ARCHITECTURE §5)
4. Danach: M1 starten

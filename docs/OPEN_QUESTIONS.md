# OPEN_QUESTIONS – offene Verifikationspunkte und fehlende Referenzen

Stand: 2026-12-24. **Blocker** = blockiert den Status „Am Originalgerät validiert“ (M8); die Entwicklung selbst ist nicht blockiert. „Teilweise“ = durch Fotos, Aufnahmen und Videos des Geräts Mattsee (Dezember 2026) belegt, Rest offen.

Für den Termin am Gerät: **[CHECKLISTE_GERAETETERMIN.md](CHECKLISTE_GERAETETERMIN.md)** – alle offenen Punkte und `ANNAHME`-Stellen als Abhakliste, mit Screenshot-Namen für den automatischen Bildvergleich (`npm run e2e -- screens`).

## A. Referenzgerät identifizieren (Blocker)

| ID | Frage | Wie klären | Blockiert |
|---|---|---|---|
| Q-001 | Welche **Softwareversion** läuft auf dem Mattseer Gerät (alle drei Module)? | Hauptmenü ► System ► Info fotografieren (alle Seiten) | alles Visuelle |
| Q-002 | **corpuls3 oder corpuls3T**? Defi **Standard oder SLIM**? Funkmodul-Generation (Ziffernsymbol)? | Typenschilder fotografieren (Monitoreinheit, P-Box, Defi) | Gehäuse, Touch ja/nein |
| Q-003 | Welche **Optionen** sind installiert (SpO₂ Masimo rainbow?, CO₂, NIBD, IBD, Temperatur, CPR primeCPR, R-EKG-Interpretation, KVK, Telemetrie)? **Teilweise:** laut Kurzanleitung Mattsee in Gebrauch: Monitoring- und Diagnose-EKG, SpO₂, CPR (primeCPR), CO₂, NIBD. Offen: IBD, Temperatur, übrige Optionen | System ► Info / Optionsseite, Fotos der P-Box-Anschlüsse | Menü- und Funktionsumfang |
| Q-004 | **Betreiberkonfiguration**. **Teilweise** aus Fotos übernommen: Ansichten „Standard“ und „Intensiv“, Defi- und Schrittmacher-Ansicht, Alarmgrenzen (ohne IBD), Alarm AUS 120 s, NIBD-Initialdruck 160 mmHg, Hochladeton an, Code MAN. DEFI. Offen: übrige Konfigurationsdialoge (Auto-Energie, Metronom-Autostart, Zugriffsrechte, Code SCHRITTM. …) | alle Konfigurationsdialoge per Screenshot (Drucken lang), ggf. Export der Konfiguration über corpuls.manager | Defaults |
| Q-005 | **Beschriftung der Defi-Tastatur** (Manuell oder Energie?). Simulator: deutsch (`ANNAHME` in `front.ts`) | Foto der Front | Front, Input |
| Q-006 | Anwenderebene im Alltag (STANDARD?) und wer hat BETREIBER-Zugang? | Dienststellenleitung | Berechtigungsmodell |

## B. Fehlende Originalreferenzen (Beschaffungsliste)

| ID | Benötigt | Methode | Priorität |
|---|---|---|---|
| R-01 | **CF-Karten-Screenshots** (640 × 480) jeder Ansicht: Monitor (Ansicht 1–6, Big-View), Hauptmenü und *jedes* Untermenü, alle Konfigurationsreiter, Kontextmenüs, AED (alle Phasen), Manuell (Laden, Bereit, Sync), Pacer (alle Modi), Trend, LZ-EKG, R-EKG, Einsatz-Übersicht, Alarmhistorie, Abfragen, Sperre, Code-Eingabe, Invertiert, Nacht | Taste Drucken ≥ 3 s, Auslesen mit corpuls.manager REVIEW; Demo-Modus und corpuls simulator nutzen | **hoch** |
| R-02 | **Video mit Ton** von Einschalten, Ausschalten, AED-Ablauf komplett, manueller Schock, Pacer-Start, Alarmauslösung. **Teilweise:** Alarmfarben und Ladeton aus Videos gemessen; offen sind die Zeiten (Checkliste Abschnitt 2) | Smartphone auf Stativ, frontal, 60 fps, leiser Raum | hoch |
| R-03 | **Audioaufnahmen.** **Teilweise (2026-12-09):** vorhanden und nachgemessen sind QRS/PT-Ton, Alarm hoch und mittel, Tastenton, Ladeton, Bereitton, NIBD-Pumpe, Drucker, Drehrad; fünf Sprachansagen (Elektroden lose, Analyse-Taste, nicht berühren, kein Schock, HLW). Offen: Metronom, Alarm niedrig, Diskonnektion, übrige QRS-Töne, übrige Ansagen (bis dahin männliche Systemstimme) | Aufnahme mit externem Mikrofon in 30 cm Abstand oder Herstellerdateien | mittel |
| R-04 | ~~**Schriftart(en)** der Geräteoberfläche~~ geklärt: DejaVu Sans, eingebettet | – | erledigt |
| R-05 | **Symbole** (Verbindung, Akku, Telemetrie, Bluetooth, Alarm, Auto Analyse, Herz, Pacer-Raute …) als Originalgrafik | Hersteller; GAN Anhang A (S. 287–293) als Inventar | mittel |
| R-06 | **Maßzeichnung bzw. 3D-Daten** der Monitoreinheit (Tastenpositionen, Display-Ausschnitt, Drehrad Ø) | Hersteller anfragen. Alternativ mit Schieblehre messen und Fotos frontal mit Maßstab | mittel (für Gehäuse) |
| R-07 | Bedienablauf-Videos zu Menüs (Rad-Rasterung, Geschwindigkeit, Wiederholverhalten beim schnellen Drehen) | Video + Zählen | mittel |
| R-08 | Ausdrucke (Protokoll, Schockprotokoll, Echtzeit, Screenshot) als Scan | Scanner 600 dpi | niedrig |
| R-09 | Gültige ÖRK-Lehrmeinung und Algorithmen LV Salzburg (für Szenarien, nicht für die Gerätelogik) | Ausbildungsleitung | niedrig (Phase 2) |

## C. Verhalten – zu verifizieren am Original

| ID | Frage |
|---|---|
| V-MENU-01 | Drehrad drücken: Wann öffnet sich das Hauptmenü, wann ein Kontextmenü? Wie sieht der Fokuszyklus aus? Simulator: markiertes Feld → Kontextmenü, sonst Hauptmenü |
| V-MENU-02 | Wie erscheinen Menüeinträge nicht installierter Optionen (ausgegraut, fehlend, Meldung)? |
| V-MENU-03 | Unterscheiden sich die Menüs zwischen STANDARD und BETREIBER? |
| V-SK-01 | Belegung des 7. Softkeys im Monitormodus; exakte Softkey-Positionen in AED/Manuell. **Teilweise:** Schrittmacher (Intens., Modus, Freq. mittig), Code-Eingabe und Abfragen nach Foto Mattsee umgesetzt |
| V-BOOT-01 | **Teilweise:** Ein- und Ausschaltbildschirm nach Fotos Mattsee umgesetzt. Offen: Dauer (Simulator 6 s, über AED/Manuell 3,5 s, Ausschalten 3 s) und Wortlaut der Moduszeile bei AED/Manuell |
| V-ENC-01 | ~~Rastenzahl pro Umdrehung~~ (geklärt: 16 Rasten, 2026-12-09). Offen: Beschleunigung, Wertegrenzen (Simulator: Listen laufen um, Energie und Schrittmacherwerte mit Anschlag) |
| V-AED-01 | Exaktes Timing von Analyse-, Lade- und Schockansagen (Simulator: Analyse 8 s). **Geklärt** aus Aufnahmen Mattsee: keine Ansage „Schock empfohlen“, bei schockbarem Rhythmus wird direkt geladen; ohne Elektroden zuerst Ansage und Meldung „Therapieelektroden lose“ |
| V-ALARM-01 | ~~Abfolge der 10 Impulse beim Hochprioritätsalarm~~ geklärt (Aufnahme 2026-12-09): C5 E5 G5 – G5 C6, zweimal im Abstand 1,13 s |
| V-WAVE-01 | Sweep-Darstellung: Simulator mit löschendem Balken, Lücke ≈ 14 px (an der GAN-Abbildung S. 94 gemessen); am Gerät bestätigen |

## D. Projekt- und Rechtsfragen

| ID | Frage | Wer |
|---|---|---|
| Q-010 | Kurzanleitung vs. GAN: Langdruck „Einsatz“ / „Drucken“ – Layout der KA prüfen | Markus/Jakob am Gerät |
| Q-012 | Darstellung „exakt mm“ vs. „ganzzahliges Pixelraster“ – was ist wichtiger? | Auftraggeber |
| Q-013 | ~~Rastenzahl des Original-Drehrads~~ geklärt: 16 Rasten pro Umdrehung (2026-12-09) | erledigt |
| Q-020 | ~~Telemetrie, webMessage, Bluetooth-Geräte, KVK, ECGmax außerhalb des Referenzumfangs?~~ **Entschieden 2026-12-10:** jeder Menüpunkt bekommt die Funktion laut GAN (umgesetzt, siehe DEVICE_REFERENCE). KVK/ECGmax ohne Lizenz. | Auftraggeber |
| Q-021 | R-EKG-Interpretation: **umgesetzt** als vereinfachte eigene Auswertung (`rekgAnalysis.ts`, Texte nach GAN Bild 6-13 bis 6-15, kein zertifiziertes Verfahren) statt nur vorab definierter Texte. Offen: Bestätigung dieses Umfangs, fachliche Durchsicht der Befundtexte | Auftraggeber |
| Q-030 | Architektur: in der Praxis entschieden und umgesetzt (TypeScript-Monorepo, Canvas 640 × 480), als Server Python/FastAPI (`apps/resqsim-hub`) statt Node. Offen: förmliche Bestätigung | Markus & Jakob |
| Q-031 | ~~Herstellerfreigabe für Logo und Schrift~~ geklärt (2026-12-10): Freigabe des Herstellers, die Schrift 1:1 nachzubauen bzw. eine sehr ähnliche zu verwenden; corpuls-Logo und Wortmarke „corpuls³“ liegen deshalb im Repo (`apps/monitor/src/assets/`). Noch offen: schriftliche Ablage der Freigabe, Umfang für Audio/Sprachansagen und GAN-Inhalte, öffentliches Repo (Q-032) | teilweise erledigt |
| Q-032 | ~~Ist das GitHub-Repo `wenglo/MJ_RESQSIM` öffentlich?~~ **Ja, öffentlich** (2026-12-24 ohne Anmeldung abrufbar). **Dringend zu entscheiden:** auf privat stellen oder die Rechte an den enthaltenen fremden Inhalten klären: Geräteansagen (`apps/monitor/public/voice`), corpuls-Logo und Wortmarke (`apps/monitor/src/assets`), PDFs in `fachwissen/` (siehe Q-031) | Markus |
| Q-033 | Fotos und Tonaufnahmen am Mattseer Gerät waren im Dezember 2026 möglich. Offen: Termin für den vollständigen Abgleich außer Dienst mit BETREIBER-Login; gibt es einen corpuls simulator / eine Testbox? | Dienststellenleitung |

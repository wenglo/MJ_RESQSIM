# OPEN_QUESTIONS – offene Verifikationspunkte und fehlende Referenzen

Stand: 2026-12-10. **Blocker** = blockiert die Festlegung des Referenzgeräts bzw. Phase 1.2.

Für den Termin am Gerät: **[CHECKLISTE_GERAETETERMIN.md](CHECKLISTE_GERAETETERMIN.md)** – alle offenen Punkte und `ANNAHME`-Stellen als Abhakliste, mit Screenshot-Namen für den automatischen Bildvergleich (`npm run e2e -- screens`).

## A. Referenzgerät identifizieren (Blocker)

| ID | Frage | Wie klären | Blockiert |
|---|---|---|---|
| Q-001 | Welche **Softwareversion** läuft auf dem Mattseer Gerät (alle drei Module)? | Hauptmenü ► System ► Info fotografieren (alle Seiten) | alles Visuelle |
| Q-002 | **corpuls3 oder corpuls3T**? Defi **Standard oder SLIM**? Funkmodul-Generation (Ziffernsymbol)? | Typenschilder fotografieren (Monitoreinheit, P-Box, Defi) | Gehäuse, Touch ja/nein |
| Q-003 | Welche **Optionen** sind installiert (SpO₂ Masimo rainbow?, CO₂, NIBD, IBD, Temperatur, CPR primeCPR, R-EKG-Interpretation, KVK, Telemetrie)? | System ► Info / Optionsseite, Fotos der P-Box-Anschlüsse | Menü- und Funktionsumfang |
| Q-004 | **Betreiberkonfiguration** (Sprache, Ansichten 1–6, Alarmgrenzen, Auto-Energie, Metronom-Autostart, Zugriffsrechte, PINs, Hochladeton …) | alle Konfigurationsdialoge per Screenshot (Drucken lang), ggf. Export der Konfiguration über corpuls.manager | Defaults |
| Q-005 | **Beschriftung der Defi-Tastatur** (Manuell oder Energie?) | Foto der Front | Front, Input |
| Q-006 | Anwenderebene im Alltag (STANDARD?) und wer hat BETREIBER-Zugang? | Dienststellenleitung | Berechtigungsmodell |

## B. Fehlende Originalreferenzen (Beschaffungsliste)

| ID | Benötigt | Methode | Priorität |
|---|---|---|---|
| R-01 | **CF-Karten-Screenshots** (640 × 480) jeder Ansicht: Monitor (Ansicht 1–6, Big-View), Hauptmenü und *jedes* Untermenü, alle Konfigurationsreiter, Kontextmenüs, AED (alle Phasen), Manuell (Laden, Bereit, Sync), Pacer (alle Modi), Trend, LZ-EKG, R-EKG, Einsatz-Übersicht, Alarmhistorie, Abfragen, Sperre, Code-Eingabe, Invertiert, Nacht | Taste Drucken ≥ 3 s, Auslesen mit corpuls.manager REVIEW; Demo-Modus und corpuls simulator nutzen | **hoch** |
| R-02 | **Video mit Ton** von Einschalten, Ausschalten, AED-Ablauf komplett, manueller Schock, Pacer-Start, Alarmauslösung | Smartphone auf Stativ, frontal, 60 fps, leiser Raum | hoch |
| R-03 | **Audioaufnahmen** aller Töne (QRS Ton1–4, Pulston, Alarm hoch/mittel/niedrig, Erinnerung, Tastenton, Hochladeton, Bereitton, Metronom, Diskonnektion, Start-up) und aller **Sprachansagen** in der Gerätesprache | Herstellerdateien anfragen (bevorzugt), sonst Aufnahme mit externem Mikrofon in 30 cm Abstand | hoch |
| R-04 | **Schriftart(en)** der Geräteoberfläche | Hersteller anfragen. Alternativ Bitmap-Glyphen aus R-01 rekonstruieren | hoch |
| R-05 | **Symbole** (Verbindung, Akku, Telemetrie, Bluetooth, Alarm, Auto Analyse, Herz, Pacer-Raute …) als Originalgrafik | Hersteller; GAN Anhang A (S. 287–293) als Inventar | mittel |
| R-06 | **Maßzeichnung bzw. 3D-Daten** der Monitoreinheit (Tastenpositionen, Display-Ausschnitt, Drehrad Ø) | Hersteller anfragen. Alternativ mit Schieblehre messen und Fotos frontal mit Maßstab | mittel (für Gehäuse) |
| R-07 | Bedienablauf-Videos zu Menüs (Rad-Rasterung, Geschwindigkeit, Wiederholverhalten beim schnellen Drehen) | Video + Zählen | mittel |
| R-08 | Ausdrucke (Protokoll, Schockprotokoll, Echtzeit, Screenshot) als Scan | Scanner 600 dpi | niedrig |
| R-09 | Gültige ÖRK-Lehrmeinung und Algorithmen LV Salzburg (für Szenarien, nicht für die Gerätelogik) | Ausbildungsleitung | niedrig (Phase 2) |

## C. Verhalten – zu verifizieren am Original

| ID | Frage |
|---|---|
| V-MENU-01 | Drehrad drücken: Wann öffnet sich das Hauptmenü, wann ein Kontextmenü? Wie sieht der Fokuszyklus aus? |
| V-MENU-02 | Wie erscheinen Menüeinträge nicht installierter Optionen (ausgegraut, fehlend, Meldung)? |
| V-MENU-03 | Unterscheiden sich die Menüs zwischen STANDARD und BETREIBER? |
| V-SK-01 | Belegung des 7. Softkeys im Monitormodus; exakte Softkey-Positionen in AED/Manuell/Pacer |
| V-BOOT-01 | Dauer und Bildfolge des Hochfahrens; Unterschied beim Start über AED/Manuell |
| V-ENC-01 | ~~Rastenzahl pro Umdrehung~~ (geklärt: 16 Rasten, 2026-12-09), Beschleunigung, Wertegrenzen (Anschlag oder Umlauf?) |
| V-AED-01 | Exakte Abfolge und Timing von Analyse-, Lade- und Schockansagen; Verhalten bei Elektroden lose |
| V-ALARM-01 | Abfolge der 10 Impulse beim Hochprioritätsalarm (Tonfolge 523/659/784/1047 Hz → Muster) |
| V-WAVE-01 | Sweep-Darstellung: löschender Balken oder Scrollen? Breite der Löschlücke? |

## D. Projekt- und Rechtsfragen

| ID | Frage | Wer |
|---|---|---|
| Q-010 | Kurzanleitung vs. GAN: Langdruck „Einsatz“ / „Drucken“ – Layout der KA prüfen | Markus/Jakob am Gerät |
| Q-012 | Darstellung „exakt mm“ vs. „ganzzahliges Pixelraster“ – was ist wichtiger? | Auftraggeber |
| Q-013 | ~~Rastenzahl des Original-Drehrads~~ geklärt: 16 Rasten pro Umdrehung (2026-12-09) | erledigt |
| Q-020 | ~~Telemetrie, webMessage, Bluetooth-Geräte, KVK, ECGmax außerhalb des Referenzumfangs?~~ **Entschieden 2026-12-10:** jeder Menüpunkt bekommt die Funktion laut GAN (umgesetzt, siehe DEVICE_REFERENCE). KVK/ECGmax ohne Lizenz. | Auftraggeber |
| Q-021 | Sind Ruhe-EKG-Interpretation (Glasgow / corpuls ACS) und deren Texte im Umfang? Die Interpretation ist Herstellersoftware → nur szenariogesteuerte, vorab definierte Befundtexte | Auftraggeber |
| Q-030 | Freigabe der Architektur (TypeScript-Monorepo, Canvas 640 × 480, Node-Server) | Markus & Jakob |
| Q-031 | ~~Herstellerfreigabe für Logo und Schrift~~ geklärt (2026-12-10): Freigabe des Herstellers, die Schrift 1:1 nachzubauen bzw. eine sehr ähnliche zu verwenden; corpuls-Logo und Wortmarke „corpuls³“ liegen deshalb im Repo (`apps/c3-device/src/assets/`). Noch offen: schriftliche Ablage der Freigabe, Umfang für Audio/Sprachansagen und GAN-Inhalte, öffentliches Repo (Q-032) | teilweise erledigt |
| Q-032 | Ist das GitHub-Repo `wenglo/MJ_RESQSIM` öffentlich? Falls ja: Referenzmaterial strikt außerhalb halten | Markus |
| Q-033 | Ist das Mattseer Gerät für Referenzaufnahmen außer Dienst verfügbar (Demo-Modus, BETREIBER-Login)? Gibt es einen corpuls simulator / eine Testbox? | Dienststellenleitung |

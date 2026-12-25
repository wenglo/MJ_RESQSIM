# MJ_RESQSIM
A Rescue Simulation Platform by Jakob and Markus

Ausbildungssimulation eines corpuls3 (Monitor/Defibrillator) mit Instruktor-App, Szenariotraining und Debriefing.
⚠ Kein Medizinprodukt.

## Einrichten auf einem Laptop (einmalig)
1. Repo holen – `git clone` oder auf GitHub *Code → Download ZIP* und entpacken. Am besten an einen festen Ort ohne Leerzeichen,
   z. B. `C:\RESQSIM`. Sollen mehrere Windows-Benutzer RESQSIM nutzen, an einen Ort, auf den alle schreiben dürfen (nicht in
   einen Benutzerordner) – der Hub legt dort Aufnahmen und Einstellungen ab.
2. Im Ordner **`RESQSIM_starten.cmd`** doppelklicken. Beim ersten Mal installiert das Skript, was fehlt (Node 22, Python,
   ffmpeg, MediaMTX, cloudflared – per `winget` bzw. `nvm`; Windows fragt evtl. nach Administratorrechten), richtet die
   Python-Umgebung ein und baut die Weboberfläche. Das dauert einige Minuten.
3. Danach steht **RESQSIM** im Startmenü (legt der Start selbst an). An die Taskleiste: im Startmenü Rechtsklick auf
   „RESQSIM“ → „An Taskleiste anheften“.
4. Windows fragt beim ersten Start, ob Python Verbindungen annehmen darf: für das Netz des Trainings **zulassen**
   (das Router-Netz am besten als *Privates Netzwerk* einstellen) – sonst erreichen Tablets und Handys den Laptop nicht.

Jeder weitere Windows-Benutzer startet einmal `RESQSIM_starten.cmd` (bzw. `scripts\install-shortcut.ps1`), dann hat auch er
den Eintrag. Wird der Ordner verschoben, richtet der nächste Start den Eintrag neu aus.

## Starten und Beenden
- **Starten:** Startmenü bzw. Taskleiste **RESQSIM** (oder `RESQSIM_starten.cmd`, `npm start`). Die Zentrale öffnet sich im
  Browser; das Fenster läuft minimiert. Läuft RESQSIM schon, öffnet ein Klick nur die Zentrale.
- **Beenden:** nicht nötig – Fenster schließen, Laptop herunterfahren oder laufen lassen; der nächste Start räumt Reste auf und
  schließt unterbrochene Aufnahmen ab. Sofort freigeben: **RESQSIM beenden** (oder `RESQSIM_beenden.cmd`, `npm run stop`).
- **Startmenü-Einträge entfernen:** `scripts\install-shortcut.ps1 -Remove` (werden dann auch nicht mehr automatisch angelegt;
  wieder anlegen: `npm run shortcut`).

Details (Netzwerk, Kameras, öffentlicher Zugang, Aufnahme): [apps/resqsim-hub/README.md](apps/resqsim-hub/README.md)

## iPad als Monitor oder Instruktor (iPad 10,9"/11", iPadOS 17 oder neuer)
1. In der Zentrale unter *Geräte verbinden* den QR-Code **Monitor** bzw. **Instruktor** mit der Kamera des iPads scannen –
   die Seite öffnet sich in Safari und meldet sich an.
2. **Vollbild:** einmal irgendwo hintippen – Monitor und Instruktor schalten in Safari ins Vollbild (ohne Adress- und
   Tableiste; ✕ oben links beendet es, das nächste Antippen holt es zurück). Die Seiten halten die Stelle des ✕ und die
   blasse Statusleiste frei. Zoomen ist gesperrt.
   Symbol am Home-Bildschirm: **Teilen ► Zum Home-Bildschirm** (MJ-Logo mit orangem Band „MONITOR“ bzw. dunkelblauem
   Band „INSTRUKTOR“). Zeigt iPadOS dabei den Schalter „Als Web-App öffnen“, ausschalten: Als Web-App gibt es kein Vollbild,
   die Statusleiste bleibt und iPadOS zeichnet darunter verschwommen. Fragt die Seite nach der PIN, steht sie unten in der Zentrale.
3. **Einstellungen ► Anzeige & Helligkeit ► Automatische Sperre: Nie.** Im LAN läuft RESQSIM über http; dort darf der
   Browser den Bildschirm nicht selbst wach halten (das geht nur über https, z. B. den öffentlichen Zugang).
4. Ausrichtung sperren (Kontrollzentrum): Monitor quer. Instruktor quer oder hoch, beides passt ohne Scrollen.
5. Monitor im Gehäuse: **Geführter Zugriff** (Einstellungen ► Bedienungshilfen) verhindert das Verlassen der App durch
   Wischgesten. Ton: Lautstärke am iPad hoch; die Töne starten mit dem ersten Tastendruck am Gerät (Vorgabe von iPadOS).

Der Monitor nutzt am iPad quer die ganze Breite (Front ohne corpuls-Logo, Druckerschacht dicht unter den Softkeys).
Der Instruktor passt auch im normalen Safari-Tab mit Adress- und Tableiste ohne Scrollen (dann etwas kompakter); geprüft mit
`npm run e2e -- fit` in 1180 × 820, 820 × 1180 und den Safari-Höhen 1180 × 690, 820 × 1049.

## Entwickeln
```
npm install
npm run dev       # Gerät + Instruktor im Browser
npm run check     # Typecheck, Lint (ESLint, Ruff) und alle Unit-Tests
npm run e2e       # Browser-Tests
```

| Teil | Beschreibung |
|---|---|
| [packages/sim-core](packages/sim-core) | Simulationskern (Gerät, Physiologie, Alarme) |
| [packages/web-shared](packages/web-shared) | gemeinsamer Browser-Code (Steuerprotokoll, Relay, Hub, Streams) |
| [apps/monitor](apps/monitor/README.md) | corpuls3-Gerät |
| [apps/instructor](apps/instructor/README.md) | Instruktor-App mit Szenarien und Debriefing |
| [apps/center](apps/center) | Zentrale (Aufbau) |
| [apps/audience](apps/audience) | Publikum, Kamera-Seite und Beobachter-Seite |
| [apps/explainer](apps/explainer/README.md) | 3D-Erklärseite des Aufbaus (eine Offline-Datei) |
| [e2e](e2e/README.md) | Browser-Systemtests |
| [apps/resqsim-hub](apps/resqsim-hub/README.md) | Server für den Einsatz (Kameras, Aufnahme, Tunnel) |
| [docs](docs) | Anforderungen, Gerätereferenz, Validierung, Changelog |

Projektregeln für Mitarbeit (auch mit Claude Code): [CLAUDE.md](CLAUDE.md)

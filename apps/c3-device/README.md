# c3-device – corpuls3-Simulation

⚠ Ausbildungssimulation, kein Medizinprodukt. Stand und offene Punkte: `docs/PROJECT_STATE.md`, `docs/VALIDATION_MATRIX.md`.

## Einmalig
Node.js (LTS) installieren, dann im Repo-Ordner:
```
npm install
```

## Monitor im Browser + Instruktor am Handy
```
npm run dev
```
Vite zeigt zwei Adressen an, z. B.
```
Local:   http://localhost:5173/
Network: http://192.168.1.23:5173/
```
- **Monitor (PC/iPad):** `http://<Network-IP>:5173/`
  – zeigt nur den Monitor (Frontplatte mit Display, Tasten, Drehrad und LEDs in den Farben des Originals), bildschirmfüllend; Außengehäuse kommt aus dem 3D-Druck. Gesteuert wird ausschließlich über die Instruktor-App.
  – Testoberfläche für die Entwicklung (Referenz-Overlay, Front-Maße, Ereignisprotokoll): `…/?dev=1`
  – nur Bedienelemente auf Schwarz: `…/?face=0`
  – Tasten sind deutsch beschriftet (Manuell/Laden/Einsatz); englisch wie im Referenzbild (Energy/Charge/Browser): `&keys=en`
  – maßstabsgetreu in mm (für die Gehäusekonstruktion): `&ppi=264` (Pixeldichte des Tablets, z. B. iPad Pro 12,9″/13″ = 264). Benötigt ca. 234 × 167 mm Bildfläche.
  – Maße aller Bedienelemente in mm (Ursprung = Display oben links): `?dev=1` ► Darstellung / Ton ► „Front-Maße (mm) als JSON“
  – nur Display (Variante 2): `…/?variant=2`
- **Instruktor (Handy, gleiches WLAN):** `http://<Network-IP>:5173/instructor.html` – links der Patient über die ganze Breite, rechts das Gerät; auf dem iPhone eine Ansicht zur Zeit (**Patient · Gerät**). Erzwingen: `?layout=compact` bzw. `?layout=desktop`. **Ablauf jeder Übung:** Start → **Szenariotraining** oder **Frei steuern** → Szenario bzw. freies Steuern → **Debriefing** → **Abschließen** (setzt Szenario, Debriefing, Patient, Sensoren, Module, Uhr, Verlauf und Ausdrucke zurück) → wieder Start. Jeder Start der Seite (auch Neuladen) beginnt ebenso im Ausgangszustand; erhalten bleiben nur eigene Szenarien und gespeicherte Zustände. `?start=frei` überspringt die Auswahl. Reiter oben – links der Patient (Vitalparameter, Schnellwahl, EKG · HLW · Schrittmacher, ↺ = Patientenwerte des Ausgangszustands als Entwurf), rechts der Ablauf (Szenarien mit Stand „2/6“, Debriefing):
- **Vitalparameter:** Kacheln mit Drehregler (am Ring ziehen; Blutdruck mit zwei Griffen – dunkel = diastolisch, rot = systolisch, der Finger greift den näheren) und −/+ (gedrückt halten = schnell). Rhythmus über ♥/⇄, Puls tastbar/PEA per Chip. 👁 = Sensor angelegt (wirkt sofort).
- **Schnellwahl:** *Sofort* (HLW, VF, pVT, Asystolie, PEA, ROSC – wirkt ohne Senden) und *Zustände* (Vorlagen und eigene, ＋ speichern, Bearbeiten = löschen). Antippen lädt den Zustand als **Entwurf**.
- **EKG · HLW · Schrittmacher:** VES, ST-Hebung, Artefakte, Pacing-Schwelle, Reaktion auf Schock.
- **Szenarien:** Liste (antippen = vorbereiten, ✎ = bearbeiten, ＋ Neu, Importieren); während eines Szenarios der Ablauf (siehe unten).
- **Debriefing:** Gesprächsstruktur in fünf Schritten (Auffangen → Hauptproblem → Analyse → Offene Fragen → Take-Home-Message) mit Fragen zum Abhaken und Notizen; bei Hauptproblem die zugeklappte Auflösung für den Instruktor, bei Analyse 3B-Fragetechnik, die 15 CRM-Leitsätze (Lernziele des Szenarios hervorgehoben) und die Beobachterrollen Regie, Gute Fee und Papagei mit Notizfeld. Rechts die Daten des laufenden oder zuletzt gespielten Szenarios (frei gesteuert: Verlauf und Vitalverlauf seit dem ersten Ereignis): Kennzahlen (Dauer, erledigte Maßnahmen, Schocks, NIBD, 12-Kanal-EKG, Ereignis-Taste, Alarme, SpO₂-Minimum, Zeit ohne Puls und No-Flow), Vitalverlauf mit Phasenwechseln, nicht erledigte Maßnahmen, Zeitachse (Instruktor-Eingriffe zuschaltbar). Debriefing-Uhr mit Richtwert (doppelte Szenariodauer, mindestens 10 min), **Teilnehmern zeigen** (Vollbild ohne Instruktor-Informationen), **Protokoll (PDF)** mit den Notizen. Nach dem letzten Schritt: **Übung abschließen**.
- Geänderte Werte sind **gelb** markiert („Gerät: …“ zeigt den Gerätewert). **Senden** übernimmt den Entwurf mit der eingestellten **Übergangszeit** (Sofort … 2 min, Werte laufen linear); **Verwerfen** verwirft ihn. **↺ Ausgangszustand** lädt den Ausgangszustand als Entwurf.
- **Rechts:** Monitor (Live-Bild), Verlauf, Sensoren/Kabel, Gerät/Module, Drucke.
- **Unten:** Szenariozeit (antippen = Start/Stopp), Alarm am Gerät, Marker, Übergang, Senden.
- **Szenariotraining:** Szenario antippen → **Startseite** im Reiter (kein Fenster): oben Name und ‹ zurück zur Liste, darunter die Einsatzmeldung als Alarmkarte zum Vorlesen, drei Kacheln **Briefing · Einsatzmeldung · Plenum**, die im Vollbild für die Teilnehmer bzw. das Plenum öffnen und danach ✓ zeigen, der Schalter „Sensoren zu Beginn abnehmen“ und der große Knopf **Szenario starten** (erst er verändert das Gerät). Hintergrund, Lernziele, Skript und Ablauf für den Instruktor liegen hinter **Für dich …**. Während des Szenarios zeigt der Reiter **Szenarien** oben über die ganze Breite Name, Laufzeit, HLW, Infos, Beenden, Abschließen und die **Phasenleiste** (erledigt grün mit Zeit, aktuell rot, mögliche nächste Phasen gestrichelt; antippen = springen, ⚑ = beenden). Links „Jetzt“ (Phase, Zeit, Patientenbeschreibung), **Wie geht es weiter?** (Verzweigungen als Knöpfe nebeneinander, automatische Auslöser ⏱/⚡ mit Fortschritt und „jetzt“) und die **Vitalwerte** zum freien Ändern (RR sys/dia untereinander – Entwurf, unten „Senden“); rechts die erwarteten Maßnahmen mit Fortschrittsbalken; auf dem iPad ohne Scrollen. Unter **Infos …**: Briefing, Einsatzmeldung, **Rettungsanker · Rollenspiel** und Hintergrund. Endet das Szenario, wechselt der Instruktor automatisch in den Reiter **Debriefing** (Zurück/Weiter oben, „Weiter“ hakt den Schritt grün ab); die Auswertung mit Protokoll (PDF) bleibt im Reiter Szenarien. **Abschließen …** (im Ablauf, im Debriefing und unter Gerät → Übung) beendet die Übung jederzeit und setzt alles zurück.
- **Szenario-Editor** (✎): Name, Kategorie, Sensoren; aufklappbar Einsatzmeldung (Stichwort, Ort, Patient, Kräfte, Meldebild), Briefing (Rolle der Teilnehmer), Für den Instruktor (Hintergrund, Lernziele medizinisch und CRM), Durchführung (Besetzung, Fallbriefing für das Plenum, Rollenspieler, Codewort, Patient auf Nachfrage, Requisiten, Szenario-Saver, Life-Saver); Phasen als zugeklappte Zeilen mit Zusammenfassung, antippen zum Bearbeiten. Mitgelieferte Szenarien werden als eigene Kopie bearbeitet.

## Bildschirm (Konfiguration Mattsee)
- **Ansichten** (Softkey „Ansichten“): „Standard“ (DEauto + Pleth, vier große Felder HF/SpO2/PP/NIBD unten) und „Intensiv“ (DEauto, III, Pleth, CO2; Spalte rechts mit HF, SpO2, PP, CO2, AF, NIBD, MAD, Uhrzeit, Stoppuhr). Start in „Standard“.
- **Hell/Dunkel:** Monitor-Taste lang drücken.
- Alarmgrenzen wie am Gerät: HF/PP 140/40, SpO2 --/90, CO2 50/30, AF 30/8. 20-Hz-Filter ist eingeschaltet.
- Stoppuhr: Feld mit dem Drehrad wählen, drücken → Start/Stopp/Zurücksetzen.
- Kurven-/Parameterfeld ändern: Drehrad auf das Feld, drücken → Kontextmenü. Zeilen mit ⊙ sind veränderbar: Zeile wählen, drücken, drehen, wieder drücken. Kurve: Signal (EKG/Pleth/CO2), Ableitung (Auto II/DE, I, II, III, aVR, aVL, aVF, -aVR, DE, V1–V6), Geschwindigkeit, Amplitude, 20-Hz-Filter. Parameter: Parameter, Alarm AUS/EIN, Auto. Grenzen.
- Alarme: Meldung in der linken Hälfte der Statuszeile, weiße Schrift auf Alarmfarbe; betroffene Parameterfelder ebenfalls in Alarmfarbe.

## Drucker
Jeder Ausdruck des Geräts (Drucken: Echtzeitausdruck, Drucken lang: Screenshot, Schockprotokoll, LZ-EKG, R-EKG, Protokoll, Trendseite …)
läuft als Thermopapier aus dem Druckerschacht unten am Gerät und öffnet danach eine Vorschau über dem Display.
Echtzeitausdruck läuft, bis Drucken erneut gedrückt wird (oder „AutoAus“ im Menü Drucker greift).
Ist der Ausdruck fertig, wird er automatisch abgerissen und als Vorschau gezeigt. Während des Drucks öffnet Antippen des Papiers die Vorschau.
Layout des Ausdrucks (Kopfzeile, Raster, Anordnung) ist ANNAHME – am Original-Ausdruck zu verifizieren.

## Offline-Einzeldatei
```
npm run build      # → apps/c3-device/dist/index.html (Monitor mit lokalem Testpanel, ohne Handy-Steuerung)
npm test           # Unit-Tests sim-core und c3-device
```

## Browser-Systemtests
Gerät und Instruktor laufen in Headless-Chrome (iPad-Größe, Touch) und werden über das DevTools-Protokoll bedient.
Der Runner startet dafür einen eigenen Dev-Server mit Relay auf einem freien Port; ein laufender Server (z. B. 5199) stört nicht.
```
npm run e2e                  # alle Suites (≈ 10 min), Bildschirmfotos in apps/c3-device/e2e/out/
npm run e2e -- dial keys     # nur einzelne Suites
```
Voraussetzung: Chrome, Chromium oder Edge (sonst Pfad in `CHROME` angeben). Eine Suite schlägt fehl, wenn sie wirft,
eine Zeile „FAIL“/„✗“ ausgibt oder in einer Seite ein JS-Fehler auftritt.

| Suite | prüft |
|---|---|
| dial | Drehregler: Griff anfassen springt nicht, Ziehen relativ, Tippen auf den Ring springt |
| mirror | Monitoransicht im Instruktor live (≈ 4 Bilder/s), auch wenn die Geräteseite im Hintergrund liegt |
| keys | keine hängenden Tasten bei Größenänderung/Fensterwechsel |
| rekg | R-EKG: gleiche Komplexe gleich hoch (Streuung ≤ 2 px) |
| pacer | Demand-Pacing mit Capture bei AV-Block III |
| a11y | Tastaturbedienung der Regler, Dialog-Fokus, Reiter |
| markers | Marker-Vorschläge, eigener Text, nur Zeitmarke |
| jump | gesendete Werte springen nicht zurück |
| restart | Szenario-Phase nach Neuladen des Geräts wiederhergestellt |
| two-devices | zwei Geräteseiten: Instruktor bleibt beim ersten, Wechsel bei Ausfall |
| printouts | Ausdrucke erscheinen beim Instruktor |
| retarget, transitions | Übergänge: neues Ziel während des Übergangs, mehrere Übergänge, EKG ohne Lücke |
| control | Instruktor steuert Gerät (aus/an, Entwürfe, Schnellwahl, Neustart im Ausgangszustand, Layout aller Größen) |
| scenario | Szenariotraining: Reiter, Liste, Startseite (Kacheln, Vollbild, ✓), Ablauf mit Phasenleiste und Maßnahmen, Auswertung, Weiter zum Debriefing, Abschließen (Ausgangszustand, Start), Editor |
| debrief | Debriefing nach „Apfelbaum“: Skript und Plenum, Kennzahlen, Vitalverlauf, Zeitachse, fünf Schritte, CRM, Beobachter, Teilnehmeransicht, PDF mit Notizen, Notizen nach Ausgangszustand, Neustart leer, Layout |
| layout | Oberfläche in allen Größen (iPad quer/hoch, Desktop, Handy) |
| perf | Bildrate bei VF + HLW + Artefakten + Echtzeitdruck (`PERF_MIN_FPS`, Standard 30) |
| monkey | Zufallsbedienung von Gerät und Instruktor (`SEED`, `DUR` in s) |
| built | Offline-Einzeldatei aus `dist` startet und zeichnet |

## Tastatur am Monitor
O Ein/Aus · A/N AED/Analyse · U/L/S Manuell/Laden/Schock (halten) · M/P Monitor/Pacer · X/V Alarm/Ereignis · E/D Einsatz/Drucken · ←/→ Drehrad · Enter Drehrad drücken · Backspace/H Zurück/Home · 1–7 Softkeys

## Zugriff von außerhalb des WLANs (Test-Tunnel)
In einem zweiten Terminal, während `npm run dev` läuft:
```
npm run tunnel
```
Es erscheint eine Adresse `https://<zufall>.trycloudflare.com`. Monitor: diese Adresse, Instruktor: `…/instructor.html`.
⚠ Die Adresse ist öffentlich erreichbar, solange der Tunnel läuft – nur kurz zum Testen verwenden, danach mit Strg+C beenden.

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
- **Instruktor (Handy, gleiches WLAN):** `http://<Network-IP>:5173/instructor.html` – links der Patient über die ganze Breite, rechts das Gerät; auf dem iPhone eine Ansicht zur Zeit (**Patient · Gerät**). Erzwingen: `?layout=compact` bzw. `?layout=desktop`. **Ablauf jeder Übung:** Start → **Szenariotraining** oder **Frei steuern** → Szenario bzw. freies Steuern → **Debriefing** → **Abschließen** (setzt Szenario, Debriefing, Patient, Sensoren, Module, Uhr, Journal und Ausdrucke zurück) → wieder Start. Jeder Start der Seite (auch Neuladen) beginnt ebenso im Ausgangszustand; erhalten bleiben nur eigene Szenarien und gespeicherte Zustände. `?start=frei` überspringt die Auswahl. Reiter oben – links der Patient (Vitalparameter, Schnellwahl, EKG · HLW · Schrittmacher, ↺ = Patientenwerte des Ausgangszustands als Entwurf), rechts der Ablauf (Szenarien mit Stand „2/6“, Debriefing):
- **Vitalparameter:** Kacheln mit Drehregler (am Ring ziehen; Blutdruck mit zwei Griffen – dunkel = diastolisch, rot = systolisch, der Finger greift den näheren) und −/+ (gedrückt halten = schnell). Rhythmus über ♥/⇄, Puls tastbar/PEA per Chip. 👁 = Sensor angelegt (wirkt sofort).
- **Schnellwahl:** *Sofort* (HLW, VF, pVT, Asystolie, PEA, ROSC – wirkt ohne Senden) und *Zustände* (Vorlagen und eigene, ＋ speichern, Bearbeiten = löschen). Antippen lädt den Zustand als **Entwurf**.
- **EKG · HLW · Schrittmacher:** VES, ST-Hebung, Artefakte, Pacing-Schwelle, Reaktion auf Schock.
- **Szenarien:** Bibliothek als Kartenraster nach Fachkategorien (Internistisch, Neurologisch, Traumatologisch, Pädiatrisch, Gynäkologie und Geburtshilfe, Allergologie und Toxikologie, Psychiatrisch und psychosozial, Infektiologisch, Umwelt, Wasser und Freizeit, Geriatrisch, Eigene Szenarien) – je Karte Einsatzcode, Schwierigkeit (Karte leicht grün, mittel orange, schwer rot getönt), Titel, Stichwort und Patient; oben **Suche**, Filter nach **Kategorie**, **Einsatzcode** und **Schwierigkeit**, Anzahl (antippen = vorbereiten, ✎ = bearbeiten, ＋ Neu, Importieren). Mitgeliefert: 7 Szenarien mit eigenem Verlauf (ALS, Asystolie/PEA, AV-Block III° mit Adams-Stokes-Anfall, VT mit Puls → pulslose VT, Opioid-Intoxikation mit Beatmung, hämorrhagischer Schock, Asthma) und 56 CRM-Fallszenarien. Alle sind von RS und NFS ohne Notarzt lösbar (Ausbildungsentwurf – fachliche Freigabe ausstehend). Während eines Szenarios der Ablauf (siehe unten).
- **Erwartete Maßnahmen** nach den Checklisten für RS und NFS (LV Salzburg 2024), den ÖRK-Arzneimittellisten I/II (2024) und der Lehrmeinung Sanitätshilfe 2026 (Ordner `fachwissen/`). Es werden nur Arzneimittel der Listen I und II erwartet, keine ärztlichen Maßnahmen (Schrittmacher, Kardioversion, Atropin, Naloxon, Analgosedierung). RS-Maßnahmen werden immer erwartet; die Kompetenzen bauen aufeinander auf: **NFS** gibt Arzneimittelliste I (und beatmet assistiert), **NKA** zusätzlich Arzneimittelliste II ohne Venenzugang (z. B. Adrenalin i.m., Methoxyfluran), **NKV** zusätzlich Venenzugang, Infusion und alle Arzneimittel i.v. Eine Maßnahme wird nur erwartet, wenn ihre Stufe im **Team** mitspielt; Alternativen werden nicht doppelt erwartet (spielt NKA mit, gilt Adrenalin 0,5 mg i.m. nach AML II statt des Autoinjektors; spielt NKV mit, Midazolam i.v. statt Diazepam rektal) – Auswahl RS | NFS | NKA | NKV auf der Startseite, bei jedem Szenario neu und ohne Vorbelegung (die vorgesehene Besetzung steht als Hinweis daneben). Nicht erwartete Maßnahmen erscheinen weder im Ablauf noch in Auswertung und Debriefing. Bei Kindereinsätzen hakt die Patientenkategorie Kind/Neonat am Monitor (NIBD) „Monitor auf Kind eingestellt“ ab.
- **Debriefing:** Gesprächsstruktur in fünf Schritten (Auffangen → Hauptproblem → Analyse → Offene Fragen → Take-Home-Message) mit Fragen zum Abhaken und Notizen; bei Hauptproblem die zugeklappte Auflösung für den Instruktor, bei Analyse 3B-Fragetechnik, die 15 CRM-Leitsätze nach Rall & Gaba im Wortlaut (zu den CRM-Lernzielen passende hervorgehoben) und die Beobachterrollen Regie, Gute Fee und Papagei mit Notizfeld. Rechts die Daten des laufenden oder zuletzt gespielten Szenarios (frei gesteuert: Journal und Vitalverlauf seit dem ersten Ereignis): Kennzahlen (Dauer, erledigte Maßnahmen, Schocks, NIBD, 12-Kanal-EKG, Ereignis-Taste, Alarme, SpO₂-Minimum, Zeit ohne Puls und No-Flow), Vitalverlauf mit Phasenwechseln, nicht erledigte Maßnahmen, Zeitachse (Instruktor-Eingriffe zuschaltbar). Debriefing-Uhr mit Richtwert (doppelte Szenariodauer, mindestens 10 min), **Teilnehmern zeigen** (Vollbild ohne Instruktor-Informationen), **Protokoll (PDF)** mit den Notizen. Nach dem letzten Schritt: **Übung abschließen**.
- Geänderte Werte sind **gelb** markiert („Gerät: …“ zeigt den Gerätewert). **Senden** übernimmt den Entwurf mit der eingestellten **Übergangszeit** (Sofort … 2 min, Werte laufen linear); **Verwerfen** verwirft ihn. **↺ Ausgangszustand** lädt den Ausgangszustand als Entwurf.
- **Rechts:** Monitor (Live-Bild, Alarme, **Marker mit einem Tippen** – ⚑ Zeitmarke, Notarzt alarmiert, häufige Maßnahmen, „Mehr …“; gut gelaufen grün, verbesserbar rot – auch im Journal und Debriefing), Journal, Sensoren/Kabel, Gerät/Module, Drucke.
- **Unten:** Szenariozeit (antippen = Start/Stopp), Alarm am Gerät, Marker (alle Vorschläge, eigener Text; „Notarzt alarmiert“ zählt als Kennzahl im Debriefing), Übergang, Senden (feste Breite).
- **Gerät:** startet im Akkubetrieb (Netz über Instruktor → Gerät). Alarm-AUS per langem Druck (3 s): durchgestrichene Glocke mit Restzeit links neben der Uhr in der Statuszeile. Live-Bild im Instruktor Bild für Bild (≈ 12/s), auch wenn das Gerätefenster im Hintergrund liegt.
- **Szenariotraining:** Szenario antippen → **Startseite** im Reiter (kein Fenster): oben Name und ‹ zurück zur Liste, darunter die Einsatzmeldung als Alarmkarte zum Vorlesen, die Kachel **Instruktor-Infos** (Hintergrund, Lernziele, Skript, Ablauf – nur für den Instruktor) und drei Kacheln **Einsatzmeldung · Figurant · Plenum**, die im Vollbild für die Teilnehmer, den Figuranten (Rolle, Antworten auf Nachfrage, Codewort) bzw. das Plenum öffnen und danach ✓ zeigen, die **Team**-Auswahl (Segment RS | NFS | NKA | NKV, nichts vorbelegt) mit der Zahl nicht erwarteter Maßnahmen, der Schalter „Sensoren zu Beginn abnehmen“ und der große Knopf **Szenario starten** (erst er verändert das Gerät). Das Briefing mit den Spielregeln findet einmal zu Beginn des Trainings statt und ist nicht Teil der Szenarien. Die Einsatzmeldung enthält nur die Lage (Stichwort, Ort, Patient, Meldebild, Kräfte). Während des Szenarios zeigt der Reiter **Szenarien** oben über die ganze Breite Name, Laufzeit, HLW, Infos, Beenden, Abschließen und die **Phasenleiste** (erledigt grün mit Zeit, aktuell rot, mögliche nächste Phasen gestrichelt; antippen = springen, ⚑ = beenden). Links „Jetzt“ (Phase, Zeit, Patientenbeschreibung), **Wie geht es weiter?** (nur der reguläre Weg, alle Übergänge gleich als Zeile: ☝ vom Instruktor mit „auslösen“, automatisch ⏱/⚡ mit Fortschritt und „jetzt“; rechts in der Titelzeile die **Rettungsanker** **Life-Saver** (leichter, wenn das Team nicht weiterkommt) und **Szenario-Saver** (schwerer, wenn das Team sehr gut ist) – mit Anleitung aus dem Skript und, wo hinterlegt, dem Sprung in eine Saver-Phase wie Asystolie, pulslose VT oder Adams-Stokes-Anfall; der Einsatz steht im Journal) und die **Vitalwerte** zum freien Ändern (RR sys/dia untereinander – Entwurf, unten „Senden“); rechts die erwarteten Maßnahmen mit Fortschrittsbalken – mit Gerät und Markern verknüpft: angelegter Sensor (EKG, SpO₂, CO₂, Pads, Temperatursonde), NIBD-Messung, Analyse, Schock, 12-Kanal-EKG, Ereignistaste, HLW, Patientenkategorie Kind/Neonat oder ein passender **Marker** (z. B. „i.v.-Zugang“ → Venenzugang, „Berodualin inhalativ“, „Notarzt alarmiert“) hakt sie ab – nur Maßnahmen, die das gewählte Team erwartet; ein von Hand zurückgenommenes Häkchen kommt nur durch ein neues Ereignis zurück; von Hand abgehakt wird der Sensor angelegt bzw. HLW/Notarzt gesetzt, zurückgenommen wieder entfernt; auf dem iPad ohne Scrollen. Unter **Infos …**: Einsatzmeldung, **Rettungsanker · Figurant**, Figurant im Vollbild und Hintergrund. **Medikamentenwirkung:** Gabe per Ereignistaste am Gerät (Adrenalin, O2, Sedierung, Bikarbonat, Morphin, Glukose) oder per Marker (Arzneimittellisten I/II: Adrenalin i.v./i.m./inhalativ, Amiodaron, ASS, Berodualin, Glucose 33 %, Urapidil, Flumazenil, Diazepam/Midazolam, Paracetamol, Methoxyfluran, Diphenhydramin/Prednisolon, Elektrolytlösung; eigener Text auch für Atropin oder Naloxon) ruft eine zustandsabhängige Reaktion mit Wirkeintritt und Abklingen hervor (ERC 2021, AML I/II 2024, Fachinformation) – z. B. Adrenalin bei erhaltenem Kreislauf Tachykardie/Hypertonie, im Stillstand keine sichtbare Änderung; Atropin beim AV-Block III° wirkungslos; Naloxon nur bei Atemdepression. Die Wirkung steht im Journal; ein Phasenwechsel verwirft noch ausstehende Schritte. Endet das Szenario, wechselt der Instruktor automatisch in den Reiter **Debriefing** (Zurück/Weiter oben mit fester Größe und Lage, „Weiter“ hakt den Schritt grün ab); die Auswertung mit Protokoll (PDF) bleibt im Reiter Szenarien. **Abschließen …** (im Ablauf, im Debriefing und unter Gerät → Übung) beendet die Übung jederzeit und setzt alles zurück.
- **Szenario-Editor** (✎): Name, Kategorie, Schwierigkeit, Sensoren; aufklappbar Einsatzmeldung (Einsatzcode der Leitstelle A1–MANV4, Stichwort, Ort, Patient, Kräfte, Meldebild), Für den Instruktor (Hintergrund, Lernziele medizinisch und CRM), Durchführung (vorgesehene Besetzung RS/NFS/NKA/NKV, Besetzung, Fallbriefing für das Plenum, Figurant, Codewort, Patient auf Nachfrage, Requisiten, Szenario-Saver, Life-Saver); Phasen als zugeklappte Zeilen mit Zusammenfassung, antippen zum Bearbeiten; je Maßnahme die Kompetenz (RS, NFS, NKA, NKV); manuelle Übergänge wahlweise regulär, Life-Saver oder Szenario-Saver. Kategorie aus der Liste oder „＋ Neue Kategorie …“. Mitgelieferte Szenarien werden als eigene Kopie bearbeitet.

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
| scenario | Szenariotraining: Reiter, Bibliothek mit Kategorien, Suche und Filter (Kategorie, Einsatzcode, Schwierigkeit), Startseite (Instruktor-Infos, Kacheln, Vollbild, ✓, Team ohne Vorbelegung), Ablauf mit Phasenleiste und Maßnahmen, Monitor/Marker → Maßnahmen (HLW, Marker, Ereignistaste, Analyse, Team NKV), Auswertung, Weiter zum Debriefing, Abschließen (Ausgangszustand, Start), Editor |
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

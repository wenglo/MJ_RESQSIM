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
- **Instruktor (Handy, gleiches WLAN):** `http://<Network-IP>:5173/instructor.html`

Windows fragt beim ersten Start evtl. nach der Firewall-Freigabe für Node.js → „Private Netzwerke“ erlauben.
Ton: Browser geben Audio erst nach dem ersten Tastendruck am Gerät frei (Einschalten genügt).

## Instruktor-App (Tablet/Handy)
`http://<Network-IP>:5173/instructor.html` – auf iPad und iPhone (alle Touch-Geräte) kompakte Ansicht mit Reitern **Szenarien · Patient · Gerät**; am PC drei Spalten. Erzwingen: `?layout=compact` bzw. `?layout=desktop`. Die vier Regler stehen im 2 × 2-Raster (iPad quer: Regler links, Tasten rechts in der Kachel).
- **Links – Szenario-Zustände:** Vorlagen (Tachykardie, Hypoxie, AV-Block III°, VT, VF, Asystolie, PEA, ROSC …) und eigene Zustände (＋ speichern, ✎ löschen). Antippen lädt den Zustand als **Entwurf**.
- **Mitte – Vitalparameter:** Kacheln mit Drehregler (am Ring ziehen; Blutdruck mit zwei Griffen – dunkel = diastolisch, rot = systolisch, der Finger greift den näheren) und −/+ (gedrückt halten = schnell). Rhythmus über ♥/⇄, Puls tastbar/PEA per Chip. 👁 = Sensor angelegt (wirkt sofort). „Erweitert“: VES, ST-Hebung, Artefakte, Pacing-Schwelle, Reaktion auf Schock.
- Geänderte Werte sind **gelb** markiert („aktuell …“ zeigt den Gerätewert). **Senden** übernimmt den Entwurf mit der eingestellten **Übergangszeit** (Sofort … 2 min, Werte laufen linear); **Verwerfen** verwirft ihn.
- **Rechts:** Ereignisse vom Gerät (Schocks, Analysen, Alarme, Moduswechsel, Marker), Sensoren/Kabel, Gerät/Module. **Reanimation** (HLW, VF, pVT, Asystolie, PEA, ROSC) wirkt sofort.
- **Unten:** Szenariozeit (antippen = Start/Stopp), Szenariotraining, Alarm am Gerät, Marker.
- **Szenariotraining:** Szenario auswählen → großes Fenster mit ① Briefing für die Teilnehmer (Rolle, Spielregeln, Team, Rahmen) und ② Einsatzmeldung als Alarmkarte, beides auch im Vollbild zum Zeigen; erst „Szenario starten“ verändert das Gerät. Während des Szenarios steht links statt der Schnellwahl der ③ Ablauf (aktuelle Phase, nächster Schritt, erwartete Maßnahmen, HLW-Taste), darunter die Phasen statt der Zustandsvorlagen (antippen = springen). Am Ende ④ Auswertung und Protokoll (PDF).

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
| control | Instruktor steuert Gerät (aus/an, Entwürfe, Schnellwahl, Layout aller Größen) |
| scenario | Szenariotraining: Bibliothek, Briefing, Einsatzmeldung, Ablauf mit Phasen links, Auswertung, Editor |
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

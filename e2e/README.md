# e2e – Browser-Systemtests

Prüfen Monitor, Instruktor und Zusammenspiel über das Relay. Aufruf im Repo-Ordner.

Gerät und Instruktor laufen in Headless-Chrome (iPad-Größe, Touch) und werden über das DevTools-Protokoll bedient.
Der Runner startet dafür einen eigenen Dev-Server mit Relay auf einem freien Port; ein laufender Server (z. B. 5199) stört nicht.
```
npm run e2e                  # alle Suites (≈ 10 min), Bildschirmfotos in e2e/out/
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
| video | Video-Debriefing gegen einen echten Hub (nur mit `BASE`, sonst übersprungen): Aufnahme mit dem Szenario, Marker, Schock (Blitz), Szenen-Vorschläge in der Aufnahme gespeichert, Wiedergabe am Beamer, Live; löscht die Testaufnahme |
| observers | Beobachterrollen gegen einen echten Hub (nur mit `BASE`, sonst übersprungen; braucht weder Kamera noch ffmpeg): zwei Handys, Rollen, Eintrag ohne Verbindung, Neuladen, HLW-Uhr, Debriefing, Text nur beim Instruktor, Abschluss |
| layout | Oberfläche in allen Größen (iPad quer/hoch, Desktop, Handy) |
| center | Zentrale: Netzwerk-Band im Seitenbereich neben dem Lageplan (Felder untereinander) und breit (nebeneinander), ohne Überlappung |
| perf | Bildrate bei VF + HLW + Artefakten + Echtzeitdruck (`PERF_MIN_FPS`, Standard 30) |
| monkey | Zufallsbedienung von Gerät und Instruktor (`SEED`, `DUR` in s) |
| built | Offline-Einzeldatei aus `dist/monitor` startet und zeichnet |

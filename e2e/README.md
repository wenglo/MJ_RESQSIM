# e2e – Browser-Systemtests

Prüfen Monitor, Instruktor und Zusammenspiel über das Relay. Aufruf im Repo-Ordner.

Gerät und Instruktor laufen in Headless-Chrome (iPad-Größe, Touch) und werden über das DevTools-Protokoll bedient.
Der Runner startet dafür einen eigenen Dev-Server mit Relay auf einem freien Port; ein laufender Server (z. B. 5199) stört nicht.
```
npm run e2e                  # alle Suites (≈ 10 min), Bildschirmfotos in e2e/out/
npm run e2e -- values keys    # nur einzelne Suites
```
Voraussetzung: Chrome, Chromium oder Edge (sonst Pfad in `CHROME` angeben). Eine Suite schlägt fehl, wenn sie wirft,
eine Zeile „FAIL“/„✗“ ausgibt oder in einer Seite ein JS-Fehler auftritt.

| Suite | prüft |
|---|---|
| values | Werte mit − und +: ein Schritt je Tipp, gehalten läuft er weiter, Vorgemerktes gelb, Verwerfen, nichts verschiebt sich |
| mirror | Monitoransicht im Instruktor live (≈ 4 Bilder/s), auch wenn die Geräteseite im Hintergrund liegt |
| keys | keine hängenden Tasten bei Größenänderung/Fensterwechsel |
| rekg | R-EKG: gleiche Komplexe gleich hoch (Streuung ≤ 2 px) |
| pacer | Demand-Pacing mit Capture bei AV-Block III |
| a11y | Tastaturbedienung, Fokus in Seitenleiste und Fenster, Namen aller Bedienelemente |
| markers | Merken: Zeit festhalten, danach Gut, Ansprechen, Gabe oder Text |
| jump | gesendete Werte springen nicht zurück |
| restart | Szenario-Phase nach Neuladen des Geräts wiederhergestellt |
| two-devices | zwei Geräteseiten: Instruktor bleibt beim ersten, Wechsel bei Ausfall |
| printouts | Ausdrucke erscheinen beim Instruktor |
| retarget, transitions | Übergänge: neues Ziel während des Übergangs, mehrere Übergänge, EKG ohne Lücke |
| control | Instruktor steuert das Gerät: aus/an, vorgemerkte Werte, Übergang, Rhythmen, Alarm rot im Patientenfeld, Sensoren, Neustart in der Auswahl |
| scenario | Szenariotraining: Auswahl mit Suche und Filtern, Vorbereitung, Übung (Abhaken = Gabe = Wirkung, Rückgängig, Wege, Zeitautomatik, Leichter/Schwerer), Monitor und Marken → Maßnahmen, Abgleich, Abschließen, Editor |
| debrief | Nachbesprechung nach „Apfelbaum“: Abgleich, fünf Schritte, Kennzahlen, Zeitachse, CRM, Beobachter, Teilnehmeransicht, PDF mit Notizen, Neustart leer |
| video | Video-Debriefing gegen einen echten Hub (nur mit `BASE`, sonst übersprungen): Aufnahme mit dem Szenario, Marker, Schock (Blitz), Szenen-Vorschläge in der Aufnahme gespeichert, Wiedergabe am Beamer, Live; löscht die Testaufnahme |
| observers | Beobachterrollen gegen einen echten Hub (nur mit `BASE`, sonst übersprungen; braucht weder Kamera noch ffmpeg): zwei Handys, Rollen, Eintrag ohne Verbindung, Neuladen, HLW-Uhr, Debriefing, Text nur beim Instruktor, Abschluss |
| layout | Oberfläche in allen Größen (iPad quer/hoch, Desktop, Handy) |
| center | Zentrale: Netzwerk-Band im Seitenbereich neben dem Lageplan (Felder untereinander) und breit (nebeneinander), ohne Überlappung |
| perf | Bildrate bei VF + HLW + Artefakten + Echtzeitdruck (`PERF_MIN_FPS`, Standard 30) |
| monkey | Zufallsbedienung von Gerät und Instruktor (`SEED`, `DUR` in s) |
| built | Offline-Einzeldatei aus `dist/monitor` startet und zeichnet |

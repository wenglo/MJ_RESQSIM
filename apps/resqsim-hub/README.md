# resqsim-hub – ein Server für alles (Monitor, Instruktor, Publikum, Zentrale, Kameras)

Läuft auf dem Sim-Laptop im lokalen Netz. Er liefert alle Seiten aus, stellt den Relay `/sim` bereit
(ersetzt den Vite-Relay), holt die IP-Kameras ab, empfängt die Monitor-Spiegelung und öffnet auf Wunsch
einen öffentlichen Zugang über einen Cloudflare-Tunnel.

⚠ Ausbildungssimulation, kein Medizinprodukt. Aufnahmen/Übertragungen von Personen nur mit deren Einwilligung.

## Starten
Im Startmenü bzw. in der Taskleiste auf **RESQSIM** – oder Doppelklick auf **`RESQSIM_starten.cmd`** im Repo-Ordner (oder `npm start`).
Das Skript
1. öffnet nur die Zentrale, wenn RESQSIM schon läuft (zweiter Klick auf das Symbol); sonst beendet es Reste eines früheren
   Laufs (Fenster mit X geschlossen, Absturz): hängenden Hub, MediaMTX, Tunnel und Aufnahme-ffmpeg – nur die von RESQSIM
   (`scripts/cleanup-resqsim.ps1`). Unterbrochene Aufnahmen schließt der Hub danach selbst ab,
2. prüft Node (mindestens 22.12, sonst Node 22 über nvm bzw. winget), Python, ffmpeg, MediaMTX, cloudflared und installiert
   Fehlendes per `winget`,
3. richtet `apps/resqsim-hub/.venv` ein (Python-Pakete aus `requirements.txt`),
4. baut die Weboberfläche nach `dist/web` – **nur wenn sich seit dem letzten Bau etwas geändert hat** (`scripts/build-web.mjs`,
   Stempel `dist/web/.build-stamp`; erzwingen: `npm run build:web`),
5. startet den Hub und öffnet die Zentrale. Der öffentliche Tunnel startet erst per Knopf in der Zentrale (oder mit `-Tunnel`).
Fehler beim Start erscheinen als Meldungsfenster (wichtig, weil das Fenster beim Start über das Startmenü minimiert läuft).

**Startmenü und Taskleiste:** Der Start legt **RESQSIM** (startet alles, Fenster minimiert) und **RESQSIM beenden** mit dem
MJ-Symbol (`scripts/resqsim.ico`) im Startmenü des Benutzers an, wenn sie fehlen oder auf einen anderen Ordner zeigen
(`scripts/install-shortcut.ps1 -IfMissing`). Von Hand: `npm run shortcut` (mit `-Desktop` auch auf dem Desktop);
`-Remove` entfernt die Einträge, danach legt der Start sie nicht mehr an (gemerkt unter `%LOCALAPPDATA%\MJ_RESQSIM`).
An die Taskleiste: im Startmenü Rechtsklick auf „RESQSIM“ → „An Taskleiste anheften“.

Optionen: `RESQSIM_starten.cmd -Tunnel` (Tunnel gleich mit starten), `-NoBrowser`, `-Port 8080`.

## Beenden
Nicht nötig: Fenster schließen, Laptop herunterfahren oder einfach laufen lassen – der nächste Start räumt Reste auf und schließt
unterbrochene Aufnahmen ab. Sofort freigeben (z. B. Laptop für anderes brauchen): im Startfenster **Strg+C** – oder Startmenü
**RESQSIM beenden** bzw. Doppelklick auf **`RESQSIM_beenden.cmd`** (bzw. `npm run stop`). Das Skript stoppt eine laufende
Aufnahme regulär (Dateien werden fertiggestellt) und beendet dann Hub, MediaMTX, Tunnel und die Aufnahme-ffmpeg von RESQSIM.
Wichtig, wenn das Startfenster einfach geschlossen wurde: dann laufen MediaMTX und Tunnel sonst im Hintergrund weiter.

## Netzwerk / Firewall
Alle Geräte (Laptop, Monitor-iPad, Instruktor-Handy, Kameras) müssen im **selben lokalen Netz** sein, ohne Client-Isolation
(kein Gäste-WLAN). Am stabilsten mit eigenem Router, Laptop und Kameras per Kabel; ein Handy-Hotspot geht zum Testen, ruckelt aber.
Windows blockt eingehende Verbindungen in Netzen vom Typ „Öffentlich“ – einmalig in einer **Administrator-PowerShell** freigeben
(nur für Geräte im lokalen Netz):
```powershell
New-NetFirewallRule -DisplayName "RESQSIM Hub (TCP 8000)" -Direction Inbound -Protocol TCP -LocalPort 8000 -RemoteAddress LocalSubnet -Action Allow -Profile Any
New-NetFirewallRule -DisplayName "RESQSIM WebRTC (UDP 8189)" -Direction Inbound -Protocol UDP -LocalPort 8189 -RemoteAddress LocalSubnet -Action Allow -Profile Any
New-NetFirewallRule -DisplayName "RESQSIM WebRTC (TCP 8189)" -Direction Inbound -Protocol TCP -LocalPort 8189 -RemoteAddress LocalSubnet -Action Allow -Profile Any
```
Entfernen: `Remove-NetFirewallRule -DisplayName "RESQSIM*"`.
Manuell: `cd apps/resqsim-hub && .venv\Scripts\python -m resqsim_hub [--tunnel] [--open] [--port 8000]`.

Windows fragt beim ersten Start nach der Firewall-Freigabe für Python und MediaMTX → **Private Netzwerke** erlauben
(Port 8000 für die Seiten, 8189 UDP/TCP für die Videoübertragung im WLAN).

## Seiten (Adresse steht beim Start in der Konsole)
`/` öffnet die Zentrale; ohne Zentrale-Zugang (Tablet, alte Monitor-Links und Lesezeichen) leitet es zu `/monitor` weiter.

| Seite | Adresse | Wer |
|---|---|---|
| Monitor | `http://<IP>:8000/monitor` | Tablet im Gehäuse; sendet sein Display automatisch als Spiegelbild (abschalten: `?mirror=0`) – im lokalen Netz per WebRTC, über die öffentliche Adresse per WebSocket (siehe unten) |
| Instruktor | `/instructor.html` | Handy/Tablet des Instruktors |
| Publikum | `/audience.html` | Beamer/TV: Bühne ohne Bedienelemente; Klick = Ton an, Doppelklick = Vollbild |
| Beobachter | `/observer.html` | Handys im Publikum: Rolle automatisch, „Gelungen“/„Ansprechen“ oder HLW-Uhr |
| Zentrale | `/` (auch `/center.html`) | Aufbau: Geräte verbinden, Kameras/Mikrofone einrichten, Systemstatus |

> Aufnahme, Marker, Szenen und Wiederholung am Beamer bedient die **Instruktor-Ansicht** (Fußleiste „Aufnahme“, Debriefing
> → Video). Aufnahmeliste, Export, Bibliothek und Löschfrist liegen in der Zentrale (siehe *Schnittstellen für Aufnahme und Publikum*).

### Zentrale (`center.html`)
Zum **Aufbau und Einrichten** zu Beginn – öffnet sich beim Start automatisch. Danach läuft das Training über die Instruktor-Ansicht.
Jede Information genau einmal, mittig in einer Spalte von max. 1320 px. Das Logo steht unten in der Mitte (bei kurzem Inhalt am
unteren Bildschirmrand). Auf sehr breiten Bildschirmen zeigen die Ränder eine EKG-Linie, die hinter dem Inhalt durchläuft und rechts
im Herz endet; der Lichtimpuls darauf wird grün, sobald alle Schritte erledigt sind.
- **Startklar-Leiste** (oben): Stand (erledigt/Schritte), der nächste Schritt mit Abhilfe, „Zum nächsten Schritt“ und alle Schritte
  zum Antippen in fester Reihenfolge: Netzwerk, Hub, Monitor, Instruktor, Kameras, Mikrofone, Aufnahme, Patient. Was nicht genutzt
  wird (keine Kameras/Mikrofone eingerichtet, Publikum, Internet), zählt nicht. Ist alles erledigt, wird „Instruktor-Ansicht öffnen“
  zum Hauptknopf; fällt danach etwas aus, wird der Schritt wieder offen bzw. rot.
- **Lageplan** (`apps/center/src/plan.ts`, Zustände in `planModel.ts`): der Aufbau, wie er verbunden ist. Links oben der *Trainingsraum* (Patient,
  Monitor, Kameras, Funkmikrofone, Lautsprecher; ein Rahmen „Raspberry Pi“ mit Zustand und Werten, sobald ein Pi eingerichtet ist), darunter der
  *WLAN-Router* als Balken, an dem alle Geräte hängen, dann *Instruktion & Publikum* und Internet. Rechts als hohes Feld die Zentrale (dieser Laptop)
  mit RESQSIM-Hub und Aufnahme; eine Leitung verbindet sie mit dem Router (Kabel/WLAN), USB-Kameras und USB-Mikrofone führen direkt dorthin.
  Je Komponente eine Karte (Symbol, Zustand) und eine eigene Leitung (grün fließend: Daten kommen an,
  gelb: teilweise, rot: Störung, dunkel gepunktet: noch offen, hell gepunktet: nicht genutzt). Mehrere Kameras bzw. Mikrofone erscheinen als Stapel mit Anzahl.
  Der nächste offene Schritt pulsiert. Der Plan wird als Ganzes auf die Breite skaliert.
- **Detailbereich** (rechts, schmal darunter): Klick auf eine Karte zeigt Erklärung, offene Aufgabe und ihren Bereich –
  nur der Bereich dieser Komponente (die anderen haben links ihre eigene Karte). Monitor/Instruktor/Publikum: nur dieses Gerät
  mit QR-Code und Link („Monitor verbinden“ …), Klick auf die Gerätezeile öffnet es in einem neuen Tab; Internet: alle Geräte auf *Öffentlich* zur Auswahl des QR-Codes;
  Kameras, Mikrofone, Router (*Netzwerk*); Zentrale/Hub (Adresse, Medienserver, ffmpeg, Profil, System & Diagnose,
  Aufbau-Profile, darunter „Zentrale teilen“ für ein zweites Gerät);
  Aufnahme (Speicher, reicht für, Aufbewahrung); **Patient**: Abhakliste zum Herrichten der Puppe bzw. Einweisen des Figuranten
  (bleibt im Browser gespeichert, Knopf zum Zurücksetzen für die nächste Übung).
- **Geräte verbinden**: Monitor, Instruktor, Publikum mit Live-Status (verbunden, auf welchem Gerät, Bild des Monitors live –
  lokal oder über den öffentlichen Link). Eine Ansicht antippen → großer QR-Code daneben; ⧉ kopiert den Link, ↗ öffnet ihn.
  - **Am Beamer zeigen** (oder Klick auf den QR-Code): QR-Code bildschirmfüllend mit kurzer Anleitung und WLAN-Name –
    damit alle im Raum gleichzeitig scannen können. Esc schließt.
  - **Identifizieren** (Glühbirne, bei verbundenem Monitor/Publikum): das Gerät leuchtet 5 s mit gelbem Rahmen und Namen auf.
  - Umschalter **Lokal ↔ Öffentlich**: *Lokal* sind Links für Geräte im selben Netz wie der Laptop (WLAN oder Kabel),
    *Öffentlich* Links, die von überall funktionieren (z. B. Mobilfunk); dort wird der öffentliche Zugang (Tunnel) direkt dort gestartet und beendet.
- **Kameras**: eine Kachel je Kamera mit **Standbild** (alle 5 s erneuert), Zustand, Auflösung · Datenrate und **Empfang**
  (Antwortzeit im Netz und Aussetzer der letzten Minute). Sortieren ←→, umbenennen ✎, entfernen ✕. Antwortet eine IP-Kamera
  nicht, sucht der Hub sie nach 10 s **von selbst** im Netz (gleiche Seriennummer, höchstens einmal pro Minute) und übernimmt
  die neue IP; die Kachel bietet dasselbe als **Neue Adresse suchen** an – sonst lässt sie sich von Hand eintragen. **＋ Kamera** öffnet einen Dialog (max. 5):
  - *IP-Kamera (ONVIF)*: IP, ONVIF-Port (oft 80, 8000 oder 8080), Benutzer, Passwort → „Prüfen“ zeigt Modell und Profile;
    der kleinste Stream wird für die Live-Kachel gewählt, der größte für die Aufnahme. „Speichern“.
  - *Im Netz suchen*: findet ONVIF-Kameras per WS-Discovery; Kameras, die darauf nicht antworten, findet eine Ersatzsuche
    in kleinen lokalen Netzen (privat, höchstens /24 – eigener Router, Laptop-Hotspot; große Firmen-/Dienststellennetze
    nicht) auf den Ports 80, 8000, 8080, 2020, 8899. Für neue Kameras probiert der Hub die Anmeldung: zuerst Zugangsdaten,
    die in RESQSIM schon funktioniert haben (eingerichtete Kameras und gemerkte in `data/camera_logins.json` – jede
    erfolgreich eingerichtete Kamera merkt sich dort Benutzer und Passwort, auch über das Löschen hinaus), dann wenige Werkseinstellungen (`admin`/`admin`, `admin`/leer, `admin`/`123456`,
    `admin`/`12345`). Passt eine, steht die Kamera als **bereit** mit Modell und Auflösung da → **Hinzufügen** (ein Klick)
    oder *Anpassen*. Das Passwort bleibt im Hub (15 min zwischengespeichert, `resqsim_hub/autosetup.py`). Anmeldeversuche
    an neuen Kameras nur auf diesen Knopfdruck, nie im Hintergrund; hinzugefügt wird nie ungefragt. Im Hintergrund sucht der Hub
    nur eine schon eingerichtete Kamera, die nicht mehr antwortet, unter neuer Adresse (Seriennummer, mit ihren eigenen
    Zugangsdaten; WS-Discovery höchstens einmal pro Minute, Ersatzsuche höchstens alle 5 Minuten).
    Tipp: Manche WLAN-Kameras setzen beim Neu-Einrichten in der Hersteller-App ihr ONVIF-Passwort auf die Werkseinstellung zurück.
    Andere geben den Videostream erst frei, wenn in der App ONVIF eingeschaltet und ein Passwort vergeben ist – die Zentrale
    zeigt dann „Videostream gesperrt“.
  - *RTSP*: für Kameras ohne ONVIF. *Testbild*: Farbbalken mit Piepton (ffmpeg) zum Ausprobieren ohne Kamera.
  - *USB*: Webcam oder HDMI-Capture-Stick direkt am Laptop (siehe „USB-Kameras“ unten).
- **Mikrofone** mit Live-Pegel (siehe unten). **Lautsprecher** und **Raspberry Pi** haben eigene Karten; Zustand des Pi (`resqsim_hub/pi_status.py`, `scripts/pi/README.md`
  Abschnitt 5; in `GET /api/system` unter `pis`).
- **Netzwerk** (schmales Band über ganze Breite unter der Startklar-Leiste – das Netz ist die Grundlage für alles darunter;
  funktioniert mit jedem Router, ohne dessen Zugangsdaten – `resqsim_hub/network.py`). Antwortzeit, WLAN-Signal und Anzahl der Geräte stehen auf der Router-Karte im Lageplan. Drei Felder: **Router** mit Adresse, Verbindung
  (Ping alle 5 s) und Link zur Router-Oberfläche, **Laptop** per Kabel (Verbindungstempo) oder WLAN (Name, Band, Kanal, Tempo),
  **Geräte im Netz** nach Art. Darunter höchstens zwei **Hinweise mit Abhilfe** (Router antwortet nicht/langsam, Laptop im
  2,4-GHz-Band, schwaches Signal, **anderes Netz als beim Einrichten**: Kameras, Netz-Mikrofone oder Lautsprecher antworten nicht
  und gehören zu einem anderen Netz – erkannt an der IP-Adresse oder am Router, hinter dem sie zuletzt geantwortet haben,
  `resqsim_hub/device_nets.py`, gemerkt in `data/device_nets.json`). Gelbe Hinweise lassen sich mit „Zur Kenntnis genommen“ quittieren. **Details** öffnet alle Werte, Tipps und die
  Geräteliste (ARP-Tabelle, zugeordnet zu Kameras und verbundenen Ansichten über die IP-Adresse; Handys/Tablets mit privater
  WLAN-Adresse als solche erkannt). Im Betrieb zusätzlich eine Kachel „Netzwerk“ in der Startklar-Leiste.
- **Profil** (Kopfzeile): den eingerichteten Aufbau (Kameras mit Zugangsdaten, Mikrofone) unter einem Namen speichern, z. B.
  „Übungsraum A“, und später mit einem Klick wieder laden (ersetzt den aktuellen Aufbau; nicht während einer Aufnahme).
  Gespeichert in `data/profiles/`.
- **System & Diagnose** (Anzeige rechts oben: „System bereit“ oder das dringendste Problem; Klick öffnet):
  - *Netzwerk-Check*: Laptop im Netz (WLAN-Name), Kameras erreichbar, Geräte erreichen den Laptop (mit Hinweis auf
    Client-Isolation in Gäste-WLANs), Internet, öffentlicher Zugang möglich – jeweils mit konkretem Lösungsvorschlag.
  - *Ereignisse*: was zuletzt passiert ist (Geräte verbunden/getrennt, Kamera antwortet nicht/wieder, Bild weg, Neustarts,
    Tunnel) – auch „Nur Probleme“.
  - *System*: Hub, Medienserver (neu starten, nicht während einer Aufnahme), ffmpeg, öffentlicher Zugang (neue Adresse),
    Speicher-Prognose, Adressen und Zugangsschlüssel.
  - **Diagnosepaket (ZIP)**: Systemzustand, Ereignisse, Kameras und Logs – Passwörter und Schlüssel entfernt – zum Weitergeben.
  - **Zugangsschlüssel erneuern**: neuer Schlüssel für den öffentlichen Zugang; alte Links werden ungültig (nur am Laptop,
    nicht wenn der Schlüssel per Umgebungsvariable gesetzt ist).

Schnittstellen der Zentrale: `GET /api/system` (inkl. `events`, `profile`, `net`), `GET /api/system/netcheck`,
`GET /api/system/diagnostics.zip`, `POST /api/system/access-key/renew`, `POST /api/identify` (`{role: monitor|audience}`),
`GET /api/cameras/discover?login=1` (Suche mit Anmeldung, Antwort mit `login`: ok/login/error), `GET /api/mics/discover` (Netz-Mikrofone: laufende Ton-Streams `rtsp://<ip>:8554/mic1|mic2` im lokalen Netz, mit `used_by`), `GET /api/speakers/discover` (Pis mit Lautsprecher für Durchsagen, lautlos gesucht, mit `current`), `POST /api/audio/relocate` (nach Netzwechsel: Netz-Mikrofone und Lautsprecher im aktuellen Netz suchen und Adressen übernehmen, Antwort `{moved, open}`), `GET/PUT /api/talkback` (Durchsage-Ziel `{target: "rtsp://<pi>:8554/vog"}`, leer = aus), `POST /api/talkback/test` (Gong direkt an den Pi), `PUT /api/talkback/live` (`{live}`: Instruktor spricht – Seiten schalten den Raumton stumm; Stufe Instruktor, nur das steuernde Gerät; gilt 5 s ohne Wiederholung, nach dem Loslassen noch 1 s), `POST /api/cameras` und `/api/cameras/probe` mit `auto: true` (Zugangsdaten aus der Suche), `GET /api/cameras/<id>/snapshot.jpg`, `POST /api/cameras/<id>/relocate`, `POST /api/cameras/<id>/address` (`{ip, port}`),
`GET`/`POST /api/profiles`, `POST /api/profiles/<id>/load`, `DELETE /api/profiles/<id>`.

## Schnittstellen für Aufnahme und Publikum
Bedient aus der Instruktor-Ansicht (`apps/instructor/src/recUi.ts`, `videoUi.ts`); Typen in `packages/web-shared/src/hub.ts`:
- Aufnahme: `POST /api/recording/start` (`{title}`), `POST /api/recording/stop`, `GET /api/recording` (laufende Aufnahme + Marker),
  `POST /api/recording/marker` (`{level, label, dev_t}` – `dev_t`: Zeitpunkt in Gerätezeit); Status live über den WebSocket `/hub` (`recording`).
  Wichtige Geräteaktionen (`KEY_EVENTS`: Schock, Analyse-Ergebnis, Schrittmacher, 12-Kanal-EKG, Ereignistaste) kommen
  automatisch als Marker mit Symbol (`icon`) dazu – Energiewahl, Laden, Alarme nicht (sonst ist das Video überladen).
- Gerätezeit: Ereignisse und Instruktor-Marker tragen die Simulationsuhr des Monitors. Jede Aufnahme hält Stützpunkte
  `clock: [[Gerätezeit, Hub-Zeit], …]` (neuer Stützpunkt, wenn sich der Versatz um mehr als 300 ms ändert).
- Aufnahmen: `GET /api/recordings` (Liste, freier Speicher, Löschfrist), `GET`/`PATCH`/`DELETE /api/recordings/<id>`,
  Szenen `POST /api/recordings/<id>/scenes` (`{title, start_s, end_s}` oder in Gerätezeit `{dev_start, dev_end}`; mit `key`
  wird eine vorhandene Szene gleicher Herkunft aktualisiert, `tone` neg/pos/dev), Export
  (`POST /api/recordings/<id>/export`, Fortschritt über `/hub` → `exports`).
- Löschfrist: `GET`/`PATCH /api/settings` (`{retention_days}`).
- Publikum: `POST /api/stage` (`layout` grid/focus, `focus`, `audio` – mehrere Quellen mit Komma, `banner`, `mode` live/replay mit `replay`).

## Beobachterrollen am Handy
Zuschauende scannen in der Zentrale (*Geräte verbinden* → Publikum → **Beobachter**, auch „Am Beamer zeigen“) den QR-Code und
bekommen am Handy automatisch eine Rolle (Regie, Gute Fee, Papagei; bei Kreislaufstillstand eine **HLW-Uhr**).
- Eigener Kanal `/observe` (`resqsim_hub/observers.py`), getrennt von der Gerätesteuerung `/sim` und vom Status `/hub`:
  Ein Handy kann Patient, Szenario und Gerät nicht verändern.
- **Nur Instruktor-Geräte bekommen die Beobachtungen**, jedes Handy nur seine eigenen. Sie stehen weder im
  Ereignisprotokoll noch in Aufnahme, PDF oder Publikumsansicht.
- Der Instruktor meldet die Runde an: `PUT /api/observers/round` (`{id, state: prep|run|ended, arrest}`),
  `DELETE /api/observers/round/<id>`. Eingetragen wird nur, während das Szenario läuft; „Übung abschließen“ löscht alles.
- Bis dahin liegen sie in `data/observers.json` (ohne Namen), damit ein Neustart des Hubs nichts verliert.
- Handys schicken nur, wie lange ein Tipp her ist; die Uhrzeit bestimmt der Hub.

## Monitor-Spiegelung über die öffentliche Adresse
WebRTC-Medien laufen nicht über den Cloudflare-Tunnel (der überträgt nur HTTP/WebSocket). Ist der Monitor über die öffentliche
Adresse geöffnet, nimmt er sein Display deshalb mit `MediaRecorder` auf (WebM in Chrome/Android, MP4 auf iPad/Safari) und schickt
alle 250 ms ein Stück per WebSocket an `/media/ingest/monitor`. Der Hub wandelt es mit ffmpeg in H.264/Opus und stellt es unter
demselben Pfad `monitor` bereit wie im lokalen Netz – Publikum und Aufnahme merken keinen Unterschied.
Verzögerung bis zum Hub ca. 0,5 s (100-ms-Stücke); ffmpeg-Meldungen in `data/ingest.log`. Die Zentrale zeigt beim Monitor unter
*Geräte verbinden*, welcher Weg gerade genutzt wird.

## USB-Kameras (Webcam, HDMI-Capture-Stick) (`resqsim_hub/usbcam.py`)
Kamera am Laptop anstecken, dann in der Zentrale **Kameras → ＋ Kamera → USB** → Kamera, Auflösung (720p empfohlen oder
1080p, jeweils als Höchstwert) und optional den Ton (z. B. das Mikrofon der Webcam) wählen → Speichern. Zählt zu den 5 Kameras.
- Über einen **HDMI-Capture-Stick** wird jede Kamera mit HDMI-Ausgang zur USB-Quelle (GoPro, Camcorder, Systemkamera).
- **Format:** Beim Speichern fragt der Hub die Kamera nach ihren Bildformaten und nimmt das beste bis zur gewählten Höhe:
  flüssig (≥ 24 fps) vor Breitbild (16:9) vor groß, MJPEG vor unkomprimiert. Webcams liefern 720p mit 30 fps oft nur als
  MJPEG; unkomprimiert z. B. nur 7,5 fps. Liefert die Kamera nur größere Formate, wird verkleinert. Das gewählte Format steht im
  Tooltip der Kachel.
- **Umwandlung:** ffmpeg macht daraus H.264 ohne B-Frames (WebRTC) mit Schlüsselbild alle 2 s, 3 Mbit/s bei 720p und 5 Mbit/s
  bei 1080p, Ton Opus. Hardware (NVIDIA, Intel, AMD) wird verwendet, wenn sie nach einem kurzen Probelauf wirklich
  funktioniert, sonst der Prozessor. Scheitert eine vorhandene NVIDIA-Karte nur am zu alten Treiber, steht ein Hinweis im
  Ereignisprotokoll und im Tooltip.
- **Ein Stream:** Live-Bild und Aufnahme verwenden denselben Stream (kein getrennter Haupt-/Substream wie bei IP-Kameras).
- **Belegt oder abgesteckt:** Eine Kamera kann unter Windows nur ein Programm gleichzeitig nutzen (Teams, Zoom, Kamera-App).
  Die Kachel zeigt dann „Kein Bild – … belegt?“. MediaMTX startet ffmpeg immer wieder neu, das Bild kommt von selbst,
  sobald die Kamera frei bzw. wieder angesteckt ist.
- **Kabel:** USB reicht etwa 5 m, mit aktiver Verlängerung 10–15 m. Für weit entfernte Positionen IP-Kameras verwenden.
- Erkannt wird die Kamera am Namen, solange er eindeutig ist (übersteht einen anderen USB-Anschluss). Zwei gleiche Kameras
  werden über ihre Geräte-Kennung unterschieden und gehören dann immer an denselben Anschluss.
- Schnittstelle: `GET /api/video-devices`; anlegen mit `POST /api/cameras` (`{kind: "usb", device, res, audio_device}`).

## Gemeinsamer Takt: Monitor und Kameras synchron beim Publikum

Jede Kamera zeigt ein Ereignis etwas später als der Monitor (Encoder in der Kamera, Umwandlung, Tunnel). Damit das Publikum
Monitor und Video im selben Moment sieht, wartet die schnellere Quelle auf die langsamere – die Verzögerung insgesamt
richtet sich nach der spätesten Kamera, Monitor und Instruktor-Ansicht selbst bleiben unverzögert.

- **Abgleich je Kamera** (Zentrale → Kamera-Kachel → ⏱): Kamera auf das Monitor-iPad richten → „Automatisch messen“.
  Der Monitor blinkt 10 s schwarz/weiß in unregelmäßigem Takt (höchstens 2,5 Wechsel/s), die Zentrale vergleicht die
  Helligkeit im Monitorbild mit einem Raster im Kamerabild und findet die Verschiebung (`packages/web-shared/src/syncCalc.ts`). Oder von
  Hand mit dem Regler, die Vorschau zeigt den Takt schon so wie das Publikum. Gespeichert als `delay_ms` der Kamera
  (auch im Aufbau-Profil).
- **Publikum im WLAN (WebRTC):** jede Quelle wird über den Empfangspuffer des Browsers verzögert (`jitterBufferTarget`,
  Chrome/Edge, höchstens 4 s; Safari/Firefox ohne Wirkung). Ton wird mit verzögert.
- **Publikum über die öffentliche Adresse (HLS):** jede Quelle hat dort ihren eigenen Abstand zum Live-Rand; geregelt wird
  über die Zeitstempel des Medienservers (Ankunft am Hub) – fein über die Wiedergabegeschwindigkeit (±10 %), grob durch
  kurzes Anhalten bzw. Springen.
- Gemessen mit einer simulierten Kamera (Monitorbild um 0,7 / 1,5 s verzögert gefilmt): ohne Abgleich lag die Kamera beim
  Publikum 0,8 s hinter dem Monitor, mit Abgleich 30–40 ms (ein Bild).

## Kamera eines anderen Geräts (`camera.html`)

Kameras, die **nicht am Laptop** stecken (Webcam am Laptop eines Kollegen, Handy, Tablet), senden über den Browser:
Zentrale → **+ Kamera** → **Anderes Gerät** → Name → Speichern. Es erscheint ein **QR-Code/Link** (später über 🔗 an der
Kachel). Auf dem Gerät öffnen → Kamera und Ton wählen → **Senden**.

- **Nur über den öffentlichen Zugang:** Browser geben die Kamera nur über https frei; das gibt es nur über den Tunnel.
- **Weg:** zuerst WebRTC/WHIP (gleiches WLAN, < 1 s Verzögerung); klappt das nicht binnen 10 s (von außen), nimmt die
  Seite das Bild mit MediaRecorder auf und schickt es per WebSocket, der Hub wandelt es mit ffmpeg um (25 Bilder/s,
  2,5 Mbit/s, ca. 0,5 s bis zum Hub) – wie die Monitor-Spiegelung. Danach ist es eine normale Kamera: Bühne, Aufnahme,
  Wiedergabe. `?via=ws` erzwingt den Tunnel-Weg (Test).
- **Sende-Link** `camera.html?s=<kamera>.<schlüssel>` (danach Cookie `resqsim_send`): erlaubt **nur das Senden auf diese
  eine Kamera** und die Sendeseite – keine anderen Ansichten, nicht den Monitor-Pfad, keine andere Kamera. Der Schlüssel
  steht in keiner API-Antwort außer dem Link für die Zentrale; „Neue Sitzung“ macht alle Sende-Links ungültig,
  Umbenennen/Ändern nicht.
- Die Seite muss dort **offen und im Vordergrund** bleiben (Handy: Bildschirm bleibt per Wake Lock an).
- USB-Kameras **des Laptops** dagegen nur am Laptop selbst einrichten – über einen Zentrale-Link von einem anderen
  Gerät sind sie gesperrt (`/api/video-devices`, Anlegen/Ändern: 403).

## Mikrofone / Funkempfänger
Funkempfänger oder USB-Mikrofon am Laptop anstecken (Windows meldet es als Aufnahmegerät, z. B. „Mikrofon (USBAudio1.0)“),
dann in der Zentrale **Mikrofone → Mikrofon hinzufügen** → Gerät wählen, Name, Kanal → Speichern. Bis zu 4 Mikrofone.
- **Aus dem Netz:** Quelle „Aus dem Netz“ und die Adresse eines Ton-Streams, z. B. `rtsp://resqsim-pi.local:8554/mic1` –
  ein Raspberry Pi mit Funkempfänger im Simulationsraum (Einrichtung: `scripts/pi/README.md`, Skript `scripts/pi/setup-audio.sh`)
  oder ein Audio-over-IP-Encoder. MediaMTX holt den Ton selbst ab (`rtsp://`, `srt://`, `rtmp://`, `udp+mpegts://`); am Laptop
  läuft dafür kein ffmpeg. Den Kanal wählt das sendende Gerät (Pi: `--split` → `mic1` links, `mic2` rechts).
- **Kanal:** „Beide“ für ein Mikrofon. Gibt ein Empfänger zwei Sender als Stereo aus (links/rechts), das Gerät zweimal
  anlegen – einmal „Links“, einmal „Rechts“ → zwei getrennte Spuren.
- **Bühne:** Mikrofone erscheinen als Chips mit Pegelanzeige unten rechts im Bild (kein leeres Kachelbild); Klick = Ton an/aus.
- **Ton fürs Publikum:** mehrere Quellen gleichzeitig möglich (z. B. Monitor-Alarme + Funk-Mikro) – über `/api/stage` (`audio`).
- **Aufnahme:** jedes Mikrofon ist eine eigene Tonspur (AAC 128 kbit/s), synchron zu den Bildern.
- **Export:** „Ton“ mischt beliebig viele Quellen (Standard: Monitor + alle Mikrofone).
- Technik: ffmpeg nimmt das Gerät per DirectShow auf → Opus 48 kHz mono → MediaMTX (Pfad `mic1` …), dann wie eine Kamera.
  Die Pegelanzeige funktioniert im lokalen Netz (WebRTC).

## Aufnahme, Export, Bibliothek, automatisches Löschen (Hub)
- **Aufnahme**: alles, was gerade Bild hat (Monitor-Spiegel und Kameras; bei Kameras der Hauptstream in voller Qualität), dazu
  jedes Mikrofon als eigene Tonspur. Je Quelle ein ffmpeg, Video nur kopiert (keine Qualitätsverluste, kaum CPU), Ton nach AAC.
  Während der Aufnahme fragmentiertes MP4 (bleibt bei Absturz lesbar), danach normales MP4. Bricht ein Stream ab, läuft die Spur
  in einem neuen Teil weiter (Lücke sichtbar). Nach einem Absturz wird die Aufnahme beim nächsten Start automatisch fertiggestellt.
  Ablage: `data/recordings/<id>/` (`session.json` + MP4 je Spur). Spuren liegen auf etwa ±0,5 s genau übereinander.
  Kameras mit H.265 (HEVC) im Hauptstream spielen nicht in jedem Browser – dann in der Kamera H.264 einstellen.
- **Export als MP4**: Szene oder gesamte Aufnahme; mehrere Spuren ergeben ein **Kachelbild** (1920×1080, oben Titel · Szene · Datum,
  Spurnamen in den Kacheln), eine Spur ein Einzelbild; Ton gemischt aus beliebig vielen Quellen. Läuft im Hintergrund, neu kodiert
  (H.264/AAC). Ablage: `data/recordings/<id>/exports/`.
- **Bibliothek** (Vorzeige-Szenarien): Bibliotheks-Aufnahmen werden nie automatisch gelöscht.
- **Automatisch löschen** nach X Tagen (Standard 30, 0 = nie; gespeichert in `data/settings.json`). Geprüft beim Start und stündlich.
  Gelöscht wird alles der Aufnahme (Spuren, Marker, Szenen, Exporte). Aus Datenschutzgründen empfohlen – Simulanten
  vorher über Aufnahme, Zweck und Löschfrist informieren.

## Zugang: wer darf was (`resqsim_hub/access.py`)
Zuschauer sollen nicht in Instruktor oder Zentrale gelangen. Geprüft wird **im Hub** – bei jeder Seite, jeder Schnittstelle,
jedem Medien-Endpunkt und jeder WebSocket-Anmeldung (ein reiner Passwort-Bildschirm wäre wirkungslos, die Schnittstellen wären offen).

| Ansicht | Wer | Anmeldung |
|---|---|---|
| Zentrale | nur der Laptop selbst | keine (der Laptop ist der Vertrauensanker – man kann sich nicht aussperren); von einem anderen Gerät nur mit ihrem Link (*Geräte verbinden* → **Zentrale**: QR-Code/Link, lokal oder öffentlich) |
| Instruktor | Handy/Tablet | QR-Code bzw. Link aus *Geräte verbinden* – oder die **PIN** (6 Ziffern, steht in der Zentrale) |
| Monitor | iPad am Übungsplatz | QR-Code bzw. Link – oder die PIN |
| Publikum, Beobachter | alle | im lokalen Netz offen, über den Tunnel mit Zugangsschlüssel |

- Die Links/QR-Codes enthalten einen **Sitzungs-Schlüssel** (`?t=…`). Einmal geöffnet, merkt sich das Gerät ihn als Cookie
  (HttpOnly) und lädt die Seite ohne Schlüssel in der Adresse neu. Gespeichert wird nie die PIN.
- Die Sitzung gilt, bis in der Zentrale **„Neue Sitzung …“** gedrückt wird (neue PIN, neue QR-Codes, alle Geräte außer dem Laptop
  werden sofort getrennt und sehen die Anmeldung) – oder nach 24 h ohne jede Nutzung, aber nie, solange Monitor oder Instruktor
  verbunden sind. Gespeichert in `data/session.json` (überlebt einen Neustart des Hubs).
- PIN: höchstens 5 Fehlversuche je Minute und Gerät.
- „Am Beamer zeigen“ gibt es nur für Publikum und Beobachter – die QR-Codes für Monitor und Instruktor melden an und bleiben am Laptop.
- In der Zentrale ist die PIN verdeckt; das Auge zeigt sie 15 Sekunden lang.
- **Nur ein Instruktor steuert** (`resqsim_hub/relay.py`): Das erste Instruktor-Gerät übernimmt die Steuerung, jedes weitere
  sieht nur zu (Fußleiste „Nur ansehen · Es steuert …“). Dort sind alle Bedienelemente passiv und ausgegraut, auch rein lokale
  wie Entwurf, Szenario, Notiz, Marker und Szenariouhr. Ansehen bleibt möglich: Reiter, Monitorbild, Verlauf, Protokoll-PDF und
  Ausdrucke. Befehle zuschauender Geräte gibt der Hub nicht weiter. Ändernde
  Schnittstellen der Stufe Instruktor (Bühne, Aufnahmen, Einstellungen) nimmt er nur vom steuernden Gerät
  (Kopfzeile `X-Resqsim-Client`) oder von der Zentrale an.
  - **Übernehmen**: „Steuerung übernehmen“ mit der PIN aus der Zentrale (Fehlversuche wie bei der Anmeldung begrenzt);
    am Laptop selbst und bei freier Steuerung ohne PIN.
  - Das Gerät wird an einer zufälligen Kennung im Browser erkannt. Nach dem Neuladen oder einem kurzen WLAN-Aussetzer steuert es
    weiter: Die Steuerung bleibt nach dem Trennen 30 Sekunden für dieses Gerät reserviert, danach ist sie frei.
  - Zentrale → *Geräte verbinden* → Instruktor zeigt, welches Gerät steuert. **„Entziehen …“** macht die Steuerung frei
    (`POST /api/control/release`). Ganz abmelden lässt sich ein Gerät nur über „Neue Sitzung …“.
- Grenzen: im lokalen Netz läuft alles über HTTP (unverschlüsselt) – das schützt vor neugierigen Zuschauern, nicht vor jemandem,
  der den WLAN-Verkehr mitschneidet. Darum ein eigenes WLAN mit Passwort für das Training verwenden.
- Schnittstellen: `POST /api/login` (`{pin}`), `POST /api/logout`, `POST /api/access/renew` (nur Zentrale);
  PIN und Schlüssel stehen für die Zentrale in `GET /api/system` unter `access` (nie im Diagnosepaket).
- Tests: `npm run test:py` im Repo-Ordner (oder `.venv\Scripts\python -m unittest discover -s tests -v` hier), Lint: `npm run lint:py`.
  Abgedeckt: Zugang und Rollen, Steuerung, Medienserver, Sender, Abgleich, USB-Kameras, Netzwerk-Auswertung, Kameraliste, Aufnahmen, Szenen und Export.

## Öffentlicher Zugang (Tunnel)
Auf Knopfdruck (Zentrale → *Geräte verbinden* → *Öffentlich* → „Öffentlichen Zugang starten“; gleich beim Start mit `-Tunnel` bzw. `RESQSIM_TUNNEL=1`)
öffnet der Hub einen **Cloudflare Quick Tunnel** und gibt die zufällige Adresse
`https://….trycloudflare.com` weiter: in der Konsole, in `data/public-url.txt`, in der Zentrale unter *Geräte verbinden → Internet* (mit QR-Code)
und optional an einen **Webhook** (`.env`, siehe `.env.example`; ntfy, Discord, Teams/Power Automate, Slack).
- Aufs Handy: in der Zentrale unter *Geräte verbinden* → *Öffentlich* → Ansicht antippen → QR-Code scannen.
- Zugriffe über den Tunnel brauchen den **Zugangsschlüssel** (steht im Publikums-Link als `?key=…`, danach Cookie für 30 Tage)
  oder einen Sitzungs-Schlüssel (Monitor-/Instruktor-Link, siehe *Zugang*). Im lokalen Netz geht Zuschauen ohne Schlüssel.
  Die Zentrale ist über den Tunnel nur mit ihrem eigenen Link erreichbar. Schlüssel: `data/access_key.txt` bzw. `RESQSIM_ACCESS_KEY` in `.env`.
- Zuschauer über den Tunnel bekommen die Videos als **Low-Latency-HLS** (200-ms-Teilstücke), im lokalen Netz per WebRTC.
  Gemessen (Uhrzeit als Strichcode im Bild, Dezember 2026) – Verzögerung, die der Hub-Weg **zusätzlich** zur Kamera selbst
  verursacht:

  | Quelle | WLAN (WebRTC) | Öffentlich (HLS) bisher | Öffentlich (LL-HLS) |
  |---|---|---|---|
  | ffmpeg-Quelle (USB-Kamera, Testbild; IP-Kamera ähnlich) | ~0,02–0,04 s | 2,9–4,5 s | ~0,7–1,1 s |
  | Browser per WebRTC (Monitor, Kamera eines Geräts im WLAN) | ~0,04 s | ~5,3 s | ~0,9–1,7 s |
  | Browser über WebSocket (Monitor/Kamera von außen) | ~0,5 s | ~5,4 s | ~1,1–1,2 s |

  Schlüsselbilder der eigenen Quellen (USB, Testbild, Tunnel-Ingest) jede Sekunde; die Verzögerung **in** einer IP-Kamera
  (Encoder, oft 0,3–1 s) hängt vom Modell ab.
- Die neue Adresse wird erst angezeigt bzw. an den Webhook geschickt, wenn sie im DNS auflösbar ist (meist 5–30 s nach dem Verbinden).
  Wer sie zu früh aufruft, bekommt „Website nicht erreichbar“ (`DNS_PROBE_FINISHED_NXDOMAIN`), und der Browser merkt sich das
  einige Minuten. Abhilfe: in Chrome `chrome://net-internals/#dns` → *Clear host cache*, unter Windows `ipconfig /flushdns`,
  am Handy kurz Flugmodus.
- Der Tunnel braucht ausgehend **Port 7844** (TCP). Manche Firmen-/Uni-WLANs sperren ihn → Hinweis in der Zentrale;
  dann Handy-Hotspot oder Freigabe in der Firewall.
- Die Adresse ändert sich bei jedem Start. Feste Adresse: benannter Cloudflare-Tunnel mit eigener Domain (später).
- Vercel geht für den Hub nicht: dort laufen nur kurzlebige Funktionen, ohne Dauer-WebSockets, ohne ffmpeg/MediaMTX und ohne
  Zugriff auf die Kameras im lokalen Netz.

## Aufbau
```
IP-Kameras ──RTSP──► MediaMTX ──WebRTC (WHEP)──► Browser im WLAN
                         │    └─HLS──────────────► Browser über Tunnel
Monitor-Tablet ──WHIP──► │  (Pfad „monitor“: Display 800×600 + Gerätetöne)
                         ▲ nur 127.0.0.1 (+ UDP/TCP 8189 für WebRTC)
Hub (FastAPI, Port 8000): Seiten · /sim Relay · /hub Bühne · /api Kameras · /media → MediaMTX · Zugangsschutz
cloudflared ──► öffentlicher Zugang zum Hub
```
- `resqsim_hub/app.py` – setzt die App zusammen: Kontext, Router, Seiten, Zugangsprüfung
- `resqsim_hub/context.py` – gemeinsamer Zustand (`HubContext`): alle Dienste, Status an die Zentrale, Hintergrund-Schleifen
- `resqsim_hub/routes/` – Routen nach Bereichen: `live.py` (WebSockets, Medien-Proxy), `system.py` (Info, Zugang, Zentrale, Tunnel), `recordings.py` (Aufnahme, Szenen, Export), `cameras.py` (Kameras, Mikrofone, Profile)
- `resqsim_hub/guard.py` – Zugangsprüfung jeder Anfrage (`AccessGuard`)
- `resqsim_hub/access.py` – Zugangsstufen, Sitzung (PIN, Schlüssel), welche Adresse welche Stufe braucht
- `resqsim_hub/relay.py` – `/sim` (wie `packages/web-shared/src/relay.ts`, + Rolle `viewer`) und `/hub` (Bühnenzustand, Kamera-/Stream-/Tunnelstatus)
- `resqsim_hub/cameras.py` – Kameraliste `data/cameras.json`, ONVIF-Abfrage, Suche
- `resqsim_hub/media.py` – MediaMTX-Konfiguration (`data/mediamtx.json`, wird bei Änderungen automatisch neu geladen) und Prozess
- `resqsim_hub/tunnel.py` – cloudflared, Adresse auslesen und weitergeben
- `resqsim_hub/recorder.py` – Aufnahme (ffmpeg je Spur), Marker, Fertigstellen/Wiederherstellen
- `resqsim_hub/exporter.py` – MP4-Export (Kachelbild/Einzelspur) im Hintergrund
- Web: `apps/audience` (Publikum, Kamera-Seite, Beobachter-Seite), `apps/center` (Zentrale), `apps/monitor/src/mirror.ts` (Spiegelung), `packages/web-shared` (Hub-Verbindung, Streams)

`data/` (Kameras inkl. Passwörter, Schlüssel, Logs) ist lokal und nicht im Repo.

## Entwicklung
Hub starten (Tunnel ist standardmäßig aus), dann `npm run dev` (Vite, Port 5173) – `/media`, `/api`, `/hub` werden an den Hub
(`RESQSIM_HUB`, Standard `http://localhost:8000`) weitergereicht. Nach Änderungen an der Weboberfläche für den Hub:
`npm run build:web`.

## Mögliche nächste Schritte
- Fester Name für den öffentlichen Zugang (benannter Cloudflare-Tunnel mit eigener Domain)
- Aufnahmeliste und Export auch in der Instruktor-Ansicht; Vorschau der Szenen auf dem Tablet
- PIN im lokalen Netz; Rollen (nur Zuschauen / Instruktor)
- Sprechernotizen je Szene, Export als „Debriefing-Paket“ (Szenen + Marker als PDF)

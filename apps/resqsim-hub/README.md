# resqsim-hub – ein Server für alles (Monitor, Instruktor, Publikum, Debriefing, Kameras)

Läuft auf dem Sim-Laptop im lokalen Netz. Er liefert alle Seiten aus, stellt den Relay `/sim` bereit
(ersetzt den Vite-Relay), holt die IP-Kameras ab, empfängt die Monitor-Spiegelung und öffnet auf Wunsch
einen öffentlichen Zugang über einen Cloudflare-Tunnel.

⚠ Ausbildungssimulation, kein Medizinprodukt. Aufnahmen/Übertragungen von Personen nur mit deren Einwilligung.

## Starten
Doppelklick auf **`RESQSIM_starten.cmd`** im Repo-Ordner (oder `npm start`). Das Skript
1. prüft Node, Python, ffmpeg, MediaMTX, cloudflared und installiert Fehlendes per `winget`,
2. richtet `apps/resqsim-hub/.venv` ein (Python-Pakete aus `requirements.txt`),
3. baut die Weboberfläche (`npm run build:web` → `apps/c3-device/dist-web`),
4. startet den Hub, öffnet die Zentrale und startet den Tunnel.

Optionen: `RESQSIM_starten.cmd -NoTunnel`, `-NoBrowser`, `-Port 8080`.

## Beenden
Im Startfenster **Strg+C** – oder Doppelklick auf **`RESQSIM_beenden.cmd`** (bzw. `npm run stop`). Das Skript stoppt eine laufende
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
Manuell: `cd apps/resqsim-hub && .venv\Scripts\python -m resqsim_hub [--no-tunnel] [--open] [--port 8000]`.

Windows fragt beim ersten Start nach der Firewall-Freigabe für Python und MediaMTX → **Private Netzwerke** erlauben
(Port 8000 für die Seiten, 8189 UDP/TCP für die Videoübertragung im WLAN).

## Seiten (Adresse steht beim Start in der Konsole)
| Seite | Adresse | Wer |
|---|---|---|
| Monitor | `http://<IP>:8000/` | Tablet im Gehäuse; sendet sein Display automatisch als Spiegelbild (abschalten: `?mirror=0`) – im lokalen Netz per WebRTC, über die öffentliche Adresse per WebSocket (siehe unten) |
| Instruktor | `/instructor.html` | Handy/Tablet des Instruktors |
| Publikum | `/audience.html` | Beamer/TV: Bühne ohne Bedienelemente; Klick = Ton an, Doppelklick = Vollbild |
| Zentrale | `/center.html` | Gesamtstatus, Kameras/Mikrofone einrichten, Zugang, System |
| Debriefer | `/debrief.html` | gleiche Bühne + Steuerung, Aufnahme |
| Aufnahme ansehen, Szenen | `/review.html?id=…` | aus der Aufnahmeliste im Debriefer; steuert die Wiederholung beim Publikum |

### Zentrale (`center.html`)
Alles einrichten und auf einen Blick sehen – öffnet sich beim Start automatisch.
- **Übersicht**: Monitor (verbunden? Spiegelung live?), Instruktor, Debriefer, Publikum (wie viele offen, davon über den Tunnel;
  Live/Wiederholung), Aufnahme, Kameras, Mikrofone, öffentlicher Zugang, Medienserver, Speicher. Ampelfarben; Klick springt zum
  Abschnitt, ↗ öffnet die Ansicht.
- **Bildquellen**: je Quelle Auflösung und Codec (Live-Bild und – während der Aufnahme – Aufnahme-Stream), Datenrate, fehlerhafte
  Bilder, online seit, Zuschauer. **Empfang** = Antwortzeit der Kamera im Netz (alle 5 s gemessen) und Aussetzer der letzten
  Minute: gut / mittel / schwach / keine Antwort. Die WLAN-Signalstärke selbst melden Kameras nicht einheitlich – schwankende
  Antwortzeiten und Aussetzer zeigen ein schwaches WLAN aber zuverlässig.
- Kameras hinzufügen/sortieren/umbenennen/entfernen, **Mikrofone**, **Zugang** (Links + QR-Codes), **Link aufs Handy**.
- **Verbundene Geräte**: welche Ansicht auf welchem Gerät (iPad, iPhone, Windows …), lokal oder über den Tunnel, seit wann.
- **System & Einstellungen**: Hub, Medienserver (↻ neu starten, nicht während einer Aufnahme), ffmpeg, Tunnel (↻ neu starten –
  ergibt eine neue Adresse), Netzwerkadressen, Zugangsschlüssel, automatisches Löschen von Aufnahmen.

### Debriefer-Ansicht
- **Aufnahme**: Titel eingeben → „● Aufnahme starten“. Aufgenommen wird alles, was gerade Bild hat (Monitor-Spiegel und
  Kameras; bei Kameras der Hauptstream in voller Qualität). Das Publikum sieht „● Aufnahme läuft“.
  - **Live-Marker**: Knöpfe *Marker / Gut / Verbessern / Frage* oder Tasten **M / G / V / F**, dazu freier Text (Enter).
  - **Geräte-Ereignisse** (Schock, Analyse, Alarm, Moduswechsel …) kommen automatisch als Marker dazu.
  - „■ Stoppen“ → die Aufnahme wird fertiggestellt (wenige Sekunden) und erscheint unter **Aufnahmen** → „Ansehen“.
- **Kachel anklicken** = Großbild für alle (nochmal klicken = zurück zum Raster). Gelber Rahmen = Großbild.
- **Ton**: welche Quelle das Publikum hört (Monitor-Töne oder eine Kamera); 🔈 auf der Kachel schaltet direkt um.
  „hier mithören“ spielt den Ton auch beim Debriefer.
- **Einblendung**: Text unten im Bild, z. B. „Szene 1 – Übergabe“.
- **Quellen**: Status von Monitor-Spiegel, Kameras und Mikrofonen; „⚙ Einrichten“ öffnet die Zentrale.
- **Kameras** (max. 5, in der Zentrale unter *Bildquellen*):
  - *IP-Kamera (ONVIF)*: IP, ONVIF-Port (oft 80, 8000 oder 8080), Benutzer, Passwort → „Verbinden & prüfen“ zeigt Modell und
    Profile; der kleinste Stream wird für die Live-Kachel gewählt, der größte für die Aufnahme. „Speichern“.
  - *Im Netz suchen*: findet ONVIF-Kameras per WS-Discovery und übernimmt IP/Port.
  - *RTSP-Adresse*: für Kameras ohne ONVIF.
  - *Testbild*: Farbbalken mit Piepton (ffmpeg) zum Ausprobieren ohne Kamera.
- **Zugang** (Zentrale): öffentliche Adresse mit QR-Code (Publikum) und Links für alle Ansichten; die Adressen im lokalen Netz.
- **Link aufs Handy** (Zentrale): Empfänger, die bei jedem Start automatisch die öffentliche Adresse bekommen (siehe unten).
- **Ereignisse vom Monitor**: Schocks, Analysen, Alarme … (Grundlage für die Szenen-Marker im nächsten Schritt).

## Monitor-Spiegelung über die öffentliche Adresse
WebRTC-Medien laufen nicht über den Cloudflare-Tunnel (der überträgt nur HTTP/WebSocket). Ist der Monitor über die öffentliche
Adresse geöffnet, nimmt er sein Display deshalb mit `MediaRecorder` auf (WebM in Chrome/Android, MP4 auf iPad/Safari) und schickt
alle 250 ms ein Stück per WebSocket an `/media/ingest/monitor`. Der Hub wandelt es mit ffmpeg in H.264/Opus und stellt es unter
demselben Pfad `monitor` bereit wie im lokalen Netz – Publikum, Debriefer und Aufnahme merken keinen Unterschied.
Verzögerung ca. 1–3 s (lokal < 1 s); ffmpeg-Meldungen in `data/ingest.log`. Die Zentrale zeigt unter *Bildquellen*, welcher Weg
gerade genutzt wird.

## Szenen schneiden und dem Publikum zeigen (`review.html`)
- **Szene anlegen**: an die Stelle spulen → **I** (Start) → weiter → **O** (Ende) → Titel → „Szene speichern“.
  Schneller: an einem Marker „＋ Szene“ (10 s davor bis 20 s danach). Geschnitten wird nichts – eine Szene ist nur Start, Ende
  und Titel, daher sofort fertig und jederzeit änderbar.
- **Szenen bearbeiten**: ▶ abspielen (stoppt am Ende), ✎ umbenennen, ⟦ / ⟧ Start/Ende auf die aktuelle Position, ↑ Reihenfolge,
  ✕ löschen. „▶ Alle“ spielt alle Szenen nacheinander.
- **Dem Publikum zeigen**: oben „○ Dem Publikum zeigen“ → „● Publikum folgt“. Ab dann läuft auf der Publikumsansicht
  (Beamer, auch über den Tunnel) genau das mit, was hier passiert: Szene, Position, Abspielen/Pause, Geschwindigkeit,
  Großbild (Klick auf ein Video) und Tonquelle; oben rechts steht „↺ Wiederholung · <Szenentitel>“, unten ein Fortschrittsbalken.
  Die Live-Bilder sind währenddessen pausiert. **„Zurück zu Live“** (hier oder in der Debriefer-Ansicht) schaltet zurück.
- So können Publikum und Simulanten die Szenen direkt nach dem Szenario gemeinsam ansehen.

## Mikrofone / Funkempfänger
Funkempfänger oder USB-Mikrofon am Laptop anstecken (Windows meldet es als Aufnahmegerät, z. B. „Mikrofon (USBAudio1.0)“),
dann in der Zentrale **Mikrofone → ＋ Mikrofon hinzufügen** → Gerät wählen, Name, Kanal → Speichern. Bis zu 4 Mikrofone.
- **Kanal:** „Beide“ für ein Mikrofon. Gibt ein Empfänger zwei Sender als Stereo aus (links/rechts), das Gerät zweimal
  anlegen – einmal „Links“, einmal „Rechts“ → zwei getrennte Spuren.
- **Bühne:** Mikrofone erscheinen als Chips mit Pegelanzeige unten rechts im Bild (kein leeres Kachelbild); Klick = Ton an/aus.
- **Ton fürs Publikum:** mehrere Quellen gleichzeitig möglich (z. B. Monitor-Alarme + Funk-Mikro) – Umschalter im Debriefer
  unter „Publikum“ bzw. auf der Review-Seite.
- **🎧 Ich höre hier:** eigene Hörauswahl des Debriefers, unabhängig vom Publikum (z. B. selbst nur das Funk-Mikro, Publikum hört
  die Monitor-Alarme). Gilt nur für dieses Gerät und bleibt nach dem Neuladen erhalten (Ton startet nach dem ersten Klick).
- **Aufnahme:** jedes Mikrofon ist eine eigene Tonspur (AAC 128 kbit/s), synchron zu den Bildern.
- **Export:** „Ton“ mischt beliebig viele Quellen (Standard: Monitor + alle Mikrofone).
- Technik: ffmpeg nimmt das Gerät per DirectShow auf → Opus 48 kHz mono → MediaMTX (Pfad `mic1` …), dann wie eine Kamera.
  Die Pegelanzeige funktioniert im lokalen Netz (WebRTC).

## Export, Bibliothek, automatisches Löschen
- **Export als MP4** (Review-Seite → *Export*, oder ⤓ an einer Szene): Szene oder gesamte Aufnahme; mehrere Spuren ergeben ein
  **Kachelbild** (1920×1080, oben Titel · Szene · Datum, Spurnamen in den Kacheln), eine Spur ein Einzelbild; Ton aus einer Spur.
  Läuft im Hintergrund (Fortschritt, abbrechbar), danach „⤓ Datei“ zum Herunterladen. Neu kodiert (H.264/AAC) → läuft auf
  jedem Gerät. Ablage: `data/recordings/<id>/exports/`.
- **Bibliothek** (Vorzeige-Szenarien): in der Review-Seite „☆ Zur Bibliothek“ + Beschreibung, oder ☆ in der Aufnahmeliste.
  Filter „★ Bibliothek“ in der Debriefer-Ansicht. Bibliotheks-Aufnahmen werden nie automatisch gelöscht.
- **Automatisch löschen** nach X Tagen (Zentrale → System & Einstellungen, Standard 30, 0 = nie; gespeichert in `data/settings.json`).
  Geprüft beim Start und stündlich; Aufnahmen, die in ≤ 7 Tagen fällig sind, sind in der Liste gelb markiert.
  Gelöscht wird alles der Aufnahme (Spuren, Marker, Szenen, Exporte). Aus Datenschutzgründen empfohlen – Simulanten
  vorher über Aufnahme, Zweck und Löschfrist informieren.

## Aufnahmen ansehen (`review.html`)
Alle Spuren laufen synchron auf einer Zeitleiste. Raute = eigener Marker, Strich = Geräte-Ereignis, graue Balken = wann welche
Spur Bild hat. Klick auf die Zeitleiste springt; Klick auf einen Marker spielt ab 5 s davor. Marker lassen sich nachträglich
setzen (gleiche Tasten) und löschen; Geräte-Ereignisse ein-/ausblenden. Leertaste ▶/❚❚, ←/→ 5 s, Geschwindigkeit 0,5–2×,
Tonquelle wählbar, Klick auf ein Video = groß, Titel oben änderbar.

Technik: je Quelle ein ffmpeg, Video nur kopiert (keine Qualitätsverluste, kaum CPU), Ton nach AAC. Während der Aufnahme
fragmentiertes MP4 (bleibt bei Absturz lesbar), danach normales MP4. Bricht ein Stream ab, läuft die Spur in einem neuen Teil
weiter (Lücke sichtbar). Nach einem Absturz wird die Aufnahme beim nächsten Start automatisch fertiggestellt.
Ablage: `data/recordings/<id>/` (`session.json` + MP4 je Spur). Spuren liegen auf etwa ±0,5 s genau übereinander.
Kameras mit H.265 (HEVC) im Hauptstream spielen nicht in jedem Browser – dann in der Kamera H.264 einstellen.

## Öffentlicher Zugang (Tunnel)
Beim Start öffnet der Hub automatisch einen **Cloudflare Quick Tunnel** und gibt die zufällige Adresse
`https://….trycloudflare.com` weiter: in der Konsole, in `data/public-url.txt`, in der Zentrale unter *Zugang* (mit QR-Code)
und optional an einen **Webhook** (`.env`, siehe `.env.example`; ntfy, Discord, Teams/Power Automate, Slack).
- **Link aufs Handy** (Zentrale → *Link aufs Handy* → „＋ Handy hinzufügen“), kostenlos:
  - *ntfy-App* (Push, keine Nummer): es wird ein geheimes Thema erzeugt; am Handy die ntfy-App installieren und den QR-Code scannen.
  - Rolle *Team* bekommt Zentrale-, Publikums-, Debriefer- und Instruktor-Link, *Publikum* nur den Zuschauer-Link.
  - Die Nachricht enthält den Link mit Zugangsschlüssel und läuft über ntfy.sh.
- Zugriffe über den Tunnel brauchen den **Zugangsschlüssel** (steht in den geteilten Links als `?key=…`, danach Cookie für 30 Tage).
  Im lokalen Netz geht es ohne Schlüssel. Schlüssel: `data/access_key.txt` bzw. `RESQSIM_ACCESS_KEY` in `.env`.
- Zuschauer über den Tunnel bekommen die Videos als HLS (ca. 3 s Verzögerung), im lokalen Netz per WebRTC (< 1 s).
- Die neue Adresse wird erst angezeigt bzw. verschickt, wenn sie im DNS auflösbar ist (meist 5–30 s nach dem Verbinden).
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
- `resqsim_hub/app.py` – Routen, Medien-Proxy, Zugangsschutz für den Tunnel
- `resqsim_hub/relay.py` – `/sim` (wie bisher, + Rolle `viewer`) und `/hub` (Bühnenzustand, Kamera-/Stream-/Tunnelstatus)
- `resqsim_hub/cameras.py` – Kameraliste `data/cameras.json`, ONVIF-Abfrage, Suche
- `resqsim_hub/media.py` – MediaMTX-Konfiguration (`data/mediamtx.json`, wird bei Änderungen automatisch neu geladen) und Prozess
- `resqsim_hub/tunnel.py` – cloudflared, Adresse auslesen und weitergeben
- `resqsim_hub/recorder.py` – Aufnahme (ffmpeg je Spur), Marker, Fertigstellen/Wiederherstellen
- `resqsim_hub/exporter.py` – MP4-Export (Kachelbild/Einzelspur) im Hintergrund
- `resqsim_hub/notify.py` – Link aufs Handy (ntfy-Push); Empfänger in `data/notify.json`
- Web: `apps/c3-device/audience.html`, `debrief.html`, `center.html`, `src/av/*`, `src/center/*`

`data/` (Kameras inkl. Passwörter, Schlüssel, Logs) ist lokal und nicht im Repo.

## Entwicklung
Hub mit `--no-tunnel` starten, dann `npm run dev` (Vite, Port 5173) – `/media`, `/api`, `/hub` werden an den Hub
(`RESQSIM_HUB`, Standard `http://localhost:8000`) weitergereicht. Nach Änderungen an der Weboberfläche für den Hub:
`npm run build:web`.

## Mögliche nächste Schritte
- Fester Name für den öffentlichen Zugang (benannter Cloudflare-Tunnel mit eigener Domain)
- Debriefer-PIN im lokalen Netz; Rollen (nur Zuschauen / Debriefer)
- Sprechernotizen je Szene, Export als „Debriefing-Paket“ (Szenen + Marker als PDF)

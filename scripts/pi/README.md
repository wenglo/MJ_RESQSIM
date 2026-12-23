# Raspberry Pi als Netz-Mikrofon

Der Pi steht im Simulationsraum, nimmt den Ton eines Funkempfängers (oder USB-Mikrofons) auf und schickt ihn per
LAN-Kabel ins Netz. RESQSIM läuft weiter auf dem Laptop im Zuschauerraum und holt den Ton dort ab – live hörbar,
eigene Spur in der Aufnahme, wie ein Mikrofon am Laptop.

```
Funkempfänger ── USB-Audio ── Raspberry Pi ══ LAN ══ Router ── Laptop mit RESQSIM
                              rtsp://resqsim-pi.local:8554/mic1
```

## Was man braucht

- Raspberry Pi 4 oder 5 (ein Pi 3 oder Zero 2 W reicht für Ton auch), Netzteil, microSD-Karte ab 16 GB
- LAN-Kabel zum Router (WLAN geht, Kabel ist verlässlicher)
- Funkempfänger mit USB-Ausgang oder ein USB-Audio-Interface (Line-In) für den Empfänger; zum Ausprobieren tut es
  jedes USB-Mikrofon
- für die Einrichtung einmal Internet am Router (Pakete und MediaMTX werden geladen); im Einsatz nicht mehr

## 1. Pi aufsetzen

Mit dem **Raspberry Pi Imager** „Raspberry Pi OS Lite (64-bit)“ auf die Karte schreiben, bei den Einstellungen:

- Hostname `resqsim-pi`
- Benutzer und Passwort, z. B. `resqsim`
- unter „Dienste“ **SSH aktivieren** (Passwort)

Karte in den Pi, LAN-Kabel zum Router, Strom an. Nach 1–2 Minuten vom Laptop (PowerShell):

```
ssh resqsim@resqsim-pi.local
```

Klappt der Name nicht: IP-Adresse aus der Geräteliste des Routers nehmen. Dort dem Pi gleich eine **feste Adresse
reservieren** (DHCP-Reservierung) – dann bleibt die Stream-Adresse immer gleich.

## 2. Skript auf den Pi kopieren und ausführen

Vom Laptop aus dem Repo-Ordner (PowerShell):

```
scp scripts/pi/setup-audio.sh scripts/pi/pi_status.py resqsim@resqsim-pi.local:
ssh resqsim@resqsim-pi.local
sudo bash setup-audio.sh --test
```

`--test` schickt einen piependen Testton statt des Mikrofons – so lässt sich das Netz prüfen, bevor der Empfänger
dran ist. Danach mit Empfänger:

```
sudo bash setup-audio.sh --list          # Aufnahmegeräte anzeigen
sudo bash setup-audio.sh                 # erstes USB-Aufnahmegerät → mic1
sudo bash setup-audio.sh --device plughw:CARD=Device,DEV=0   # bestimmtes Gerät
sudo bash setup-audio.sh --split         # Stereo-Empfänger mit zwei Sendern: mic1 = links, mic2 = rechts
```

Das Skript installiert ffmpeg und MediaMTX (gleiche Version wie am Laptop), legt den Dienst `resqsim-audio` an und
startet ihn. Er startet bei jedem Einschalten von selbst; ist der Empfänger kurz abgesteckt, verbindet er sich wieder.
Erneut aufrufen ist ungefährlich (z. B. um auf `--split` umzustellen).

## 3. Hören und in RESQSIM eintragen

1. Im Trainings-Router dem Pi eine **feste Adresse reservieren** (DHCP-Reservierung, MAC-Adresse des LAN-Anschlusses:
   `ip -br link show eth0` am Pi), z. B. `192.168.1.36`.
2. Ohne RESQSIM prüfen: **VLC** → Medien → Netzwerkstream öffnen → `rtsp://192.168.1.36:8554/mic1`
3. In der Zentrale: **Mikrofone → Mikrofon hinzufügen → Quelle „Aus dem Netz“**. Die Zentrale sucht dann selbst im
   lokalen Netz (Knopf „Im Netz suchen“) und zeigt laufende Streams des Pis, z. B. `192.168.1.36 · mic1` – antippen
   übernimmt die Adresse. Wird nichts gefunden (anderes Netz, größer als /24, anderer Port), die Adresse
   `rtsp://192.168.1.36:8554/mic1` von Hand eintragen. Name (z. B. „Funk Teamleiter“) → Speichern. Der Pegelbalken schlägt aus,
   wenn jemand ins Mikrofon spricht.
4. Hören am Beamer: in der Zentrale **Publikum** antippen → **Ton am Beamer** → das Mikrofon einschalten.

**Anderes Netz:** Hängen Laptop und Pi an einem anderen Router als beim Einrichten, hat der Pi eine neue Adresse. Die
Zentrale meldet dann „Anderes Netz als beim Einrichten“; **Im aktuellen Netz suchen** (unter Mikrofone) übernimmt die
neuen Adressen von Mikrofon und Lautsprecher.

**IP-Adresse statt Name:** Am Router ohne Internet fand der Laptop den Pi unter `resqsim-pi.local` nicht (mDNS), mit
Internet schon. Der Hub merkt sich zwar die zuletzt gefundene Adresse eines Namens (`data/names.json`) und zeigt in der
Zentrale „Name nicht auffindbar“ – verlässlich ist aber nur die reservierte IP-Adresse in der Stream-Adresse.

## 4. Durchsagen (Voice of God)

Der Pi spielt auch die Stimme des Instruktors im Simulationsraum ab: Lautsprecher mit Klinkenstecker (z. B. Creative
Pebble V2, Strom über ein eigenes USB-Netzteil) in den **Kopfhörerausgang** des Pi 4. Das Skript richtet das von selbst
ein (Pfad `vog`): Sobald der Hub eine Durchsage schickt, spielt der Pi sie ab. Senden dürfen nur Geräte aus privaten
Netzen (Trainings-Router), und nur auf diesen Pfad.

- anderer Lautsprecher, z. B. USB: `sudo bash setup-audio.sh --speaker plughw:CARD=<Name>,DEV=0` (Liste: `aplay -l`)
- keine Durchsagen über den Pi: `--no-speaker`
- Lautstärke am Pi: `amixer -c Headphones sset PCM 100%` (Standard 0 dB); laut genug meist über den Regler am Lautsprecher
- Lautsprecher nicht neben die Personen mit Funkmikrofon stellen – sonst nehmen die Mikrofone die Durchsage auf (während der Durchsage schaltet die Publikumsansicht den Raumton ohnehin stumm, aber die Aufnahme hört mit)
- im RESQSIM: Zentrale → Karte **Lautsprecher**: „Im Netz suchen“ und den gefundenen Lautsprecher antippen (oder die Adresse `rtsp://<Pi>:8554/vog` eintragen und speichern), „Probe-Gong“ – dann im Instruktor die Taste **Durchsage** gedrückt halten und sprechen

## 5. Zustand des Pi in der Zentrale

Die Karte „Raspberry Pi“ im Lageplan der Zentrale zeigt, ob der Pi hochfährt, bereit ist oder etwas fehlt, dazu angeschlossene Aufnahme-
und Wiedergabegeräte, Laufzeit, Temperatur und Unterspannung. Das liefert der Dienst `resqsim-status` am Pi
(`pi_status.py`, Port 8555, nur lesend, nur aus privaten Netzen); das Setup-Skript richtet ihn ein, wenn `pi_status.py`
daneben liegt (Schritt 2). Am Pi prüfen: `python3 /opt/resqsim-audio/pi_status.py --print`.

- **Älteres Skript am Pi:** Beide Dateien neu kopieren und das Skript mit denselben Optionen ausführen. Bis dahin zeigt
  die Zentrale nur den groben Zustand.
- **Nicht erreichbar** kann auch heißen, dass der Pi gerade erst startet: Er antwortet erst, wenn sein Netzwerk läuft.
- Ob am **Kopfhörerausgang** ein Lautsprecher steckt, erkennt der Pi nicht – dafür gibt es den Probe-Gong.

## Wenn etwas nicht geht

**Pi vor dem 22.12.2026 eingerichtet?** Dann das Skript einmal neu kopieren und ausführen (Schritt 2, mit denselben
Optionen wie damals). Ältere Versionen verlieren nach vielen Stunden Laufzeit die Zeitstempel: Der Stream läuft
weiter, aber in der Zentrale schlägt der Pegel nicht mehr aus.

| Problem | Abhilfe |
|---|---|
| `ssh: Could not resolve hostname` | IP-Adresse statt Namen verwenden (Router-Geräteliste, `arp -a`) |
| Skript: „Kein Aufnahmegerät gefunden“ | Empfänger am USB? `sudo bash setup-audio.sh --list`; mit `lsusb` prüfen, ob der Pi ihn sieht |
| Zentrale: „… nicht auffindbar – IP-Adresse statt Name eintragen“ | Mikrofon entfernen und mit `rtsp://<IP des Pi>:8554/mic1` neu anlegen (IP: Geräteliste des Routers) |
| Zentrale: „Gerät an und im Netz?“ | `systemctl status resqsim-audio` und `journalctl -u resqsim-audio -n 50` am Pi; Laptop und Pi im selben Netz? |
| Ton zu leise | Pegel am Empfänger erhöhen oder am Pi `alsamixer` (F4 = Aufnahme, Gerät mit F6 wählen) |
| Ton abgehackt | LAN-Kabel statt WLAN; `--bitrate 96k` |

Entfernen: `sudo bash setup-audio.sh --uninstall`.

## Andere Tonquellen

Die Zentrale nimmt jede Quelle, die MediaMTX abholen kann: `rtsp://`, `srt://`, `rtmp://`, `udp+mpegts://`.
Ein fertiger Audio-over-IP-Encoder (Empfänger per Klinke rein, Ethernet raus) braucht also keinen Pi – wenn er einen
dieser Wege anbietet (Datenblatt). Ebenso eine IP-Kamera mit **Audio-Eingang**: Empfänger dort einstecken, der Ton
kommt dann mit dem Kamerabild.

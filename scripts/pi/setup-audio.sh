#!/usr/bin/env bash
# RESQSIM · Raspberry Pi als Netz-Mikrofon
#
# Nimmt den Ton eines Funkempfängers bzw. USB-Mikrofons am Pi auf und bietet ihn im lokalen Netz als RTSP-Stream an
# (Opus, mono, 48 kHz). In der Zentrale: Mikrofone → Mikrofon hinzufügen → Quelle „Aus dem Netz“ → Adresse
# rtsp://<pi>:8554/mic1. Läuft als Dienst „resqsim-audio“ und startet beim Einschalten von selbst, ohne Bildschirm.
#
# Aufruf auf dem Pi (Raspberry Pi OS Lite, 64 bit empfohlen):
#   sudo bash setup-audio.sh               erstes USB-Aufnahmegerät, ein Stream „mic1“ (beide Kanäle gemischt)
#   sudo bash setup-audio.sh --list        Aufnahmegeräte anzeigen
#   sudo bash setup-audio.sh --device plughw:CARD=Device,DEV=0
#   sudo bash setup-audio.sh --split       Stereo-Empfänger mit zwei Sendern: „mic1“ = links, „mic2“ = rechts
#   sudo bash setup-audio.sh --test        Testton statt Mikrofon (Netz prüfen, ohne Empfänger)
#   sudo bash setup-audio.sh --speaker plughw:CARD=Headphones,DEV=0   Lautsprecher für Durchsagen (Voice of God)
#   sudo bash setup-audio.sh --no-speaker  keine Durchsagen über den Pi
#   sudo bash setup-audio.sh --uninstall   Dienst und Dateien entfernen
# Weitere Optionen: --bitrate 64k (Opus-Datenrate), --port 8554 (RTSP-Port).
#
# Durchsagen (Voice of God): Der Hub am Laptop sendet die Stimme des Instruktors auf rtsp://<pi>:8554/vog; der Pi spielt
# sie sofort über den Lautsprecher ab (Standard: Kopfhörerausgang des Pi 4, sonst erstes USB-Wiedergabegerät).
#
# Erneut aufrufen ist ungefährlich: Einstellungen werden überschrieben, der Dienst neu gestartet.
set -euo pipefail

MEDIAMTX_VERSION="v1.22.1"   # gleiche Version wie am Laptop (winget bluenviron.mediamtx)
INSTALL_DIR="/opt/resqsim-audio"
CONF_DIR="/etc/resqsim-audio"
SERVICE="resqsim-audio"
SVC_USER="resqsim-audio"
STATUS_SERVICE="resqsim-status"   # state and devices for the center (pi_status.py, port 8555)
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DEVICE=""
SPEAKER=""
NO_SPEAKER=0
SPLIT=0
TEST=0
BITRATE="64k"
PORT="8554"
ACTION="install"

say()  { printf '\033[1;32m▶\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --list) ACTION="list" ;;
    --uninstall) ACTION="uninstall" ;;
    --device) DEVICE="${2:?--device braucht einen Wert, z. B. plughw:CARD=Device,DEV=0}"; shift ;;
    --speaker) SPEAKER="${2:?--speaker braucht einen Wert, z. B. plughw:CARD=Headphones,DEV=0}"; shift ;;
    --no-speaker) NO_SPEAKER=1 ;;
    --split) SPLIT=1 ;;
    --test) TEST=1 ;;
    --bitrate) BITRATE="${2:?--bitrate braucht einen Wert, z. B. 64k}"; shift ;;
    --port) PORT="${2:?--port braucht einen Wert}"; shift ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unbekannte Option: $1 (Hilfe: --help)" ;;
  esac
  shift
done

[[ "$BITRATE" =~ ^[0-9]+k$ ]] || die "--bitrate wie 64k angeben"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "--port muss eine Zahl sein"

list_devices() {
  if ! command -v arecord >/dev/null; then
    warn "arecord fehlt (Paket alsa-utils) – wird bei der Einrichtung installiert"
    return
  fi
  echo "Aufnahmegeräte (für --device als plughw:CARD=<Name>,DEV=<Nr>):"
  arecord -l 2>/dev/null | sed -n 's/^card [0-9]*: \([^ ]*\) \[\(.*\)\], device \([0-9]*\):.*/  plughw:CARD=\1,DEV=\3   (\2)/p'
}

# Erstes USB-Aufnahmegerät (Funkempfänger, USB-Audio-Interface, USB-Mikrofon), sonst das erste überhaupt
find_device() {
  local line
  line=$(arecord -l 2>/dev/null | grep -E '^card [0-9]+:' | grep -i 'usb' | head -n1 || true)
  [[ -n "$line" ]] || line=$(arecord -l 2>/dev/null | grep -E '^card [0-9]+:' | head -n1 || true)
  [[ -n "$line" ]] || return 1
  sed -n 's/^card [0-9]*: \([^ ]*\) .*device \([0-9]*\):.*/plughw:CARD=\1,DEV=\2/p' <<<"$line"
}

# Speaker for announcements: the Pi 4's headphone jack, otherwise the first USB playback device (Pi 5 has no jack)
find_speaker() {
  local line
  line=$(aplay -l 2>/dev/null | grep -E '^card [0-9]+: Headphones' | head -n1 || true)
  [[ -n "$line" ]] || line=$(aplay -l 2>/dev/null | grep -E '^card [0-9]+:' | grep -i 'usb' | head -n1 || true)
  [[ -n "$line" ]] || return 1
  sed -n 's/^card [0-9]*: \([^ ]*\) .*device \([0-9]*\):.*/plughw:CARD=\1,DEV=\2/p' <<<"$line"
}

# Plays whatever arrives on path "vog" (announcement from the hub). MediaMTX starts it when a publisher is ready and
# stops it when the publisher leaves (runOnAvailable, formerly runOnReady). Low-latency input flags: no probing, no input buffering.
speaker_cmd() {
  echo "ffmpeg -hide_banner -loglevel error -fflags nobuffer -flags low_delay -probesize 32 -analyzeduration 0" \
       "-rtsp_transport tcp -i rtsp://127.0.0.1:${PORT}/vog -ac 2 -ar 48000 -f alsa $SPEAKER"
}

mediamtx_arch() {
  case "$(uname -m)" in
    aarch64|arm64) echo "arm64 arm64v8" ;;
    armv7l) echo "armv7" ;;
    armv6l) echo "armv6" ;;
    x86_64) echo "amd64" ;;
    *) die "Unbekannte Prozessor-Architektur: $(uname -m)" ;;
  esac
}

install_mediamtx() {
  if [[ -x "$INSTALL_DIR/mediamtx" ]] && "$INSTALL_DIR/mediamtx" --version 2>/dev/null | grep -q "$MEDIAMTX_VERSION"; then
    say "MediaMTX $MEDIAMTX_VERSION ist schon installiert"
    return
  fi
  local tmp arch url ok=0
  tmp=$(mktemp -d)
  # Dateinamen der Releases: neuere „linux_arm64“, ältere „linux_arm64v8“ – beide probieren
  for arch in $(mediamtx_arch); do
    url="https://github.com/bluenviron/mediamtx/releases/download/${MEDIAMTX_VERSION}/mediamtx_${MEDIAMTX_VERSION}_linux_${arch}.tar.gz"
    say "Lade MediaMTX: $url"
    if curl -fsSL --retry 3 -o "$tmp/mediamtx.tar.gz" "$url"; then ok=1; break; fi
  done
  [[ $ok -eq 1 ]] || die "MediaMTX ließ sich nicht laden – Internet am Pi? (Nur für die Einrichtung nötig.)"
  tar -xzf "$tmp/mediamtx.tar.gz" -C "$tmp" mediamtx
  install -m 0755 "$tmp/mediamtx" "$INSTALL_DIR/mediamtx"
  rm -rf "$tmp"
}

# ffmpeg-Befehl, den MediaMTX startet und bei Abbruch (Empfänger abgesteckt) immer wieder neu startet
ffmpeg_cmd() {
  local opus="-c:a libopus -b:a $BITRATE -application lowdelay -frame_duration 20"
  local out="-f rtsp -rtsp_transport tcp rtsp://127.0.0.1:${PORT}"
  local input
  # Timestamps from the sample count, not from the ALSA wall clock: the USB receiver runs on its own clock, the
  # wall-clock stamps jitter (1015, 1009, 1003 … instead of 960 per 20 ms) and drift apart over hours. Measured on the
  # Pi after ~33 h: timestamps no longer rising, ffmpeg then counts +1 per packet – the browser shows no level.
  local pts="asetpts=N/SR/TB"
  if [[ $TEST -eq 1 ]]; then
    input="-re -f lavfi -i sine=frequency=440:beep_factor=4:sample_rate=48000"
  else
    input="-f alsa -thread_queue_size 1024 -ar 48000 -ac $([[ $SPLIT -eq 1 ]] && echo 2 || echo 1) -i $DEVICE"
  fi
  if [[ $SPLIT -eq 1 ]]; then
    # ein ffmpeg für beide Kanäle (ein ALSA-Gerät lässt sich nur einmal öffnen) → zwei Streams
    echo "ffmpeg -hide_banner -loglevel error $input -filter_complex [0:a]${pts},aformat=channel_layouts=stereo,asplit[a][b];[a]pan=mono|c0=c0[l];[b]pan=mono|c0=c1[r]" \
         "-map [l] $opus $out/mic1 -map [r] $opus $out/mic2"
  else
    echo "ffmpeg -hide_banner -loglevel error $input -af $pts -ac 1 $opus $out/mic1"
  fi
}

write_config() {
  local cmd mic2="" vog="" vog_auth=""
  cmd=$(ffmpeg_cmd)
  [[ $SPLIT -eq 1 ]] && mic2=$'  mic2:\n    source: publisher\n'
  if [[ -n "$SPEAKER" ]]; then
    vog="  vog:
    source: publisher
    runOnAvailable: '$(speaker_cmd)'
    runOnAvailableRestart: yes
"
    # announcements may be sent from the training network (private addresses only), and only to path "vog"
    vog_auth="  - user: any
    pass:
    ips: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']
    permissions:
      - action: publish
        path: vog
"
  fi
  cat >"$CONF_DIR/mediamtx.yml" <<EOF
# Erzeugt von scripts/pi/setup-audio.sh (RESQSIM) – Änderungen werden beim nächsten Aufruf überschrieben.
logLevel: warn
logDestinations: [stdout]

# Nur RTSP; Lesen darf jeder im Netz (Hub am Laptop), Senden nur der Pi selbst (ffmpeg)
rtsp: yes
rtspAddress: :${PORT}
rtspTransports: [tcp, udp]
rtmp: no
hls: no
webrtc: no
srt: no
moq: no
api: no
metrics: no
pprof: no
playback: no

authMethod: internal
authInternalUsers:
  - user: any
    pass:
    ips: ['127.0.0.1', '::1']
    permissions:
      - action: publish
      - action: read
  - user: any
    pass:
    ips: []
    permissions:
      - action: read
${vog_auth}
paths:
  mic1:
    runOnInit: '${cmd}'
    runOnInitRestart: yes
${mic2}
${vog}
EOF
}

write_service() {
  cat >"/etc/systemd/system/${SERVICE}.service" <<EOF
[Unit]
Description=RESQSIM Netz-Mikrofon (MediaMTX + ffmpeg)
After=network-online.target sound.target
Wants=network-online.target

[Service]
User=${SVC_USER}
Group=audio
ExecStart=${INSTALL_DIR}/mediamtx ${CONF_DIR}/mediamtx.yml
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
}

# Status for the center: what is plugged in, does the audio service run (read only, own service so it answers even
# when the audio service fails). Without pi_status.py next to this script an installed version stays as it is.
install_status() {
  local mic="$DEVICE"
  [[ $TEST -eq 1 ]] && mic=""
  printf '{"mic": "%s", "speaker": "%s"}\n' "$mic" "$SPEAKER" >"$CONF_DIR/status.json"
  if [[ -f "$SRC_DIR/pi_status.py" ]]; then
    install -m 0644 "$SRC_DIR/pi_status.py" "$INSTALL_DIR/pi_status.py"
  elif [[ ! -f "$INSTALL_DIR/pi_status.py" ]]; then
    warn "pi_status.py liegt nicht neben dem Skript – die Zentrale sieht dann nicht, was am Pi angeschlossen ist"
    return 0
  fi
  cat >"/etc/systemd/system/${STATUS_SERVICE}.service" <<EOF
[Unit]
Description=RESQSIM Status des Raspberry Pi
After=network.target

[Service]
User=${SVC_USER}
SupplementaryGroups=systemd-journal
ExecStart=/usr/bin/python3 ${INSTALL_DIR}/pi_status.py
Restart=always
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable "$STATUS_SERVICE" >/dev/null 2>&1
  systemctl restart "$STATUS_SERVICE"
  say "Status für die Zentrale: http://<Pi>:8555/status"
}

case "$ACTION" in
  list) list_devices; exit 0 ;;
  uninstall)
    [[ $EUID -eq 0 ]] || die "Bitte mit sudo aufrufen"
    systemctl disable --now "$SERVICE" "$STATUS_SERVICE" 2>/dev/null || true
    rm -f "/etc/systemd/system/${SERVICE}.service" "/etc/systemd/system/${STATUS_SERVICE}.service"
    systemctl daemon-reload
    rm -rf "$INSTALL_DIR" "$CONF_DIR"
    userdel "$SVC_USER" 2>/dev/null || true
    say "Entfernt."
    exit 0 ;;
esac

[[ $EUID -eq 0 ]] || die "Bitte mit sudo aufrufen: sudo bash $0 $*"

say "Pakete installieren (ffmpeg, alsa-utils, curl)"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ffmpeg alsa-utils curl avahi-daemon python3 >/dev/null

if [[ $TEST -eq 0 && -z "$DEVICE" ]]; then
  DEVICE=$(find_device) || die "Kein Aufnahmegerät gefunden – Funkempfänger/USB-Audio angesteckt? (sudo bash $0 --list)"
fi
if [[ $TEST -eq 1 ]]; then
  say "Testton statt Mikrofon (440 Hz, piepend)"
else
  say "Aufnahmegerät: $DEVICE"
  # On a re-run the running service still holds the device – stop it first, otherwise the check below always fails
  # ("Device or resource busy"); it is restarted further down
  systemctl stop "$SERVICE" 2>/dev/null || true
  # kurz prüfen, ob sich das Gerät öffnen lässt (1 s aufnehmen)
  if ! timeout 5 arecord -q -D "$DEVICE" -f S16_LE -r 48000 -c "$([[ $SPLIT -eq 1 ]] && echo 2 || echo 1)" -d 1 /dev/null; then
    warn "Gerät ließ sich nicht öffnen – andere Geräte: sudo bash $0 --list"
  fi
fi

if [[ $NO_SPEAKER -eq 0 && -z "$SPEAKER" ]]; then
  SPEAKER=$(find_speaker) || warn "Kein Wiedergabegerät gefunden – Durchsagen aus (später: --speaker <Gerät>, Liste: aplay -l)"
fi
[[ -n "$SPEAKER" ]] && say "Lautsprecher für Durchsagen: $SPEAKER"

id -u "$SVC_USER" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin -G audio "$SVC_USER"
install -d -m 0755 "$INSTALL_DIR" "$CONF_DIR"
install_mediamtx
write_config
write_service
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1
systemctl restart "$SERVICE"
install_status
sleep 3

if systemctl is-active --quiet "$SERVICE"; then
  say "Dienst „$SERVICE“ läuft und startet beim Einschalten von selbst."
else
  warn "Dienst läuft nicht – Meldungen: journalctl -u $SERVICE -n 50"
fi

host="$(hostname).local"
ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
echo "In der Zentrale: Mikrofone → Mikrofon hinzufügen → Quelle „Aus dem Netz“, Adresse:"
echo "    rtsp://${ip:-<IP-Adresse>}:${PORT}/mic1        (diese Adresse im Router fest reservieren)"
echo "    Name statt IP (rtsp://${host}:${PORT}/mic1) nur, wenn der Router Internet hat – ohne findet ihn der Laptop oft nicht."
[[ $SPLIT -eq 1 ]] && echo "    rtsp://${ip:-<IP-Adresse>}:${PORT}/mic2        (rechter Kanal, zweites Mikrofon anlegen)"
echo "Vorher hören, ohne RESQSIM: VLC → Medien → Netzwerkstream öffnen → dieselbe Adresse."
[[ -n "$SPEAKER" ]] && echo "Durchsagen (Voice of God): in der Zentrale als Ziel rtsp://${ip:-<IP-Adresse>}:${PORT}/vog eintragen."
echo "Meldungen des Dienstes: journalctl -u $SERVICE -f"

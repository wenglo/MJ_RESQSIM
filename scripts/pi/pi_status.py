#!/usr/bin/env python3
"""RESQSIM · status of the Raspberry Pi for the center: GET http://<pi>:8555/status (JSON, read only).

Tells what the hub cannot see from outside: which audio devices are plugged in and in use, state of the audio service
with its latest message, uptime, temperature, undervoltage. Installed by setup-audio.sh as service "resqsim-status";
only the Python standard library. Answers private addresses only (training network).
"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8555
SERVICE = "resqsim-audio"
CONFIG = Path("/etc/resqsim-audio/status.json")
CACHE_S = 2.0
PRIVATE = [ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8")]


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def run(*args: str) -> str:
    try:
        return subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=3).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def devices(proc: Path = Path("/proc/asound")) -> list[dict]:
    """Audio devices: {card, name, kind: capture|playback, active} – active: open right now (recording or playing)."""
    cards = {int(n): (cid.strip(), name.strip())
             for n, cid, name in re.findall(r"^\s*(\d+) \[(.+?)\]: .*? - (.+)$", read(proc / "cards"), re.M)}
    out = []
    for line in read(proc / "pcm").splitlines():
        m = re.match(r"(\d+)-(\d+):", line)
        if not m or int(m[1]) not in cards:
            continue
        card, dev = int(m[1]), int(m[2])
        cid, name = cards[card]
        for kind in ("capture", "playback"):
            if re.search(rf": {kind} \d+", line):
                sub = proc / f"card{card}" / f"pcm{dev}{kind[0]}" / "sub0" / "status"
                out.append({"card": cid, "index": card, "name": name, "kind": kind, "active": "RUNNING" in read(sub)})
    return out


def connected(alsa: str, kind: str, devs: list[dict]) -> bool | None:
    """Is the configured ALSA device (plughw:CARD=Device,DEV=0 or hw:1,0) plugged in? None: none configured or unknown."""
    m = re.search(r"CARD=([^,]+)", alsa) or re.match(r"(?:plug)?hw:([^,]+)", alsa)
    if not m:
        return None
    return any(d["kind"] == kind and m[1] in (d["card"], str(d["index"])) for d in devs)


def undervoltage(hwmon: Path = Path("/sys/class/hwmon")) -> bool | None:
    for d in hwmon.glob("hwmon*"):
        if read(d / "name").strip() == "rpi_volt":
            return read(d / "in0_lcrit_alarm").strip() == "1"
    return None


def number(text: str) -> float | None:
    try:
        return float(text.split()[0])
    except (ValueError, IndexError):
        return None


def device_id(path: Path = Path("/etc/machine-id")) -> str:
    """Same for every address of this Pi (cable and WLAN), so the hub shows it once. Hashed: the machine id itself
    should stay on the device (man machine-id)."""
    mid = read(path).strip()
    return hashlib.sha256(f"resqsim:{mid}".encode()).hexdigest()[:16] if mid else ""


def wired_ips(net: Path = Path("/sys/class/net")) -> list[str]:
    """IPv4 addresses of the network cable: the hub prefers them to the WLAN address of the same Pi."""
    try:
        links = json.loads(run("ip", "-j", "-4", "addr") or "[]")
    except ValueError:
        return []
    return [a["local"] for i in links if i.get("ifname") != "lo" and not (net / i["ifname"] / "wireless").exists()
            for a in i.get("addr_info", []) if a.get("scope") == "global"]


def status() -> dict:
    try:
        conf = json.loads(read(CONFIG) or "{}")
    except ValueError:
        conf = {}
    devs = devices()
    temp = number(read(Path("/sys/class/thermal/thermal_zone0/temp")))
    log = run("journalctl", "-u", SERVICE, "-n", "1", "-o", "cat", "--no-pager", "--since", "-2min")
    return {
        "version": 1,
        "id": device_id(),
        "wired": wired_ips(),
        "uptime_s": int(number(read(Path("/proc/uptime"))) or 0),
        "booting": run("systemctl", "is-system-running") in ("initializing", "starting"),
        "service": run("systemctl", "is-active", SERVICE) or "unknown",
        "message": log[-300:],
        "temp_c": round(temp / 1000, 1) if temp is not None else None,
        "undervoltage": undervoltage(),
        "devices": [{k: d[k] for k in ("name", "kind", "active")} for d in devs],
        "mic_connected": connected(str(conf.get("mic") or ""), "capture", devs),
        "speaker_connected": connected(str(conf.get("speaker") or ""), "playback", devs),
    }


class Handler(BaseHTTPRequestHandler):
    timeout = 5
    lock = threading.Lock()
    cached = (float("-inf"), b"")

    def do_GET(self) -> None:
        if not any(ipaddress.ip_address(self.client_address[0]) in n for n in PRIVATE):
            self.send_error(403)
            return
        if self.path != "/status":
            self.send_error(404)
            return
        with Handler.lock:   # several centers or quick reloads: ask the system at most every CACHE_S
            if time.monotonic() - Handler.cached[0] > CACHE_S:
                Handler.cached = (time.monotonic(), json.dumps(status()).encode())
            body = Handler.cached[1]
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args: object) -> None:
        pass   # a request every 5 s would fill the journal


if __name__ == "__main__":
    if "--print" in sys.argv:
        print(json.dumps(status(), indent=2, ensure_ascii=False))
    else:
        ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()

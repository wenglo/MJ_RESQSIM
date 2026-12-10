"""Start: python -m resqsim_hub [--port 8000] [--tunnel] [--open]"""
from __future__ import annotations

import argparse
import contextlib
import sys
import threading
import webbrowser

import uvicorn

from .app import create_app
from .cameras import local_ipv4
from .settings import WEB_DIR, load_settings


def main() -> None:
    ap = argparse.ArgumentParser(prog="resqsim_hub", description="MJ_RESQSIM Hub")
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--tunnel", action="store_true", help="öffentlichen Cloudflare-Tunnel gleich beim Start öffnen (sonst per Knopf in der Zentrale)")
    ap.add_argument("--no-tunnel", action="store_true", help=argparse.SUPPRESS)  # früherer Schalter; aus ist jetzt Standard
    ap.add_argument("--open", action="store_true", help="Zentrale im Browser öffnen")
    a = ap.parse_args()
    for stream in (sys.stdout, sys.stderr):  # Windows-Konsole: Umlaute/Sonderzeichen
        with contextlib.suppress(Exception):
            stream.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
    s = load_settings(port=a.port, tunnel=True if a.tunnel else False if a.no_tunnel else None)

    print("\n  MJ_RESQSIM Hub")
    print("  " + "─" * 46)
    for ip in local_ipv4():
        base = f"http://{ip}:{s.port}"
        print(f"  Monitor     {base}/")
        print(f"  Instruktor  {base}/instructor.html")
        print(f"  Publikum    {base}/audience.html")
        print(f"  Debriefer   {base}/debrief.html")
        print(f"  Zentrale    {base}/center.html\n")
    missing = [n for n, p in (("ffmpeg", s.ffmpeg), ("mediamtx", s.mediamtx)) if not p]
    if missing:
        print(f"  ⚠ nicht gefunden: {', '.join(missing)} – Kamerabilder sind deaktiviert")
    if not WEB_DIR.exists():
        print("  ⚠ Weboberfläche nicht gebaut: npm run build:web")
    print(f"  Tunnel: {'startet …' if s.tunnel else 'aus – bei Bedarf in der Zentrale starten'}\n")

    if a.open:
        threading.Timer(2, webbrowser.open, [f"http://localhost:{s.port}/center.html"]).start()
    uvicorn.run(create_app(s), host="0.0.0.0", port=s.port, log_level="warning", ws_ping_interval=20)


if __name__ == "__main__":
    main()

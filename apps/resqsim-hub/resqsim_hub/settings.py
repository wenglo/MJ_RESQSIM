"""Pfade, Einstellungen aus .env und Suche nach externen Programmen (ffmpeg, MediaMTX, cloudflared)."""
from __future__ import annotations

import os
import secrets
import shutil
from dataclasses import dataclass, field
from pathlib import Path

HUB_DIR = Path(__file__).resolve().parent.parent           # apps/resqsim-hub
REPO_DIR = HUB_DIR.parent.parent                              # Repo-Wurzel
WEB_DIR = REPO_DIR / "apps" / "c3-device" / "dist-web"        # gebaute Seiten (npm run build:web)
DATA_DIR = HUB_DIR / "data"                                   # lokal, nicht im Repo (Kameras, Zugangsdaten, Aufnahmen)


def _load_env(path: Path) -> None:
    """Minimaler .env-Leser (KEY=VALUE, # Kommentare); bereits gesetzte Umgebungsvariablen gewinnen."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def find_tool(name: str, env_var: str) -> str | None:
    """Programm suchen: Umgebungsvariable, PATH, dann winget-Paketordner (PATH ist nach winget erst nach Neustart aktuell)."""
    explicit = os.environ.get(env_var)
    if explicit and Path(explicit).exists():
        return explicit
    found = shutil.which(name)
    if found:
        return found
    for pf in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")):  # MSI-Installationen
        if pf and (Path(pf) / name / f"{name}.exe").exists():
            return str(Path(pf) / name / f"{name}.exe")
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet"
    for base in (winget / "Links", winget / "Packages"):
        if base.exists():
            for exe in base.rglob(f"{name}.exe"):
                return str(exe)
    return None


@dataclass
class Settings:
    port: int = 8000
    tunnel: bool = False  # Tunnel gleich beim Start öffnen? Sonst per Knopf in der Zentrale
    #: Zugangsschlüssel für Zugriffe über den öffentlichen Tunnel (lokales Netz braucht keinen)
    access_key: str = ""
    #: optional: Webhook, an den die öffentliche Adresse geschickt wird (ntfy, Discord, Teams …)
    url_webhook: str = ""
    ffmpeg: str | None = None
    mediamtx: str | None = None
    cloudflared: str | None = None
    rtsp_port: int = 8554
    webrtc_port: int = 8889
    hls_port: int = 8888
    api_port: int = 9997
    webrtc_udp_port: int = 8189
    extra: dict = field(default_factory=dict)


def load_settings(port: int | None = None, tunnel: bool | None = None) -> Settings:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    _load_env(HUB_DIR / ".env")
    key_file = DATA_DIR / "access_key.txt"
    key = os.environ.get("RESQSIM_ACCESS_KEY", "")
    if not key:
        # einmal erzeugen und behalten, damit geteilte Links gültig bleiben
        if key_file.exists():
            key = key_file.read_text(encoding="utf-8").strip()
        if not key:
            key = secrets.token_urlsafe(9)
            key_file.write_text(key, encoding="utf-8")
    s = Settings(
        port=port or int(os.environ.get("RESQSIM_PORT", "8000")),
        tunnel=tunnel if tunnel is not None else os.environ.get("RESQSIM_TUNNEL", "0") == "1",
        access_key=key,
        url_webhook=os.environ.get("RESQSIM_URL_WEBHOOK", ""),
        ffmpeg=find_tool("ffmpeg", "RESQSIM_FFMPEG"),
        mediamtx=find_tool("mediamtx", "RESQSIM_MEDIAMTX"),
        cloudflared=find_tool("cloudflared", "RESQSIM_CLOUDFLARED"),
    )
    return s

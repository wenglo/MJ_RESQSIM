"""Öffentlicher Zugang über einen Cloudflare Quick Tunnel – startet automatisch mit dem Hub.

Die zufällige Adresse (https://….trycloudflare.com) wird ausgelesen und weitergegeben:
Konsole, data/public-url.txt, Zentrale (mit QR-Code) und optional ein Webhook (RESQSIM_URL_WEBHOOK).
Zugriffe über den Tunnel brauchen den Zugangsschlüssel (?key=…), das lokale Netz nicht.
"""
from __future__ import annotations

import asyncio
import contextlib
import random
import re
import shutil
import socket
import struct
from collections.abc import Awaitable, Callable
from pathlib import Path

import httpx

from .tasks import spawn

URL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")
# Normal steht eine neue Adresse nach 10–40 s im DNS. Bei Störungen legt Cloudflare manche Quick Tunnels nur halb an: cloudflared ist
# verbunden, aber die Adresse bekommt nie einen DNS-Eintrag (NXDOMAIN, über die Edge 530) – warten hilft dann nicht, nur eine neue Adresse.
DNS_WAIT_S = 90
DOH = "https://cloudflare-dns.com/dns-query"
DNS_TRIES = 3   # so viele Adressen nacheinander, dann Fehler in der Zentrale


def share_links(base: str, key: str | None, tokens: dict[str, str]) -> dict[str, str]:
    """Links je Ansicht. Publikum und Beobachter: Zugangsschlüssel (nur über den Tunnel nötig, key=None im lokalen Netz);
    Monitor, Instruktor, Zentrale: der Sitzungs-Schlüssel ihrer Stufe (access.py) – er gilt auch über den Tunnel."""
    return {
        "audience": f"{base}/audience.html" + (f"?key={key}" if key else ""),
        "center": f"{base}/?t={tokens['admin']}",
        "instructor": f"{base}/instructor.html?t={tokens['instructor']}",
        "monitor": f"{base}/monitor?t={tokens['monitor']}",
        "observer": f"{base}/observer.html" + (f"?key={key}" if key else ""),
    }


def dns_query(host: str, tid: int) -> bytes:
    """DNS-Anfrage (A-Eintrag, ohne Rekursion) für einen zuständigen Nameserver."""
    qname = b"".join(bytes([len(p)]) + p.encode("ascii") for p in host.split(".")) + b"\0"
    return struct.pack(">HHHHHH", tid, 0, 1, 0, 0, 0) + qname + struct.pack(">HH", 1, 1)


def dns_exists(resp: bytes, tid: int) -> bool | None:
    """Antwort auswerten: True = Eintrag da, False = gibt es (noch) nicht, None = unbrauchbar."""
    if len(resp) < 12:
        return None
    rid, flags, _qd, ancount = struct.unpack(">HHHH", resp[:8])
    if rid != tid or not flags & 0x8000:  # andere Anfrage bzw. keine Antwort
        return None
    rcode = flags & 0xF
    if rcode == 0:
        return ancount > 0
    return False if rcode == 3 else None


def _ask_authoritative(host: str, ips: list[str]) -> bool | None:
    for ip in ips:
        tid = random.randrange(65536)
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.settimeout(2)
                s.sendto(dns_query(host, tid), (ip, 53))
                r = dns_exists(s.recv(1500), tid)
            if r is not None:
                return r
        except OSError:
            continue
    return None


async def _authoritative_ips(cl: httpx.AsyncClient, zone: str) -> list[str]:
    """IPv4-Adressen der zuständigen Nameserver (z. B. kevin/marjory.ns.cloudflare.com)."""
    try:
        r = await cl.get(DOH, params={"name": zone, "type": "NS"}, headers={"accept": "application/dns-json"})
        names = [a["data"].rstrip(".") for a in r.json().get("Answer", []) if a.get("type") == 2]
        ips: list[str] = []
        for n in names:
            infos = await asyncio.get_running_loop().getaddrinfo(n, 53, family=socket.AF_INET, type=socket.SOCK_DGRAM)
            ips += [i[4][0] for i in infos if i[4][0] not in ips]
        return ips
    except Exception:
        return []


async def wait_resolvable(url: str, max_s: float = DNS_WAIT_S) -> bool:
    """Warten, bis die neue trycloudflare-Adresse im DNS steht.

    Wer die Adresse zu früh aufruft, bekommt „gibt es nicht“ (NXDOMAIN) – und Browser, Handy, Router und auch öffentliche
    DNS-Server merken sich das (bei trycloudflare.com 60 s, SOA). Gefragt wird deshalb direkt bei den zuständigen Nameservern
    von Cloudflare: die merken sich nichts und wissen sofort, wann die Adresse steht.
    Früher wurde bei 1.1.1.1 gefragt – die erste Antwort „gibt es nicht“ blieb dort 60 s stehen, so lange wie das Zeitfenster,
    und jede Adresse galt als gescheitert. Rückfall (UDP 53 gesperrt): 1.1.1.1, aber nach „gibt es nicht“ erst nach Ablauf
    der Merkzeit wieder fragen.
    """
    host = url.split("//", 1)[-1].split("/", 1)[0]
    zone = host.split(".", 1)[1]
    loop = asyncio.get_running_loop()
    end = loop.time() + max_s
    async with httpx.AsyncClient(timeout=5) as cl:
        ips = await _authoritative_ips(cl, zone)
        while loop.time() < end:
            found = await asyncio.to_thread(_ask_authoritative, host, ips) if ips else None
            if found:
                await asyncio.sleep(2)  # alle zuständigen Server nachziehen lassen
                return True
            if found is False:
                await asyncio.sleep(2)
                continue
            # Rückfall über DNS-over-HTTPS
            wait = 2.0
            try:
                r = await cl.get(DOH, params={"name": host, "type": "A"}, headers={"accept": "application/dns-json"})
                d = r.json()
                if r.status_code == 200 and d.get("Answer"):
                    await asyncio.sleep(3)
                    return True
                if d.get("Status") == 3:  # gemerkt: erst nach Ablauf wieder fragen
                    wait = 1.0 + min(60, max([a.get("TTL", 0) for a in d.get("Authority", [])] or [0]))
            except Exception:
                pass
            await asyncio.sleep(max(0.0, min(wait, end - loop.time())))
    return False


async def post_webhook(url: str, text: str) -> None:
    """ntfy (Klartext), Discord ({content}), Teams/Power Automate/Slack ({text})."""
    if "discord.com" in url:
        kw = {"json": {"content": text}}
    elif any(h in url for h in ("office.com", "logic.azure", "powerplatform", "hooks.slack.com")):
        kw = {"json": {"text": text}}
    else:
        kw = {"content": text.encode("utf-8"), "headers": {"Title": "MJ_RESQSIM online", "Tags": "ambulance"}}
    try:
        async with httpx.AsyncClient(timeout=10) as cl:
            await cl.post(url, **kw)
    except Exception as e:
        print(f"[tunnel] Webhook fehlgeschlagen: {e}")


class Tunnel:
    def __init__(self, cloudflared: str | None, port: int, data_dir: Path,
                 on_url: Callable[[str | None, str | None], Awaitable[None]]) -> None:
        self.cloudflared = cloudflared
        self.port = port
        self.url_file = data_dir / "public-url.txt"
        self.on_url = on_url
        self.url: str | None = None
        self.proc: asyncio.subprocess.Process | None = None
        self._stop = False
        self._manual = False
        self.restarts = 0
        self._dns_fails = 0               # Adressen in Folge ohne DNS-Eintrag
        self._note: str | None = None     # Meldung für den nächsten Neustart
        self._task: asyncio.Task | None = None

    def _cmd(self) -> list[str] | None:
        # http2 (TCP) statt QUIC: viele WLANs/Firmennetze sperren UDP – dann käme der Tunnel nie zustande
        args = ["tunnel", "--no-autoupdate", "--protocol", "http2", "--url", f"http://localhost:{self.port}"]
        if self.cloudflared:
            return [self.cloudflared, *args]
        npx = shutil.which("npx")
        return [npx, "--yes", "cloudflared", *args] if npx else None

    async def run(self) -> None:
        cmd = self._cmd()
        if not cmd:
            print("[tunnel] cloudflared nicht gefunden – kein öffentlicher Zugang (winget install Cloudflare.cloudflared)")
            return
        while not self._stop:
            self.proc = await asyncio.create_subprocess_exec(
                *cmd, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
            assert self.proc.stderr
            pending: str | None = None
            announcing: str | None = None
            async for raw in self.proc.stderr:
                line = raw.decode("utf-8", "replace")
                m = URL_RE.search(line)
                if m:
                    pending = m.group(0)
                if "port 7844" in line and not self.url:
                    await self.on_url(None, "Das Netzwerk sperrt ausgehend Port 7844 (nötig für den Cloudflare-Tunnel). "
                                            "Anderes Netz/Hotspot verwenden oder Port in der Firewall freigeben.")
                # erst weitergeben, wenn Cloudflare die Verbindung bestätigt hat (vorher: Fehler 530)
                if pending and "Registered tunnel connection" in line and pending != self.url and pending != announcing:
                    announcing = pending
                    spawn(self._announce(pending, self.proc))
            await self.proc.wait()
            self.url = None
            if self._stop:  # von Hand gestoppt
                await self.on_url(None, None)
                break
            self.restarts += 1
            note, self._note = self._note, None
            await self.on_url(None, note or ("Tunnel wird neu gestartet …" if self._manual else "Tunnel beendet – Neustart …"))
            if not self._stop:
                if self._manual:  # von Hand neu gestartet: gleich wieder hoch
                    self._manual = False
                    continue
                print("[tunnel] beendet – Neustart in 10 s")
                await asyncio.sleep(10)

    async def _announce(self, url: str, proc: asyncio.subprocess.Process) -> None:
        """Adresse erst weitergeben (Seiten, Handy-Push, Webhook), wenn sie im DNS auflösbar ist."""
        print(f"[tunnel] verbunden: {url} – warte, bis die Adresse im DNS steht …")
        ok = await wait_resolvable(url)
        if self.proc is not proc or proc.returncode is not None or self.url == url:  # inzwischen neu gestartet
            return
        if not ok:
            # Adresse nicht weitergeben – sie würde nie funktionieren (Zentrale zeigte sonst eine tote Adresse)
            self._dns_fails += 1
            if self._dns_fails < DNS_TRIES:
                print(f"[tunnel] {url} nach {DNS_WAIT_S} s nicht im DNS – Cloudflare hat sie nicht eingerichtet; "
                      f"neuer Versuch mit neuer Adresse ({self._dns_fails + 1}/{DNS_TRIES})")
                self._note = (f"Cloudflare hat die Adresse nicht eingerichtet – neuer Versuch mit neuer Adresse "
                              f"({self._dns_fails + 1}/{DNS_TRIES}) …")
                self.restart()
            else:
                self._dns_fails = 0
                print(f"[tunnel] {DNS_TRIES} Adressen ohne DNS-Eintrag – vermutlich eine Störung bei Cloudflare")
                await self.on_url(None, f"Cloudflare hat nach {DNS_TRIES} Versuchen keine öffentliche Adresse eingerichtet – "
                                        "vermutlich eine Störung bei Cloudflare (cloudflarestatus.com). Später erneut versuchen "
                                        "oder im lokalen WLAN arbeiten.")
            return
        self._dns_fails = 0
        self.url = url
        self.url_file.write_text(url, encoding="utf-8")
        await self.on_url(url, None)

    @property
    def running(self) -> bool:
        return self.proc is not None and self.proc.returncode is None

    def restart(self) -> bool:
        """Neue Tunnel-Verbindung (neue Adresse!) – z. B. wenn der Tunnel hängt."""
        if not self.running:
            return False
        self._manual = True
        self.proc.terminate()  # type: ignore[union-attr]
        return True

    @property
    def active(self) -> bool:
        """Soll der Tunnel laufen (gestartet und nicht gestoppt)?"""
        return self._task is not None and not self._task.done() and not self._stop

    async def start(self) -> bool:
        """Tunnel öffnen (Zentrale). False, wenn er schon läuft."""
        if self.active:
            return False
        if self._task and not self._task.done():  # gerade gestoppt: alte Schleife erst zu Ende laufen lassen
            self.stop()
            with contextlib.suppress(Exception):
                await asyncio.wait_for(asyncio.shield(self._task), 10)
        self._stop = False
        self._manual = False
        self._task = asyncio.create_task(self.run())
        return True

    def stop(self) -> None:
        self._stop = True
        if self.proc and self.proc.returncode is None:
            self.proc.terminate()

"""Gemeinsamer Zustand des Hubs: alle Dienste, Hilfsfunktionen und Hintergrund-Schleifen.

Die Router in routes/ bekommen den Kontext übergeben und greifen nur über ihn auf die Dienste zu.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import secrets
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException, Request

from . import autosetup, setup_tools, usbcam
from . import cameras as camlib
from .access import Sessions
from .autosetup import AutoRelocate, LoginCache, SavedLogins
from .cameras import Camera, CameraStore
from .device_nets import DeviceNets, NetDevice
from .exporter import Exporter
from .ingest import WsIngest
from .media import MONITOR_PATH, MediaServer
from .names import REFRESH_S, NameCache, name_of
from .network import NetMonitor
from .observers import ObserverChannel, ObserverRounds
from .pi_status import PiMonitor, one_per_pi
from .recorder import Recorder
from .relay import HubChannel, SimRelay
from .settings import Settings
from .setup_tools import EventLog, Profiles, Snapshots, client_events
from .talkback import VOG_PATH, TalkbackStore
from .tasks import spawn
from .tunnel import Tunnel, post_webhook, share_links


class HubContext:
    def __init__(self, settings: Settings, data_dir: Path) -> None:
        self.settings = settings
        self.data_dir = data_dir
        self.store = CameraStore(data_dir / "cameras.json")
        self.media = MediaServer(settings, data_dir)
        #: voice of god: target of the announcements (talkback.py, data/talkback.json)
        self.talkback = TalkbackStore(data_dir / "talkback.json")
        self.media.talkback = self.talkback.target
        #: Rechnernamen der Netz-Mikrofone → IP-Adresse; MediaMTX bekommt die Adresse (names.py)
        self.names = NameCache(data_dir / "names.json")
        self.hub = HubChannel(data_dir / "stage.json")  # Ton am Beamer übersteht einen Neustart
        #: Zugang: PIN und Sitzungs-Schlüssel (access.py); läuft nie ab, solange Monitor oder Instruktor verbunden sind
        self.sessions = Sessions(data_dir / "session.json", busy=lambda: self.relay.busy())
        self.reach = camlib.Reachability()
        #: IP-Kameras mit neuer Adresse von selbst wiederfinden; Zugangsdaten aus der Suche (autosetup.py)
        self.autoloc = AutoRelocate()
        self.logins = LoginCache()
        self.saved_logins = SavedLogins(data_dir / "camera_logins.json")
        self.ingest = WsIngest(settings.ffmpeg, settings.rtsp_port, data_dir / "ingest.log")
        self.started_at = time.time()
        self.events = EventLog()
        self.snaps = Snapshots(settings.ffmpeg, settings.rtsp_port)
        self.profiles = Profiles(data_dir / "profiles")
        #: zuletzt geladenes Aufbau-Profil (Anzeige in der Zentrale)
        self.active_profile: dict[str, Any] = {"id": None, "name": None}
        #: Netzwerk (Router, WLAN des Laptops, Geräte im Netz) – misst laufend im Hintergrund, siehe network.py
        self.netmon = NetMonitor()
        #: Raspberry Pis of the network mics and the speaker (pi_status.py)
        self.pis = PiMonitor()
        #: network each device was last reachable in – warns after a change of network (device_nets.py)
        self.device_nets = DeviceNets(data_dir / "device_nets.json")
        self.recorder = Recorder(data_dir / "recordings", settings.ffmpeg, settings.rtsp_port, self.push_recording)
        self.exporter = Exporter(self.recorder, settings.ffmpeg, self.push_exports)

        # Einstellungen (data/settings.json): automatisches Löschen nach X Tagen (0 = nie)
        self.prefs_file = data_dir / "settings.json"
        self.prefs: dict[str, Any] = {"retention_days": 30}
        if self.prefs_file.exists():
            with contextlib.suppress(Exception):
                self.prefs.update(json.loads(self.prefs_file.read_text(encoding="utf-8")))

        self.relay = SimRelay(on_snapshot=self.recorder.ingest_snapshot,
                              check_pin=lambda who, pin: self.sessions.check_pin(who, pin) is not None)
        self._last_ctl: str | None = None
        self.relay.on_control = self.push_control
        self._seen_clients: dict[tuple, dict[str, Any]] = {}
        self.relay.on_change = self.push_presence
        self.hub.on_change = self.push_presence
        #: observer roles on the phones of the audience (observers.py)
        self.observers = ObserverChannel(ObserverRounds(data_dir / "observers.json"))
        self.observers.on_change = self.push_presence
        self.http = httpx.AsyncClient(timeout=httpx.Timeout(15, read=None))
        self.tasks: list[asyncio.Task] = []
        # Tunnel nur auf Wunsch: per Knopf in der Zentrale oder gleich beim Start (--tunnel / RESQSIM_TUNNEL=1)
        self.tunnel = Tunnel(settings.cloudflared, settings.port, data_dir, self.on_tunnel_url)

    # ───────── Status an die Zentrale (live über /hub) ─────────
    async def push_recording(self) -> None:
        st = self.recorder.status()
        await self.hub.set_status(recording={"active": self.recorder.active, **(st or {})} if st else {"active": False})

    async def push_exports(self) -> None:
        # nur laufende und kürzlich beendete Aufträge
        recent = [j for j in self.exporter.job_list() if j["state"] == "running" or time.time() - j["created"] < 3600]
        await self.hub.set_status(exports=recent)

    async def push_control(self) -> None:
        """Wer steuert? → Zentrale (live über /hub); Wechsel ins Ereignisprotokoll"""
        info = self.relay.control_info()
        if info != self.hub.status.get("control"):
            await self.hub.set_status(control=info)
        if self.relay.ctl_id != self._last_ctl:
            self._last_ctl = self.relay.ctl_id
            self.events.add("info", f"Instruktor-Steuerung: {info['device']} · {info['ip']}" if info else "Instruktor-Steuerung frei")

    def clients(self) -> list[dict[str, Any]]:
        return [*self.relay.clients(), *self.hub.page_clients(), *self.observers.page_clients()]

    def presence(self) -> dict[str, int]:
        """Wer ist verbunden? (Zentrale, Kopfzeilen)"""
        counts: dict[str, int] = {}
        for c in self.clients():
            if c["role"] == "viewer":  # das Publikum liest zusätzlich den Monitor-Zustand mit – nicht doppelt zählen
                continue
            role = "monitor" if c["role"] == "device" else c["role"]
            counts[role] = counts.get(role, 0) + 1
        return counts

    async def push_presence(self) -> None:
        self._seen_clients = client_events(self.events, self._seen_clients, self.clients())
        p = self.presence()
        if p != self.hub.status.get("presence"):
            await self.hub.set_status(presence=p)

    async def push_cameras(self) -> None:
        await self.hub.set_status(cameras=[c.public() for c in self.store.cameras])

    async def apply_cameras(self) -> None:
        self.media.write_config(self.store.cameras, self.names)
        await self.media.sync_paths()
        await self.push_cameras()
        await self.push_names()

    # ───────── Voice of god: target of the announcements (talkback.py) ─────────
    async def set_talkback(self, target: str) -> None:
        """'' = off. Raises ValueError for an invalid address."""
        self.talkback.set(target)
        self.media.talkback = self.talkback.target
        await self.apply_cameras()
        await self.hub.set_status(talkback=self.talkback.public())
        self.events.add("info", f"Durchsage-Ziel: {self.talkback.target}" if self.talkback.target else "Durchsagen aus")

    # ───────── Devices set up in another network (device_nets.py) ─────────
    def reach_targets(self) -> list[Camera]:
        """What the reachability loop measures: cameras, network mics and the speaker for announcements."""
        t = self.talkback.target
        speaker = [Camera(id=VOG_PATH, name="Lautsprecher", kind="mic", rtsp_live=self.names.url_for(t))] if t else []
        return [*self.store.cameras, *speaker]

    def net_devices(self) -> list[NetDevice]:
        streams, reach = self.hub.status.get("streams") or {}, self.reach.summary()
        out = []
        for c in self.reach_targets():
            host = c.ip or (urlsplit(c.rtsp_live).hostname if c.rtsp_live else "")
            if not host or c.kind not in ("onvif", "rtsp", "mic"):
                continue
            r = reach.get(c.id)
            alive: bool | None = True if (streams.get(c.id) or {}).get("ready") and c.id != VOG_PATH else None
            if alive is None and r:
                alive = r["last_ms"] is not None
            elif alive is None and not camlib.rtsp_endpoint(c):
                alive = False   # UDP source (srt): nothing to measure, only the stream itself tells
            out.append(NetDevice(c.id, "speaker" if c.id == VOG_PATH else "mic" if c.is_mic else "camera", c.name, host, alive))
        return out

    def foreign_devices(self) -> list[dict[str, str]]:
        return self.device_nets.foreign(self.net_devices(), self.netmon.current())

    def pi_hosts(self) -> dict[str, bool]:
        """Addresses of the Pis (network mics and speaker on the port of the Pi script) → is one of its mics missing?"""
        streams = self.hub.status.get("streams") or {}
        out: dict[str, bool] = {}
        for c in self.reach_targets():
            u = urlsplit(self.names.url_for(c.rtsp_live)) if c.is_mic and c.rtsp_live else None
            if u and u.hostname and u.scheme == "rtsp" and u.port in autosetup.NET_MIC_PORTS:
                missing = c.id != VOG_PATH and not (streams.get(c.id) or {}).get("ready")
                out[u.hostname] = out.get(u.hostname, False) or missing
        return out

    async def pi_loop(self) -> None:
        texts = {"off": ("bad", "nicht erreichbar"), "starting": ("info", "fährt hoch"), "stuck": ("bad", "Audio-Dienst läuft nicht"),
                 "no_mic": ("bad", "Funkempfänger nicht angesteckt"), "no_sound": ("warn", "Mikrofon sendet keinen Ton"), "ready": ("ok", "bereit")}
        while True:
            with contextlib.suppress(Exception):
                for host, state in await self.pis.run_once(self.pi_hosts()):
                    level, text = texts[state]
                    self.events.add(level, f"Raspberry Pi {host}: {text}")
            await asyncio.sleep(5)

    async def relocate_audio(self) -> dict[str, list[str]]:
        """Center, "Im aktuellen Netz suchen": find the Pi audio (network mics, speaker) set up in another network and
        take over the new addresses. {"moved": […], "open": […]} – texts for the center. LookupError: nothing to search."""
        foreign = {d["id"] for d in self.foreign_devices()}
        mics = [c for c in self.store.cameras if c.id in foreign and c.is_mic]
        speaker = VOG_PATH in foreign
        if not mics and not speaker:
            return {"moved": [], "open": []}
        hosts = autosetup.scan_hosts(await asyncio.to_thread(autosetup.lan_networks))
        if not hosts:
            raise LookupError("Dieses Netz wird nicht abgesucht (nur private Netze bis 254 Adressen) – Adresse von Hand eintragen.")
        mic_hits, speaker_hits = [await one_per_pi(x) for x in await autosetup.scan_pi_audio(hosts)]

        def parts(url: str) -> tuple[str, str]:
            u = urlsplit(url)   # other ports (audio-over-IP encoder): not covered by the search, no path matches ""
            return u.hostname or "", u.path.strip("/") if u.scheme == "rtsp" and u.port in autosetup.NET_MIC_PORTS else ""

        wanted: dict[str, set[str]] = {}
        for url in [*(c.rtsp_live for c in mics), *([self.talkback.target] if speaker else [])]:
            host, path = parts(url)
            wanted.setdefault(host, set()).add(path)
        taken = {parts(c.rtsp_live)[0] for c in self.store.cameras if c.is_mic and c.rtsp_live and c not in mics}
        hits = [*mic_hits, *speaker_hits]
        # first the whole Pi (all its paths at one address); otherwise mic and speaker on their own, e.g. receiver unplugged
        whole = autosetup.new_hosts(wanted, hits, taken)

        def find(url: str) -> str | None:
            host, path = parts(url)
            return whole.get(host) or autosetup.new_hosts({h: {path} for h, ps in wanted.items() if path in ps}, hits,
                                                          () if path == VOG_PATH else taken).get(host)

        moved, open_ = [], []
        changed = False
        for c in mics:
            ip = find(c.rtsp_live)
            if ip and self.store.get(c.id) is c:
                c.rtsp_live = setup_tools.with_host(c.rtsp_live, ip)
                c.info = {**c.info, "model": f"Netz · {ip}"}
                changed = True
                moved.append(f"Mikrofon „{c.name}“: {ip}")
            else:
                open_.append(f"Mikrofon „{c.name}“")
        if changed:
            self.store.save()
        ip = find(self.talkback.target) if speaker else None
        if ip:
            await self.set_talkback(setup_tools.with_host(self.talkback.target, ip))
            moved.append(f"Lautsprecher: {ip}")
        elif speaker:
            open_.append("Lautsprecher")
        if changed and not ip:
            await self.apply_cameras()
        for text in moved:
            self.events.add("ok", f"Im aktuellen Netz gefunden – {text}")
        return {"moved": moved, "open": open_}

    # ───────── Namen der Netz-Mikrofone (names.py) ─────────
    def net_hosts(self) -> list[str]:
        """Rechnernamen in den Adressen der Netz-Mikrofone (IP-Adressen brauchen kein Nachschlagen)."""
        return [h for c in self.store.cameras if c.is_mic and c.rtsp_live and (h := name_of(c.rtsp_live))]

    def names_status(self) -> dict[str, dict[str, Any]]:
        """Für die Zentrale: je Netz-Mikrofon mit Rechnernamen {name, ip, state}."""
        return {c.id: i for c in self.store.cameras if c.is_mic and c.rtsp_live and (i := self.names.info(c.rtsp_live))}

    async def push_names(self) -> None:
        st = self.names_status()
        if st != self.hub.status.get("names"):
            await self.hub.set_status(names=st)

    async def refresh_names(self, hosts: list[str] | None = None) -> None:
        """Namen nachschlagen; hat sich eine Adresse geändert, MediaMTX umstellen und im Protokoll vermerken."""
        hosts = self.net_hosts() if hosts is None else hosts
        if not hosts:
            return
        before = {h: (self.names.known.get(h), self.names.state.get(h)) for h in hosts}
        if await asyncio.to_thread(self.names.refresh, hosts):
            for h in hosts:
                (ip0, st0), ip, st = before[h], self.names.known.get(h), self.names.state.get(h)
                if st == "ok" and ip != ip0:
                    self.events.add("ok", f"„{h}“ unter {ip} gefunden" + (f" (vorher {ip0})" if ip0 else ""))
                elif st != st0 and st == "cached":
                    self.events.add("warn", f"„{h}“ nicht auffindbar – verwende die zuletzt bekannte Adresse {ip}")
                elif st != st0 and st == "unknown":
                    self.events.add("bad", f"„{h}“ nicht auffindbar – in der Stream-Adresse die IP-Adresse eintragen")
            await self.apply_cameras()
        else:
            await self.push_names()

    async def names_loop(self) -> None:
        while True:
            with contextlib.suppress(Exception):
                await self.refresh_names()
            await asyncio.sleep(REFRESH_S)

    async def update_tunnel_links(self) -> None:
        """Neue Zugangsdaten: geteilte Links des laufenden Tunnels neu berechnen."""
        t = dict(self.hub.status.get("tunnel") or {})
        if t.get("url"):
            t["links"] = share_links(t["url"], self.settings.access_key, self.sessions.public()["tokens"])
            await self.hub.set_status(tunnel=t)

    async def on_tunnel_url(self, url: str | None, error: str | None) -> None:
        links = share_links(url, self.settings.access_key, self.sessions.public()["tokens"]) if url else None
        await self.hub.set_status(tunnel={"url": url, "links": links, "enabled": self.tunnel.active, "error": error})
        if url:
            self.events.add("ok", "Öffentlicher Zugang läuft")
        elif error:
            self.events.add("bad", f"Öffentlicher Zugang gestört: {error}")
        if url:
            print(f"\n[tunnel] Öffentlich erreichbar: {url}")
            print(f"[tunnel] Publikum:   {links['audience']}")
            print(f"[tunnel] Instruktor: {links['instructor']}\n")
            if self.settings.url_webhook:
                await post_webhook(self.settings.url_webhook,
                                   f"MJ_RESQSIM ist online.\nPublikum: {links['audience']}\n"
                                   f"Instruktor: {links['instructor']}")

    # ───────── Hilfsfunktionen für die Router ─────────
    def lan_urls(self) -> list[str]:
        return [f"http://{ip}:{self.settings.port}" for ip in camlib.local_ipv4()]

    def source_name(self, path: str) -> str | None:
        if path == MONITOR_PATH:
            return "Bild vom Monitor"
        c = self.store.get(path)
        return (f"Mikrofon „{c.name}“" if c.is_mic else f"Kamera „{c.name}“") if c else None

    def system_info(self, remote: bool, with_access: bool = True) -> dict[str, Any]:
        clients = sorted([c for c in self.clients() if c["role"] != "viewer"],
                         key=lambda c: c["since"])
        return {
            "hub": {"started_ms": int(self.started_at * 1000), "port": self.settings.port, "lan": self.lan_urls()},
            "accessKey": None if remote else self.settings.access_key,
            "tools": self.hub.status.get("tools"),
            "media": {"available": self.media.available, "running": self.media.running, "restarts": self.media.restarts,
                      "started_ms": int(self.media.started_at * 1000) if self.media.started_at else None},
            "tunnel": {**(self.hub.status.get("tunnel") or {}), "running": self.tunnel.running, "active": self.tunnel.active,
                       "restarts": self.tunnel.restarts},
            "recording": self.hub.status.get("recording"),
            "disk": self.recorder.disk(),
            "settings": self.prefs,
            "presence": self.presence(),
            "clients": [{**c, "role": "monitor" if c["role"] == "device" else c["role"]} for c in clients],
            "cameras": [c.public() for c in self.store.cameras],
            "streams": self.media.stats,
            "reach": self.reach.summary(),
            "pis": self.pis.list(),
            "talkback": self.talkback.public(),
            "names": self.names_status(),
            "ingest": self.ingest.status(),
            "stage": self.hub.stage,
            "events": self.events.list(),
            "profile": self.active_profile,
            "net": self.netmon.snapshot(self.store.cameras, clients, self.foreign_devices()),
            "access": self.sessions.public() if with_access else None,  # PIN und Schlüssel nie ins Diagnosepaket
            # USB-Kamera ohne Bild: welche Programme laut Windows gerade eine Kamera verwenden (Teams, Zoom …)
            "camera_users": usbcam.camera_users() if any(c.kind == "usb" for c in self.store.cameras) else [],
        }

    @staticmethod
    def rec_error(e: Exception) -> HTTPException:
        if isinstance(e, KeyError):
            return HTTPException(404, "Unbekannte Aufnahme")
        return HTTPException(409 if isinstance(e, RuntimeError) else 400, str(e))

    @staticmethod
    def only_laptop(request: Request) -> None:
        """Geräte des Laptops (USB-Kameras) nur am Laptop selbst – nicht über einen Zentrale-Link von einem anderen Gerät."""
        if not request.scope.get("resqsim_laptop"):
            raise HTTPException(403, "USB-Kameras lassen sich nur am Laptop mit MJ_RESQSIM selbst einrichten – "
                                     "eine Kamera an diesem Gerät gehört nicht dazu.")

    def send_cam(self, value: str) -> str:
        """Sende-Link „<kamera>.<schlüssel>“ → Kamera-ID, sonst ""."""
        cid, _, tok = value.partition(".")
        c = self.store.get(cid)
        if c and c.kind == "browser" and c.send_token and tok and secrets.compare_digest(tok.encode(), c.send_token.encode()):
            return c.id
        return ""

    def send_links(self, c: Camera) -> dict[str, str | None]:
        q = f"/camera.html?s={c.id}.{c.send_token}"
        lan = next((u for u in self.lan_urls() if "//192.168.56." not in u), None)
        url = (self.hub.status.get("tunnel") or {}).get("url")
        return {"public": f"{url}{q}" if url else None, "lan": f"{lan}{q}" if lan else None}

    # ───────── Hintergrund ─────────
    async def cleanup_once(self) -> list[str]:
        removed = []
        for sess in self.recorder.expired(int(self.prefs.get("retention_days") or 0)):
            if (self.hub.stage.get("replay") or {}).get("rec") == sess.id:
                await self.hub.set_stage({"mode": "live"})
            self.recorder.delete(sess.id)
            removed.append(sess.title)
            print(f"[aufräumen] gelöscht (älter als {self.prefs['retention_days']} Tage): {sess.title}")
        return removed

    async def cleanup_loop(self) -> None:
        await asyncio.sleep(20)  # erst nach dem Fertigstellen unterbrochener Aufnahmen
        while True:
            with contextlib.suppress(Exception):
                await self.cleanup_once()
            await asyncio.sleep(3600)

    async def reach_loop(self) -> None:
        dead: set[str] = set()
        while True:
            with contextlib.suppress(Exception):
                net = self.netmon.current()
                await self.reach.run_once(self.reach_targets())
                if net == self.netmon.current():  # not while the network changes: the answer may be from the old one
                    self.device_nets.learn(self.net_devices(), net)
                summ = self.reach.summary()
                self.autoloc.forget(summ)
                for cid, r in summ.items():
                    no = r["samples"] >= 2 and r["last_ms"] is None and r["avg_ms"] is None
                    if no and cid not in dead and (c := self.store.get(cid)):
                        self.events.add("bad", f"Kamera „{c.name}“ antwortet nicht")
                    if not no and cid in dead and (c := self.store.get(cid)):
                        self.events.add("ok", f"Kamera „{c.name}“ antwortet wieder")
                    (dead.add if no else dead.discard)(cid)
                    c = self.store.get(cid)
                    if c and c.kind == "onvif" and self.autoloc.update(cid, r["last_ms"] is not None):
                        spawn(self.relocate_auto(c))  # Suche dauert einige Sekunden – Messung läuft weiter
            await asyncio.sleep(5)

    async def relocate_auto(self, cam: camlib.Camera) -> None:
        """Nicht erreichbare IP-Kamera unter neuer Adresse suchen (Seriennummer) und gleich umstellen."""
        taken = {c.ip for c in self.store.cameras if c.id != cam.id}
        with contextlib.suppress(Exception):
            found = await asyncio.to_thread(setup_tools.relocate, cam, taken, self.autoloc.want_scan(cam.id))
            if found and self.store.get(cam.id) is cam:
                await self.move_camera(cam, found["ip"], found["port"], auto=True)

    async def move_camera(self, cam: camlib.Camera, ip: str, port: int, auto: bool = False) -> None:
        """IP-Kamera auf neue Adresse umstellen (RTSP-Adressen mit), speichern und Medienserver neu einrichten."""
        old = cam.ip
        cam.ip, cam.onvif_port = ip, port
        cam.rtsp_live, cam.rtsp_record = setup_tools.with_host(cam.rtsp_live, ip), setup_tools.with_host(cam.rtsp_record, ip)
        self.store.save()
        await self.apply_cameras()
        how = "von selbst wiedergefunden" if auto else "neue Adresse"
        self.events.add("ok", f"Kamera „{cam.name}“: {how} unter {ip} (vorher {old})")

    async def status_loop(self) -> None:
        last: Any = None
        ready: dict[str, bool] = {}
        restarts = 0
        while True:
            st = await self.media.paths_status()
            if st != last:
                last = st
                for path, v in st.items():
                    name = self.source_name(path)
                    if not name or ready.get(path) == v["ready"]:
                        continue
                    if v["ready"]:
                        self.events.add("ok", f"{name} live")
                    elif path in ready:
                        self.events.add("bad", f"{name}: kein Signal")
                    ready[path] = v["ready"]
                for path in set(ready) - set(st):
                    ready.pop(path, None)
                await self.hub.set_status(streams=st)
            if self.media.restarts != restarts:
                restarts = self.media.restarts
                self.events.add("warn", "Medienserver neu gestartet")
            await asyncio.sleep(2)

    async def startup(self) -> None:
        s = self.settings
        self.media.write_config(self.store.cameras, self.names)  # zuletzt bekannte Adressen (data/names.json)
        self.hub.status.update(
            cameras=[c.public() for c in self.store.cameras], streams={}, names=self.names_status(),
            tunnel={"url": None, "links": None, "enabled": s.tunnel},
            tools={"ffmpeg": bool(s.ffmpeg), "mediamtx": bool(s.mediamtx), "cloudflared": bool(s.cloudflared)},
            talkback=self.talkback.public(),
        )
        self.hub.status["recording"] = {"active": False}
        self.hub.status["presence"] = {}
        self.events.add("info", f"Hub gestartet · Port {s.port}")
        for coro in (self.recorder.recover(), self.cleanup_loop(), self.media.supervise(), self.status_loop(),
                     self.reach_loop(), self.pi_loop(), self.names_loop(), self.netmon.run()):
            self.tasks.append(asyncio.create_task(coro))
        if s.tunnel:
            await self.tunnel.start()

    async def shutdown(self) -> None:
        if self.recorder.active:  # Dateien sauber schließen; fertiggestellt wird beim nächsten Start
            with contextlib.suppress(Exception):
                await self.recorder.stop()
        self.tunnel.stop()
        self.media.stop()
        for t in self.tasks:
            t.cancel()
        await self.http.aclose()

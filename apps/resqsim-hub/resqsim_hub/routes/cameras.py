"""Kameras und Mikrofone: einrichten, Sende-Links für Kameras anderer Geräte, Standbilder, Aufbau-Profile."""
from __future__ import annotations

import asyncio
import secrets
from typing import Any
from urllib.parse import urlsplit

import segno
from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from .. import autosetup, talkback, usbcam
from .. import cameras as camlib
from ..cameras import Camera
from ..context import HubContext
from ..names import name_of
from ..pi_status import one_per_pi
from ..setup_tools import own_ip_ok, relocate


def onvif_port(v: Any, default: int) -> int:
    """ONVIF-Port aus der Anfrage: leer = Standard, sonst 1–65535 (sonst 400 statt Serverfehler)."""
    if v in (None, ""):
        return default
    try:
        p = int(v)
    except (TypeError, ValueError):
        raise HTTPException(400, "Port: ganze Zahl 1–65535") from None
    if not 1 <= p <= 65535:
        raise HTTPException(400, "Port: ganze Zahl 1–65535")
    return p


def router(ctx: HubContext) -> APIRouter:
    r = APIRouter()
    settings, store, hub, events, only_laptop = ctx.settings, ctx.store, ctx.hub, ctx.events, ctx.only_laptop

    @r.get("/api/cameras")
    async def list_cameras() -> list[dict[str, Any]]:
        return [c.public() for c in store.cameras]

    @r.get("/api/audio-devices")
    async def audio_devices() -> list[dict[str, str]]:
        """Aufnahmegeräte des Laptops (Funkempfänger, USB-Mikrofone, eingebautes Mikrofon)."""
        used = {c.device: c.name for c in store.cameras if c.is_mic}
        used.update({c.audio_device: c.name for c in store.cameras if c.kind == "usb" and c.audio_device})
        return [{**d, "used_by": used.get(d["device"], "")} for d in await run_in_threadpool(camlib.list_audio_devices, settings.ffmpeg)]

    # ───────── Kamera eines anderen Geräts (sendet über den Browser, camera.html) ─────────
    @r.get("/api/sender")
    async def sender(request: Request) -> dict[str, Any]:
        """Sendeseite: für welche Kamera gilt der Sende-Link dieses Geräts?"""
        c = store.get(str(request.scope.get("resqsim_send") or ""))
        if not c:
            raise HTTPException(401, "Kein gültiger Sende-Link – den Link bzw. QR-Code der Kamera in der Zentrale öffnen.")
        return {"id": c.id, "name": c.name}

    @r.get("/api/cameras/{cam_id}/send-link")
    async def send_link(cam_id: str) -> dict[str, Any]:
        """Zentrale: Sende-Link der Kamera – öffentlich (https, Browser geben die Kamera nur so frei) und lokal."""
        c = store.get(cam_id)
        if not c or c.kind != "browser":
            raise HTTPException(404, "Keine Kamera eines anderen Geräts")
        return ctx.send_links(c)

    @r.get("/api/cameras/{cam_id}/send-qr.svg")
    async def send_qr(cam_id: str, scope: str = "public") -> Response:
        c = store.get(cam_id)
        if not c or c.kind != "browser":
            raise HTTPException(404, "Keine Kamera eines anderen Geräts")
        url = ctx.send_links(c).get("public" if scope == "public" else "lan")
        if not url:
            raise HTTPException(404, "Öffentlicher Zugang läuft nicht")
        svg = segno.make(url, error="m").svg_inline(scale=6, dark="#000", light="#fff", border=4, omitsize=True)
        return Response(svg, media_type="image/svg+xml")

    @r.get("/api/video-devices")
    async def video_devices(request: Request) -> list[dict[str, str]]:
        """USB-Kameras und Capture-Sticks am Laptop – nur am Laptop selbst (seine Kamera schaltet niemand aus der Ferne ein)."""
        only_laptop(request)
        used = {c.device: c.name for c in store.cameras if c.kind == "usb"}
        return [{**d, "used_by": used.get(d["device"], "")} for d in await run_in_threadpool(usbcam.list_video_devices, settings.ffmpeg)]

    # ───────── Voice of God: announcements to a speaker in the simulation room (talkback.py) ─────────
    @r.get("/api/talkback")
    async def get_talkback() -> dict[str, Any]:
        return ctx.talkback.public()

    @r.put("/api/talkback")
    async def put_talkback(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        """{target: "rtsp://<pi>:8554/vog"} – "" switches announcements off."""
        try:
            await ctx.set_talkback(str(body.get("target") or ""))
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        return ctx.talkback.public()

    async def _unmute_later() -> None:
        """Announce the end of talking once it has expired (release grace or no repeat from the instructor)."""
        # short steps: a release shortens the end (RELEASE_GRACE), a repeat from the instructor moves it back
        while True:
            left = ctx.talkback.remaining()
            if left <= 0:
                break
            await asyncio.sleep(min(left, 0.2))
        if (hub.status.get("talkback") or {}).get("live"):
            await hub.set_status(talkback=ctx.talkback.public())

    unmute: dict[str, asyncio.Task[None] | None] = {"task": None}

    @r.put("/api/talkback/live")
    async def put_talkback_live(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        """{live: true} while the talk button is held (repeated), {live: false} on release: pages mute the room sound."""
        ctx.talkback.set_live(bool(body.get("live")))
        st = ctx.talkback.public()
        if st["live"] != bool((hub.status.get("talkback") or {}).get("live")):
            await hub.set_status(talkback=st)
        t = unmute["task"]
        if st["live"] and (t is None or t.done()):
            unmute["task"] = asyncio.create_task(_unmute_later())
        return st

    @r.post("/api/talkback/test")
    async def test_talkback() -> dict[str, Any]:
        """Two-tone chime straight to the speaker – to check the setup without a microphone."""
        ok, msg = await talkback.send_chime(settings.ffmpeg, ctx.names.url_for(ctx.talkback.target) if ctx.talkback.target else "")
        if not ok:
            raise HTTPException(502, msg)
        return {"ok": True, "message": msg}

    @r.get("/api/speakers/discover")
    async def discover_speakers() -> list[dict[str, Any]]:
        """Find Pis with a speaker for announcements on the local network (silent), each Pi once. current: already the target;
        other: the target is another address (host) of this Pi."""
        target = ctx.names.url_for(ctx.talkback.target).rstrip("/")
        known = [h for c in store.cameras if c.is_mic and c.rtsp_live and (h := urlsplit(ctx.names.url_for(c.rtsp_live)).hostname)]
        if target:
            known.append(str(urlsplit(target).hostname))
        hosts = autosetup.scan_hosts(await run_in_threadpool(autosetup.lan_networks))
        host = urlsplit(target).hostname if target else None
        return [{**d, "current": d["url"] == target, "other": host if host in d["same"] else ""}
                for d in await one_per_pi(await autosetup.scan_speakers(hosts, known=known))]

    @r.post("/api/audio/relocate")
    async def relocate_audio() -> dict[str, list[str]]:
        """After a change of network: find network mics and speaker in the current one and take over their new addresses."""
        try:
            return await ctx.relocate_audio()
        except LookupError as e:
            raise HTTPException(409, str(e)) from None

    @r.get("/api/mics/discover")
    async def discover_mics() -> list[dict[str, Any]]:
        """Find network microphones (audio streams, e.g. from the Raspberry Pi) on the local network; used_by: name of the mic already using that URL."""
        used = {camlib.strip_credentials(c.rtsp_live).rstrip("/"): c.name for c in store.cameras if c.is_mic and c.rtsp_live}
        known = [h for u in used if (h := urlsplit(u).hostname)]
        found = await autosetup.scan_net_mics(autosetup.scan_hosts(await run_in_threadpool(autosetup.lan_networks)), known=known)
        def used_by(d: dict[str, Any]) -> str:   # also when added with another address of the same Pi
            urls = (f"rtsp://{h}:{d['port']}/{d['path']}" for h in (d["host"], *d["same"]))
            return next((used[u] for u in urls if u in used), "")

        return [{**d, "used_by": used_by(d)} for d in await one_per_pi(found)]

    @r.get("/api/cameras/discover")
    async def discover(login: bool = False) -> list[dict[str, Any]]:
        """ONVIF-Kameras im Netz suchen. login=1 (Knopf „Im Netz suchen“): für neue Kameras zusätzlich Zugangsdaten
        probieren – bekannte, dann Werkseinstellungen (autosetup.py). Passwörter bleiben im Hub."""
        known = {c.ip for c in store.cameras}
        if login:  # dazu Ersatzsuche für Kameras, die nicht auf WS-Discovery antworten (nur kleine lokale Netze), gleichzeitig
            async def scan() -> list[dict[str, Any]]:
                return await autosetup.scan_onvif(autosetup.scan_hosts(await run_in_threadpool(autosetup.lan_networks)))
            disc, scanned = await asyncio.gather(run_in_threadpool(camlib.discover), scan())
            found = autosetup.merge_found(disc, scanned)
        else:
            found = await run_in_threadpool(camlib.discover)
        for d in found:
            d["known"] = d["host"] in known
        if login:
            cands = autosetup.login_candidates([*((c.user, c.password) for c in store.cameras if c.kind == "onvif"),
                                                *ctx.saved_logins.list()])
            new = [d for d in found if not d["known"] and d.get("host")]
            results = await asyncio.gather(*(run_in_threadpool(
                autosetup.find_login, d["host"], int(d.get("port") or 80), cands,
                lambda ip, port, u, pw: camlib.probe_onvif(ip, port, u, pw, timeout=5)) for d in new))
            for d, res in zip(new, results, strict=True):
                d["login"] = res["status"]
                if res["status"] == "ok":
                    ctx.logins.put(d["host"], int(d.get("port") or 80), res["user"], res["password"])
                    d.update(user=res["user"], source=res["source"], **autosetup.summarize(res["res"]))
                elif res["status"] in ("error", "stream"):
                    d["error"] = res["error"]
        return found

    def auto_login(body: dict[str, Any], ip: str, port: int) -> tuple[str, str]:
        """auto=true: Zugangsdaten aus der Suche verwenden (Benutzer/Passwort im Formular leer gelassen)."""
        user, pw = str(body.get("user") or ""), str(body.get("password") or "")
        if body.get("auto") and not pw and (hit := ctx.logins.get(ip, port)) and (not user or user == hit[0]):
            return hit
        return user, pw

    @r.post("/api/cameras/probe")
    async def probe(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        ip = str(body.get("ip", "")).strip()
        if not ip:
            raise HTTPException(400, "IP-Adresse fehlt")
        port = onvif_port(body.get("port"), 80)
        user, pw = auto_login(body, ip, port)
        if not pw and body.get("id"):  # bestehende Kamera erneut abfragen: gespeichertes Passwort verwenden
            old = store.get(str(body["id"]))
            pw = old.password if old else ""
        try:
            res = await run_in_threadpool(camlib.probe_onvif, ip, port, user, pw)
        except Exception as e:
            raise HTTPException(502, str(e) if isinstance(e, RuntimeError) else f"ONVIF-Abfrage fehlgeschlagen: {e}") from e
        for p in res["profiles"]:
            if p.get("uri"):
                p["uri"] = camlib.strip_credentials(p["uri"])
        return res

    @r.post("/api/cameras")
    async def save_camera(request: Request, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        """Kamera anlegen/ändern. ONVIF: ip, port, user, password (+ optional live/record-Profil-URIs aus probe).
        RTSP direkt: kind='rtsp', rtsp_live (und optional rtsp_record)."""
        kind = str(body.get("kind") or "onvif")
        prev = store.get(str(body.get("id") or ""))
        if kind == "usb" or (prev and prev.kind == "usb"):
            only_laptop(request)  # USB-Kamera einrichten/ändern nur am Laptop selbst
        try:
            cam_id = str(body.get("id") or "") or store.free_id(mic=kind == "mic")
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        old = store.get(cam_id)
        ip, port = str(body.get("ip") or ""), onvif_port(body.get("port"), 80)
        user, pw = auto_login(body, ip, port) if kind == "onvif" else (str(body.get("user") or ""), "")
        pw = pw or str(body.get("password") or (old.password if old else ""))
        cam = Camera(id=cam_id, name=str(body.get("name") or (old.name if old else "") or f"Kamera {cam_id[3:]}"),
                     kind=kind, ip=ip, onvif_port=port, user=user, password=pw,
                     delay_ms=old.delay_ms if old else 0)
        try:
            if kind == "onvif":
                res = await run_in_threadpool(camlib.probe_onvif, cam.ip, cam.onvif_port, user, pw)
                live = str(body.get("live") or res["live"]["uri"])
                rec = str(body.get("record") or res["record"]["uri"])
                cam.info = res["info"]
                cam.rtsp_live = camlib.with_credentials(live, user, pw)
                cam.rtsp_record = camlib.with_credentials(rec, user, pw)
            elif kind == "rtsp":
                live = str(body.get("rtsp_live") or "")
                if not live.startswith("rtsp"):
                    raise HTTPException(400, "RTSP-Adresse fehlt")
                cam.rtsp_live = camlib.with_credentials(live, user, pw)
                cam.rtsp_record = camlib.with_credentials(str(body.get("rtsp_record") or live), user, pw)
            elif kind == "test":
                cam.info = {"model": "Testbild (ffmpeg)"}
            elif kind == "browser":
                # Kamera eines anderen Geräts: sendet über den Browser; der Sende-Link bleibt beim Ändern gültig
                cam.send_token = old.send_token if old and old.kind == "browser" and old.send_token else secrets.token_urlsafe(18)
                cam.info = {"model": "Kamera eines anderen Geräts"}
            elif kind == "usb":
                await _setup_usb(cam, cam_id, old, body)
            elif kind == "mic" and _net_mic(body, old):
                # Netz-Mikrofon: Ton-Stream eines anderen Geräts im Netz (Raspberry Pi, Audio-over-IP-Encoder)
                url = str(body.get("rtsp_live") or "").strip() or (old.rtsp_live if old else "")
                if not camlib.net_source_ok(url):
                    raise HTTPException(400, "Adresse des Ton-Streams fehlt oder ist ungültig – "
                                             "z. B. rtsp://resqsim-pi.local:8554/mic1")
                if urlsplit(url).path.strip("/") == talkback.VOG_PATH:
                    raise HTTPException(400, "Das ist die Adresse des Lautsprechers (…/vog) – ein Mikrofon am Pi endet auf …/mic1.")
                cam.rtsp_live, cam.device, cam.channel = url, "", ""
                if not body.get("name") and not old:
                    cam.name = f"Mikrofon {cam_id[3:]}"
                cam.info = {"model": f"Netz · {urlsplit(url).hostname}"}
            elif kind == "mic":
                cam.device = str(body.get("device") or (old.device if old else ""))
                cam.channel = str(body.get("channel") if "channel" in body else (old.channel if old else ""))
                if cam.channel not in ("", "left", "right"):
                    raise HTTPException(400, "Kanal: beide, links oder rechts")
                devs = await run_in_threadpool(camlib.list_audio_devices, settings.ffmpeg)
                dev = next((d for d in devs if d["device"] == cam.device), None)
                if not dev:
                    raise HTTPException(400, "Aufnahmegerät nicht gefunden – Empfänger angesteckt?")
                if not body.get("name") and not old:
                    cam.name = f"Mikrofon {cam_id[3:]}"
                cam.info = {"model": dev["name"]}
            store.upsert(cam)
            if kind == "onvif":  # funktionierende Zugangsdaten für die Suche nach weiteren Kameras merken
                ctx.saved_logins.remember(user, pw)
        except HTTPException:
            raise
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        except Exception as e:
            raise HTTPException(502, f"Kamera nicht erreichbar: {e}") from e
        if cam.is_mic and (host := name_of(cam.rtsp_live)):
            await ctx.refresh_names([host])  # Netz-Mikrofon mit Rechnernamen: gleich nachschlagen, MediaMTX bekommt die IP
        await ctx.apply_cameras()
        events.add("info", f"{'Mikrofon' if cam.is_mic else 'Kamera'} „{cam.name}“ {'geändert' if old else 'hinzugefügt'}")
        if cam.info.get("encoder_hint"):
            events.add("info", f"Tipp (das Bild läuft trotzdem): {cam.info['encoder_hint']}")
        return cam.public()

    def _net_mic(body: dict[str, Any], old: Camera | None) -> bool:
        """Mikrofon aus dem Netz (source=net) oder am Laptop? Ohne Angabe bleibt ein bestehendes Mikrofon, was es war."""
        src = body.get("source")
        if src in ("net", "laptop"):
            return src == "net"
        return bool(old and old.is_mic and old.rtsp_live and not body.get("device"))

    async def _setup_usb(cam: Camera, cam_id: str, old: Camera | None, body: dict[str, Any]) -> None:
        """USB-Kamera am Laptop: Gerät, Auflösung und Bildformat ermitteln (Teil von save_camera)."""
        if not settings.ffmpeg:
            raise HTTPException(400, "ffmpeg fehlt – ohne ffmpeg keine USB-Kamera.")
        cam.device = str(body.get("device") or (old.device if old else ""))
        cam.res = str(body.get("res") or (old.res if old else "") or "720p")
        if cam.res not in usbcam.RESOLUTIONS:
            raise HTTPException(400, "Auflösung: 720p oder 1080p")
        cam.audio_device = str(body.get("audio_device") if "audio_device" in body else (old.audio_device if old else ""))
        devs = await run_in_threadpool(usbcam.list_video_devices, settings.ffmpeg)
        dev = next((d for d in devs if d["device"] == cam.device), None)
        if not dev:
            raise HTTPException(400, "USB-Kamera nicht gefunden – angesteckt?")
        if any(c.kind == "usb" and c.device == cam.device and c.id != cam_id for c in store.cameras):
            raise HTTPException(400, "Diese USB-Kamera ist schon eingerichtet.")
        if cam.audio_device:
            auds = await run_in_threadpool(camlib.list_audio_devices, settings.ffmpeg)
            if not any(a["device"] == cam.audio_device for a in auds):
                raise HTTPException(400, "Mikrofon nicht gefunden – angesteckt?")
        ref = usbcam.device_ref(devs, cam.device)
        mode = None
        if old and old.kind == "usb" and old.device == cam.device and old.res == cam.res and old.capture.get("w"):
            mode = {k: v for k, v in old.capture.items() if k != "ref"}  # nur umbenannt/Ton geändert: Format bleibt
        if not mode:
            # Kamera läuft schon (gleiche Kamera, neue Auflösung): kurz anhalten, sonst ist sie für die Abfrage belegt
            if old and old.kind == "usb":
                store.remove(cam_id)
                await ctx.apply_cameras()
                await asyncio.sleep(1.5)
            mode = usbcam.pick_mode(await run_in_threadpool(usbcam.list_modes, settings.ffmpeg, ref), usbcam.RESOLUTIONS[cam.res])
        if not mode:
            if old:
                store.upsert(old)
                await ctx.apply_cameras()
            raise HTTPException(400, f"„{dev['name']}“ meldet kein nutzbares Bildformat – von einem anderen Programm belegt "
                                     "(Teams, Zoom, Kamera-App)? Dort schließen und erneut versuchen.")
        cam.capture = {**mode, "ref": ref}
        encoder, hint = await run_in_threadpool(usbcam.encoder_info, settings.ffmpeg)
        if not body.get("name") and not old:
            cam.name = dev["name"][:40]
        cam.info = {"model": dev["name"], "mode": usbcam.mode_text(mode), "encoder": encoder,
                    **({"encoder_hint": hint} if hint else {})}

    @r.patch("/api/cameras/{cam_id}")
    async def rename_camera(cam_id: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        cam = store.get(cam_id)
        if not cam:
            raise HTTPException(404, "Unbekannte Kamera")
        if "name" in body:
            cam.name = str(body["name"])[:40]
        if "delay_ms" in body:
            # Abgleich mit dem Monitor: −1 … +5 s (der Browser kann eine Quelle höchstens um 4 s zurückhalten)
            try:
                cam.delay_ms = max(-1000, min(5000, round(float(body["delay_ms"]))))
            except (TypeError, ValueError, OverflowError):   # Overflow: „Infinity“
                raise HTTPException(400, "delay_ms: Zahl in Millisekunden") from None
            events.add("info", f"Abgleich „{cam.name}“: {cam.delay_ms:+d} ms gegenüber dem Monitor")
        store.save()
        await ctx.push_cameras()
        return cam.public()

    @r.delete("/api/cameras/{cam_id}")
    async def delete_camera(cam_id: str) -> dict[str, bool]:
        if (c := store.get(cam_id)):
            events.add("info", f"{'Mikrofon' if c.is_mic else 'Kamera'} „{c.name}“ entfernt")
        store.remove(cam_id)
        if hub.stage.get("focus") == cam_id:
            await hub.set_stage({"focus": None})
        await ctx.apply_cameras()
        return {"ok": True}

    @r.get("/api/cameras/{cam_id}/snapshot.jpg")
    async def snapshot(cam_id: str) -> Response:
        if not store.get(cam_id) or not ((hub.status.get("streams") or {}).get(cam_id) or {}).get("ready"):
            raise HTTPException(404, "kein Bild")
        jpg = await ctx.snaps.get(cam_id)
        if not jpg:
            raise HTTPException(503, "Standbild nicht verfügbar")
        return Response(jpg, media_type="image/jpeg", headers={"cache-control": "no-store"})

    @r.post("/api/cameras/{cam_id}/relocate")
    async def relocate_camera(cam_id: str) -> dict[str, Any]:
        """Kamera mit neuer IP-Adresse (DHCP) im Netz suchen – anhand der Seriennummer."""
        cam = store.get(cam_id)
        if not cam or cam.kind != "onvif":
            raise HTTPException(400, "Nur für IP-Kameras (ONVIF).")
        taken = {c.ip for c in store.cameras if c.id != cam_id}
        found = await run_in_threadpool(relocate, cam, taken)
        return {"found": found}

    @r.post("/api/cameras/{cam_id}/address")
    async def set_camera_address(cam_id: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        cam = store.get(cam_id)
        ip = str(body.get("ip") or "").strip()
        if not cam or cam.kind != "onvif":
            raise HTTPException(400, "Nur für IP-Kameras (ONVIF).")
        if not own_ip_ok(ip):
            raise HTTPException(400, "Ungültige IP-Adresse")
        await ctx.move_camera(cam, ip, onvif_port(body.get("port"), cam.onvif_port))
        return cam.public()

    # ───────── Aufbau-Profile ─────────
    @r.get("/api/profiles")
    async def profiles_list() -> list[dict[str, Any]]:
        return ctx.profiles.list()

    @r.post("/api/profiles")
    async def profiles_save(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if not store.cameras:
            raise HTTPException(400, "Noch nichts eingerichtet – erst Kameras oder Mikrofone hinzufügen.")
        try:
            p = ctx.profiles.save(str(body.get("name") or ""), store.cameras)
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        ctx.active_profile.update(p)
        events.add("info", f"Aufbau als Profil „{p['name']}“ gespeichert")
        return p

    @r.post("/api/profiles/{pid}/load")
    async def profiles_load(pid: str) -> dict[str, Any]:
        if ctx.recorder.active:
            raise HTTPException(409, "Während einer Aufnahme nicht möglich – erst stoppen.")
        try:
            name, cams = ctx.profiles.load(pid)
        except KeyError:
            raise HTTPException(404, "Unbekanntes Profil") from None
        store.cameras = cams
        store.save()
        await ctx.apply_cameras()
        ctx.active_profile.update({"id": pid, "name": name})
        events.add("info", f"Profil „{name}“ geladen")
        return {"id": pid, "name": name}

    @r.delete("/api/profiles/{pid}")
    async def profiles_delete(pid: str) -> dict[str, bool]:
        try:
            ctx.profiles.delete(pid)
        except KeyError:
            raise HTTPException(404, "Unbekanntes Profil") from None
        if ctx.active_profile.get("id") == pid:
            ctx.active_profile.update({"id": None, "name": None})
        return {"ok": True}

    @r.post("/api/cameras/order")
    async def order_cameras(ids: list[str] = Body(...)) -> dict[str, bool]:
        store.reorder(ids)
        await ctx.apply_cameras()
        return {"ok": True}

    return r

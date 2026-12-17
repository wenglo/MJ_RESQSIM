"""Monitor-Spiegelung und Kameras anderer Geräte über den Tunnel: Videostückchen per WebSocket → ffmpeg → MediaMTX (RTSP).

Von außen (Cloudflare-Tunnel) erreicht WebRTC den Laptop nicht – die Medien laufen dort nicht über HTTP.
Der Monitor nimmt sein Display deshalb mit MediaRecorder auf (WebM oder MP4, alle 250 ms ein Stück) und schickt die
Stücke über einen WebSocket (der geht durch den Tunnel). ffmpeg liest sie fortlaufend, kodiert WebRTC-tauglich
(H.264 ohne B-Frames + Opus) und veröffentlicht auf denselben Pfad wie die WHIP-Spiegelung im lokalen Netz.
Danach ist alles gleich: Publikum, Instruktor, Aufnahme.
"""
from __future__ import annotations

import asyncio
import contextlib
import time
from pathlib import Path
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

#: so viele Bytes darf ffmpeg hinterherhinken, bevor die Verbindung neu aufgebaut wird (sonst wächst die Verzögerung)
MAX_BACKLOG = 4_000_000


def ffmpeg_cmd(ffmpeg: str, rtsp_url: str, fps: int = 15, kbps: int = 900) -> list[str]:
    return [
        # kein „nobuffer“: sonst gehen die beim Erkennen gelesenen Bilder verloren – darunter das einzige Schlüsselbild
        ffmpeg, "-hide_banner", "-loglevel", "error",
        "-fflags", "+genpts", "-probesize", "200000", "-analyzeduration", "1000000",
        "-i", "pipe:0",
        "-map", "0:v:0", "-map", "0:a:0?",
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-profile:v", "baseline", "-pix_fmt", "yuv420p",
        "-r", str(fps), "-g", str(fps), "-bf", "0", "-b:v", f"{kbps}k", "-maxrate", f"{kbps * 4 // 3}k", "-bufsize", f"{kbps * 4 // 3}k",
        "-c:a", "libopus", "-b:a", "64k", "-ar", "48000", "-ac", "1",
        "-f", "rtsp", "-rtsp_transport", "tcp", rtsp_url,
    ]


class WsIngest:
    """Nimmt höchstens eine Tunnel-Spiegelung je Pfad an."""

    def __init__(self, ffmpeg: str | None, rtsp_port: int, log_path: Path) -> None:
        self.ffmpeg = ffmpeg
        self.rtsp_port = rtsp_port
        self.log_path = log_path
        self.active: dict[str, dict[str, Any]] = {}

    def status(self) -> dict[str, dict[str, Any]]:
        return {k: {kk: v for kk, v in st.items() if kk != "proc"} for k, st in self.active.items()}

    async def handle(self, ws: WebSocket, path: str, fps: int = 15, kbps: int = 900) -> None:
        await ws.accept()
        if not self.ffmpeg:
            await ws.close(code=4500, reason="ffmpeg fehlt")
            return
        old = self.active.get(path)
        if old:  # neuere Verbindung desselben Monitors (z. B. nach Neuladen) übernimmt
            with contextlib.suppress(Exception):
                old["proc"].kill()
        log = open(self.log_path, "ab")  # noqa: SIM115 - bleibt für ffmpeg offen, wird im finally geschlossen
        log.write(f"\n--- {time.strftime('%Y-%m-%d %H:%M:%S')} Spiegelung über Tunnel: {path} ({ws.query_params.get('mime', '?')})\n".encode())
        log.flush()
        proc = await asyncio.create_subprocess_exec(
            *ffmpeg_cmd(self.ffmpeg, f"rtsp://127.0.0.1:{self.rtsp_port}/{path}", fps, kbps),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL, stderr=log)
        st: dict[str, Any] = {"proc": proc, "since": int(time.time() * 1000), "bytes": 0, "mime": ws.query_params.get("mime", "")}
        self.active[path] = st
        assert proc.stdin
        try:
            while True:
                data = await ws.receive_bytes()
                if proc.returncode is not None:
                    break
                proc.stdin.write(data)
                st["bytes"] += len(data)
                if proc.stdin.transport.get_write_buffer_size() > MAX_BACKLOG:  # type: ignore[attr-defined]
                    log.write(b"[ingest] ffmpeg kommt nicht nach - Neustart\n")
                    break
                await proc.stdin.drain()
        except (WebSocketDisconnect, ConnectionError, RuntimeError, KeyError):
            pass
        finally:
            if self.active.get(path) is st:
                self.active.pop(path, None)
            with contextlib.suppress(Exception):
                proc.stdin.close()
            try:
                await asyncio.wait_for(proc.wait(), 3)
            except asyncio.TimeoutError:  # unter Python 3.10 nicht dasselbe wie TimeoutError
                with contextlib.suppress(Exception):
                    proc.kill()
            log.close()
            with contextlib.suppress(Exception):
                await ws.close()

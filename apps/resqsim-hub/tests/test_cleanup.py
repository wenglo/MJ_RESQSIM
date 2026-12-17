"""Start räumt Reste eines früheren Laufs auf (scripts/cleanup-resqsim.ps1) – aber nur, was zu RESQSIM gehört.

Anlass: Wurde das Fenster mit X geschlossen, liefen MediaMTX und die Aufnahme-ffmpeg ohne Fenster weiter. Jetzt beendet der
Start solche Reste; anderes ffmpeg/Python auf dem Laptop bleibt.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "cleanup-resqsim.ps1"
PS = shutil.which("powershell")
FFMPEG = shutil.which("ffmpeg")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def listener(port: int, tag: str) -> subprocess.Popen:
    """Python-Prozess, der auf dem Port lauscht; tag landet in der Befehlszeile"""
    code = f"import socket,time; s=socket.socket(); s.bind(('127.0.0.1',{port})); s.listen(); time.sleep(60)  # {tag}"
    return subprocess.Popen([sys.executable, "-c", code])


def wait_listening(port: int) -> None:
    for _ in range(50):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.1)


@unittest.skipUnless(sys.platform == "win32" and PS, "nur unter Windows (PowerShell)")
class TestCleanup(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name) / "data"
        self.other = Path(self.tmp.name) / "anderes"
        self.data.mkdir()
        self.other.mkdir()
        self.procs: list[subprocess.Popen] = []

    def tearDown(self) -> None:
        for p in self.procs:
            if p.poll() is None:
                p.kill()
            p.wait(5)
        self.tmp.cleanup()

    def spawn(self, p: subprocess.Popen) -> subprocess.Popen:
        self.procs.append(p)
        return p

    def cleanup(self, port: int) -> str:
        cmd = f". '{SCRIPT}'; (Stop-ResqsimProcesses -Port {port} -DataDir '{self.data}' -RtspPort 1) -join ','"
        r = subprocess.run([PS, "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd], capture_output=True, text=True, errors="replace", timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        time.sleep(0.5)
        return r.stdout.strip()

    def test_haengender_hub_wird_beendet_fremdes_python_bleibt(self) -> None:
        port, other_port = free_port(), free_port()
        hub = self.spawn(listener(port, "resqsim_hub"))
        fremd_auf_port = self.spawn(listener(other_port, "anderes_programm"))
        wait_listening(port)
        wait_listening(other_port)
        self.assertIn("Hub", self.cleanup(port))
        self.assertIsNotNone(hub.poll(), "Hub auf dem Port beendet")
        self.assertIsNone(fremd_auf_port.poll(), "fremdes Python bleibt")
        # anderes Programm auf dem RESQSIM-Port (ohne resqsim_hub): bleibt
        self.assertEqual(self.cleanup(other_port), "")
        self.assertIsNone(fremd_auf_port.poll())

    @unittest.skipUnless(FFMPEG, "ffmpeg nicht installiert")
    def test_nur_ffmpeg_von_resqsim_wird_beendet(self) -> None:
        def ff(out: Path) -> subprocess.Popen:
            return self.spawn(subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-re", "-f", "lavfi", "-i", "anullsrc",
                                                "-t", "60", "-y", str(out)], stdin=subprocess.DEVNULL))
        eigen = ff(self.data / "aufnahme.mp4")
        fremd = ff(self.other / "x.mp4")
        time.sleep(1.5)
        self.assertIn("ffmpeg", self.cleanup(free_port()))
        self.assertIsNotNone(eigen.poll(), "ffmpeg mit Dateien im Datenordner beendet")
        self.assertIsNone(fremd.poll(), "anderes ffmpeg bleibt")

    def test_tunnel_wird_am_port_erkannt(self) -> None:
        cmd = ("$re = '--url\\s+http://(localhost|127\\.0\\.0\\.1):8000(\\s|$)'; "
               "@('cloudflared.EXE tunnel --no-autoupdate --protocol http2 --url http://localhost:8000',"
               " 'cloudflared tunnel --url http://localhost:80001', 'cloudflared tunnel --url http://localhost:3000')"
               " | ForEach-Object { $_ -match $re }")
        # gleicher Ausdruck wie im Skript – wird dort gesucht, damit beide nicht auseinanderlaufen
        self.assertIn("--url\\s+http://(localhost|127\\.0\\.0\\.1):$Port(\\s|$)", SCRIPT.read_text(encoding="utf-8-sig"))
        r = subprocess.run([PS, "-NoProfile", "-Command", cmd], capture_output=True, text=True, errors="replace", timeout=60)
        self.assertEqual(r.stdout.split(), ["True", "False", "False"])


if __name__ == "__main__":
    unittest.main()

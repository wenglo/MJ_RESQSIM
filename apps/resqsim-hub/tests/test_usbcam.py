"""USB-Kameras (usbcam.py): Formatwahl, ffmpeg-Befehl, Einrichten über die Schnittstelle (ohne echte Kamera).

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub import usbcam
from resqsim_hub.settings import load_settings

# Auszug aus „ffmpeg -f dshow -list_options true -i video=Logi C270 HD WebCam“
C270 = """
[in#0 @ 0] DirectShow video device options (from video devices)
[in#0 @ 0]  Pin "Aufzeichnen" (alternative pin name "0")
[in#0 @ 0]   pixel_format=yuyv422  min s=640x480 fps=5 max s=640x480 fps=30
[in#0 @ 0]   pixel_format=yuyv422  min s=640x480 fps=5 max s=640x480 fps=30 (tv, bt470bg/bt709/unknown, topleft)
[in#0 @ 0]   pixel_format=yuyv422  min s=1280x720 fps=5 max s=1280x720 fps=7.5
[in#0 @ 0]   vcodec=mjpeg  min s=960x720 fps=5 max s=960x720 fps=30
[in#0 @ 0]   vcodec=mjpeg  min s=1280x720 fps=5 max s=1280x720 fps=30
[in#0 @ 0]   vcodec=mjpeg  min s=1280x960 fps=5 max s=1280x960 fps=30
[in#0 @ 0]   vcodec=mjpeg  min s=160x120 fps=5 max s=160x120 fps=30
"""
# Capture-Stick, der nur 1080p liefert
STICK = "[in#0 @ 0]   pixel_format=nv12  min s=1920x1080 fps=30 max s=1920x1080 fps=30\n"


class TestModes(unittest.TestCase):
    def test_parse_without_duplicates(self) -> None:
        modes = usbcam.parse_modes(C270)
        self.assertEqual(len(modes), 6)
        self.assertIn({"codec": "mjpeg", "pix": "", "w": 1280, "h": 720, "fps": 30.0}, modes)

    def test_pick_prefers_smooth_wide_mjpeg(self) -> None:
        m = usbcam.pick_mode(usbcam.parse_modes(C270), 720)
        self.assertEqual((m["codec"], m["w"], m["h"], m["fps"], m["out_h"]), ("mjpeg", 1280, 720, 30, 720))
        # 1080p gewünscht, Kamera kann höchstens 960 (4:3) – Breitbild 720p bleibt die bessere Wahl für die Bühne
        m = usbcam.pick_mode(usbcam.parse_modes(C270), 1080)
        self.assertEqual((m["w"], m["h"]), (1280, 720))

    def test_pick_scales_down_when_only_larger(self) -> None:
        m = usbcam.pick_mode(usbcam.parse_modes(STICK), 720)
        self.assertEqual((m["h"], m["out_h"]), (1080, 720))
        self.assertIn("scale=-2:720", usbcam.usb_source_cmd("C:\\ff\\ffmpeg.exe", "Stick", m))
        self.assertIn("→ 1280×720", usbcam.mode_text(m))

    def test_pick_none_without_modes(self) -> None:
        self.assertIsNone(usbcam.pick_mode([], 720))

    def test_cmd(self) -> None:
        m = usbcam.pick_mode(usbcam.parse_modes(C270), 720)
        cmd = usbcam.usb_source_cmd("C:\\ff\\ffmpeg.exe", "Logi C270 HD WebCam", m, "@device_cm_{X}\\wave_{Y}")
        self.assertTrue(cmd.startswith('"C:/ff/ffmpeg.exe"'))
        self.assertIn('-vcodec mjpeg -video_size 1280x720 -framerate 30', cmd)
        self.assertIn('-i "video=Logi C270 HD WebCam:audio=@device_cm_{X}\\\\wave_{Y}"', cmd)  # Backslash verdoppelt
        self.assertIn("-bf 0", cmd)
        self.assertIn("-g 30", cmd)  # Schlüsselbild jede Sekunde (Tunnel-Zuschauer steigen schneller ein)
        self.assertIn("libopus", cmd)
        self.assertTrue(cmd.endswith("rtsp://127.0.0.1:$RTSP_PORT/$MTX_PATH"))
        self.assertIn("-an", usbcam.usb_source_cmd("ffmpeg", "Cam", m))  # ohne Mikrofon kein Ton

    def test_app_names(self) -> None:
        """Wer belegt die Kamera? Registry-Schlüssel von Windows → verständlicher Name"""
        self.assertEqual(usbcam._app_name("MSTeams_8wekyb3d8bbwe"), "Microsoft Teams")
        self.assertEqual(usbcam._app_name("C:#Program Files#Zoom#bin#Zoom.exe"), "Zoom")
        self.assertEqual(usbcam._app_name("C:#Tools#Irgendwas.exe"), "Irgendwas")

    def test_device_ref(self) -> None:
        devs = [{"name": "Cam", "device": "@a"}, {"name": "Twin", "device": "@b"}, {"name": "Twin", "device": "@c"}]
        self.assertEqual(usbcam.device_ref(devs, "@a"), "Cam")   # eindeutiger Name übersteht anderen USB-Anschluss
        self.assertEqual(usbcam.device_ref(devs, "@c"), "@c")    # zwei gleiche Kameras: Kennung


class TestApi(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        s = load_settings()
        s.ffmpeg = "C:\\ff\\ffmpeg.exe"
        self.app = appmod.create_app(s)
        self.c = TestClient(self.app, client=("127.0.0.1", 1))
        devs = [{"name": "Logi C270 HD WebCam", "device": "@device_pnp_c270"}]
        self.patches = [
            mock.patch.object(usbcam, "list_video_devices", return_value=devs),
            mock.patch.object(usbcam, "list_modes", return_value=usbcam.parse_modes(C270)),
            mock.patch.object(usbcam, "encoder_info", return_value=("Prozessor", "")),
            mock.patch("resqsim_hub.media.pick_encoder", return_value="Prozessor"),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self) -> None:
        for p in self.patches:
            p.stop()
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def test_add_usb_camera(self) -> None:
        r = self.c.post("/api/cameras", json={"kind": "usb", "device": "@device_pnp_c270", "res": "720p"})
        self.assertEqual(r.status_code, 200, r.text)
        cam = r.json()
        self.assertEqual((cam["kind"], cam["name"], cam["id"]), ("usb", "Logi C270 HD WebCam", "cam1"))
        self.assertIn("1280×720", cam["info"]["mode"])
        cfg = json.loads((Path(self.tmp.name) / "mediamtx.json").read_text())
        self.assertIn('video=Logi C270 HD WebCam', cfg["paths"]["cam1"]["runOnInit"])
        self.assertTrue(cfg["paths"]["cam1"]["runOnInitRestart"])
        # dieselbe Kamera ein zweites Mal: abgelehnt
        r = self.c.post("/api/cameras", json={"kind": "usb", "device": "@device_pnp_c270"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("schon eingerichtet", r.json()["detail"])
        self.assertEqual(self.c.get("/api/video-devices").json()[0]["used_by"], "Logi C270 HD WebCam")

    def test_unknown_device_and_no_modes(self) -> None:
        r = self.c.post("/api/cameras", json={"kind": "usb", "device": "@weg"})
        self.assertIn("nicht gefunden", r.json()["detail"])
        with mock.patch.object(usbcam, "list_modes", return_value=[]):
            r = self.c.post("/api/cameras", json={"kind": "usb", "device": "@device_pnp_c270"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("belegt", r.json()["detail"])

    def test_only_at_laptop(self) -> None:
        """Zentrale über den Admin-Link von einem anderen Gerät: die Kameras des Laptops sind tabu."""
        tok = json.loads((Path(self.tmp.name) / "session.json").read_text())["tokens"]["admin"]
        for addr, hdr in ((("192.168.77.9", 1), {}), (("127.0.0.1", 1), {"cf-connecting-ip": "203.0.113.9"})):
            remote = TestClient(self.app, client=addr)
            remote.cookies.set("resqsim_auth", tok)
            self.assertEqual(remote.get("/api/system", headers=hdr).status_code, 200)  # Zentrale geht …
            self.assertFalse(remote.get("/api/info", headers=hdr).json()["laptop"])
            r = remote.get("/api/video-devices", headers=hdr)
            self.assertEqual(r.status_code, 403)  # … USB-Kameras nicht
            self.assertIn("nur am Laptop", r.json()["detail"])
            r = remote.post("/api/cameras", json={"kind": "usb", "device": "@device_pnp_c270"}, headers=hdr)
            self.assertEqual(r.status_code, 403)
        self.assertTrue(self.c.get("/api/info").json()["laptop"])
        self.assertEqual(self.c.post("/api/cameras", json={"kind": "usb", "device": "@device_pnp_c270"}).status_code, 200)
        # eingerichtete USB-Kamera aus der Ferne umstellen: ebenfalls nicht
        r = remote.post("/api/cameras", json={"id": "cam1", "kind": "rtsp", "rtsp_live": "rtsp://x/y"}, headers=hdr)
        self.assertEqual(r.status_code, 403)

    def test_video_devices_admin_only(self) -> None:
        self.assertEqual(TestClient(self.app, client=("192.168.77.9", 1)).get("/api/video-devices").status_code, 401)


if __name__ == "__main__":
    unittest.main()

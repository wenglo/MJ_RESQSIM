"""Startmenü-Eintrag: der Start legt „RESQSIM“ an, wenn er fehlt oder auf einen anderen Ordner zeigt – nicht nach -Remove.

Damit andere Benutzer und Laptops nur einmal RESQSIM_starten.cmd brauchen (scripts/install-shortcut.ps1 -IfMissing).

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "install-shortcut.ps1"
START = SCRIPT.parent / "start-resqsim.ps1"
PS = shutil.which("powershell")


@unittest.skipUnless(sys.platform == "win32" and PS, "nur unter Windows (PowerShell)")
class TestShortcut(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.menu = Path(self.tmp.name) / "Startmenue"
        self.state = Path(self.tmp.name) / "state"
        self.menu.mkdir()
        self.lnk = self.menu / "RESQSIM.lnk"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def run_ps(self, *args: str) -> None:
        r = subprocess.run([PS, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(SCRIPT),
                            "-Dir", str(self.menu), "-StateDir", str(self.state), *args], capture_output=True, text=True, errors="replace", timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)

    def args_of(self) -> str:
        cmd = f"(New-Object -ComObject WScript.Shell).CreateShortcut('{self.lnk}').Arguments"
        return subprocess.run([PS, "-NoProfile", "-Command", cmd], capture_output=True, text=True, errors="replace", timeout=60).stdout.strip()

    def test_fehlender_eintrag_wird_angelegt_vorhandener_bleibt(self) -> None:
        self.run_ps("-IfMissing")
        self.assertTrue(self.lnk.exists())
        self.assertTrue((self.menu / "RESQSIM beenden.lnk").exists())
        self.assertIn(str(START), self.args_of())
        mtime = self.lnk.stat().st_mtime_ns
        self.run_ps("-IfMissing")
        self.assertEqual(self.lnk.stat().st_mtime_ns, mtime, "zeigt schon hierher: nicht neu schreiben")

    def test_eintrag_auf_anderen_ordner_wird_erneuert(self) -> None:
        cmd = (f"$l = (New-Object -ComObject WScript.Shell).CreateShortcut('{self.lnk}'); $l.TargetPath = 'powershell.exe'; "
               "$l.Arguments = '-File \"D:\\alt\\MJ_RESQSIM\\scripts\\start-resqsim.ps1\"'; $l.Save()")
        subprocess.run([PS, "-NoProfile", "-Command", cmd], check=True, timeout=60)
        self.assertNotIn(str(START), self.args_of())
        self.run_ps("-IfMissing")
        self.assertIn(str(START), self.args_of())

    def test_nach_remove_kein_automatisches_anlegen(self) -> None:
        self.run_ps()
        self.run_ps("-Remove")
        self.assertFalse(self.lnk.exists())
        self.run_ps("-IfMissing")
        self.assertFalse(self.lnk.exists(), "bewusst entfernt: nicht ungefragt zurück")
        self.run_ps()  # von Hand wieder anlegen hebt das auf
        self.assertTrue(self.lnk.exists())
        self.lnk.unlink()
        self.run_ps("-IfMissing")
        self.assertTrue(self.lnk.exists())


if __name__ == "__main__":
    unittest.main()

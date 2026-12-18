"""Tests for the KDE Wayland blank/wake backend.

The old backend woke the screen with ``org.freedesktop.ScreenSaver.SetActive``,
which in KDE starts kscreenlocker and locks the kiosk. These tests pin the
replacement: ``kscreen-doctor --dpms off|on`` plus ``SimulateUserActivity``.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from displayctl.screen import KDEScreenBackend  # noqa: E402


class FakeCompleted:
    returncode = 0
    stdout = ""
    stderr = ""


class KdeScreenBackendTest(unittest.TestCase):
    def setUp(self) -> None:
        self.backend = KDEScreenBackend()
        self.backend._kscreen = "/usr/bin/kscreen-doctor"
        self.calls: list[list[str]] = []

    def _fake_run(self, cmd, **kwargs):
        self.calls.append(cmd)
        return FakeCompleted()

    def _joined(self) -> list[str]:
        return [" ".join(call) for call in self.calls]

    def test_blank_uses_dpms_off(self) -> None:
        with mock.patch("displayctl.screen.subprocess.run", self._fake_run):
            self.assertTrue(self.backend.blank())
        self.assertIn("/usr/bin/kscreen-doctor --dpms off", self._joined())

    def test_wake_uses_dpms_on_and_simulates_activity(self) -> None:
        with mock.patch("displayctl.screen.subprocess.run", self._fake_run):
            self.assertTrue(self.backend.wake())
        joined = self._joined()
        self.assertTrue(any("--dpms on" in call for call in joined))
        self.assertTrue(any("SimulateUserActivity" in call for call in joined))

    def test_wake_never_calls_setactive(self) -> None:
        with mock.patch("displayctl.screen.subprocess.run", self._fake_run):
            self.backend.wake()
        self.assertFalse(any("SetActive" in call for call in self._joined()))

    def test_parse_error_is_a_failure(self) -> None:
        class BadCompleted(FakeCompleted):
            returncode = 0
            stdout = "Unable to parse arguments: x"
            stderr = ""

        def fake_run(cmd, **kwargs):
            self.calls.append(cmd)
            return BadCompleted()

        with mock.patch("displayctl.screen.subprocess.run", fake_run):
            self.assertFalse(self.backend.blank())


if __name__ == "__main__":
    unittest.main()

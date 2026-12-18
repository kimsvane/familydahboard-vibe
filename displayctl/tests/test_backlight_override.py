"""Tests for the KDE brightness delta and the shared override state."""

from __future__ import annotations

import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from displayctl.backlight import BacklightController  # noqa: E402
from displayctl.override import OverrideDetector  # noqa: E402


class FakeCompleted:
    returncode = 0
    stdout = ""
    stderr = ""


class KdeBrightnessTest(unittest.TestCase):
    def setUp(self) -> None:
        self.controller = BacklightController()
        self.controller.max_brightness = 7500
        self.controller._method = "kde-dbus"
        self.current = 7500  # kernel value in sysfs units
        self.calls: list[list[str]] = []

    def _read(self) -> int:
        self.controller.current_brightness = self.current
        return self.current

    def _fake_run(self, cmd, **kwargs):
        self.calls.append(cmd)
        # AdjustBrightnessRatio(delta, flags) is an absolute fraction of the
        # full range: new = current + delta * max.
        if "org.kde.ScreenBrightness.AdjustBrightnessRatio" in cmd:
            delta = float(cmd[-2].split(":", 1)[1])
            self.current = max(0, min(7500, round(self.current + delta * 7500)))
        return FakeCompleted()

    def _set(self, percent: float) -> bool:
        self.controller._read_sysfs_brightness = self._read
        with mock.patch("displayctl.backlight.subprocess.run", self._fake_run), \
             mock.patch("displayctl.backlight.time.sleep", lambda _s: None):
            return self.controller.set_brightness(percent)

    def test_dimming_uses_absolute_fraction_not_a_ratio(self) -> None:
        self.assertTrue(self._set(40))
        delta_arg = [
            c for c in self.calls
            if "org.kde.ScreenBrightness.AdjustBrightnessRatio" in c
        ][-1][-2]
        self.assertAlmostEqual(float(delta_arg.split(":", 1)[1]), -0.6, places=3)
        self.assertEqual(self.current, 3000)

    def test_no_change_does_not_call_dbus(self) -> None:
        self.assertTrue(self._set(100))
        self.assertEqual(self.calls, [])

    def test_get_brightness_reads_kernel_value(self) -> None:
        self.current = 3000
        self.controller._read_sysfs_brightness = self._read
        self.assertAlmostEqual(self.controller.get_brightness_percent(), 40.0)


class OverrideStateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "override.json"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_hold_is_visible_to_a_second_process(self) -> None:
        cli = OverrideDetector(duration_minutes=30, state_path=self.path)
        cli.hold(40, minutes=30)

        daemon = OverrideDetector(duration_minutes=30, state_path=self.path)
        self.assertTrue(daemon.check(40))
        self.assertGreater(daemon.override_remaining_s, 29 * 60)

    def test_clear_is_visible_to_a_second_process(self) -> None:
        daemon = OverrideDetector(duration_minutes=30, state_path=self.path)
        daemon.hold(40, minutes=30)

        OverrideDetector(duration_minutes=30, state_path=self.path).clear_override()

        self.assertFalse(daemon.check(40))
        self.assertEqual(daemon.override_remaining_s, 0)

    def test_external_change_is_detected_once_and_persisted(self) -> None:
        daemon = OverrideDetector(threshold_pct=3, duration_minutes=30,
                                  state_path=self.path)
        daemon.set_written(5)
        self.assertTrue(daemon.check(40, now=time.time()))
        self.assertTrue(self.path.exists())

        fresh = OverrideDetector(threshold_pct=3, duration_minutes=30,
                                 state_path=self.path)
        self.assertTrue(fresh.check(40))

    def test_expired_override_resumes_auto(self) -> None:
        daemon = OverrideDetector(duration_minutes=30, state_path=self.path)
        daemon.hold(40, minutes=30)
        self.assertFalse(daemon.check(40, now=time.time() + 31 * 60))


if __name__ == "__main__":
    unittest.main()

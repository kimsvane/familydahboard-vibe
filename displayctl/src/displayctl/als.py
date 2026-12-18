"""Ambient Light Sensor reader via sysfs."""

from __future__ import annotations

import logging
import time
from pathlib import Path

logger = logging.getLogger(__name__)

IIO_BASE = Path("/sys/bus/iio/devices")


class ALSReader:
    """Reads ambient light from IIO sysfs by matching device name."""

    def __init__(self, device_name: str = "als") -> None:
        self.device_name = device_name
        self.device_path: Path | None = None
        self.scale: float = 1.0
        self.offset: float = 0.0
        self._last_lux: float | None = None
        self._fail_count = 0
        self._max_fail_count = 5

    def discover(self) -> Path | None:
        """Find the ALS device by reading name files."""
        if not IIO_BASE.exists():
            logger.error("IIO sysfs not found at %s", IIO_BASE)
            return None

        for device_dir in sorted(IIO_BASE.glob("iio:device*")):
            name_file = device_dir / "name"
            try:
                name = name_file.read_text().strip()
            except (OSError, IOError):
                continue

            if name == self.device_name:
                logger.info("Found ALS device at %s (name=%s)", device_dir, name)
                self.device_path = device_dir
                self._read_scale_offset()
                return device_dir

        logger.warning("No IIO device with name='%s' found", self.device_name)
        return None

    def _read_scale_offset(self) -> None:
        """Read scale and offset from the device directory."""
        if self.device_path is None:
            return

        scale_file = self.device_path / "in_illuminance_scale"
        offset_file = self.device_path / "in_illuminance_offset"

        try:
            self.scale = float(scale_file.read_text().strip())
        except (OSError, IOError, ValueError):
            self.scale = 1.0

        try:
            self.offset = float(offset_file.read_text().strip())
        except (OSError, IOError, ValueError):
            self.offset = 0.0

        logger.info("ALS scale=%f offset=%f", self.scale, self.offset)

    def read_raw(self) -> int | None:
        """Read raw illuminance value."""
        if self.device_path is None:
            self.discover()
            if self.device_path is None:
                return None

        raw_file = self.device_path / "in_illuminance_raw"
        try:
            raw = int(raw_file.read_text().strip())
            self._fail_count = 0
            return raw
        except (OSError, IOError, ValueError) as e:
            self._fail_count += 1
            if self._fail_count >= self._max_fail_count:
                logger.warning(
                    "ALS read failed %d times, re-discovering device", self._fail_count
                )
                self.device_path = None
                self._fail_count = 0
            else:
                logger.debug("ALS read failed: %s", e)
            return None

    def read_lux(self) -> float | None:
        """Read illuminance in lux."""
        raw = self.read_raw()
        if raw is None:
            return self._last_lux

        lux = (raw + self.offset) * self.scale
        self._last_lux = lux
        return lux

    @property
    def last_lux(self) -> float | None:
        return self._last_lux

    def get_device_info(self) -> dict[str, str | float | None]:
        """Return device info for status display."""
        return {
            "device_path": str(self.device_path) if self.device_path else None,
            "device_name": self.device_name,
            "scale": self.scale,
            "offset": self.offset,
            "last_lux": self._last_lux,
        }

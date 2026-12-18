"""Mock presence provider for testing.

Reads presence state from a file. File contains "1" (present) or "0" (absent).
File not existing or containing anything else = unknown (None).
"""

from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)


class MockPresenceProvider:
    """File-based mock presence provider for testing."""

    name = "mock"

    def __init__(self, file_path: str = "/tmp/displayctl-presence") -> None:
        self._file = Path(file_path)
        self._present: bool | None = None

    def start(self) -> None:
        logger.info("Mock presence provider watching %s", self._file)

    def stop(self) -> None:
        pass

    def is_present(self) -> bool | None:
        try:
            content = self._file.read_text().strip()
            if content == "1":
                self._present = True
            elif content == "0":
                self._present = False
            else:
                self._present = None
        except (OSError, IOError):
            self._present = None
        return self._present

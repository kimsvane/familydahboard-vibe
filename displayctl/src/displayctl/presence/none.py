"""No-op presence provider (ALS-only mode)."""

from __future__ import annotations


class NonePresenceProvider:
    """Always returns None (unknown). Disables presence logic."""

    name = "none"

    def start(self) -> None:
        pass

    def stop(self) -> None:
        pass

    def is_present(self) -> bool | None:
        return None

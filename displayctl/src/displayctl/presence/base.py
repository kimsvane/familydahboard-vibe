"""Presence provider interface."""

from __future__ import annotations

from typing import Protocol


class PresenceProvider(Protocol):
    """Interface for presence detection providers."""

    name: str

    def start(self) -> None:
        """Initialize the provider."""
        ...

    def stop(self) -> None:
        """Clean up resources."""
        ...

    def is_present(self) -> bool | None:
        """Return True if person detected, False if not, None if unknown."""
        ...

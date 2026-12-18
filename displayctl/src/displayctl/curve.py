"""Brightness curve interpolation and smoothing."""

from __future__ import annotations

import logging
from collections import deque

logger = logging.getLogger(__name__)


class BrightnessCurve:
    """Piecewise-linear interpolation of lux -> brightness percent."""

    def __init__(self, points: list[list[float]] | None = None) -> None:
        if points is None:
            points = [[0, 5], [20, 15], [150, 45], [400, 70], [1500, 100]]
        self.points = sorted(points, key=lambda p: p[0])

    def interpolate(self, lux: float) -> float:
        """Get target brightness percent for a given lux value."""
        pts = self.points

        if lux <= pts[0][0]:
            return pts[0][1]
        if lux >= pts[-1][0]:
            return pts[-1][1]

        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            if x0 <= lux <= x1:
                if x1 == x0:
                    return y1
                t = (lux - x0) / (x1 - x0)
                return y0 + t * (y1 - y0)

        return pts[-1][1]


class ExponentialMovingAverage:
    """EMA smoother for lux values."""

    def __init__(self, alpha: float = 0.2) -> None:
        self.alpha = alpha
        self._value: float | None = None

    def update(self, value: float) -> float:
        if self._value is None:
            self._value = value
        else:
            self._value = self.alpha * value + (1 - self.alpha) * self._value
        return self._value

    @property
    def value(self) -> float | None:
        return self._value

    def reset(self) -> None:
        self._value = None


class MedianFilter:
    """Median filter for lux values."""

    def __init__(self, window_size: int = 5) -> None:
        self.window_size = window_size
        self._window: deque[float] = deque(maxlen=window_size)

    def update(self, value: float) -> float:
        self._window.append(value)
        sorted_window = sorted(self._window)
        n = len(sorted_window)
        mid = n // 2
        if n % 2 == 1:
            return sorted_window[mid]
        else:
            return (sorted_window[mid - 1] + sorted_window[mid]) / 2.0

    def reset(self) -> None:
        self._window.clear()

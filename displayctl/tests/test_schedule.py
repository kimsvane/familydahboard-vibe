"""Tests for the daily on/off schedule."""

from __future__ import annotations

import datetime as dt

from displayctl.schedule import Schedule, parse_time


def at(day: int, hour: int, minute: int = 0) -> dt.datetime:
    # 2026-06-01 is a Monday.
    return dt.datetime(2026, 6, 1 + day, hour, minute)


def test_parse_time() -> None:
    assert parse_time("06:30") == 390
    assert parse_time("22:30") == 1350
    assert parse_time("7:05") == 425
    assert parse_time("24:00") is None
    assert parse_time("06:60") is None
    assert parse_time("nope") is None
    assert parse_time(None) is None


def test_disabled_schedule_is_always_on() -> None:
    schedule = Schedule(enabled=False, on_at="06:30", off_at="22:30")
    assert schedule.is_on(at(2, 3)) is True


def test_default_window_is_07_to_23() -> None:
    # Kioskens krav: skærmen må ikke slukke selv mellem 07:00 og 23:00.
    schedule = Schedule(enabled=True)
    assert schedule.is_on(at(0, 6, 59)) is False
    assert schedule.is_on(at(0, 7, 0)) is True
    assert schedule.is_on(at(0, 22, 59)) is True
    assert schedule.is_on(at(0, 23, 0)) is False


def test_window_inside_same_day() -> None:
    schedule = Schedule(enabled=True, on_at="08:00", off_at="20:00")
    assert schedule.is_on(at(0, 7, 59)) is False
    assert schedule.is_on(at(0, 8, 0)) is True
    assert schedule.is_on(at(0, 19, 59)) is True
    assert schedule.is_on(at(0, 20, 0)) is False


def test_window_crossing_midnight() -> None:
    schedule = Schedule(enabled=True, on_at="22:00", off_at="06:00")
    assert schedule.is_on(at(0, 21, 59)) is False
    assert schedule.is_on(at(0, 22, 0)) is True
    assert schedule.is_on(at(1, 5, 59)) is True
    assert schedule.is_on(at(1, 6, 0)) is False


def test_days_only_apply_to_the_day_the_window_started() -> None:
    # Friday (weekday 4) only, 22:00-06:00.
    schedule = Schedule(enabled=True, on_at="22:00", off_at="06:00", days=[4])
    assert schedule.is_on(at(4, 23)) is True       # Friday evening
    assert schedule.is_on(at(5, 5)) is True        # Saturday morning, same window
    assert schedule.is_on(at(5, 23)) is False      # Saturday evening
    assert schedule.is_on(at(6, 5)) is False       # Sunday morning


def test_invalid_window_never_darkens_the_screen() -> None:
    schedule = Schedule(enabled=True, on_at="25:00", off_at="06:00")
    assert schedule.is_on(at(0, 12)) is True


def test_equal_start_and_end_means_always_on() -> None:
    schedule = Schedule(enabled=True, on_at="08:00", off_at="08:00")
    assert schedule.is_on(at(0, 3)) is True

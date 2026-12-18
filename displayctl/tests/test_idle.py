"""Tests for the idle/blank decision used when there is no presence sensor."""

from __future__ import annotations

from displayctl.daemon import NEVER_S, idle_decision


def decide(idle_for: float, **overrides):
    values = {
        "provider": "none",
        "safe_mode": False,
        "idle_for": idle_for,
        "dim_after_s": 600.0,
        "blank_after_s": 2400.0,
        "dim_factor": 0.25,
    }
    values.update(overrides)
    return idle_decision(**values)


def test_fresh_activity_leaves_the_screen_alone() -> None:
    assert decide(0) == (False, 1.0)
    assert decide(599) == (False, 1.0)


def test_dim_before_blank() -> None:
    assert decide(600) == (False, 0.25)
    assert decide(2399) == (False, 0.25)


def test_blank_at_the_configured_idle_time() -> None:
    assert decide(2400) == (True, 1.0)


def test_never_means_never() -> None:
    assert decide(NEVER_S + 1, dim_after_s=NEVER_S, blank_after_s=NEVER_S) == (False, 1.0)


def test_safe_mode_never_dims_or_blanks() -> None:
    assert decide(10 * NEVER_S, safe_mode=True) == (False, 1.0)


def test_real_presence_provider_owns_the_decision() -> None:
    assert decide(10 * NEVER_S, provider="mqtt") == (False, 1.0)


def test_custom_dim_factor_is_used() -> None:
    assert decide(1000, dim_factor=0.4) == (False, 0.4)


def test_schedule_window_never_blanks_or_dims_from_idle() -> None:
    # Inden for "skærmen skal være tændt"-vinduet må tomgang aldrig slukke
    # eller dæmpe panelet, uanset hvor længe der er gået siden sidste tryk.
    assert decide(600, schedule_on=True) == (False, 1.0)
    assert decide(2400, schedule_on=True) == (False, 1.0)
    assert decide(10 * NEVER_S, schedule_on=True) == (False, 1.0)


def test_idle_still_blanks_outside_the_schedule_window() -> None:
    # Uden for vinduet (schedule_on=False) virker tomgangs-timeren som før.
    assert decide(2400, schedule_on=False) == (True, 1.0)
    assert decide(600, schedule_on=False) == (False, 0.25)

"""Tests for the wake/blank request file and status file."""

from __future__ import annotations

import json

from displayctl import requests
from displayctl.status import read_status, write_status


def test_read_requests_defaults_to_zero_when_missing(tmp_path) -> None:
    assert requests.read_requests(tmp_path / "none.json") == {"wake": 0.0, "blank": 0.0}


def test_write_request_is_strictly_increasing(tmp_path) -> None:
    path = tmp_path / "requests.json"
    first = requests.write_request("wake", path)
    second = requests.write_request("wake", path)
    assert second > first
    assert requests.read_requests(path)["wake"] == second


def test_requests_are_independent(tmp_path) -> None:
    path = tmp_path / "requests.json"
    wake = requests.write_request("wake", path)
    blank = requests.write_request("blank", path)
    data = requests.read_requests(path)
    assert data["wake"] == wake
    assert data["blank"] == blank


def test_unknown_kind_is_rejected(tmp_path) -> None:
    try:
        requests.write_request("explode", tmp_path / "requests.json")
    except ValueError:
        pass
    else:  # pragma: no cover - explicit failure message
        raise AssertionError("unknown request kind must raise")


def test_broken_request_file_is_ignored(tmp_path) -> None:
    path = tmp_path / "requests.json"
    path.write_text("{not json")
    assert requests.read_requests(path) == {"wake": 0.0, "blank": 0.0}


def test_status_roundtrip(tmp_path) -> None:
    path = tmp_path / "status.json"
    payload = {"state": "active", "lux": 12.5, "schedule": {"on": True}}
    write_status(payload, path)
    assert read_status(path) == payload
    assert json.loads(path.read_text())["state"] == "active"


def test_status_missing_returns_none(tmp_path) -> None:
    assert read_status(tmp_path / "missing.json") is None

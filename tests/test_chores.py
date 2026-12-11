from fastapi.testclient import TestClient

from app import main
from app.db import CHORE_TEMPLATES, Database


def _client(tmp_path):
    old_database = main.database
    old_synchronizer_database = main.synchronizer.database
    database = Database(tmp_path / "chores.db")
    main.database = database
    main.synchronizer.database = database

    client = TestClient(main.app)
    client.__enter__()
    assert client.post("/api/auth/login", json={"password": "family"}).status_code == 200
    csrf = client.cookies.get("fd_csrf")
    assert csrf

    def cleanup():
        client.__exit__(None, None, None)
        main.database = old_database
        main.synchronizer.database = old_synchronizer_database

    return client, csrf, cleanup


def _member(client, csrf, name="Emma"):
    response = client.post(
        "/api/members",
        json={"name": name, "color": "#0a84ff"},
        headers={"X-FD-CSRF": csrf},
    )
    assert response.status_code == 201
    return response.json()["member"]


def test_daily_chores_are_grouped_per_member_and_reset_by_date(tmp_path):
    client, csrf, cleanup = _client(tmp_path)
    try:
        emma = _member(client, csrf)
        alex = _member(client, csrf, "Alex")
        for member, title, period in (
            (emma, "Rede seng", "morning"),
            (emma, "Tømme taske", "afternoon"),
            (alex, "Gøre taske klar", "morning"),
        ):
            response = client.post(
                "/api/chores",
                json={"member_id": member["id"], "title": title, "period": period},
                headers={"X-FD-CSRF": csrf},
            )
            assert response.status_code == 201

        today = client.get("/api/chores").json()
        assert today["date"]
        assert [column["name"] for column in today["columns"]] == ["Emma", "Alex"]
        emma_column = today["columns"][0]
        assert emma_column["total"] == 2
        assert emma_column["done"] == 0
        assert [period["label"] for period in emma_column["periods"]] == [
            "Morgen",
            "Eftermiddag",
        ]

        chore_id = emma_column["periods"][0]["chores"][0]["id"]
        checked = client.put(
            f"/api/chores/{chore_id}/check",
            json={"done": True},
            headers={"X-FD-CSRF": csrf},
        )
        assert checked.status_code == 200
        assert checked.json()["checked"] is True

        same_day = client.get(f"/api/chores?date={today['date']}").json()
        assert same_day["columns"][0]["done"] == 1
        assert same_day["columns"][0]["periods"][0]["chores"][0]["done"] is True

        # En anden dag starter uden markeringer, selv om gøremålet er det samme.
        another_day = client.get("/api/chores?date=2030-01-02").json()
        assert another_day["columns"][0]["done"] == 0
        assert another_day["columns"][0]["periods"][0]["chores"][0]["done"] is False
    finally:
        cleanup()


def test_weekend_chores_only_show_in_the_weekend(tmp_path):
    client, csrf, cleanup = _client(tmp_path)
    try:
        emma = _member(client, csrf)
        for title, period in (("Rede seng", "morning"), ("Gøre rent", "weekend")):
            assert (
                client.post(
                    "/api/chores",
                    json={"member_id": emma["id"], "title": title, "period": period},
                    headers={"X-FD-CSRF": csrf},
                ).status_code
                == 201
            )

        # 2026-12-11 er en fredag, 2026-12-12 er en lørdag.
        weekday = client.get("/api/chores?date=2026-12-11").json()
        weekend = client.get("/api/chores?date=2026-12-12").json()
        assert weekday["weekend"] is False
        assert [period["period"] for period in weekday["columns"][0]["periods"]] == [
            "morning"
        ]
        assert weekend["weekend"] is True
        assert [period["period"] for period in weekend["columns"][0]["periods"]] == [
            "morning",
            "weekend",
        ]
    finally:
        cleanup()


def test_template_chores_are_created_once(tmp_path):
    client, csrf, cleanup = _client(tmp_path)
    try:
        _member(client, csrf, "Emma")
        _member(client, csrf, "Alex")
        response = client.post("/api/chores/template", headers={"X-FD-CSRF": csrf})
        assert response.status_code == 201
        assert response.json()["created"] == len(CHORE_TEMPLATES) * 2

        again = client.post("/api/chores/template", headers={"X-FD-CSRF": csrf})
        assert again.status_code == 201
        assert again.json()["created"] == 0

        # Weekendrutinerne tælles med om lørdagen.
        columns = client.get("/api/chores?date=2026-12-12").json()["columns"]
        assert [column["total"] for column in columns] == [len(CHORE_TEMPLATES)] * 2
    finally:
        cleanup()


def test_reset_clears_todays_checks_only(tmp_path):
    client, csrf, cleanup = _client(tmp_path)
    try:
        emma = _member(client, csrf)
        chore = client.post(
            "/api/chores",
            json={"member_id": emma["id"], "title": "Rede seng", "period": "morning"},
            headers={"X-FD-CSRF": csrf},
        ).json()["chore"]
        date_key = client.get("/api/chores").json()["date"]
        assert (
            client.put(
                f"/api/chores/{chore['id']}/check",
                json={"date": date_key, "done": True},
                headers={"X-FD-CSRF": csrf},
            ).status_code
            == 200
        )
        assert (
            client.put(
                f"/api/chores/{chore['id']}/check",
                json={"date": "2030-01-02", "done": True},
                headers={"X-FD-CSRF": csrf},
            ).status_code
            == 200
        )

        reset = client.post(
            f"/api/chores/reset?date={date_key}", headers={"X-FD-CSRF": csrf}
        )
        assert reset.status_code == 200
        assert reset.json()["reset"] == 1
        assert client.get(f"/api/chores?date={date_key}").json()["columns"][0]["done"] == 0
        assert client.get("/api/chores?date=2030-01-02").json()["columns"][0]["done"] == 1
    finally:
        cleanup()


def test_chores_require_csrf_and_validate_member(tmp_path):
    client, csrf, cleanup = _client(tmp_path)
    try:
        emma = _member(client, csrf)
        assert (
            client.post(
                "/api/chores",
                json={"member_id": emma["id"], "title": "Rede seng", "period": "morning"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/chores",
                json={"member_id": 9999, "title": "Rede seng", "period": "morning"},
                headers={"X-FD-CSRF": csrf},
            ).status_code
            == 404
        )
        assert (
            client.post(
                "/api/chores",
                json={"member_id": emma["id"], "title": "  ", "period": "morning"},
                headers={"X-FD-CSRF": csrf},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/chores",
                json={"member_id": emma["id"], "title": "Rede seng", "period": "nat"},
                headers={"X-FD-CSRF": csrf},
            ).status_code
            == 422
        )
    finally:
        cleanup()


def test_unassigned_chore_gets_a_shared_column(tmp_path):
    client, csrf, cleanup = _client(tmp_path)
    try:
        created = client.post(
            "/api/chores",
            json={"title": "Tømme postkasse", "period": "afternoon"},
            headers={"X-FD-CSRF": csrf},
        )
        assert created.status_code == 201
        columns = client.get("/api/chores").json()["columns"]
        assert len(columns) == 1
        assert columns[0]["name"] == "Fælles"
        assert columns[0]["periods"][0]["chores"][0]["title"] == "Tømme postkasse"
    finally:
        cleanup()

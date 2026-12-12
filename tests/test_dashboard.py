"""The dashboard's two routes on the tools server: the page, and /chat to n8n."""

from __future__ import annotations

import io
import json
import shutil
import subprocess
import urllib.error

import pytest

from db import REPO_ROOT


def test_dashboard_is_served_at_the_root(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "<title>Ready</title>" in response.text
    assert client.get("/app.js").status_code == 200


def test_the_browser_rechecks_the_pages_files_on_every_load(client):
    first = client.get("/app.js")
    assert first.headers["cache-control"] == "no-cache"
    again = client.get("/app.js", headers={"If-None-Match": first.headers["etag"]})
    assert again.status_code == 304
    assert again.headers["cache-control"] == "no-cache"


def test_the_page_makes_no_outside_request(client):
    """Health data stays on this machine, so its fonts and scripts come from here too."""
    files = [p.name for p in (REPO_ROOT / "web").iterdir() if p.suffix in (".js", ".css")]
    assert {"app.js", "styles.css", "insights.js", "timeline.js"} <= set(files)
    for path in ("/", *(f"/{name}" for name in files)):
        text = client.get(path).text.replace("http://www.w3.org/2000/svg", "")
        assert "http://" not in text and "https://" not in text, path
    assert client.get("/fonts/instrument-sans.woff2").status_code == 200
    assert client.get("/fonts/plex-mono.woff2").status_code == 200


def test_tool_routes_still_win_over_the_static_mount(client):
    assert client.get("/health").json()["status"] == "ok"


def test_readiness_history_is_the_rubric_run_once_per_day(client):
    body = client.get("/dashboard/readiness_history", params={"end_date": "2026-09-13", "days": 5}).json()
    assert [r["date"] for r in body["rows"]] == [f"2026-09-{d:02d}" for d in range(9, 14)]
    for row in body["rows"]:
        verdict = client.get("/tools/get_readiness_inputs", params={"date": row["date"]}).json()["verdict"]
        assert (row["colour"], row["failed"], row["missing"]) == (verdict["colour"], verdict["failed"], verdict["missing"])
    too_long = client.get("/dashboard/readiness_history", params={"end_date": "2026-09-13", "days": 61})
    assert too_long.status_code == 422


def test_readiness_history_can_carry_each_days_inputs(client):
    """The page moves between days without asking again, so they must match the tool's own."""
    params = {"end_date": "2026-09-13", "days": 2, "inputs": True}
    for row in client.get("/dashboard/readiness_history", params=params).json()["rows"]:
        assert row["inputs"] == client.get("/tools/get_readiness_inputs", params={"date": row["date"]}).json()
    plain = client.get("/dashboard/readiness_history", params={"end_date": "2026-09-13", "days": 2}).json()
    assert all("inputs" not in row for row in plain["rows"])


def test_health_says_how_far_back_the_data_goes_and_when_it_was_loaded(client):
    body = client.get("/health").json()
    assert body["earliest_date"] < body["latest_date"]
    assert body["loaded_at"]


def test_an_entry_typed_on_the_page_is_not_recorded_as_chat(client, journal_file):
    import duckdb

    entry = {"date": "2026-09-12", "kind": "soreness", "value": 3}
    assert client.post("/tools/log_note", json={**entry, "source": "form"}).status_code == 200
    assert client.post("/tools/log_note", json={**entry, "value": 4}).status_code == 200
    assert client.post("/tools/log_note", json={**entry, "value": 5, "source": "elsewhere"}).status_code == 422
    with duckdb.connect(str(journal_file), read_only=True) as conn:
        assert conn.execute("SELECT value, source FROM journal ORDER BY value").fetchall() == [(3.0, "form"), (4.0, "chat")]


def test_fitness_readings_stop_at_the_day_shown(client):
    body = client.get("/dashboard/fitness", params={"as_of": "2026-08-01", "days": 60}).json()
    for metric in ("vo2max", "fitness_age"):
        dates = [r["date"] for r in body[metric]]
        assert dates and dates == sorted(dates)
        assert "2026-06-03" <= dates[0] and dates[-1] <= "2026-08-01"


def test_health_names_the_watch_the_data_came_from(client):
    assert client.get("/health").json()["sources"] == ["garmin"]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node to run the page's own code")
def test_the_pages_summaries():
    """web/insights.js, on rows whose answers are known: tests/insights.test.mjs."""
    run = subprocess.run(["node", "--test", "tests/insights.test.mjs"], cwd=REPO_ROOT, capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr


def test_chat_relays_one_message_and_the_agents_reply(client, monkeypatch):
    sent = {}

    def fake_urlopen(request, timeout):
        sent.update(json.loads(request.data))
        return io.BytesIO(json.dumps({"output": "Rest today."}).encode())

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    body = client.post("/chat", json={"session_id": "s1", "message": "Should I train?"}).json()
    assert body == {"reply": "Rest today."}
    assert sent == {"action": "sendMessage", "sessionId": "s1", "chatInput": "Should I train?"}


def test_chat_passes_the_day_on_screen_as_the_workflows_as_of_date(client, monkeypatch):
    sent = {}

    def fake_urlopen(request, timeout):
        sent.update(json.loads(request.data))
        return io.BytesIO(b'{"output": "ok"}')

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    turn = {"session_id": "s", "message": "How has my load looked?", "as_of": "2026-09-11"}
    assert client.post("/chat", json=turn).status_code == 200
    assert sent["as_of_date"] == "2026-09-11"
    # The name the Set node reads; renamed there, the date would be dropped silently.
    workflow = (REPO_ROOT / "n8n" / "workflow_agent.json").read_text()
    assert "$json.as_of_date || $now" in workflow


def test_chat_rejects_a_day_that_is_not_a_date(client):
    turn = {"session_id": "s", "message": "hi", "as_of": "last tuesday"}
    assert client.post("/chat", json=turn).status_code == 422


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded"])
def test_chat_ignores_the_requests_another_website_can_send(client, monkeypatch, content_type):
    """A page elsewhere can post these without a CORS preflight; JSON it cannot."""
    monkeypatch.setattr("urllib.request.urlopen", lambda *a, **k: pytest.fail("reached n8n"))
    response = client.post("/chat", content='{"session_id": "s", "message": "hi"}',
                           headers={"Content-Type": content_type})
    assert response.status_code == 422


def test_unauthenticated_services_are_published_to_this_machine_only():
    compose = (REPO_ROOT / "docker-compose.yml").read_text()
    for port in (8000, 5678):
        assert f'ports: ["127.0.0.1:{port}:{port}"]' in compose


def test_the_public_chat_trigger_is_not_open_to_every_website():
    workflow = json.loads((REPO_ROOT / "n8n" / "workflow_agent.json").read_text())
    trigger = next(n for n in workflow["nodes"] if n["type"].endswith(".chatTrigger"))
    assert trigger["parameters"]["options"]["allowedOrigins"] == "http://localhost:5678"


def test_chat_accepts_n8n_answering_with_a_list(client, monkeypatch):
    monkeypatch.setattr("urllib.request.urlopen",
                        lambda request, timeout: io.BytesIO(b'[{"output": "Easy day."}]'))
    assert client.post("/chat", json={"session_id": "s", "message": "hi"}).json() == {"reply": "Easy day."}


@pytest.mark.parametrize("error, expected", [
    (urllib.error.URLError("connection refused"), "docker compose up"),
    (urllib.error.HTTPError("http://n8n", 404, "Not Found", {}, None), "Make Chat Publicly Available"),
    (urllib.error.HTTPError("http://n8n", 500, "Server Error", {}, None), "HTTP 500"),
])
def test_chat_says_what_went_wrong_with_n8n(client, monkeypatch, error, expected):
    def fail(request, timeout):
        raise error

    monkeypatch.setattr("urllib.request.urlopen", fail)
    response = client.post("/chat", json={"session_id": "s", "message": "hi"})
    assert response.status_code == 502
    assert expected in response.json()["detail"]


def test_chat_reports_an_empty_reply_rather_than_showing_nothing(client, monkeypatch):
    monkeypatch.setattr("urllib.request.urlopen", lambda request, timeout: io.BytesIO(b'{"output": ""}'))
    response = client.post("/chat", json={"session_id": "s", "message": "hi"})
    assert response.status_code == 502


def test_chat_rejects_an_empty_message(client):
    assert client.post("/chat", json={"session_id": "s", "message": ""}).status_code == 422


@pytest.mark.parametrize("host", ["localhost:8000", "127.0.0.1:8000", "tools:8000"])
def test_the_names_this_server_is_reached_by_are_served(client, host):
    assert client.get("/", headers={"Host": host}).status_code == 200


def test_a_rebound_domain_cannot_read_the_data(client):
    """A page whose domain now points at 127.0.0.1 still sends its own name as Host."""
    for path in ("/", "/app.js", "/health"):
        assert client.get(path, headers={"Host": "attacker.example:8000"}).status_code == 400
    response = client.post("/chat", headers={"Host": "attacker.example:8000"},
                           json={"session_id": "s", "message": "how did I sleep?"})
    assert response.status_code == 400

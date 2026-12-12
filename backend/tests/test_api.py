import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy import create_engine

from app import db as dbmod
from app.main import app
from app.seed import seed_if_empty


@pytest.fixture()
def client():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    dbmod.Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[dbmod.get_db] = override
    # skip startup seeding against the real DB file
    app.router.lifespan_context = _noop_lifespan
    with TestClient(app) as c:
        c.session_factory = Session
        yield c
    app.dependency_overrides.clear()


from contextlib import asynccontextmanager  # noqa: E402


@asynccontextmanager
async def _noop_lifespan(_app):
    yield


def declare(client, **kw):
    body = {"title": "Unusual MFA push volume", "severity": "SEV2", "commander": "Matthias Otoo", "tags": ["MFA", "mfa", " identity "]}
    body.update(kw)
    r = client.post("/api/incidents", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_declare_assigns_reference_cleans_tags_and_logs_detection(client):
    inc = declare(client)
    assert inc["reference"] == "INC-0001"
    assert inc["status"] == "open"
    assert inc["tags"] == ["mfa", "identity"]
    assert inc["detected_at"].endswith("Z") or inc["detected_at"].endswith("+00:00")
    events = client.get(f"/api/incidents/{inc['id']}/timeline").json()
    assert [e["kind"] for e in events] == ["detection"]
    assert declare(client)["reference"] == "INC-0002"


def test_validation(client):
    assert client.post("/api/incidents", json={"title": "x", "severity": "SEV2", "commander": "a"}).status_code == 422
    assert client.post("/api/incidents", json={"title": "Valid", "severity": "SEV9", "commander": "a"}).status_code == 422


def test_status_transitions_record_events_and_timestamps(client):
    inc = declare(client)
    url = f"/api/incidents/{inc['id']}"
    r = client.patch(url, json={"status": "contained", "actor": "Dana Kim"})
    assert r.status_code == 200 and r.json()["contained_at"]
    r = client.patch(url, json={"status": "resolved", "actor": "Dana Kim"})
    assert r.json()["resolved_at"]
    # closed is final; jumping back to open is not allowed
    assert client.patch(url, json={"status": "open"}).status_code == 409
    client.patch(url, json={"status": "closed"})
    assert client.patch(url, json={"status": "investigating"}).status_code == 409
    kinds = [e["kind"] for e in client.get(url + "/timeline").json()]
    assert kinds.count("status_change") == 3


def test_reopen_clears_resolved_at(client):
    inc = declare(client)
    url = f"/api/incidents/{inc['id']}"
    client.patch(url, json={"status": "resolved"})
    r = client.patch(url, json={"status": "investigating"})
    assert r.status_code == 200 and r.json()["resolved_at"] is None


def test_manual_status_change_event_rejected(client):
    inc = declare(client)
    r = client.post(f"/api/incidents/{inc['id']}/timeline", json={"kind": "status_change", "description": "x", "author": "a"})
    assert r.status_code == 422


def test_evidence_is_append_only_and_linkable(client):
    inc = declare(client)
    base = f"/api/incidents/{inc['id']}"
    ev = client.post(base + "/evidence", json={"name": "auth.csv", "kind": "log", "collected_by": "MO", "sha256": "A" * 64}).json()
    assert ev["sha256"] == "a" * 64
    assert client.post(base + "/evidence", json={"name": "bad", "kind": "log", "collected_by": "MO", "sha256": "xyz"}).status_code == 422
    # no delete route
    assert client.delete(f"{base}/evidence/{ev['id']}").status_code == 405
    # only annotations change
    r = client.patch(f"{base}/evidence/{ev['id']}", json={"notes": "superseded by v2", "superseded": True, "name": "renamed"})
    assert r.json()["superseded"] is True and r.json()["name"] == "auth.csv"
    e = client.post(base + "/timeline", json={"kind": "finding", "description": "see csv", "author": "MO", "evidence_id": ev["id"]})
    assert e.status_code == 201 and e.json()["evidence_id"] == ev["id"]
    other = declare(client)
    bad = client.post(f"/api/incidents/{other['id']}/timeline", json={"kind": "finding", "description": "x", "author": "MO", "evidence_id": ev["id"]})
    assert bad.status_code == 422


def test_tasks_and_dashboard(client):
    inc = declare(client, severity="SEV1")
    base = f"/api/incidents/{inc['id']}"
    t1 = client.post(base + "/tasks", json={"title": "Rotate keys", "assignee": "MO", "due_at": "2000-01-01T00:00:00Z"}).json()
    assert t1["overdue"] is True and t1["incident_reference"] == inc["reference"]
    done = client.patch(f"/api/tasks/{t1['id']}", json={"status": "done"}).json()
    assert done["completed_at"] and done["overdue"] is False
    client.post(base + "/tasks", json={"title": "Comms", "assignee": "MO"})
    d = client.get("/api/dashboard", params={"me": "MO"}).json()
    assert d["stats"]["open_incidents"] == 1 and d["stats"]["sev1_active"] == 1
    assert len(d["my_tasks"]) == 2
    assert d["active_incidents"][0]["open_tasks"] == 1


def test_list_filters_and_ordering(client):
    a = declare(client, title="Low thing", severity="SEV4")
    b = declare(client, title="Big outage", severity="SEV1", tags=["payments"])
    client.patch(f"/api/incidents/{a['id']}", json={"status": "resolved"})
    refs = [i["reference"] for i in client.get("/api/incidents").json()]
    assert refs == [b["reference"], a["reference"]]
    assert [i["id"] for i in client.get("/api/incidents", params={"q": "payments"}).json()] == [b["id"]]
    assert [i["id"] for i in client.get("/api/incidents", params={"severity": ["SEV4"]}).json()] == [a["id"]]
    assert [i["id"] for i in client.get("/api/incidents", params={"active": True}).json()] == [b["id"]]


def test_seed_runs_once(client):
    with client.session_factory() as s:
        seed_if_empty(s)
        seed_if_empty(s)
    incs = client.get("/api/incidents").json()
    assert len(incs) == 8
    hero = next(i for i in incs if i["reference"] == "INC-0042")
    assert len(client.get(f"/api/incidents/{hero['id']}/timeline").json()) == 6
    assert client.get("/api/incidents").json()[0]["reference"] == "INC-0045"
    # new incidents continue after the highest existing reference
    assert declare(client)["reference"] == "INC-0046"

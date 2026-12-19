"""Tests for audit log, evidence files, reviews, links, MCP tools, update approvals,
summary drafts and webhooks."""

import hashlib
import hmac
import json

import pytest
from conftest import declare

from app import mcp_tools, webhooks
from app.config import settings


def iid(client, **kw):
    return declare(client, **kw)["id"]


def resolve(client, incident_id, actor="Matthias Otoo"):
    r = client.patch(f"/api/incidents/{incident_id}", json={"status": "resolved", "actor": actor})
    assert r.status_code == 200, r.text


# ---- 2. Audit log ------------------------------------------------------------


def test_audit_records_create_and_only_changed_fields(client):
    inc = iid(client)
    client.patch(f"/api/incidents/{inc}", json={"severity": "SEV1", "actor": "Dana Kim"})
    client.patch(f"/api/incidents/{inc}", json={"severity": "SEV1", "actor": "Dana Kim"})  # no-op
    entries = client.get(f"/api/incidents/{inc}/audit").json()
    assert [e["action"] for e in entries] == ["update", "create"]
    upd = entries[0]
    assert upd["actor"] == "Dana Kim"
    assert upd["before"] == {"severity": "SEV2"} or set(upd["before"]) == {"severity", "updated_at"}
    assert upd["after"]["severity"] == "SEV1"


def test_audit_covers_tasks_evidence_and_timeline(client):
    inc = iid(client)
    t = client.post(f"/api/incidents/{inc}/tasks", json={"title": "Rotate keys", "actor": "Priya"}).json()
    client.patch(f"/api/tasks/{t['id']}", json={"status": "done", "actor": "Priya"})
    client.post(f"/api/incidents/{inc}/evidence", json={"name": "log.txt", "kind": "log", "collected_by": "Sam"})
    client.post(f"/api/incidents/{inc}/timeline", json={"kind": "note", "description": "x", "author": "Lee"})
    types = {(e["entity_type"], e["action"]) for e in client.get("/api/audit", params={"incident_id": inc}).json()}
    assert {("tasks", "create"), ("tasks", "update"), ("evidence", "create"), ("timeline_events", "create")} <= types
    by_actor = client.get("/api/audit", params={"actor": "Priya"}).json()
    assert len(by_actor) == 2


def test_audit_paging(client):
    for _ in range(3):
        iid(client)
    first = client.get("/api/audit", params={"limit": 2}).json()
    rest = client.get("/api/audit", params={"limit": 2, "before_id": first[-1]["id"]}).json()
    assert len(first) == 2 and len(rest) == 1


# ---- 3. Evidence file upload -------------------------------------------------


def test_upload_hashes_on_server_and_downloads(client):
    inc = iid(client)
    data = b"2026-12-19T10:00:00Z login failed user=alice ip=203.0.113.9\n"
    r = client.post(
        f"/api/incidents/{inc}/evidence/upload",
        files={"file": ("auth.log", data, "text/plain")},
        data={"collected_by": "Dana Kim", "kind": "log", "source": "auth service"},
    )
    assert r.status_code == 201, r.text
    ev = r.json()
    assert ev["sha256"] == hashlib.sha256(data).hexdigest()
    assert ev["has_file"] and ev["size_bytes"] == len(data) and ev["name"] == "auth.log"
    dl = client.get(f"/api/incidents/{inc}/evidence/{ev['id']}/file")
    assert dl.status_code == 200 and dl.content == data
    assert dl.headers["x-content-sha256"] == ev["sha256"]
    v = client.post(f"/api/incidents/{inc}/evidence/{ev['id']}/verify").json()
    assert v["intact"] is True


def test_upload_detects_tampering_and_never_overwrites(client):
    from app import evidence_store

    inc = iid(client)
    data = b"original"
    ev = client.post(f"/api/incidents/{inc}/evidence/upload", files={"file": ("a.bin", data)}, data={"collected_by": "x"}).json()
    # same content again: stored once, original untouched
    ev2 = client.post(f"/api/incidents/{inc}/evidence/upload", files={"file": ("b.bin", data)}, data={"collected_by": "y"}).json()
    assert ev2["sha256"] == ev["sha256"] and ev2["id"] != ev["id"]
    path = evidence_store.path_for(ev["sha256"])
    path.chmod(0o644)
    path.write_bytes(b"tampered")
    v = client.post(f"/api/incidents/{inc}/evidence/{ev['id']}/verify").json()
    assert v["intact"] is False


def test_upload_limits(client, monkeypatch):
    inc = iid(client)
    monkeypatch.setattr(settings, "max_upload_mb", 1)
    big = b"x" * (1024 * 1024 + 1)
    assert client.post(f"/api/incidents/{inc}/evidence/upload", files={"file": ("big", big)}, data={"collected_by": "x"}).status_code == 413
    assert client.post(f"/api/incidents/{inc}/evidence/upload", files={"file": ("e", b"")}, data={"collected_by": "x"}).status_code == 422


def test_metadata_only_evidence_has_no_file(client):
    inc = iid(client)
    ev = client.post(f"/api/incidents/{inc}/evidence", json={"name": "ioc", "kind": "ioc", "collected_by": "x"}).json()
    assert ev["has_file"] is False
    assert client.get(f"/api/incidents/{inc}/evidence/{ev['id']}/file").status_code == 404
    assert client.post(f"/api/incidents/{inc}/evidence/{ev['id']}/verify").status_code == 409


# ---- 4. Post-incident reviews ------------------------------------------------


def test_review_lifecycle_tags_and_action_items(client):
    inc = iid(client)
    r = client.post(f"/api/incidents/{inc}/review", json={"author": "Matthias Otoo", "root_cause": "Leaked creds", "tags": ["Auth", "auth", "credential-reuse"]})
    assert r.status_code == 201
    assert r.json()["tags"] == ["auth", "credential-reuse"]
    assert client.post(f"/api/incidents/{inc}/review", json={"author": "x"}).status_code == 409

    item = client.post(f"/api/incidents/{inc}/review/action-items", json={"title": "Add MFA to login", "assignee": "Priya", "actor": "Matthias Otoo"})
    assert item.status_code == 201 and item.json()["follow_up"] is True

    # can't publish while the incident is still open
    assert client.patch(f"/api/incidents/{inc}/review", json={"status": "published", "actor": "M"}).status_code == 409
    resolve(client, inc)
    pub = client.patch(f"/api/incidents/{inc}/review", json={"status": "published", "actor": "M"}).json()
    assert pub["status"] == "published" and pub["published_at"]
    assert [a["title"] for a in pub["action_items"]] == ["Add MFA to login"]
    # published is read-only until moved back to in_review
    assert client.patch(f"/api/incidents/{inc}/review", json={"lessons": "x", "actor": "M"}).status_code == 409
    assert client.patch(f"/api/incidents/{inc}/review", json={"status": "in_review", "lessons": "x", "actor": "M"}).status_code == 200


def test_review_search_and_tag_counts(client):
    a, b = iid(client, title="Credential stuffing on login"), iid(client, title="Disk full on db-3")
    client.post(f"/api/incidents/{a}/review", json={"author": "x", "tags": ["auth", "bots"], "root_cause": "credential reuse"})
    client.post(f"/api/incidents/{b}/review", json={"author": "x", "tags": ["storage", "auth"]})
    assert len(client.get("/api/reviews", params={"tag": "auth"}).json()) == 2
    assert len(client.get("/api/reviews", params=[("tag", "auth"), ("tag", "bots")]).json()) == 1
    assert [r["incident"]["title"] for r in client.get("/api/reviews", params={"q": "reuse"}).json()] == ["Credential stuffing on login"]
    assert client.get("/api/reviews/tags").json()[0] == {"tag": "auth", "count": 2}


# ---- 5. Related incidents ----------------------------------------------------


def test_links_both_directions_and_no_duplicates(client):
    a, b = iid(client), iid(client)
    r = client.post(f"/api/incidents/{b}/links", json={"target_id": a, "kind": "duplicate_of", "actor": "Dana"})
    assert r.status_code == 201
    assert r.json()["label"] == "duplicate of" and r.json()["incident"]["id"] == a
    from_a = client.get(f"/api/incidents/{a}/links").json()
    assert from_a[0]["label"] == "has duplicate" and from_a[0]["direction"] == "incoming"
    assert client.post(f"/api/incidents/{a}/links", json={"target_id": b, "actor": "Dana"}).status_code == 409
    assert client.post(f"/api/incidents/{a}/links", json={"target_id": a, "actor": "Dana"}).status_code == 422
    # both timelines note the link
    assert any("duplicate of" in e["description"] for e in client.get(f"/api/incidents/{b}/timeline").json())
    link_id = from_a[0]["id"]
    assert client.delete(f"/api/incidents/{a}/links/{link_id}", params={"actor": "Dana"}).status_code == 204
    assert client.get(f"/api/incidents/{a}/links").json() == []
    assert any(e["action"] == "delete" for e in client.get("/api/audit", params={"entity_type": "incident_links"}).json())


# ---- 6. MCP tools ------------------------------------------------------------


def test_mcp_tools_are_read_only_views(client):
    a = declare(client, title="Payment API 502s", severity="SEV1")
    b = iid(client)
    client.post(f"/api/incidents/{b}/links", json={"target_id": a["id"], "actor": "x"})
    client.post(f"/api/incidents/{a['id']}/review", json={"author": "x", "tags": ["payments"]})
    with client.session_factory() as db:
        assert mcp_tools.get_incident(db, a["reference"])["title"] == "Payment API 502s"
        assert mcp_tools.get_incident(db, str(a["id"]))["reference"] == a["reference"]
        assert [i["reference"] for i in mcp_tools.list_incidents(db, severity="sev1")] == [a["reference"]]
        assert {e["kind"] for e in mcp_tools.get_timeline(db, a["reference"])} == {"detection", "note"}
        assert mcp_tools.get_related(db, a["reference"])[0]["incident"]["id"] == b
        assert mcp_tools.get_review(db, a["reference"])["tags"] == ["payments"]
        assert len(mcp_tools.search_reviews(db, tag="payments")) == 1
        json.dumps(mcp_tools.list_incidents(db))  # JSON-safe
        with pytest.raises(ValueError):
            mcp_tools.get_incident(db, "INC-9999")


def test_mcp_server_registers_read_only_tools():
    pytest.importorskip("mcp")
    import asyncio

    from app.mcp_server import server

    tools = asyncio.run(server.list_tools())
    names = {t.name for t in tools}
    assert {"list_incidents", "get_incident", "get_timeline", "list_evidence", "search_reviews"} <= names
    assert all(t.annotations and t.annotations.read_only_hint for t in tools)


# ---- 7. Stakeholder update approvals -----------------------------------------


def make_update(client, inc, **kw):
    body = {"audience": "Customers", "body": "We are investigating login issues.", "required_approvals": 2, "actor": "Matthias Otoo"}
    body.update(kw)
    r = client.post(f"/api/incidents/{inc}/updates", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_update_needs_approvals_then_publishes_to_timeline(client):
    inc = iid(client)
    u = make_update(client, inc)
    url = f"/api/incidents/{inc}/updates/{u['id']}"
    assert client.post(f"{url}/publish", json={"actor": "Matthias Otoo"}).status_code == 409
    # the author can't approve their own update
    assert client.post(f"{url}/approvals", json={"approver": "Matthias Otoo"}).status_code == 409
    client.post(f"{url}/approvals", json={"approver": "Dana Kim"})
    state = client.post(f"{url}/approvals", json={"approver": "Dana Kim"}).json()  # same person twice counts once
    assert state["approval_count"] == 1 and not state["ready_to_publish"]
    state = client.post(f"{url}/approvals", json={"approver": "Priya Shah", "comment": "LGTM"}).json()
    assert state["ready_to_publish"]
    pub = client.post(f"{url}/publish", json={"actor": "Matthias Otoo"}).json()
    assert pub["status"] == "published" and pub["bypass_reason"] is None
    comm = [e for e in client.get(f"/api/incidents/{inc}/timeline").json() if e["kind"] == "communication"]
    assert "Customers" in comm[0]["description"]
    assert client.patch(url, json={"body": "new", "actor": "M"}).status_code == 409


def test_editing_text_clears_approvals_and_changes_block(client):
    inc = iid(client)
    u = make_update(client, inc, required_approvals=1)
    url = f"/api/incidents/{inc}/updates/{u['id']}"
    assert client.post(f"{url}/approvals", json={"approver": "Dana"}).json()["ready_to_publish"]
    edited = client.patch(url, json={"body": "Updated wording.", "actor": "Matthias Otoo"}).json()
    assert edited["approval_count"] == 0 and edited["approvals"][0]["cleared"] is True
    client.post(f"{url}/approvals", json={"approver": "Dana"})
    blocked = client.post(f"{url}/approvals", json={"approver": "Lee", "decision": "request_changes", "comment": "Too vague"}).json()
    assert blocked["changes_requested"] and not blocked["ready_to_publish"]


def test_bypass_requires_reason_and_commander(client):
    inc = iid(client)  # commander is Matthias Otoo
    u = make_update(client, inc)
    url = f"/api/incidents/{inc}/updates/{u['id']}/publish"
    assert client.post(url, json={"actor": "Dana Kim", "bypass_reason": "urgent"}).status_code == 403
    assert client.post(url, json={"actor": "Matthias Otoo"}).status_code == 409
    pub = client.post(url, json={"actor": "Matthias Otoo", "bypass_reason": "Active data exposure, legal approved by phone"})
    assert pub.status_code == 200 and pub.json()["bypass_reason"].startswith("Active data exposure")
    assert any(e["action"] == "publish" for e in client.get(f"/api/incidents/{inc}/audit").json())


# ---- 8. AI summary drafts ----------------------------------------------------


def test_summary_draft_cites_events_and_needs_acceptance(client, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", None)
    inc = iid(client)
    f = client.post(f"/api/incidents/{inc}/timeline", json={"kind": "finding", "description": "Reused passwords confirmed", "author": "M"}).json()
    client.post(f"/api/incidents/{inc}/timeline", json={"kind": "action", "description": "Sessions revoked", "author": "P"})
    d = client.post(f"/api/incidents/{inc}/summary-drafts", json={"actor": "M"}).json()
    assert d["generator"] == "extractive" and d["status"] == "draft"
    assert f["id"] in d["cited_event_ids"] and f"[event {f['id']}]" in d["text"]
    assert client.get(f"/api/incidents/{inc}").json()["summary"] == ""  # not applied yet

    acc = client.post(f"/api/incidents/{inc}/summary-drafts/{d['id']}/accept", json={"actor": "M", "text": "Edited summary."}).json()
    assert acc["status"] == "accepted" and acc["reviewed_by"] == "M"
    assert client.get(f"/api/incidents/{inc}").json()["summary"] == "Edited summary."
    assert client.post(f"/api/incidents/{inc}/summary-drafts/{d['id']}/discard", json={"actor": "M"}).status_code == 409


def test_summary_falls_back_when_ai_fails(client, monkeypatch):
    from app import summary

    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")

    def boom(_incident):
        raise RuntimeError("network down")

    monkeypatch.setattr(summary, "anthropic", boom)
    inc = iid(client)
    d = client.post(f"/api/incidents/{inc}/summary-drafts", json={"actor": "M"}).json()
    assert d["generator"] == "extractive (AI unavailable)"


def test_ai_summary_rejects_invented_citations(client, monkeypatch):
    from app import summary

    class FakeResp:
        def raise_for_status(self):
            pass

        def json(self):
            return {"content": [{"type": "text", "text": '{"summary": "It broke [event 999].", "cited_event_ids": [999]}'}]}

    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(summary.httpx, "post", lambda *a, **k: FakeResp())
    inc = iid(client)
    d = client.post(f"/api/incidents/{inc}/summary-drafts", json={"actor": "M"}).json()
    assert d["generator"].startswith("extractive")


# ---- 9. Webhooks -------------------------------------------------------------


@pytest.fixture()
def sent(monkeypatch):
    calls = []

    def fake(url, body, headers):
        calls.append((url, body, headers))
        return webhooks.SendResult(200, "ok", None, 5)

    monkeypatch.setattr(webhooks, "sender", fake)
    return calls


def test_webhook_signed_delivery_and_log(client, sent):
    hook = client.post("/api/webhooks", json={"url": "https://hooks.example.com/casefile", "events": ["incident.created", "incident.status_changed"], "actor": "M"}).json()
    assert len(hook["secret"]) == 64
    assert "secret" not in client.get("/api/webhooks").json()[0]
    inc = iid(client)
    client.post(f"/api/incidents/{inc}/timeline", json={"kind": "note", "description": "not subscribed", "author": "M"})
    client.patch(f"/api/incidents/{inc}", json={"status": "investigating", "actor": "M"})
    events = [json.loads(b)["event"] for _, b, _ in sent]
    assert events == ["incident.created", "incident.status_changed"]
    url, body, headers = sent[0]
    expected = "sha256=" + hmac.new(hook["secret"].encode(), body, hashlib.sha256).hexdigest()
    assert headers["X-Casefile-Signature"] == expected
    log = client.get(f"/api/webhooks/{hook['id']}/deliveries").json()
    assert len(log) == 2 and all(d["status"] == "succeeded" for d in log)


def test_webhook_retries_then_fails(client, monkeypatch):
    results = iter([webhooks.SendResult(500, "err", None, 3), webhooks.SendResult(None, "", "timeout", 5000), webhooks.SendResult(503, "", None, 1)])
    monkeypatch.setattr(webhooks, "sender", lambda *a: next(results))
    hook = client.post("/api/webhooks", json={"url": "https://hooks.example.com/x", "actor": "M"}).json()
    iid(client)
    d = client.get(f"/api/webhooks/{hook['id']}/deliveries").json()[0]
    assert d["status"] == "pending" and d["attempts"] == 1 and d["next_attempt_at"]
    for _ in range(2):
        webhooks.deliver_due(webhooks.factory_for(client.session_factory()), [d["id"]])
    d = client.get(f"/api/webhooks/{hook['id']}/deliveries", params={"status": "failed"}).json()[0]
    assert d["attempts"] == 3 and d["last_status_code"] == 503


def test_webhook_test_ping_inactive_and_validation(client, sent):
    assert client.post("/api/webhooks", json={"url": "ftp://x", "actor": "M"}).status_code == 422
    assert client.post("/api/webhooks", json={"url": "https://x.io", "events": ["nope"], "actor": "M"}).status_code == 422
    hook = client.post("/api/webhooks", json={"url": "https://hooks.example.com/x", "actor": "M"}).json()
    ping = client.post(f"/api/webhooks/{hook['id']}/test", params={"actor": "M"}).json()
    assert ping["event"] == "ping" and ping["status"] == "succeeded"
    client.patch(f"/api/webhooks/{hook['id']}", json={"active": False, "actor": "M"})
    sent.clear()
    iid(client)
    assert sent == []
    rotated = client.post(f"/api/webhooks/{hook['id']}/rotate-secret", params={"actor": "M"}).json()
    assert rotated["secret"] != hook["secret"]


def test_private_targets_blocked_by_default(monkeypatch):
    monkeypatch.setattr(settings, "webhook_allow_private_targets", False)
    r = webhooks.http_send("http://127.0.0.1:9/x", b"{}", {})
    assert r.status_code is None and "private" in r.error

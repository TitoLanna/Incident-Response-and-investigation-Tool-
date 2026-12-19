from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m
from . import schemas as s


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def next_reference(db: Session) -> str:
    """Next INC-NNNN after the highest existing reference (not the row id, which can lag imported data)."""
    refs = db.scalars(select(m.Incident.reference)).all()
    numbers = [int(r.split("-", 1)[1]) for r in refs if r.startswith("INC-") and r[4:].isdigit()]
    return f"INC-{max(numbers, default=0) + 1:04d}"


def get_incident(db: Session, incident_id: int) -> m.Incident:
    incident = db.get(m.Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident


def incident_out(incident: m.Incident) -> s.IncidentOut:
    out = s.IncidentOut.model_validate(incident)
    out.open_tasks = sum(1 for t in incident.tasks if t.status != m.TaskStatus.done)
    out.evidence_count = len(incident.evidence)
    times = [aware(e.occurred_at) for e in incident.events]
    out.last_event_at = max(times) if times else None
    return out


def task_out(task: m.Task) -> s.TaskOut:
    out = s.TaskOut.model_validate(task)
    out.incident_reference = task.incident.reference if task.incident else None
    due = aware(task.due_at)
    out.overdue = bool(due and task.status != m.TaskStatus.done and due < now())
    return out


def change_status(db: Session, incident: m.Incident, new: m.Status, actor: str) -> None:
    old = incident.status
    if new == old:
        return
    if new not in m.TRANSITIONS[old]:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot move from {old.value} to {new.value}",
        )
    incident.status = new
    stamp = now()
    if new == m.Status.contained and incident.contained_at is None:
        incident.contained_at = stamp
    if new == m.Status.resolved:
        incident.resolved_at = stamp
    if new == m.Status.investigating and old == m.Status.resolved:
        incident.resolved_at = None  # reopened
    db.add(
        m.TimelineEvent(
            incident=incident,
            kind=m.EventKind.status_change,
            description=f"Status changed from {old.value.capitalize()} to {new.value.capitalize()}.",
            author=actor,
            occurred_at=stamp,
        )
    )


# ---- Audit log ---------------------------------------------------------------

_SKIP = {"incident", "events", "evidence", "tasks", "approvals", "source", "target", "update", "secret"}


def _json_safe(value):
    if isinstance(value, datetime):
        return aware(value).isoformat()
    if hasattr(value, "value") and not isinstance(value, (str, int, float, bool)):
        return value.value  # enums
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    return value


def snapshot(obj) -> dict:
    """Column values of a model instance as a JSON-safe dict (relationships and secrets left out)."""
    return {
        col.key: _json_safe(getattr(obj, col.key))
        for col in obj.__table__.columns
        if col.key not in _SKIP
    }


def audit(
    db: Session,
    actor: str,
    action: str,
    obj,
    before: dict | None = None,
    incident_id: int | None = None,
) -> m.AuditEntry:
    """Record a change. Call after the object is flushed so it has an id.

    For updates pass `before=snapshot(obj)` taken before the change; only changed fields are kept.
    """
    db.flush()
    after = snapshot(obj) if action != "delete" else None
    if before is not None and after is not None:
        changed = {k for k in after if before.get(k) != after.get(k)}
        if not changed and action == "update":
            return None  # nothing changed, nothing to record
        before = {k: before.get(k) for k in changed}
        after = {k: after[k] for k in changed}
    if incident_id is None:
        incident_id = obj.id if isinstance(obj, m.Incident) else getattr(obj, "incident_id", None)
    entry = m.AuditEntry(
        actor=actor,
        action=action,
        entity_type=obj.__tablename__,
        entity_id=obj.id,
        incident_id=incident_id,
        before=before,
        after=after,
    )
    db.add(entry)
    return entry


# ---- Webhook events ----------------------------------------------------------


def emit(db: Session, event: str, payload: dict) -> int:
    """Queue a webhook delivery for every active webhook subscribed to `event`.

    Deliveries are rows in the same transaction, so nothing is sent unless the change commits.
    Returns the number queued; the router sends them in a background task after the response.
    """
    assert event in m.WEBHOOK_EVENTS, event
    hooks = db.scalars(select(m.Webhook).where(m.Webhook.active.is_(True))).all()
    body = {"event": event, "sent_at": now().isoformat(), "data": payload}
    queued = 0
    for hook in hooks:
        if hook.events and event not in hook.events:
            continue
        db.add(m.WebhookDelivery(webhook_id=hook.id, event=event, payload=body, next_attempt_at=now()))
        queued += 1
    return queued


def incident_brief(incident: m.Incident) -> dict:
    return {
        "id": incident.id,
        "reference": incident.reference,
        "title": incident.title,
        "severity": incident.severity.value,
        "status": incident.status.value,
        "commander": incident.commander,
    }

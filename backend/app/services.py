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

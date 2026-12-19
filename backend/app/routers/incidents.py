from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import String, cast, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import evidence_store
from .. import models as m
from .. import schemas as s
from ..db import get_db
from ..services import (
    audit,
    change_status,
    emit,
    get_incident,
    incident_brief,
    incident_out,
    next_reference,
    now,
    snapshot,
    task_out,
)
from ..webhooks import deliver_due, factory_for

router = APIRouter(prefix="/api/incidents", tags=["incidents"])
DB = Annotated[Session, Depends(get_db)]

SEVERITY_ORDER = {m.Severity.SEV1: 0, m.Severity.SEV2: 1, m.Severity.SEV3: 2, m.Severity.SEV4: 3}


def send_webhooks(background: BackgroundTasks, db: Session, queued: int) -> None:
    if queued:
        background.add_task(deliver_due, factory_for(db))


# ---- Incidents ---------------------------------------------------------------


@router.get("", response_model=list[s.IncidentOut])
def list_incidents(
    db: DB,
    q: str | None = None,
    severity: Annotated[list[m.Severity] | None, Query()] = None,
    status_: Annotated[list[m.Status] | None, Query(alias="status")] = None,
    commander: str | None = None,
    active: bool | None = None,
):
    stmt = select(m.Incident).options(
        selectinload(m.Incident.tasks), selectinload(m.Incident.evidence), selectinload(m.Incident.events)
    )
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(m.Incident.title.ilike(like), m.Incident.reference.ilike(like), cast(m.Incident.tags, String).ilike(like)))
    if severity:
        stmt = stmt.where(m.Incident.severity.in_(severity))
    if status_:
        stmt = stmt.where(m.Incident.status.in_(status_))
    if active is True:
        stmt = stmt.where(m.Incident.status.in_(m.ACTIVE_STATUSES))
    if commander:
        stmt = stmt.where(m.Incident.commander == commander)
    incidents = db.scalars(stmt).all()
    # most urgent first: active before inactive, then severity, then oldest detection
    incidents = sorted(
        incidents,
        key=lambda i: (i.status not in m.ACTIVE_STATUSES, SEVERITY_ORDER[i.severity], i.detected_at),
    )
    return [incident_out(i) for i in incidents]


@router.post("", response_model=s.IncidentOut, status_code=status.HTTP_201_CREATED)
def create_incident(payload: s.IncidentCreate, db: DB, background: BackgroundTasks):
    detected = payload.detected_at or now()
    incident = m.Incident(
        reference=next_reference(db),
        title=payload.title.strip(),
        summary=payload.summary,
        severity=payload.severity,
        commander=payload.commander,
        tags=payload.tags,
        detected_at=detected,
    )
    db.add(incident)
    db.add(
        m.TimelineEvent(
            incident=incident,
            kind=m.EventKind.detection,
            description=f"Incident declared as {payload.severity.value}: {payload.title.strip()}",
            author=payload.commander,
            occurred_at=detected,
        )
    )
    audit(db, payload.commander, "create", incident)
    queued = emit(db, "incident.created", incident_brief(incident))
    db.commit()
    db.refresh(incident)
    send_webhooks(background, db, queued)
    return incident_out(incident)


@router.get("/{incident_id}", response_model=s.IncidentOut)
def read_incident(incident_id: int, db: DB):
    return incident_out(get_incident(db, incident_id))


@router.patch("/{incident_id}", response_model=s.IncidentOut)
def update_incident(incident_id: int, payload: s.IncidentUpdate, db: DB, background: BackgroundTasks):
    incident = get_incident(db, incident_id)
    before = snapshot(incident)
    old_status = incident.status
    data = payload.model_dump(exclude_unset=True, exclude={"actor", "status"})
    if payload.status is not None:
        change_status(db, incident, payload.status, payload.actor)
    if "severity" in data and data["severity"] != incident.severity:
        db.add(
            m.TimelineEvent(
                incident=incident,
                kind=m.EventKind.note,
                description=f"Severity changed from {incident.severity.value} to {data['severity'].value}.",
                author=payload.actor,
                occurred_at=now(),
            )
        )
    if "tags" in data:
        data["tags"] = s.clean_tags(data["tags"] or [])
    for key, value in data.items():
        setattr(incident, key, value)
    entry = audit(db, payload.actor, "update", incident, before=before)
    queued = 0
    if entry is not None:
        incident.updated_at = now()
        changed = sorted(entry.after or {})
        queued += emit(db, "incident.updated", {**incident_brief(incident), "changed": changed, "actor": payload.actor})
        if incident.status != old_status:
            queued += emit(
                db,
                "incident.status_changed",
                {**incident_brief(incident), "from": old_status.value, "to": incident.status.value, "actor": payload.actor},
            )
    db.commit()
    db.refresh(incident)
    send_webhooks(background, db, queued)
    return incident_out(incident)


# ---- Timeline ----------------------------------------------------------------


@router.get("/{incident_id}/timeline", response_model=list[s.EventOut])
def list_events(incident_id: int, db: DB):
    return get_incident(db, incident_id).events


@router.post("/{incident_id}/timeline", response_model=s.EventOut, status_code=status.HTTP_201_CREATED)
def add_event(incident_id: int, payload: s.EventCreate, db: DB, background: BackgroundTasks):
    incident = get_incident(db, incident_id)
    if payload.evidence_id is not None:
        ev = db.get(m.Evidence, payload.evidence_id)
        if ev is None or ev.incident_id != incident.id:
            raise HTTPException(status_code=422, detail="evidence_id does not belong to this incident")
    event = m.TimelineEvent(
        incident=incident,
        kind=payload.kind,
        description=payload.description.strip(),
        author=payload.author,
        occurred_at=payload.occurred_at or now(),
        evidence_id=payload.evidence_id,
    )
    db.add(event)
    incident.updated_at = now()
    audit(db, payload.author, "create", event)
    queued = emit(
        db,
        "timeline.event_added",
        {"incident": incident_brief(incident), "event_id": event.id, "kind": event.kind.value, "description": event.description, "author": event.author},
    )
    db.commit()
    db.refresh(event)
    send_webhooks(background, db, queued)
    return event


# ---- Evidence ----------------------------------------------------------------


def _get_evidence(db: Session, incident_id: int, evidence_id: int) -> m.Evidence:
    ev = db.get(m.Evidence, evidence_id)
    if ev is None or ev.incident_id != incident_id:
        raise HTTPException(status_code=404, detail="Evidence not found")
    return ev


def _evidence_added(db: Session, incident: m.Incident, ev: m.Evidence, actor: str) -> int:
    audit(db, actor, "create", ev)
    return emit(
        db,
        "evidence.added",
        {"incident": incident_brief(incident), "evidence_id": ev.id, "name": ev.name, "kind": ev.kind.value, "sha256": ev.sha256, "has_file": ev.has_file},
    )


@router.get("/{incident_id}/evidence", response_model=list[s.EvidenceOut])
def list_evidence(incident_id: int, db: DB):
    return get_incident(db, incident_id).evidence


@router.post("/{incident_id}/evidence", response_model=s.EvidenceOut, status_code=status.HTTP_201_CREATED)
def add_evidence(incident_id: int, payload: s.EvidenceCreate, db: DB, background: BackgroundTasks):
    incident = get_incident(db, incident_id)
    data = payload.model_dump()
    data["collected_at"] = data["collected_at"] or now()
    ev = m.Evidence(incident=incident, **data)
    db.add(ev)
    incident.updated_at = now()
    queued = _evidence_added(db, incident, ev, payload.collected_by)
    db.commit()
    db.refresh(ev)
    send_webhooks(background, db, queued)
    return ev


@router.post("/{incident_id}/evidence/upload", response_model=s.EvidenceOut, status_code=status.HTTP_201_CREATED)
def upload_evidence(
    incident_id: int,
    db: DB,
    background: BackgroundTasks,
    file: Annotated[UploadFile, File()],
    collected_by: Annotated[str, Form(min_length=1, max_length=120)],
    kind: Annotated[m.EvidenceKind, Form()] = m.EvidenceKind.file,
    name: Annotated[str | None, Form(max_length=255)] = None,
    source: Annotated[str, Form(max_length=255)] = "",
    notes: Annotated[str, Form()] = "",
):
    """Upload a file as evidence. The server computes the SHA-256; the file is stored once and never changed."""
    incident = get_incident(db, incident_id)
    stored = evidence_store.save(file.file)
    ev = m.Evidence(
        incident=incident,
        name=(name or file.filename or "upload").strip()[:255],
        kind=kind,
        source=source,
        sha256=stored.sha256,
        collected_by=collected_by,
        collected_at=now(),
        notes=notes,
        has_file=True,
        size_bytes=stored.size_bytes,
        content_type=(file.content_type or "application/octet-stream")[:120],
    )
    db.add(ev)
    incident.updated_at = now()
    queued = _evidence_added(db, incident, ev, collected_by)
    db.commit()
    db.refresh(ev)
    send_webhooks(background, db, queued)
    return ev


@router.get("/{incident_id}/evidence/{evidence_id}/file")
def download_evidence(incident_id: int, evidence_id: int, db: DB):
    ev = _get_evidence(db, incident_id, evidence_id)
    if not ev.has_file or not ev.sha256:
        raise HTTPException(status_code=404, detail="This evidence has no stored file")
    path = evidence_store.path_for(ev.sha256)
    if not path.exists():
        raise HTTPException(status_code=410, detail="Stored file is missing")
    return FileResponse(
        path,
        media_type=ev.content_type or "application/octet-stream",
        filename=ev.name,
        headers={"X-Content-SHA256": ev.sha256},
    )


@router.post("/{incident_id}/evidence/{evidence_id}/verify", response_model=s.EvidenceVerifyOut)
def verify_evidence(incident_id: int, evidence_id: int, db: DB):
    """Re-hash the stored file and compare it with the recorded SHA-256."""
    ev = _get_evidence(db, incident_id, evidence_id)
    if not ev.has_file or not ev.sha256:
        raise HTTPException(status_code=409, detail="Only uploaded evidence has a stored file to verify")
    computed = evidence_store.rehash(ev.sha256)
    if computed is None:
        return s.EvidenceVerifyOut(evidence_id=ev.id, sha256=ev.sha256, computed_sha256=None, intact=False, detail="Stored file is missing")
    intact = computed == ev.sha256
    return s.EvidenceVerifyOut(
        evidence_id=ev.id,
        sha256=ev.sha256,
        computed_sha256=computed,
        intact=intact,
        detail="File matches the recorded hash" if intact else "File does NOT match the recorded hash",
    )


@router.patch("/{incident_id}/evidence/{evidence_id}", response_model=s.EvidenceOut)
def annotate_evidence(incident_id: int, evidence_id: int, payload: s.EvidenceUpdate, db: DB):
    ev = _get_evidence(db, incident_id, evidence_id)
    before = snapshot(ev)
    for key, value in payload.model_dump(exclude_unset=True, exclude={"actor"}).items():
        setattr(ev, key, value)
    audit(db, payload.actor, "update", ev, before=before)
    db.commit()
    db.refresh(ev)
    return ev


# ---- Tasks -------------------------------------------------------------------


@router.get("/{incident_id}/tasks", response_model=list[s.TaskOut])
def list_tasks(incident_id: int, db: DB):
    incident = get_incident(db, incident_id)
    return [task_out(t) for t in sorted(incident.tasks, key=lambda t: (t.status == m.TaskStatus.done, t.due_at is None, t.due_at or now()))]


@router.post("/{incident_id}/tasks", response_model=s.TaskOut, status_code=status.HTTP_201_CREATED)
def add_task(incident_id: int, payload: s.TaskCreate, db: DB, background: BackgroundTasks):
    incident = get_incident(db, incident_id)
    task = m.Task(incident=incident, **payload.model_dump(exclude={"actor"}))
    db.add(task)
    audit(db, payload.actor, "create", task)
    queued = emit(db, "task.created", {"incident": incident_brief(incident), "task_id": task.id, "title": task.title, "assignee": task.assignee})
    db.commit()
    db.refresh(task)
    send_webhooks(background, db, queued)
    return task_out(task)

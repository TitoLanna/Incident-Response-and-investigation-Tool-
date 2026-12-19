from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import models as m
from .. import schemas as s
from ..db import get_db
from ..services import audit, aware, emit, incident_brief, incident_out, now, snapshot, task_out
from ..webhooks import deliver_due, factory_for

router = APIRouter(prefix="/api", tags=["tasks", "dashboard"])
DB = Annotated[Session, Depends(get_db)]


@router.get("/tasks", response_model=list[s.TaskOut])
def list_my_tasks(db: DB, assignee: str | None = None, include_done: bool = False):
    stmt = select(m.Task).options(selectinload(m.Task.incident))
    if assignee:
        stmt = stmt.where(m.Task.assignee == assignee)
    if not include_done:
        stmt = stmt.where(m.Task.status != m.TaskStatus.done)
    tasks = db.scalars(stmt).all()
    tasks = sorted(tasks, key=lambda t: (t.status == m.TaskStatus.done, t.due_at is None, aware(t.due_at) or now()))
    return [task_out(t) for t in tasks]


@router.patch("/tasks/{task_id}", response_model=s.TaskOut)
def update_task(task_id: int, payload: s.TaskUpdate, db: DB, background: BackgroundTasks):
    task = db.get(m.Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    before = snapshot(task)
    data = payload.model_dump(exclude_unset=True, exclude={"actor"})
    if "status" in data and data["status"] != task.status:
        task.completed_at = now() if data["status"] == m.TaskStatus.done else None
    for key, value in data.items():
        setattr(task, key, value)
    entry = audit(db, payload.actor, "update", task, before=before)
    queued = 0
    if entry is not None:
        queued = emit(
            db,
            "task.updated",
            {"incident": incident_brief(task.incident), "task_id": task.id, "title": task.title, "status": task.status.value,
             "assignee": task.assignee, "changed": sorted(entry.after or {}), "actor": payload.actor},
        )
    db.commit()
    if queued:
        background.add_task(deliver_due, factory_for(db))
    db.refresh(task)
    return task_out(task)


@router.get("/dashboard", response_model=s.DashboardOut)
def dashboard(db: DB, me: str | None = None):
    incidents = db.scalars(
        select(m.Incident).options(
            selectinload(m.Incident.tasks), selectinload(m.Incident.evidence), selectinload(m.Incident.events)
        )
    ).all()
    active = [i for i in incidents if i.status in m.ACTIVE_STATUSES]
    order = {m.Severity.SEV1: 0, m.Severity.SEV2: 1, m.Severity.SEV3: 2, m.Severity.SEV4: 3}
    active.sort(key=lambda i: (order[i.severity], aware(i.detected_at)))

    cutoff = now() - timedelta(days=30)
    durations = [
        (aware(i.resolved_at) - aware(i.detected_at)).total_seconds() / 60
        for i in incidents
        if i.resolved_at and aware(i.resolved_at) >= cutoff
    ]
    all_tasks = [t for i in incidents for t in i.tasks]
    overdue = [t for t in all_tasks if t.status != m.TaskStatus.done and t.due_at and aware(t.due_at) < now()]
    mine = [t for t in all_tasks if me and t.assignee == me]
    mine.sort(key=lambda t: (t.status == m.TaskStatus.done, t.due_at is None, aware(t.due_at) or now()))

    stats = s.DashboardStats(
        open_incidents=len(active),
        sev1_active=sum(1 for i in active if i.severity == m.Severity.SEV1),
        sev2_active=sum(1 for i in active if i.severity == m.Severity.SEV2),
        high_severity_active=sum(1 for i in active if i.severity in (m.Severity.SEV1, m.Severity.SEV2)),
        mttr_minutes_30d=round(sum(durations) / len(durations), 1) if durations else None,
        tasks_overdue=len(overdue),
    )
    return s.DashboardOut(
        stats=stats,
        active_incidents=[incident_out(i) for i in active],
        my_tasks=[task_out(t) for t in mine[:8]],
    )

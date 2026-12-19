"""Read-only queries exposed to AI assistants through the MCP server.

Plain functions that take a Session and return JSON-safe dicts, so they can be tested
without the MCP library. Nothing here writes to the database.
"""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from . import models as m
from . import schemas as s
from .services import incident_out, task_out

MAX_ITEMS = 100


def _incident(db: Session, ref: str) -> m.Incident:
    """Find an incident by reference (INC-0042) or numeric id."""
    ref = str(ref).strip()
    incident = None
    if ref.isdigit():
        incident = db.get(m.Incident, int(ref))
    if incident is None:
        incident = db.scalar(select(m.Incident).where(m.Incident.reference == ref.upper()))
    if incident is None:
        raise ValueError(f"No incident {ref!r}")
    return incident


def _dump(model) -> dict:
    return model.model_dump(mode="json")


def list_incidents(db: Session, query: str = "", status: str = "", severity: str = "", active_only: bool = False) -> list[dict]:
    stmt = select(m.Incident)
    if query:
        like = f"%{query}%"
        stmt = stmt.where(or_(m.Incident.title.ilike(like), m.Incident.reference.ilike(like)))
    if status:
        stmt = stmt.where(m.Incident.status == m.Status(status))
    if severity:
        stmt = stmt.where(m.Incident.severity == m.Severity(severity.upper()))
    if active_only:
        stmt = stmt.where(m.Incident.status.in_(m.ACTIVE_STATUSES))
    rows = db.scalars(stmt.order_by(m.Incident.detected_at.desc()).limit(MAX_ITEMS)).all()
    return [_dump(incident_out(i)) for i in rows]


def get_incident(db: Session, incident: str) -> dict:
    return _dump(incident_out(_incident(db, incident)))


def get_timeline(db: Session, incident: str) -> list[dict]:
    return [_dump(s.EventOut.model_validate(e)) for e in _incident(db, incident).events[:MAX_ITEMS]]


def list_evidence(db: Session, incident: str) -> list[dict]:
    return [_dump(s.EvidenceOut.model_validate(e)) for e in _incident(db, incident).evidence[:MAX_ITEMS]]


def list_tasks(db: Session, incident: str) -> list[dict]:
    return [_dump(task_out(t)) for t in _incident(db, incident).tasks[:MAX_ITEMS]]


def get_related(db: Session, incident: str) -> list[dict]:
    from .routers.collab import link_out, links_for

    inc = _incident(db, incident)
    return [_dump(link_out(link, inc.id)) for link in links_for(db, inc.id)]


def get_review(db: Session, incident: str) -> dict | None:
    from .routers.collab import review_out

    inc = _incident(db, incident)
    review = db.scalar(select(m.Review).where(m.Review.incident_id == inc.id))
    return _dump(review_out(review)) if review else None


def search_reviews(db: Session, query: str = "", tag: str = "") -> list[dict]:
    from .routers.collab import list_reviews

    return [_dump(r) for r in list_reviews(db, tag=[tag] if tag else None, status_=None, q=query or None)][:MAX_ITEMS]

"""Audit log, related incidents, post-incident reviews, stakeholder updates and summary drafts."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import models as m
from .. import schemas as s
from ..config import settings
from ..db import get_db
from ..services import audit, emit, get_incident, incident_brief, now, snapshot, task_out
from ..summary import generate
from ..webhooks import deliver_due, factory_for

router = APIRouter(prefix="/api", tags=["collaboration"])
DB = Annotated[Session, Depends(get_db)]


def _send(background: BackgroundTasks, db: Session, queued: int) -> None:
    if queued:
        background.add_task(deliver_due, factory_for(db))


# ---- Audit log ---------------------------------------------------------------


@router.get("/audit", response_model=list[s.AuditOut], tags=["audit"])
def list_audit(
    db: DB,
    incident_id: int | None = None,
    entity_type: str | None = None,
    actor: str | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    before_id: int | None = None,
):
    """Newest first. Page with `before_id` = the last id you received."""
    stmt = select(m.AuditEntry).order_by(m.AuditEntry.id.desc()).limit(limit)
    if incident_id is not None:
        stmt = stmt.where(m.AuditEntry.incident_id == incident_id)
    if entity_type:
        stmt = stmt.where(m.AuditEntry.entity_type == entity_type)
    if actor:
        stmt = stmt.where(m.AuditEntry.actor == actor)
    if before_id is not None:
        stmt = stmt.where(m.AuditEntry.id < before_id)
    return db.scalars(stmt).all()


@router.get("/incidents/{incident_id}/audit", response_model=list[s.AuditOut], tags=["audit"])
def incident_audit(incident_id: int, db: DB, limit: Annotated[int, Query(ge=1, le=500)] = 100):
    get_incident(db, incident_id)
    return list_audit(db, incident_id=incident_id, limit=limit)


# ---- Related incidents -------------------------------------------------------

LABELS = {
    (m.LinkKind.related, "outgoing"): "related to",
    (m.LinkKind.related, "incoming"): "related to",
    (m.LinkKind.duplicate_of, "outgoing"): "duplicate of",
    (m.LinkKind.duplicate_of, "incoming"): "has duplicate",
    (m.LinkKind.parent_of, "outgoing"): "parent of",
    (m.LinkKind.parent_of, "incoming"): "child of",
}


def link_out(link: m.IncidentLink, viewer_id: int) -> s.LinkOut:
    direction = "outgoing" if link.source_id == viewer_id else "incoming"
    other = link.target if direction == "outgoing" else link.source
    return s.LinkOut(
        id=link.id,
        kind=link.kind,
        direction=direction,
        label=LABELS[(link.kind, direction)],
        incident=s.IncidentBrief(**incident_brief(other)),
        note=link.note,
        created_by=link.created_by,
        created_at=link.created_at,
    )


def links_for(db: Session, incident_id: int) -> list[m.IncidentLink]:
    return db.scalars(
        select(m.IncidentLink)
        .where(or_(m.IncidentLink.source_id == incident_id, m.IncidentLink.target_id == incident_id))
        .order_by(m.IncidentLink.created_at)
    ).all()


@router.get("/incidents/{incident_id}/links", response_model=list[s.LinkOut], tags=["links"])
def list_links(incident_id: int, db: DB):
    get_incident(db, incident_id)
    return [link_out(link, incident_id) for link in links_for(db, incident_id)]


@router.post("/incidents/{incident_id}/links", response_model=s.LinkOut, status_code=status.HTTP_201_CREATED, tags=["links"])
def add_link(incident_id: int, payload: s.LinkCreate, db: DB):
    source = get_incident(db, incident_id)
    if payload.target_id == incident_id:
        raise HTTPException(status_code=422, detail="An incident cannot be linked to itself")
    target = get_incident(db, payload.target_id)
    for existing in links_for(db, incident_id):
        if {existing.source_id, existing.target_id} == {source.id, target.id}:
            raise HTTPException(status_code=409, detail=f"{source.reference} and {target.reference} are already linked")
    link = m.IncidentLink(source=source, target=target, kind=payload.kind, note=payload.note, created_by=payload.actor)
    db.add(link)
    label = LABELS[(payload.kind, "outgoing")]
    for inc, text in (
        (source, f"Linked as {label} {target.reference}."),
        (target, f"{source.reference} linked as {label} this incident."),
    ):
        db.add(m.TimelineEvent(incident=inc, kind=m.EventKind.note, description=text, author=payload.actor, occurred_at=now()))
    audit(db, payload.actor, "create", link, incident_id=source.id)
    db.commit()
    db.refresh(link)
    return link_out(link, incident_id)


@router.delete("/incidents/{incident_id}/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["links"])
def remove_link(incident_id: int, link_id: int, db: DB, actor: Annotated[str, Query(min_length=1, max_length=120)]):
    link = db.get(m.IncidentLink, link_id)
    if link is None or incident_id not in (link.source_id, link.target_id):
        raise HTTPException(status_code=404, detail="Link not found")
    before = snapshot(link)
    db.add(m.AuditEntry(actor=actor, action="delete", entity_type=link.__tablename__, entity_id=link.id, incident_id=incident_id, before=before))
    db.delete(link)
    db.commit()


# ---- Post-incident reviews ---------------------------------------------------


def review_out(review: m.Review) -> s.ReviewOut:
    out = s.ReviewOut.model_validate(review)
    out.incident = s.IncidentBrief(**incident_brief(review.incident))
    out.action_items = [task_out(t) for t in review.incident.tasks if t.follow_up]
    return out


def _get_review(db: Session, incident_id: int) -> m.Review:
    review = db.scalar(select(m.Review).where(m.Review.incident_id == incident_id))
    if review is None:
        raise HTTPException(status_code=404, detail="This incident has no review yet")
    return review


@router.get("/reviews", response_model=list[s.ReviewOut], tags=["reviews"])
def list_reviews(
    db: DB,
    tag: Annotated[list[str] | None, Query()] = None,
    status_: Annotated[m.ReviewStatus | None, Query(alias="status")] = None,
    q: str | None = None,
):
    """Filter by tags (all must match), status, and free text across the review and incident title."""
    reviews = db.scalars(select(m.Review).order_by(m.Review.updated_at.desc())).all()
    wanted = s.clean_tags(tag or [])
    needle = (q or "").strip().lower()
    out = []
    for r in reviews:
        if status_ and r.status != status_:
            continue
        if wanted and not set(wanted) <= set(r.tags):
            continue
        if needle:
            hay = " ".join([r.incident.title, r.incident.reference, r.summary, r.impact, r.root_cause, r.lessons, r.what_went_wrong, r.what_went_well]).lower()
            if needle not in hay:
                continue
        out.append(review_out(r))
    return out


@router.get("/reviews/tags", response_model=list[s.TagCount], tags=["reviews"])
def review_tags(db: DB):
    counts: dict[str, int] = {}
    for tags in db.scalars(select(m.Review.tags)).all():
        for t in tags or []:
            counts[t] = counts.get(t, 0) + 1
    return [s.TagCount(tag=t, count=c) for t, c in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]


@router.get("/incidents/{incident_id}/review", response_model=s.ReviewOut, tags=["reviews"])
def read_review(incident_id: int, db: DB):
    get_incident(db, incident_id)
    return review_out(_get_review(db, incident_id))


@router.post("/incidents/{incident_id}/review", response_model=s.ReviewOut, status_code=status.HTTP_201_CREATED, tags=["reviews"])
def create_review(incident_id: int, payload: s.ReviewCreate, db: DB):
    incident = get_incident(db, incident_id)
    if db.scalar(select(m.Review).where(m.Review.incident_id == incident_id)):
        raise HTTPException(status_code=409, detail="This incident already has a review")
    review = m.Review(incident=incident, **payload.model_dump())
    db.add(review)
    audit(db, payload.author, "create", review)
    db.commit()
    db.refresh(review)
    return review_out(review)


@router.patch("/incidents/{incident_id}/review", response_model=s.ReviewOut, tags=["reviews"])
def update_review(incident_id: int, payload: s.ReviewUpdate, db: DB, background: BackgroundTasks):
    get_incident(db, incident_id)
    review = _get_review(db, incident_id)
    if review.status == m.ReviewStatus.published and payload.status != m.ReviewStatus.in_review:
        raise HTTPException(status_code=409, detail="Published reviews are read-only; move it back to in_review to edit")
    before = snapshot(review)
    data = payload.model_dump(exclude_unset=True, exclude={"actor"})
    queued = 0
    if data.get("status") == m.ReviewStatus.published and review.status != m.ReviewStatus.published:
        if review.incident.status not in (m.Status.resolved, m.Status.closed):
            raise HTTPException(status_code=409, detail="Resolve the incident before publishing its review")
        review.published_at = now()
        queued = emit(db, "review.published", {"incident": incident_brief(review.incident), "review_id": review.id, "tags": review.tags})
    for key, value in data.items():
        setattr(review, key, value)
    if audit(db, payload.actor, "update", review, before=before) is not None:
        review.updated_at = now()
    db.commit()
    db.refresh(review)
    _send(background, db, queued)
    return review_out(review)


@router.post("/incidents/{incident_id}/review/action-items", response_model=s.TaskOut, status_code=status.HTTP_201_CREATED, tags=["reviews"])
def add_action_item(incident_id: int, payload: s.TaskCreate, db: DB):
    """Follow-up work from the review. Stored as a normal task with follow_up=true."""
    review = _get_review(db, incident_id)
    task = m.Task(incident=review.incident, follow_up=True, **payload.model_dump(exclude={"actor"}))
    db.add(task)
    audit(db, payload.actor, "create", task)
    db.commit()
    db.refresh(task)
    return task_out(task)


# ---- Stakeholder updates -----------------------------------------------------


def update_out(u: m.StakeholderUpdate) -> s.UpdateOut:
    out = s.UpdateOut.model_validate(u)
    live = [a for a in u.approvals if not a.cleared]
    out.approval_count = len({a.approver for a in live if a.decision == m.ApprovalDecision.approve})
    out.changes_requested = any(a.decision == m.ApprovalDecision.request_changes for a in live)
    out.ready_to_publish = (
        u.status == m.UpdateStatus.draft and out.approval_count >= u.required_approvals and not out.changes_requested
    )
    return out


def _get_update(db: Session, incident_id: int, update_id: int) -> m.StakeholderUpdate:
    u = db.get(m.StakeholderUpdate, update_id)
    if u is None or u.incident_id != incident_id:
        raise HTTPException(status_code=404, detail="Update not found")
    return u


@router.get("/incidents/{incident_id}/updates", response_model=list[s.UpdateOut], tags=["stakeholder updates"])
def list_updates(incident_id: int, db: DB):
    get_incident(db, incident_id)
    rows = db.scalars(
        select(m.StakeholderUpdate).where(m.StakeholderUpdate.incident_id == incident_id).order_by(m.StakeholderUpdate.created_at.desc())
    ).all()
    return [update_out(u) for u in rows]


@router.post("/incidents/{incident_id}/updates", response_model=s.UpdateOut, status_code=status.HTTP_201_CREATED, tags=["stakeholder updates"])
def create_update(incident_id: int, payload: s.UpdateCreate, db: DB):
    incident = get_incident(db, incident_id)
    u = m.StakeholderUpdate(
        incident=incident,
        audience=payload.audience.strip(),
        body=payload.body.strip(),
        required_approvals=payload.required_approvals,
        created_by=payload.actor,
    )
    db.add(u)
    audit(db, payload.actor, "create", u)
    db.commit()
    db.refresh(u)
    return update_out(u)


@router.patch("/incidents/{incident_id}/updates/{update_id}", response_model=s.UpdateOut, tags=["stakeholder updates"])
def edit_update(incident_id: int, update_id: int, payload: s.UpdateEdit, db: DB):
    u = _get_update(db, incident_id, update_id)
    if u.status == m.UpdateStatus.published:
        raise HTTPException(status_code=409, detail="Published updates can't be edited; write a new one")
    before = snapshot(u)
    data = payload.model_dump(exclude_unset=True, exclude={"actor"})
    if "body" in data:
        data["body"] = data["body"].strip()
    for key, value in data.items():
        setattr(u, key, value)
    entry = audit(db, payload.actor, "update", u, before=before)
    if entry is not None:
        u.updated_at = now()
        # Approvers signed off on specific words: any text change clears their approvals.
        if {"body", "audience"} & set(entry.after or {}):
            for a in u.approvals:
                a.cleared = True
    db.commit()
    db.refresh(u)
    return update_out(u)


@router.post("/incidents/{incident_id}/updates/{update_id}/approvals", response_model=s.UpdateOut, status_code=status.HTTP_201_CREATED, tags=["stakeholder updates"])
def approve_update(incident_id: int, update_id: int, payload: s.ApprovalCreate, db: DB):
    u = _get_update(db, incident_id, update_id)
    if u.status == m.UpdateStatus.published:
        raise HTTPException(status_code=409, detail="Update is already published")
    if payload.approver == u.created_by and payload.decision == m.ApprovalDecision.approve:
        raise HTTPException(status_code=409, detail="The author can't approve their own update")
    # One live decision per person: a new decision replaces their earlier one.
    for a in u.approvals:
        if a.approver == payload.approver and not a.cleared:
            a.cleared = True
    approval = m.UpdateApproval(update=u, approver=payload.approver, decision=payload.decision, comment=payload.comment)
    db.add(approval)
    audit(db, payload.approver, payload.decision.value, approval, incident_id=incident_id)
    db.commit()
    db.refresh(u)
    return update_out(u)


@router.post("/incidents/{incident_id}/updates/{update_id}/publish", response_model=s.UpdateOut, tags=["stakeholder updates"])
def publish_update(incident_id: int, update_id: int, payload: s.PublishRequest, db: DB, background: BackgroundTasks):
    u = _get_update(db, incident_id, update_id)
    if u.status == m.UpdateStatus.published:
        raise HTTPException(status_code=409, detail="Update is already published")
    state = update_out(u)
    bypass = None
    if not state.ready_to_publish:
        reason = (payload.bypass_reason or "").strip()
        if not reason:
            need = "changes were requested" if state.changes_requested else f"{state.approval_count} of {u.required_approvals} approvals"
            raise HTTPException(status_code=409, detail=f"Not approved yet ({need}). Give a bypass_reason to publish anyway.")
        allowed = settings.update_bypass_actors or [u.incident.commander]
        if payload.actor not in allowed:
            raise HTTPException(status_code=403, detail="Only the incident commander (or a configured bypass actor) can publish without approval")
        bypass = reason
    before = snapshot(u)
    u.status = m.UpdateStatus.published
    u.published_at = now()
    u.published_by = payload.actor
    u.bypass_reason = bypass
    db.add(
        m.TimelineEvent(
            incident=u.incident,
            kind=m.EventKind.communication,
            description=f"Update published to {u.audience}" + (" (approval bypassed: " + bypass + ")" if bypass else "") + f": {u.body}",
            author=payload.actor,
            occurred_at=u.published_at,
        )
    )
    audit(db, payload.actor, "publish", u, before=before)
    queued = emit(
        db,
        "stakeholder_update.published",
        {"incident": incident_brief(u.incident), "update_id": u.id, "audience": u.audience, "body": u.body, "bypassed": bool(bypass)},
    )
    db.commit()
    db.refresh(u)
    _send(background, db, queued)
    return update_out(u)


# ---- AI summary drafts -------------------------------------------------------


def _get_draft(db: Session, incident_id: int, draft_id: int) -> m.SummaryDraft:
    d = db.get(m.SummaryDraft, draft_id)
    if d is None or d.incident_id != incident_id:
        raise HTTPException(status_code=404, detail="Draft not found")
    return d


@router.get("/incidents/{incident_id}/summary-drafts", response_model=list[s.DraftOut], tags=["summary"])
def list_drafts(incident_id: int, db: DB):
    get_incident(db, incident_id)
    return db.scalars(
        select(m.SummaryDraft).where(m.SummaryDraft.incident_id == incident_id).order_by(m.SummaryDraft.id.desc())
    ).all()


@router.post("/incidents/{incident_id}/summary-drafts", response_model=s.DraftOut, status_code=status.HTTP_201_CREATED, tags=["summary"])
def create_draft(incident_id: int, payload: s.DraftRequest, db: DB):
    """Generate a catch-up summary draft. It does not change the incident until accepted."""
    incident = get_incident(db, incident_id)
    g = generate(incident)
    d = m.SummaryDraft(incident=incident, text=g.text, cited_event_ids=g.cited_event_ids, generator=g.generator, requested_by=payload.actor)
    db.add(d)
    audit(db, payload.actor, "create", d)
    db.commit()
    db.refresh(d)
    return d


@router.post("/incidents/{incident_id}/summary-drafts/{draft_id}/accept", response_model=s.DraftOut, tags=["summary"])
def accept_draft(incident_id: int, draft_id: int, payload: s.DraftAccept, db: DB):
    d = _get_draft(db, incident_id, draft_id)
    if d.status != m.DraftStatus.draft:
        raise HTTPException(status_code=409, detail=f"Draft is already {d.status.value}")
    incident = d.incident
    before = snapshot(incident)
    incident.summary = (payload.text or d.text).strip()
    incident.updated_at = now()
    d.status = m.DraftStatus.accepted
    d.reviewed_by = payload.actor
    d.reviewed_at = now()
    edited = payload.text is not None and payload.text.strip() != d.text
    db.add(
        m.TimelineEvent(
            incident=incident,
            kind=m.EventKind.note,
            description=f"Summary updated from a {d.generator} draft" + (" (edited before saving)." if edited else "."),
            author=payload.actor,
            occurred_at=now(),
        )
    )
    audit(db, payload.actor, "update", incident, before=before)
    audit(db, payload.actor, "accept", d, incident_id=incident_id)
    db.commit()
    db.refresh(d)
    return d


@router.post("/incidents/{incident_id}/summary-drafts/{draft_id}/discard", response_model=s.DraftOut, tags=["summary"])
def discard_draft(incident_id: int, draft_id: int, payload: s.DraftRequest, db: DB):
    d = _get_draft(db, incident_id, draft_id)
    if d.status != m.DraftStatus.draft:
        raise HTTPException(status_code=409, detail=f"Draft is already {d.status.value}")
    d.status = m.DraftStatus.discarded
    d.reviewed_by = payload.actor
    d.reviewed_at = now()
    audit(db, payload.actor, "discard", d, incident_id=incident_id)
    db.commit()
    db.refresh(d)
    return d

"""Manage outbound webhooks and inspect their delivery log."""

import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from .. import schemas as s
from ..config import settings
from ..db import get_db
from ..services import audit, now, snapshot
from ..webhooks import deliver_due, factory_for, purge_old

router = APIRouter(prefix="/api/webhooks", tags=["webhooks"])
DB = Annotated[Session, Depends(get_db)]


def _get(db: Session, webhook_id: int) -> m.Webhook:
    hook = db.get(m.Webhook, webhook_id)
    if hook is None:
        raise HTTPException(status_code=404, detail="Webhook not found")
    return hook


@router.get("", response_model=list[s.WebhookOut])
def list_webhooks(db: DB):
    return db.scalars(select(m.Webhook).order_by(m.Webhook.id)).all()


@router.get("/events", response_model=list[str])
def list_event_types():
    return list(m.WEBHOOK_EVENTS)


@router.post("", response_model=s.WebhookCreated, status_code=status.HTTP_201_CREATED)
def create_webhook(payload: s.WebhookCreate, db: DB):
    hook = m.Webhook(
        url=payload.url,
        description=payload.description,
        events=payload.events,
        secret=secrets.token_hex(32),
        created_by=payload.actor,
    )
    db.add(hook)
    audit(db, payload.actor, "create", hook)
    db.commit()
    db.refresh(hook)
    return s.WebhookCreated(**s.WebhookOut.model_validate(hook).model_dump(), secret=hook.secret)


@router.patch("/{webhook_id}", response_model=s.WebhookOut)
def update_webhook(webhook_id: int, payload: s.WebhookUpdate, db: DB):
    hook = _get(db, webhook_id)
    before = snapshot(hook)
    for key, value in payload.model_dump(exclude_unset=True, exclude={"actor"}).items():
        setattr(hook, key, value)
    audit(db, payload.actor, "update", hook, before=before)
    db.commit()
    db.refresh(hook)
    return hook


@router.post("/{webhook_id}/rotate-secret", response_model=s.WebhookCreated)
def rotate_secret(webhook_id: int, db: DB, actor: Annotated[str, Query(min_length=1, max_length=120)]):
    hook = _get(db, webhook_id)
    hook.secret = secrets.token_hex(32)
    db.add(m.AuditEntry(actor=actor, action="rotate_secret", entity_type=hook.__tablename__, entity_id=hook.id))
    db.commit()
    db.refresh(hook)
    return s.WebhookCreated(**s.WebhookOut.model_validate(hook).model_dump(), secret=hook.secret)


@router.post("/{webhook_id}/test", response_model=s.DeliveryOut, status_code=status.HTTP_201_CREATED)
def send_test(webhook_id: int, db: DB, actor: Annotated[str, Query(min_length=1, max_length=120)]):
    """Send a `ping` right away and return the logged attempt."""
    hook = _get(db, webhook_id)
    delivery = m.WebhookDelivery(
        webhook_id=hook.id,
        event="ping",
        payload={"event": "ping", "sent_at": now().isoformat(), "data": {"webhook_id": hook.id, "actor": actor}},
    )
    db.add(delivery)
    db.commit()
    if hook.active:
        deliver_due(factory_for(db), [delivery.id])
    db.refresh(delivery)
    return delivery


@router.get("/{webhook_id}/deliveries", response_model=list[s.DeliveryOut])
def list_deliveries(
    webhook_id: int,
    db: DB,
    status_: Annotated[m.DeliveryStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
):
    """Delivery attempts from the last 30 days (configurable), newest first."""
    _get(db, webhook_id)
    purge_old(db)
    db.commit()
    cutoff = now() - timedelta(days=settings.webhook_retention_days)
    stmt = (
        select(m.WebhookDelivery)
        .where(m.WebhookDelivery.webhook_id == webhook_id, m.WebhookDelivery.created_at >= cutoff)
        .order_by(m.WebhookDelivery.id.desc())
        .limit(limit)
    )
    if status_:
        stmt = stmt.where(m.WebhookDelivery.status == status_)
    return db.scalars(stmt).all()


@router.post("/deliveries/{delivery_id}/redeliver", response_model=s.DeliveryOut, status_code=status.HTTP_201_CREATED)
def redeliver(delivery_id: int, db: DB, background: BackgroundTasks):
    """Queue a fresh copy of a past delivery (same payload) and send it now."""
    old = db.get(m.WebhookDelivery, delivery_id)
    if old is None:
        raise HTTPException(status_code=404, detail="Delivery not found")
    copy = m.WebhookDelivery(webhook_id=old.webhook_id, event=old.event, payload=old.payload)
    db.add(copy)
    db.commit()
    db.refresh(copy)
    background.add_task(deliver_due, factory_for(db), [copy.id])
    return copy

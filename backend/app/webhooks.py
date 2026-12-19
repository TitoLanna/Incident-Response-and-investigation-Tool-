"""Outbound webhook delivery: HMAC-signed POSTs with retries and a delivery log."""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import socket
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlparse

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from . import models as m
from .config import settings
from .services import aware, now

SIGNATURE_HEADER = "X-Casefile-Signature"
MAX_RESPONSE_CHARS = 2000
# Wait before retry 1, 2, ... (the first attempt is immediate).
BACKOFF = (timedelta(seconds=30), timedelta(minutes=5), timedelta(minutes=30))


@dataclass
class SendResult:
    status_code: int | None
    body: str
    error: str | None
    duration_ms: int


def sign(secret: str, body: bytes) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def is_private_target(url: str) -> bool:
    """True when the URL's host resolves to a loopback, private, link-local or reserved address."""
    host = urlparse(url).hostname
    if not host:
        return True
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return False  # unresolvable now; the send will fail and be logged
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            return True
    return False


def http_send(url: str, body: bytes, headers: dict[str, str]) -> SendResult:
    start = time.monotonic()
    if not settings.webhook_allow_private_targets and is_private_target(url):
        return SendResult(None, "", "Blocked: target resolves to a private or local address", 0)
    try:
        r = httpx.post(url, content=body, headers=headers, timeout=settings.webhook_timeout_seconds, follow_redirects=False)
        return SendResult(r.status_code, r.text[:MAX_RESPONSE_CHARS], None, int((time.monotonic() - start) * 1000))
    except httpx.HTTPError as exc:
        return SendResult(None, "", f"{type(exc).__name__}: {exc}"[:500], int((time.monotonic() - start) * 1000))


# Replaced in tests.
sender: Callable[[str, bytes, dict[str, str]], SendResult] = http_send


def attempt(db: Session, delivery: m.WebhookDelivery, hook: m.Webhook) -> None:
    body = json.dumps(delivery.payload, separators=(",", ":"), sort_keys=True).encode()
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Casefile-Webhooks/1",
        "X-Casefile-Event": delivery.event,
        "X-Casefile-Delivery": str(delivery.id),
        SIGNATURE_HEADER: sign(hook.secret, body),
    }
    result = sender(hook.url, body, headers)
    delivery.attempts += 1
    delivery.last_status_code = result.status_code
    delivery.last_response = result.body
    delivery.last_error = result.error
    delivery.last_duration_ms = result.duration_ms
    delivery.updated_at = now()
    ok = result.status_code is not None and 200 <= result.status_code < 300
    if ok:
        delivery.status = m.DeliveryStatus.succeeded
        delivery.next_attempt_at = None
    elif delivery.attempts >= settings.webhook_max_attempts:
        delivery.status = m.DeliveryStatus.failed
        delivery.next_attempt_at = None
    else:
        delivery.status = m.DeliveryStatus.pending
        delivery.next_attempt_at = now() + BACKOFF[min(delivery.attempts - 1, len(BACKOFF) - 1)]


def deliver_due(session_factory: sessionmaker, delivery_ids: list[int] | None = None) -> int:
    """Send every pending delivery that is due (or just the given ones). Returns how many were tried."""
    tried = 0
    with session_factory() as db:
        stmt = select(m.WebhookDelivery).where(m.WebhookDelivery.status == m.DeliveryStatus.pending)
        if delivery_ids is not None:
            stmt = stmt.where(m.WebhookDelivery.id.in_(delivery_ids))
        for delivery in db.scalars(stmt).all():
            due = aware(delivery.next_attempt_at)
            if delivery_ids is None and due and due > now():
                continue
            hook = db.get(m.Webhook, delivery.webhook_id)
            if hook is None or not hook.active:
                continue
            attempt(db, delivery, hook)
            tried += 1
        db.commit()
    return tried


def purge_old(db: Session) -> None:
    cutoff = now() - timedelta(days=settings.webhook_retention_days)
    for d in db.scalars(select(m.WebhookDelivery).where(m.WebhookDelivery.created_at < cutoff)).all():
        db.delete(d)


def factory_for(db: Session) -> sessionmaker:
    """A session factory bound to the same engine as `db`, for use in background tasks."""
    return sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)

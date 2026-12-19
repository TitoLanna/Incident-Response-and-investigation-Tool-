from datetime import datetime, timezone
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

from .models import (
    WEBHOOK_EVENTS,
    ApprovalDecision,
    DeliveryStatus,
    DraftStatus,
    EventKind,
    EvidenceKind,
    LinkKind,
    ReviewStatus,
    Severity,
    Status,
    TaskStatus,
    UpdateStatus,
)


def _as_utc(value: datetime | None) -> datetime | None:
    # SQLite drops tzinfo; every stored time is UTC, so restore it on the way out
    # and normalise incoming times to UTC on the way in.
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def clean_tags(tags: list[str]) -> list[str]:
    """Lower-case, trim, de-duplicate and cap tag length."""
    seen: list[str] = []
    for tag in tags:
        t = tag.strip().lower()[:40]
        if t and t not in seen:
            seen.append(t)
    return seen


UTCDateTime = Annotated[datetime, AfterValidator(_as_utc)]
Name = Annotated[str, Field(min_length=1, max_length=120)]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- Incidents ---------------------------------------------------------------


class IncidentCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    severity: Severity
    summary: str = ""
    commander: Name
    tags: list[str] = Field(default_factory=list, max_length=20)
    detected_at: UTCDateTime | None = None

    @field_validator("tags")
    @classmethod
    def _tags(cls, tags: list[str]) -> list[str]:
        return clean_tags(tags)


class IncidentUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    severity: Severity | None = None
    status: Status | None = None
    summary: str | None = None
    commander: Name | None = None
    tags: list[str] | None = None
    # who made the change, recorded on the automatic timeline entry
    actor: Name = "system"


class IncidentOut(ORM):
    id: int
    reference: str
    title: str
    summary: str
    severity: Severity
    status: Status
    commander: str
    tags: list[str]
    detected_at: UTCDateTime
    contained_at: UTCDateTime | None
    resolved_at: UTCDateTime | None
    created_at: UTCDateTime
    updated_at: UTCDateTime
    open_tasks: int = 0
    evidence_count: int = 0
    last_event_at: UTCDateTime | None = None


# ---- Timeline ----------------------------------------------------------------


class EventCreate(BaseModel):
    kind: EventKind
    description: str = Field(min_length=1, max_length=5000)
    author: Name
    occurred_at: UTCDateTime | None = None
    evidence_id: int | None = None

    @field_validator("kind")
    @classmethod
    def no_manual_status_change(cls, kind: EventKind) -> EventKind:
        if kind is EventKind.status_change:
            raise ValueError("status_change events are recorded automatically; update the incident status instead")
        return kind


class EventOut(ORM):
    id: int
    incident_id: int
    occurred_at: UTCDateTime
    kind: EventKind
    description: str
    author: str
    evidence_id: int | None
    created_at: UTCDateTime


# ---- Evidence ----------------------------------------------------------------


class EvidenceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    kind: EvidenceKind
    source: str = ""
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-fA-F]{64}$")
    collected_by: Name
    collected_at: UTCDateTime | None = None
    notes: str = ""

    @field_validator("sha256")
    @classmethod
    def lower(cls, v: str | None) -> str | None:
        return v.lower() if v else v


class EvidenceUpdate(BaseModel):
    """Only annotation fields can change. Name, hash and custody fields are immutable."""

    notes: str | None = None
    superseded: bool | None = None
    actor: Name = "system"


class EvidenceOut(ORM):
    id: int
    incident_id: int
    name: str
    kind: EvidenceKind
    source: str
    sha256: str | None
    collected_by: str
    collected_at: UTCDateTime
    notes: str
    superseded: bool
    has_file: bool = False
    size_bytes: int | None = None
    content_type: str | None = None


# ---- Tasks -------------------------------------------------------------------


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    assignee: Name | None = None
    due_at: UTCDateTime | None = None
    actor: Name = "system"


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    assignee: Name | None = None
    status: TaskStatus | None = None
    due_at: UTCDateTime | None = None
    actor: Name = "system"


class TaskOut(ORM):
    id: int
    incident_id: int
    incident_reference: str | None = None
    title: str
    assignee: str | None
    status: TaskStatus
    due_at: UTCDateTime | None
    created_at: UTCDateTime
    completed_at: UTCDateTime | None
    overdue: bool = False
    follow_up: bool = False


# ---- Dashboard ---------------------------------------------------------------


class DashboardStats(BaseModel):
    open_incidents: int
    high_severity_active: int
    sev1_active: int
    sev2_active: int
    mttr_minutes_30d: float | None
    tasks_overdue: int


class DashboardOut(BaseModel):
    stats: DashboardStats
    active_incidents: list[IncidentOut]
    my_tasks: list[TaskOut]


# ---- Audit log ---------------------------------------------------------------


class AuditOut(ORM):
    id: int
    at: UTCDateTime
    actor: str
    action: str
    entity_type: str
    entity_id: int | None
    incident_id: int | None
    before: dict | None
    after: dict | None


# ---- Evidence verification ---------------------------------------------------


class EvidenceVerifyOut(BaseModel):
    evidence_id: int
    sha256: str
    computed_sha256: str | None
    intact: bool
    detail: str


# ---- Related incidents -------------------------------------------------------


class IncidentBrief(ORM):
    id: int
    reference: str
    title: str
    severity: Severity
    status: Status
    commander: str


class LinkCreate(BaseModel):
    target_id: int
    kind: LinkKind = LinkKind.related
    note: str = Field(default="", max_length=1000)
    actor: Name


class LinkOut(BaseModel):
    id: int
    kind: LinkKind
    direction: str  # "outgoing" (this incident is the source) or "incoming"
    label: str  # human wording from this incident's point of view, e.g. "duplicate of"
    incident: IncidentBrief
    note: str
    created_by: str
    created_at: UTCDateTime


# ---- Post-incident reviews ---------------------------------------------------


class ReviewCreate(BaseModel):
    author: Name
    summary: str = ""
    impact: str = ""
    root_cause: str = ""
    what_went_well: str = ""
    what_went_wrong: str = ""
    lessons: str = ""
    tags: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("tags")
    @classmethod
    def _tags(cls, tags: list[str]) -> list[str]:
        return clean_tags(tags)


class ReviewUpdate(BaseModel):
    status: ReviewStatus | None = None
    summary: str | None = None
    impact: str | None = None
    root_cause: str | None = None
    what_went_well: str | None = None
    what_went_wrong: str | None = None
    lessons: str | None = None
    tags: list[str] | None = Field(default=None, max_length=20)
    actor: Name

    @field_validator("tags")
    @classmethod
    def _tags(cls, tags: list[str] | None) -> list[str] | None:
        return clean_tags(tags) if tags is not None else None


class ReviewOut(ORM):
    id: int
    incident_id: int
    incident: IncidentBrief | None = None
    status: ReviewStatus
    summary: str
    impact: str
    root_cause: str
    what_went_well: str
    what_went_wrong: str
    lessons: str
    tags: list[str]
    author: str
    created_at: UTCDateTime
    updated_at: UTCDateTime
    published_at: UTCDateTime | None
    action_items: list[TaskOut] = Field(default_factory=list)


class TagCount(BaseModel):
    tag: str
    count: int


# ---- Stakeholder updates -----------------------------------------------------


class UpdateCreate(BaseModel):
    audience: str = Field(min_length=1, max_length=80)
    body: str = Field(min_length=1, max_length=10000)
    required_approvals: int = Field(default=1, ge=0, le=5)
    actor: Name


class UpdateEdit(BaseModel):
    audience: str | None = Field(default=None, min_length=1, max_length=80)
    body: str | None = Field(default=None, min_length=1, max_length=10000)
    required_approvals: int | None = Field(default=None, ge=0, le=5)
    actor: Name


class ApprovalCreate(BaseModel):
    approver: Name
    decision: ApprovalDecision = ApprovalDecision.approve
    comment: str = Field(default="", max_length=2000)


class PublishRequest(BaseModel):
    actor: Name
    bypass_reason: str | None = Field(default=None, max_length=2000)


class ApprovalOut(ORM):
    id: int
    approver: str
    decision: ApprovalDecision
    comment: str
    at: UTCDateTime
    cleared: bool


class UpdateOut(ORM):
    id: int
    incident_id: int
    audience: str
    body: str
    required_approvals: int
    status: UpdateStatus
    created_by: str
    created_at: UTCDateTime
    updated_at: UTCDateTime
    published_at: UTCDateTime | None
    published_by: str | None
    bypass_reason: str | None
    approvals: list[ApprovalOut]
    approval_count: int = 0
    changes_requested: bool = False
    ready_to_publish: bool = False


# ---- AI summary drafts -------------------------------------------------------


class DraftRequest(BaseModel):
    actor: Name


class DraftAccept(BaseModel):
    actor: Name
    # Optional edited text; if omitted the draft text is used as-is.
    text: str | None = Field(default=None, min_length=1, max_length=20000)


class DraftOut(ORM):
    id: int
    incident_id: int
    text: str
    cited_event_ids: list[int]
    generator: str
    status: DraftStatus
    requested_by: str
    created_at: UTCDateTime
    reviewed_by: str | None
    reviewed_at: UTCDateTime | None


# ---- Webhooks ----------------------------------------------------------------


def _check_events(events: list[str] | None) -> list[str] | None:
    if events is None:
        return None
    unknown = sorted(set(events) - set(WEBHOOK_EVENTS))
    if unknown:
        raise ValueError(f"Unknown events: {', '.join(unknown)}. Allowed: {', '.join(WEBHOOK_EVENTS)}")
    return sorted(set(events))


def _check_url(url: str | None) -> str | None:
    if url is None:
        return None
    from urllib.parse import urlparse

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("url must be an absolute http(s) URL")
    return url


class WebhookCreate(BaseModel):
    url: str = Field(max_length=500)
    description: str = Field(default="", max_length=200)
    events: list[str] = Field(default_factory=list)  # empty = all events
    actor: Name

    _u = field_validator("url")(classmethod(lambda cls, v: _check_url(v)))
    _e = field_validator("events")(classmethod(lambda cls, v: _check_events(v)))


class WebhookUpdate(BaseModel):
    url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=200)
    events: list[str] | None = None
    active: bool | None = None
    actor: Name

    _u = field_validator("url")(classmethod(lambda cls, v: _check_url(v)))
    _e = field_validator("events")(classmethod(lambda cls, v: _check_events(v)))


class WebhookOut(ORM):
    id: int
    url: str
    description: str
    events: list[str]
    active: bool
    created_by: str
    created_at: UTCDateTime


class WebhookCreated(WebhookOut):
    # Shown once, at creation. Use it to verify the X-Casefile-Signature header.
    secret: str


class DeliveryOut(ORM):
    id: int
    webhook_id: int
    event: str
    payload: dict
    status: DeliveryStatus
    attempts: int
    next_attempt_at: UTCDateTime | None
    last_status_code: int | None
    last_response: str | None
    last_error: str | None
    last_duration_ms: int | None
    created_at: UTCDateTime
    updated_at: UTCDateTime

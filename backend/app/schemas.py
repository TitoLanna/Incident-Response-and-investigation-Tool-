from datetime import datetime, timezone
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

from .models import EventKind, EvidenceKind, Severity, Status, TaskStatus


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


# ---- Tasks -------------------------------------------------------------------


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    assignee: Name | None = None
    due_at: UTCDateTime | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    assignee: Name | None = None
    status: TaskStatus | None = None
    due_at: UTCDateTime | None = None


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

"""Demo data matching the Figma frames, so the UI has something real to show."""

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import models as m
from .services import now


def seed_if_empty(db: Session) -> None:
    if db.scalar(select(func.count(m.Incident.id))):
        return
    t = now()
    ago = lambda **kw: t - timedelta(**kw)  # noqa: E731

    specs = [
        ("INC-0038", "S3 bucket ACL drift detected by config rule", m.Severity.SEV4, m.Status.closed, "Dana Kim", ["cloud", "config"], ago(days=6), ago(days=5, hours=20)),
        ("INC-0039", "API key exposed in public gist", m.Severity.SEV2, m.Status.resolved, "Matthias Otoo", ["secrets", "github"], ago(days=4, hours=1), ago(days=3, hours=19)),
        ("INC-0040", "Expired TLS certificate on staging status page", m.Severity.SEV4, m.Status.resolved, "Ana Lopez", ["tls"], ago(days=2, hours=3), ago(days=2)),
        ("INC-0041", "Elevated error rate in search indexer", m.Severity.SEV3, m.Status.open, "Sam Rivera", ["search", "reliability"], ago(days=1, hours=6), None),
        ("INC-0042", "Credential stuffing against customer login", m.Severity.SEV2, m.Status.investigating, "Matthias Otoo", ["credential-stuffing", "auth", "customer-impact"], ago(hours=3, minutes=12), None),
        ("INC-0043", "Phishing campaign targeting finance team", m.Severity.SEV3, m.Status.contained, "Lee Okafor", ["phishing", "email"], ago(days=1, hours=2), None),
        ("INC-0044", "Suspicious OAuth app granted org-wide scopes", m.Severity.SEV2, m.Status.contained, "Dana Kim", ["oauth", "identity"], ago(hours=5, minutes=40), None),
        ("INC-0045", "Payment API returning 502s in us-east-1", m.Severity.SEV1, m.Status.investigating, "Priya Shah", ["payments", "availability"], ago(minutes=47), None),
    ]
    by_ref: dict[str, m.Incident] = {}
    for ref, title, sev, status, cmd, tags, detected, resolved in specs:
        inc = m.Incident(
            reference=ref, title=title, severity=sev, status=status, commander=cmd, tags=tags,
            detected_at=detected, resolved_at=resolved, created_at=detected, updated_at=detected,
            contained_at=detected + timedelta(hours=1) if status != m.Status.open else None,
        )
        db.add(inc)
        by_ref[ref] = inc
    db.flush()

    hero = by_ref["INC-0042"]
    hero.summary = (
        "Automated login attempts from ~1,900 IPs using a leaked credential list. "
        "312 customer accounts had valid logins during the window; sessions revoked and passwords reset."
    )
    det = hero.detected_at
    csv = m.Evidence(incident=hero, name="auth-success-export.csv", kind=m.EvidenceKind.log, source="Auth service · BigQuery export",
                     sha256="9f2c41d8" + "0" * 48 + "e41a", collected_by="Matthias Otoo", collected_at=det + timedelta(hours=2, minutes=58),
                     notes="Successful logins 20:30–23:40 UTC from flagged IPs.")
    waf = m.Evidence(incident=hero, name="waf-rule-7731.json", kind=m.EvidenceKind.file, source="Cloud WAF",
                     sha256="03be7a90" + "1" * 48 + "5c11", collected_by="Dana Kim", collected_at=det + timedelta(hours=2, minutes=11))
    ips = m.Evidence(incident=hero, name="ip-blocklist-1904.txt", kind=m.EvidenceKind.ioc, source="Edge logs",
                     sha256="c71d0e2f" + "2" * 48 + "a9b0", collected_by="Dana Kim", collected_at=det + timedelta(hours=2, minutes=5))
    db.add_all([csv, waf, ips])
    db.flush()
    events = [
        (0, m.EventKind.detection, "Alert AUTH-401: 38,212 failed logins in 15 min from 1,904 IPs.", "PagerDuty", None),
        (114, m.EventKind.status_change, "Status changed from Open to Investigating.", "Matthias Otoo", None),
        (132, m.EventKind.action, "WAF rate-limit rule applied to POST /api/login — 20 requests/min per IP.", "Dana Kim", waf.id),
        (146, m.EventKind.communication, "Status update posted to #inc-0042 and shared with support leads.", "Matthias Otoo", None),
        (165, m.EventKind.action, "Forced password reset and revoked active sessions for the 312 affected accounts.", "Priya Shah", None),
        (181, m.EventKind.finding, "Credential reuse confirmed: 312 of 4,180 targeted accounts had a valid login during the attack window.", "Matthias Otoo", csv.id),
    ]
    for minutes, kind, desc, author, ev_id in events:
        db.add(m.TimelineEvent(incident=hero, kind=kind, description=desc, author=author,
                               occurred_at=det + timedelta(minutes=minutes), evidence_id=ev_id))
    tasks = [
        (hero, "Rotate session signing keys", "Matthias Otoo", t + timedelta(minutes=32), m.TaskStatus.in_progress),
        (hero, "Export WAF logs for 03:00–06:00", "Dana Kim", t + timedelta(hours=2), m.TaskStatus.todo),
        (hero, "Draft customer comms for affected accounts", "Matthias Otoo", t + timedelta(hours=14), m.TaskStatus.todo),
        (hero, "Confirm MFA enrolment prompt for affected users", "Priya Shah", None, m.TaskStatus.done),
        (hero, "Notify legal of potential account exposure", "Matthias Otoo", None, m.TaskStatus.done),
        (by_ref["INC-0044"], "Review OAuth app audit log", "Matthias Otoo", t - timedelta(hours=1), m.TaskStatus.todo),
        (by_ref["INC-0043"], "Block sender domain at gateway", "Lee Okafor", None, m.TaskStatus.done),
        (by_ref["INC-0045"], "Fail over payment API to us-west-2", "Priya Shah", t - timedelta(minutes=10), m.TaskStatus.in_progress),
        (by_ref["INC-0041"], "Capture indexer heap dump", "Sam Rivera", t - timedelta(hours=3), m.TaskStatus.todo),
    ]
    for inc, title, who, due, status in tasks:
        db.add(m.Task(incident=inc, title=title, assignee=who, due_at=due, status=status,
                      completed_at=t if status == m.TaskStatus.done else None))
    for inc in by_ref.values():
        if inc is not hero:
            db.add(m.TimelineEvent(incident=inc, kind=m.EventKind.detection, description=f"Incident declared: {inc.title}",
                                   author=inc.commander, occurred_at=inc.detected_at))
    db.commit()

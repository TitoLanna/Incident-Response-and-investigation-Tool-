"""Catch-up summaries for an incident, built from its timeline, evidence and tasks.

Two generators:
- `extractive` (default): deterministic, no network, quotes the events it used.
- `anthropic`: used only when CASEFILE_ANTHROPIC_API_KEY is set. Sends the incident's
  timeline to the Claude API and requires the answer to cite event ids that exist. Any
  error falls back to the extractive summary.

Either way the result is a draft: it reaches the incident only when a person accepts it.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass

import httpx

from . import models as m
from .config import settings
from .services import aware, now

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"


@dataclass
class Generated:
    text: str
    cited_event_ids: list[int]
    generator: str


def _fmt_time(dt) -> str:
    return aware(dt).strftime("%Y-%m-%d %H:%M UTC")


def _duration(incident: m.Incident) -> str:
    end = aware(incident.resolved_at) or now()
    minutes = int((end - aware(incident.detected_at)).total_seconds() // 60)
    hours, mins = divmod(max(minutes, 0), 60)
    return f"{hours}h {mins:02d}m" if hours else f"{mins}m"


def extractive(incident: m.Incident) -> Generated:
    events = sorted(incident.events, key=lambda e: aware(e.occurred_at))
    cited: list[int] = []

    def take(kind: m.EventKind, limit: int) -> list[m.TimelineEvent]:
        picked = [e for e in events if e.kind == kind][-limit:]
        cited.extend(e.id for e in picked)
        return picked

    open_tasks = [t for t in incident.tasks if t.status != m.TaskStatus.done]
    state = "resolved after" if incident.resolved_at else "open for"
    lines = [
        f"{incident.reference} · {incident.severity.value} · {incident.status.value} · commander {incident.commander}. "
        f"Detected {_fmt_time(incident.detected_at)}, {state} {_duration(incident)}.",
    ]
    detection = take(m.EventKind.detection, 1)
    if detection:
        lines.append(f"Detection: {detection[0].description} [event {detection[0].id}]")
    findings = take(m.EventKind.finding, 3)
    if findings:
        lines.append("Findings:")
        lines += [f"- {e.description} [event {e.id}]" for e in findings]
    actions = take(m.EventKind.action, 4)
    if actions:
        lines.append("Actions taken:")
        lines += [f"- {e.description} ({e.author}, {_fmt_time(e.occurred_at)}) [event {e.id}]" for e in actions]
    comms = take(m.EventKind.communication, 1)
    if comms:
        lines.append(f"Last communication: {comms[0].description} [event {comms[0].id}]")
    evidence = [e for e in incident.evidence if not e.superseded]
    lines.append(f"Evidence items: {len(evidence)}. Open tasks: {len(open_tasks)}.")
    if open_tasks:
        lines += [f"- Open: {t.title}" + (f" ({t.assignee})" if t.assignee else "") for t in open_tasks[:5]]
    return Generated(text="\n".join(lines), cited_event_ids=sorted(set(cited)), generator="extractive")


def _prompt(incident: m.Incident) -> str:
    events = sorted(incident.events, key=lambda e: aware(e.occurred_at))
    timeline = "\n".join(
        f"[event {e.id}] {_fmt_time(e.occurred_at)} {e.kind.value} by {e.author}: {e.description}" for e in events
    )
    tasks = "\n".join(f"- {t.title} ({t.status.value}, {t.assignee or 'unassigned'})" for t in incident.tasks)
    evidence = "\n".join(f"- {e.name} ({e.kind.value}) collected by {e.collected_by}" for e in incident.evidence)
    return (
        "You write catch-up summaries for an incident response tool. Someone joining the incident "
        "must understand what happened, what is being done and what is still open in under 30 seconds.\n"
        "Use only the facts below. Do not guess causes that are not stated. After every sentence that "
        "relies on a timeline event, cite it as [event N]. Keep it under 150 words.\n"
        'Answer with JSON only: {"summary": "...", "cited_event_ids": [N, ...]}\n\n'
        f"Incident {incident.reference}: {incident.title}\n"
        f"Severity {incident.severity.value}, status {incident.status.value}, commander {incident.commander}, "
        f"detected {_fmt_time(incident.detected_at)}.\n\nTimeline:\n{timeline}\n\nTasks:\n{tasks or '- none'}\n\n"
        f"Evidence:\n{evidence or '- none'}\n"
    )


def anthropic(incident: m.Incident) -> Generated:
    r = httpx.post(
        ANTHROPIC_URL,
        headers={
            "x-api-key": settings.anthropic_api_key or "",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json={"model": settings.ai_model, "max_tokens": 600, "messages": [{"role": "user", "content": _prompt(incident)}]},
        timeout=settings.ai_timeout_seconds,
    )
    r.raise_for_status()
    text = "".join(block.get("text", "") for block in r.json().get("content", []) if block.get("type") == "text")
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        raise ValueError("model did not return JSON")
    data = json.loads(match.group(0))
    summary = str(data["summary"]).strip()
    valid = {e.id for e in incident.events}
    cited = sorted({int(i) for i in data.get("cited_event_ids", [])} & valid)
    # Every [event N] in the text must exist on this incident.
    mentioned = {int(n) for n in re.findall(r"\[event (\d+)\]", summary)}
    if not summary or mentioned - valid:
        raise ValueError("summary cites events that do not exist")
    return Generated(text=summary, cited_event_ids=sorted(set(cited) | mentioned), generator=f"anthropic:{settings.ai_model}")


def generate(incident: m.Incident) -> Generated:
    if settings.anthropic_api_key:
        try:
            return anthropic(incident)
        except Exception:  # noqa: BLE001 — any failure falls back to the safe summary
            fallback = extractive(incident)
            fallback.generator = "extractive (AI unavailable)"
            return fallback
    return extractive(incident)

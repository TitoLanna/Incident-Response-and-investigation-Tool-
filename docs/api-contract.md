# API contract

The backend serves everything under `/api`. Live, always-current schemas are at
`http://localhost:8000/docs` (OpenAPI). This file lists what the frontend can rely on.
All times are UTC ISO 8601. Errors are `{"detail": "..."}`.

## Incidents

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/incidents?q=&severity=&status=&commander=&active=` | — | `IncidentOut[]`, most urgent first |
| POST | `/api/incidents` | `IncidentCreate` | `IncidentOut` (201) |
| GET | `/api/incidents/{id}` | — | `IncidentOut` |
| PATCH | `/api/incidents/{id}` | `IncidentUpdate` (partial, `actor`) | `IncidentOut`; 409 on a disallowed status move |

Status moves: open → investigating/contained/resolved; investigating → contained/resolved;
contained → investigating/resolved; resolved → investigating/closed; closed is final.

## Timeline, evidence, tasks

| Method | Path | Body | Returns |
|---|---|---|---|
| GET / POST | `/api/incidents/{id}/timeline` | `EventCreate` | `EventOut[]` / `EventOut` |
| GET / POST | `/api/incidents/{id}/evidence` | `EvidenceCreate` | `EvidenceOut[]` / `EvidenceOut` |
| POST | `/api/incidents/{id}/evidence/upload` | multipart: `file`, `collected_by`, `kind?`, `name?`, `source?`, `notes?` | `EvidenceOut` (201); 413 too large, 422 empty |
| GET | `/api/incidents/{id}/evidence/{evidence_id}/file` | — | the file, header `X-Content-SHA256`; 404 if metadata-only |
| POST | `/api/incidents/{id}/evidence/{evidence_id}/verify` | — | `EvidenceVerifyOut {intact, sha256, computed_sha256, detail}` |
| PATCH | `/api/incidents/{id}/evidence/{evidence_id}` | `{notes?, superseded?, actor}` | `EvidenceOut` |
| GET / POST | `/api/incidents/{id}/tasks` | `TaskCreate` (+ `actor`) | `TaskOut[]` / `TaskOut` |
| GET | `/api/tasks?assignee=&include_done=` | — | `TaskOut[]` |
| PATCH | `/api/tasks/{task_id}` | `TaskUpdate` (+ `actor`) | `TaskOut` |
| GET | `/api/dashboard?me=` | — | `DashboardOut` |

New fields (additive): `EvidenceOut.has_file`, `size_bytes`, `content_type`;
`TaskOut.follow_up` (true for review action items). Write bodies accept an optional
`actor` (defaults to `"system"`); send the signed-in person's name so the audit log is useful.

## Audit log

| Method | Path | Returns |
|---|---|---|
| GET | `/api/audit?incident_id=&entity_type=&actor=&limit=&before_id=` | `AuditOut[]`, newest first; page with `before_id` |
| GET | `/api/incidents/{id}/audit?limit=` | `AuditOut[]` for one incident |

`AuditOut`: `id, at, actor, action, entity_type, entity_id, incident_id, before, after`.
For updates, `before`/`after` hold only the fields that changed.

## Related incidents

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/incidents/{id}/links` | — | `LinkOut[]` |
| POST | `/api/incidents/{id}/links` | `{target_id, kind: related\|duplicate_of\|parent_of, note?, actor}` | `LinkOut` (201); 409 already linked, 422 self-link |
| DELETE | `/api/incidents/{id}/links/{link_id}?actor=` | — | 204 |

`LinkOut.label` is ready to display from this incident's side: "related to", "duplicate of",
"has duplicate", "parent of", "child of". `LinkOut.incident` is the other incident (brief).

## Post-incident reviews

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/reviews?tag=&tag=&status=&q=` | — | `ReviewOut[]` (all given tags must match) |
| GET | `/api/reviews/tags` | — | `[{tag, count}]`, most used first |
| GET / POST | `/api/incidents/{id}/review` | `ReviewCreate {author, summary, impact, root_cause, what_went_well, what_went_wrong, lessons, tags}` | `ReviewOut`; 404 none yet, 409 already exists |
| PATCH | `/api/incidents/{id}/review` | partial fields, `status: draft\|in_review\|published`, `actor` | `ReviewOut`; 409 publish before incident is resolved, or edit while published |
| POST | `/api/incidents/{id}/review/action-items` | `TaskCreate` | `TaskOut` with `follow_up: true` |

`ReviewOut.action_items` lists the follow-up tasks.

## Stakeholder updates (with approvals)

| Method | Path | Body | Returns |
|---|---|---|---|
| GET / POST | `/api/incidents/{id}/updates` | `{audience, body, required_approvals (0–5, default 1), actor}` | `UpdateOut[]` / `UpdateOut` |
| PATCH | `/api/incidents/{id}/updates/{uid}` | `{audience?, body?, required_approvals?, actor}` | `UpdateOut`; changing text clears approvals |
| POST | `/api/incidents/{id}/updates/{uid}/approvals` | `{approver, decision: approve\|request_changes, comment?}` | `UpdateOut`; 409 author approving own |
| POST | `/api/incidents/{id}/updates/{uid}/publish` | `{actor, bypass_reason?}` | `UpdateOut`; 409 not approved and no reason, 403 bypass by non-commander |

`UpdateOut` has `approvals[]` (with `cleared`), `approval_count`, `changes_requested`,
`ready_to_publish`. Publishing adds a `communication` event to the timeline.

## AI summary drafts

| Method | Path | Body | Returns |
|---|---|---|---|
| GET / POST | `/api/incidents/{id}/summary-drafts` | `{actor}` | `DraftOut[]` / `DraftOut` (201) |
| POST | `/api/incidents/{id}/summary-drafts/{did}/accept` | `{actor, text?}` (edited text optional) | `DraftOut`; writes `incident.summary` |
| POST | `/api/incidents/{id}/summary-drafts/{did}/discard` | `{actor}` | `DraftOut` |

`DraftOut.text` contains `[event N]` markers; `cited_event_ids` lists them so the UI can link
each one to its timeline event. `generator` says how it was made (`extractive` or
`anthropic:<model>`). A draft never changes the incident until accepted.

## Webhooks

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/webhooks` / `/api/webhooks/events` | — | `WebhookOut[]` / event names |
| POST | `/api/webhooks` | `{url, description?, events[] (empty = all), actor}` | `WebhookCreated` — includes `secret`, shown only here |
| PATCH | `/api/webhooks/{wid}` | `{url?, description?, events?, active?, actor}` | `WebhookOut` |
| POST | `/api/webhooks/{wid}/rotate-secret?actor=` | — | `WebhookCreated` |
| POST | `/api/webhooks/{wid}/test?actor=` | — | `DeliveryOut` for a `ping` |
| GET | `/api/webhooks/{wid}/deliveries?status=&limit=` | — | `DeliveryOut[]`, last 30 days |
| POST | `/api/webhooks/deliveries/{did}/redeliver` | — | `DeliveryOut` (new copy) |

Each POST to the target carries `X-Casefile-Event`, `X-Casefile-Delivery` and
`X-Casefile-Signature: sha256=<HMAC-SHA256 of the raw body with the secret>`. Each delivery
gets 3 attempts in total: right away, then 30 s and 5 min after failures. URLs resolving to private addresses are blocked
unless `CASEFILE_WEBHOOK_ALLOW_PRIVATE_TARGETS=true`.

## MCP server (read-only, for AI assistants)

`pip install -e ".[mcp]"` then `python -m app.mcp_server` (stdio). Tools: `list_incidents`,
`get_incident`, `get_timeline`, `list_evidence`, `list_tasks`, `get_related_incidents`,
`get_review`, `search_reviews`. None of them can change data.

## Breaking changes

None. Local dev databases created before this change are missing new columns: delete
`backend/casefile.db` and restart to recreate it with demo data.

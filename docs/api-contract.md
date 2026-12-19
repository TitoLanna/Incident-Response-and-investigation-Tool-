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
| PATCH | `/api/incidents/{id}/evidence/{evidence_id}` | `{notes?, superseded?}` | `EvidenceOut` |
| GET / POST | `/api/incidents/{id}/tasks` | `TaskCreate` | `TaskOut[]` / `TaskOut` |
| GET | `/api/tasks?assignee=&include_done=` | — | `TaskOut[]` |
| PATCH | `/api/tasks/{task_id}` | `TaskUpdate` | `TaskOut` |
| GET | `/api/dashboard?me=` | — | `DashboardOut` |

## Breaking changes

None yet.

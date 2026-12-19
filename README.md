# Incident Response & Investigation Tool

Working name **Casefile**. A web app for running incidents end to end: declare an incident,
track its status, keep a timestamped timeline, record evidence with chain of custody,
and assign tasks.

- **Design:** [Figma file](https://www.figma.com/design/oPJji8eTZZ2cThgEKK2WAq) — pages
  *Screens* (Dashboard, Incident list, Incident detail, Declare modal) and *Foundations*
  (colour tokens, type, components). The written brief behind it is
  [`docs/design-brief.md`](docs/design-brief.md).
- **Backend:** `backend/` — FastAPI, SQLAlchemy 2, Pydantic 2. SQLite by default, Postgres via env var.
- **Frontend:** `frontend/` — React 19, TypeScript, Vite. Plain CSS using the same tokens as Figma.

## Run it locally

```bash
# API on :8000 (seeds demo data on first start)
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload

# UI on :5173 (proxies /api to :8000)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. API docs are at http://localhost:8000/docs.

Tests: `cd backend && pytest`.

### Configuration (environment variables)

| Variable | Default | Notes |
|---|---|---|
| `CASEFILE_DATABASE_URL` | `sqlite:///./casefile.db` | e.g. `postgresql+psycopg://user:pass@host/db` (install `.[postgres]`) |
| `CASEFILE_CORS_ORIGINS` | `["http://localhost:5173"]` | JSON list |
| `CASEFILE_SEED_DEMO_DATA` | `true` | Set `false` outside local dev |
| `CASEFILE_EVIDENCE_DIR` | `./evidence_store` | Where uploaded evidence files are kept (write-once) |
| `CASEFILE_MAX_UPLOAD_MB` | `25` | Largest evidence upload |
| `CASEFILE_UPDATE_BYPASS_ACTORS` | `[]` | JSON list of names allowed to publish an update without approvals; empty = the incident commander |
| `CASEFILE_ANTHROPIC_API_KEY` | unset | Turns on AI summary drafts via the Claude API. Unset = local extractive summaries, no data leaves the server |
| `CASEFILE_AI_MODEL` | `claude-sonnet-5-5` | Model for AI summary drafts |
| `CASEFILE_WEBHOOK_ALLOW_PRIVATE_TARGETS` | `false` | Allow webhooks to private/local addresses (local testing only) |

### MCP server for AI assistants

A read-only MCP server lets Claude (or any MCP client) look up incidents, timelines,
evidence and reviews:

```bash
cd backend && pip install -e ".[mcp]"
python -m app.mcp_server   # stdio; point your MCP client at this command
```

The full endpoint list is in [`docs/api-contract.md`](docs/api-contract.md).

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/dashboard?me=` | Stats, active incidents, my tasks |
| GET | `/api/incidents?q=&severity=&status=&commander=&active=` | List / filter |
| POST | `/api/incidents` | Declare (assigns `INC-NNNN`, logs a detection event) |
| GET / PATCH | `/api/incidents/{id}` | Read / update. Status changes are validated and logged |
| GET / POST | `/api/incidents/{id}/timeline` | Timeline events |
| GET / POST | `/api/incidents/{id}/evidence` | Evidence (append-only) |
| PATCH | `/api/incidents/{id}/evidence/{eid}` | Notes / mark superseded only |
| GET / POST | `/api/incidents/{id}/tasks` | Tasks |
| GET | `/api/tasks?assignee=` | Tasks across incidents |
| PATCH | `/api/tasks/{id}` | Update task |

Rules the API enforces:
- Status moves follow `open → investigating → contained → resolved → closed`; resolved can be
  reopened to investigating; closed is final. Every change writes a `status_change` event.
- Evidence has no delete route. Name, hash and custody fields can't be edited.
- All times are stored and returned in UTC.

## Not built yet

- **Authentication.** The UI uses a fixed current user (`ME` in `frontend/src/ui.tsx`) and the
  API trusts the `actor`/`author` it's given. Add real auth before anyone else uses this.
- Database migrations (Alembic) — tables are created on startup for now.
- File upload for evidence (only metadata + hash today).
- Deployment config.

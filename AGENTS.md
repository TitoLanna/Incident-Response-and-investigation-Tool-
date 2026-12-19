# AGENTS.md — how work is split on Casefile

Casefile is built by one human owner and two AI assistants. This file is the contract
between them. Read it before changing anything.

## Who owns what

| Area | Owner | Notes |
|---|---|---|
| `backend/` (API, models, services, tests, MCP server) | Claude | FastAPI + SQLAlchemy 2 + Pydantic 2 |
| `frontend/` (React app, styles) | ChatGPT / Codex | React 19 + TypeScript + Vite |
| `docs/design-brief.md` | Matthias | Source of truth for screens and UX |
| `docs/api-contract.md` | Claude (backend) | Source of truth for endpoints the frontend calls |
| `README.md`, `AGENTS.md`, `CLAUDE.md` | Matthias, either AI may propose edits | |

Rules:

1. **Stay in your folder.** Do not edit the other owner's folder. If you need a change
   there, write it down in the PR description or an issue instead.
2. **The API contract is the handshake.** The backend documents every endpoint, request
   and response shape in `docs/api-contract.md` in the same commit that changes it. The
   frontend builds against that file and the live OpenAPI docs at `/docs`.
3. **Additive changes only on shared shapes.** Add fields; don't rename or remove them
   without a note in `docs/api-contract.md` under "Breaking changes" and Matthias's OK.
4. **Nothing ships without Matthias.** Never deploy. Merge to `main` only when he asks.
5. **Commits** use the author `TitoLanna <113605641+TitoLanna@users.noreply.github.com>`
   and carry no AI attribution lines (no `Co-Authored-By`, no session links).

## Conventions

- All times are UTC, ISO 8601, with an offset (`Z` or `+00:00`). Display in UTC.
- Incident references look like `INC-0042`. IDs in URLs are numeric.
- Evidence is append-only: it can be annotated or superseded, never deleted.
- Write requests carry an `actor` (who did it); every change is recorded in the audit log.
- Errors use FastAPI's shape: `{"detail": "..."}` with 404, 409 (bad state move) or 422.

## Running and testing

```bash
cd backend && pip install -e ".[dev]" && pytest      # backend tests must pass
cd frontend && npm install && npm run build           # frontend must build
```

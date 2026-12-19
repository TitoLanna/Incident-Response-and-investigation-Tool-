# CLAUDE.md

Claude owns `backend/` on Casefile. Read [`AGENTS.md`](AGENTS.md) first: it sets who owns
what, the API-contract rule and the commit rules.

## Hard rules

- Work only in `backend/` and `docs/api-contract.md`. `frontend/` belongs to Codex.
- Never deploy. Push or merge to `main` only when Matthias asks.
- Commit as `TitoLanna <113605641+TitoLanna@users.noreply.github.com>`, with no
  `Co-Authored-By` or other AI attribution lines.
- Every endpoint change updates `docs/api-contract.md` and has a test in `backend/tests/`.

## Backend layout

- `app/models.py` — SQLAlchemy models and enums (status state machine in `TRANSITIONS`).
- `app/schemas.py` — Pydantic request/response models. Times are normalised to UTC.
- `app/services.py` — shared logic (status changes, output shaping).
- `app/routers/` — one router per area, all under `/api`.
- `app/seed.py` — demo data for local dev.
- `tests/test_api.py` — API tests on in-memory SQLite.

## Commands

```bash
cd backend
pip install -e ".[dev]"
pytest -q
uvicorn app.main:app --reload   # http://localhost:8000/docs
```

Tables are created on start (`Base.metadata.create_all`). Switch to Alembic before the
first real deployment.

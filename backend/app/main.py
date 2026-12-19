import asyncio
import contextlib
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import Base, SessionLocal, engine
from .routers import collab, hooks, incidents, tasks
from .seed import seed_if_empty
from .webhooks import deliver_due


@asynccontextmanager
async def lifespan(app: FastAPI):
    # v1 creates tables on start. Switch to Alembic migrations before the first
    # real deployment so schema changes are versioned.
    Base.metadata.create_all(engine)
    if settings.seed_demo_data:
        with SessionLocal() as db:
            seed_if_empty(db)
    retry_task = asyncio.create_task(_retry_webhooks())
    yield
    retry_task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await retry_task


async def _retry_webhooks(every_seconds: int = 30) -> None:
    """Send webhook deliveries whose retry time has come."""
    while True:
        await asyncio.sleep(every_seconds)
        with contextlib.suppress(Exception):
            await asyncio.to_thread(deliver_due, SessionLocal)


app = FastAPI(title="Casefile API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)
app.include_router(incidents.router)
app.include_router(tasks.router)
app.include_router(collab.router)
app.include_router(hooks.router)


@app.get("/api/health", tags=["meta"])
def health() -> dict[str, str]:
    return {"status": "ok"}

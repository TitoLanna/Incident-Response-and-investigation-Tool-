from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import Base, SessionLocal, engine
from .routers import incidents, tasks
from .seed import seed_if_empty


@asynccontextmanager
async def lifespan(app: FastAPI):
    # v1 creates tables on start. Switch to Alembic migrations before the first
    # real deployment so schema changes are versioned.
    Base.metadata.create_all(engine)
    if settings.seed_demo_data:
        with SessionLocal() as db:
            seed_if_empty(db)
    yield


app = FastAPI(title="Casefile API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["*"],
)
app.include_router(incidents.router)
app.include_router(tasks.router)


@app.get("/api/health", tags=["meta"])
def health() -> dict[str, str]:
    return {"status": "ok"}

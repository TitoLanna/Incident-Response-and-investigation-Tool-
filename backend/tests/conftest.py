"""Shared fixtures: an isolated in-memory database and a temp evidence folder per test."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import db as dbmod
from app.main import app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "evidence_dir", str(tmp_path / "evidence"))
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    dbmod.Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[dbmod.get_db] = override
    # skip startup seeding against the real DB file
    app.router.lifespan_context = _noop_lifespan
    with TestClient(app) as c:
        c.session_factory = Session
        yield c
    app.dependency_overrides.clear()


from contextlib import asynccontextmanager


@asynccontextmanager
async def _noop_lifespan(_app):
    yield


def declare(client, **kw):
    body = {"title": "Unusual MFA push volume", "severity": "SEV2", "commander": "Matthias Otoo", "tags": ["MFA", "mfa", " identity "]}
    body.update(kw)
    r = client.post("/api/incidents", json=body)
    assert r.status_code == 201, r.text
    return r.json()



"""Read-only MCP server for Casefile.

Lets an AI assistant (Claude Desktop, Claude Code, any MCP client) look up incidents,
timelines, evidence, tasks, related incidents and post-incident reviews. It cannot change
anything.

Run over stdio (what desktop clients expect):

    pip install -e ".[mcp]"
    python -m app.mcp_server

It reads the same database as the API (CASEFILE_DATABASE_URL).
"""

from __future__ import annotations

from collections.abc import Callable

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations

from . import mcp_tools as t
from .db import Base, SessionLocal, engine

READ_ONLY = ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)

server = MCPServer(
    name="casefile",
    instructions=(
        "Read-only access to Casefile, an incident response and investigation tool. "
        "Incidents are referenced like INC-0042. Times are UTC. Use get_timeline and "
        "list_evidence to understand what happened; cite event and evidence ids."
    ),
)


def _with_db(fn: Callable, *args, **kwargs):
    with SessionLocal() as db:
        return fn(db, *args, **kwargs)


@server.tool(annotations=READ_ONLY)
def list_incidents(query: str = "", status: str = "", severity: str = "", active_only: bool = False) -> list[dict]:
    """List incidents, newest first. Filter by text (title/reference), status
    (open, investigating, contained, resolved, closed), severity (SEV1-SEV4) or active_only."""
    return _with_db(t.list_incidents, query=query, status=status, severity=severity, active_only=active_only)


@server.tool(annotations=READ_ONLY)
def get_incident(incident: str) -> dict:
    """Get one incident by reference (e.g. INC-0042) or numeric id."""
    return _with_db(t.get_incident, incident)


@server.tool(annotations=READ_ONLY)
def get_timeline(incident: str) -> list[dict]:
    """Timeline events for an incident, newest first."""
    return _with_db(t.get_timeline, incident)


@server.tool(annotations=READ_ONLY)
def list_evidence(incident: str) -> list[dict]:
    """Evidence for an incident with chain-of-custody fields and SHA-256 hashes."""
    return _with_db(t.list_evidence, incident)


@server.tool(annotations=READ_ONLY)
def list_tasks(incident: str) -> list[dict]:
    """Tasks for an incident, including post-incident follow-ups."""
    return _with_db(t.list_tasks, incident)


@server.tool(annotations=READ_ONLY)
def get_related_incidents(incident: str) -> list[dict]:
    """Incidents linked to this one (related, duplicate, parent/child)."""
    return _with_db(t.get_related, incident)


@server.tool(annotations=READ_ONLY)
def get_review(incident: str) -> dict | None:
    """The post-incident review for an incident, or null if none exists."""
    return _with_db(t.get_review, incident)


@server.tool(annotations=READ_ONLY)
def search_reviews(query: str = "", tag: str = "") -> list[dict]:
    """Search post-incident reviews by text and/or tag to find similar past incidents."""
    return _with_db(t.search_reviews, query=query, tag=tag)


def main() -> None:
    Base.metadata.create_all(engine)
    server.run("stdio")


if __name__ == "__main__":
    main()

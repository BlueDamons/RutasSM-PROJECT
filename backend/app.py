"""RutaSM FastAPI application.

The API is read/write against Supabase Postgres through SQLAlchemy. OpenAPI is
served at ``/docs``; ``/admin`` exists here and Task 9 supplies its static UI.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.routers import admin, places, reports, routes
from backend.schemas import HealthOut

_ADMIN_PAGE = Path(__file__).resolve().parent.parent / "admin" / "index.html"

app = FastAPI(
    title="RutaSM API",
    version="1.0.0",
    description="Campus wayfinding API with Supabase Auth administration.",
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(places.router)
app.include_router(routes.router)
app.include_router(reports.router)
app.include_router(admin.router)


@app.get("/api/health", response_model=HealthOut, tags=["system"])
def health(db: Session = Depends(get_db)) -> HealthOut:
    """Report service liveness and whether the configured database answers."""

    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except SQLAlchemyError:
        database = "unavailable"
    return HealthOut(
        status="ok" if database == "ok" else "degraded",
        database=database,
        service="rutasm-api",
    )


@app.get(
    "/admin",
    response_class=HTMLResponse,
    response_model=None,
    include_in_schema=False,
)
def admin_page() -> HTMLResponse | FileResponse:
    """Serve the admin page when present, otherwise a safe placeholder."""

    if _ADMIN_PAGE.is_file():
        return FileResponse(_ADMIN_PAGE)
    return HTMLResponse(
        """<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>RutaSM admin</title></head>
<body><h1>RutaSM admin</h1><p>The admin interface is not installed yet.</p></body>
</html>"""
    )


__all__ = ["app", "get_db"]

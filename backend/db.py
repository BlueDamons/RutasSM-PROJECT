"""SQLAlchemy engine and session factory for the Supabase database."""

from collections.abc import Iterator
from typing import Any, TypeAlias

from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from backend.config import load_settings

SessionMaker: TypeAlias = sessionmaker[Session]

_session_factory: SessionMaker | None = None


def connect_args_for_url(url: str) -> dict[str, Any]:
    """Return driver options required by the deployment's connection pool.

    Supabase's transaction pooler uses PgBouncer, which cannot share protocol-level
    prepared statements across client sessions. Psycopg enables them after five
    executions by default, so they must be disabled for psycopg 3 URLs; psycopg2
    does not accept this option.
    """
    parsed = make_url(url)
    driver = parsed.get_driver_name() or ""
    if parsed.get_backend_name() == "postgresql" and driver.startswith("psycopg") and driver != "psycopg2":
        return {"prepare_threshold": None}
    return {}


def make_engine(url: str) -> Engine:
    """Create an engine without opening a connection eagerly."""
    return create_engine(url, pool_pre_ping=True, connect_args=connect_args_for_url(url))


def get_session() -> SessionMaker:
    """Return the lazily created session factory for the configured database."""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(bind=make_engine(load_settings().database_url))
    return _session_factory


def get_db() -> Iterator[Session]:
    """Yield one SQLAlchemy session per request and always close it."""
    session = get_session()()
    try:
        yield session
    finally:
        session.close()

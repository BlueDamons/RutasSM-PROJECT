"""SQLAlchemy engine and session factory for the Supabase database."""

from typing import TypeAlias

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from backend.config import load_settings

SessionMaker: TypeAlias = sessionmaker[Session]

_session_factory: SessionMaker | None = None


def make_engine(url: str) -> Engine:
    """Create an engine without opening a connection eagerly."""
    return create_engine(url, pool_pre_ping=True)


def get_session() -> SessionMaker:
    """Return the lazily created session factory for the configured database."""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(bind=make_engine(load_settings().database_url))
    return _session_factory

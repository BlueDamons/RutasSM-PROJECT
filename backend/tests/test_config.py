from backend.config import load_settings
from backend.db import make_engine


def test_load_settings_reads_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://u:p@h:5432/d")
    settings = load_settings()
    assert settings.supabase_url == "https://example.supabase.co"
    assert settings.database_url.startswith("postgresql+psycopg://")


def test_make_engine_supports_in_memory_sqlite():
    engine = make_engine("sqlite://")
    assert engine.dialect.name == "sqlite"

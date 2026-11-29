"""Environment-based settings for the RutaSM backend."""

import os
import sys
from dataclasses import dataclass
from pathlib import Path

_ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
_ENV_NAMES = (
    "SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_JWKS_URL",
    "DATABASE_URL",
    "ADMIN_USER_IDS",
    "SUPABASE_STORAGE_BUCKET",
)


@dataclass(frozen=True)
class Settings:
    """Values read from the process environment."""

    supabase_url: str
    supabase_publishable_key: str
    supabase_secret_key: str
    supabase_jwks_url: str
    database_url: str
    admin_user_ids: str = ""
    storage_bucket: str = "place-photos"


def load_local_env(path: Path | None = None) -> None:
    """Seed missing environment values from a local .env file.

    Tests never load the real .env file; they supply their own environment.
    Existing environment variables always take precedence.
    """
    if "pytest" in sys.modules or "PYTEST_CURRENT_TEST" in os.environ:
        return

    env_path = path or _ENV_FILE
    if not env_path.is_file():
        return

    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name = name.strip()
        if name in _ENV_NAMES:
            os.environ.setdefault(name, value.strip().strip('"').strip("'"))


def load_settings() -> Settings:
    """Build settings from the environment, loading .env only when local."""
    load_local_env()
    return Settings(
        supabase_url=os.environ.get("SUPABASE_URL", ""),
        supabase_publishable_key=os.environ.get("SUPABASE_PUBLISHABLE_KEY", ""),
        supabase_secret_key=os.environ.get("SUPABASE_SECRET_KEY", ""),
        supabase_jwks_url=os.environ.get("SUPABASE_JWKS_URL", ""),
        database_url=os.environ.get("DATABASE_URL", ""),
        admin_user_ids=os.environ.get("ADMIN_USER_IDS", ""),
        storage_bucket=os.environ.get("SUPABASE_STORAGE_BUCKET") or "place-photos",
    )

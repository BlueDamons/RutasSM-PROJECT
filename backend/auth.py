"""Supabase Auth verification and admin allowlisting for RutaSM.

The bearer token is verified against the project JWKS with PyJWT. No token or
key material is stored by the application; only the decoded claims are used.
Administrative access additionally requires the ``sub`` claim to appear in the
active ``AdminUser`` table or in ``ADMIN_USER_IDS``. When both sources are
empty, the first authenticated user is provisioned as the initial admin
(trust-on-first-use). Tests can replace ``get_token_verifier`` or monkeypatch
``jwt.PyJWKClient`` so verification never needs network access.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.config import load_settings
from backend.db import get_db
from backend.models import AdminUser

AUDIENCE = "authenticated"
MANAGED_ADMIN_MARKER = "supabase-auth"
ALGORITHMS = (
    "RS256", "RS384", "RS512",
    "ES256", "ES384", "ES512",
    "PS256", "PS384", "PS512",
)

_bearer = HTTPBearer(auto_error=False)


def _unauthorised(message: str) -> HTTPException:
    """Build a consistent 401 response without leaking verification details."""
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=message,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _forbidden() -> HTTPException:
    """Build the 403 returned to authenticated but unauthorised users."""
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Admin access denied",
    )


def verify_admin_token(token: str) -> dict[str, Any]:
    """Validate a Supabase JWT and return its claims.

    Signature, audience ``authenticated`` and expiry are all enforced. Any
    missing configuration, malformed token or JWKS failure becomes a 401.
    """

    if not token:
        raise _unauthorised("Admin token required")

    jwks_url = load_settings().supabase_jwks_url
    if not jwks_url:
        raise _unauthorised("Admin authentication is not configured")

    try:
        client = jwt.PyJWKClient(jwks_url)
        signing_key = client.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=list(ALGORITHMS),
            audience=AUDIENCE,
            options={"require": ["exp", "aud"]},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise _unauthorised("Invalid or expired admin token") from exc

    audience = claims.get("aud")
    accepted = (
        AUDIENCE in audience
        if isinstance(audience, (list, tuple, set))
        else audience == AUDIENCE
    )
    if not accepted:
        raise _unauthorised("Invalid admin token audience")
    return claims


def _env_admin_ids() -> set[str]:
    """Parse the optional comma-separated administrative allowlist."""

    value = load_settings().admin_user_ids or ""
    return {part.strip() for part in value.split(",") if part.strip()}


def _database_admin_ids(db: Session) -> set[str]:
    """Read active AdminUser usernames, which hold Supabase user IDs."""

    return set(
        db.scalars(
            select(AdminUser.username).where(AdminUser.active.is_(True))
        ).all()
    )


def enforce_admin_allowlist(
    claims: dict[str, Any], db: Session
) -> dict[str, Any]:
    """Require an allowlisted subject, provisioning the first user if needed."""

    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject:
        raise _unauthorised("Admin token missing subject")

    allowed = _env_admin_ids() | _database_admin_ids(db)
    if allowed:
        if subject not in allowed:
            raise _forbidden()
        return claims

    # Trust-on-first-use: bootstrap one admin only while the allowlist is empty.
    db.add(
        AdminUser(
            username=subject,
            token_hash=MANAGED_ADMIN_MARKER,
            role="admin",
            active=True,
        )
    )
    try:
        db.commit()
    except IntegrityError:
        # A concurrent request may have provisioned a different first admin.
        db.rollback()
        if subject not in _database_admin_ids(db):
            raise _forbidden() from None
    return claims


def get_token_verifier() -> Callable[[str], dict[str, Any]]:
    """Return the token verifier; tests override this dependency."""

    return verify_admin_token


def require_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    verifier: Callable[[str], dict[str, Any]] = Depends(get_token_verifier),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """FastAPI dependency that extracts, verifies and authorises the bearer."""

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorised("Admin token required")
    claims = verifier(credentials.credentials)
    return enforce_admin_allowlist(claims, db)

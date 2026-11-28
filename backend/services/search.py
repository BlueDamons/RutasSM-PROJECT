"""SQL-backed catalogue search for RutaSM places.

Candidate rows are selected in SQL with ``LIKE`` on the normalised name and
alias columns (and an accent-folded building expression). Exact normalised
matches are then ranked first in Python so an informal alias such as "tubos"
wins over longer substring matches.
"""

from __future__ import annotations

import unicodedata

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from backend.models import Category, Place, PlaceAlias

# Nested replace() works in both SQLite and Postgres (unlike translate()).
_ACCENT_PAIRS = (("á", "a"), ("é", "e"), ("í", "i"), ("ó", "o"),
                 ("ú", "u"), ("ü", "u"), ("ñ", "n"))


def normalise(value: str) -> str:
    """Fold accents, lowercase and collapse whitespace in ``value``."""
    folded = "".join(
        char
        for char in unicodedata.normalize("NFD", value)
        if unicodedata.category(char) != "Mn"
    )
    return " ".join(folded.lower().split())


def _fold_sql(column):
    """Return a SQL expression folding accents and case for ``column``."""
    expression = func.lower(column)
    for accented, plain in _ACCENT_PAIRS:
        expression = func.replace(expression, accented, plain)
    return expression


def _category_condition(value: str):
    """Match a category by its folded name or slug."""
    return or_(Category.slug == value, _fold_sql(Category.name) == value)


def _match_condition(needle: str):
    """Prefilter candidate places in SQL using LIKE on normalised columns."""
    pattern = f"%{needle}%"
    matching_aliases = select(PlaceAlias.place_id).where(
        _fold_sql(PlaceAlias.normalized_alias).like(pattern)
    )
    return or_(
        _fold_sql(Place.normalized_name).like(pattern),
        Place.id.in_(matching_aliases),
        _fold_sql(Place.building).like(pattern),
    )


def search_places(
    session: Session,
    query: str = "",
    category: str | None = None,
    limit: int = 40,
) -> list[Place]:
    """Return active places matching ``query``, best-ranked first.

    An empty query lists the catalogue. ``category`` accepts a case-insensitive
    category name or slug. Results are unique by place id, ordered by exact
    match, verified status and name.
    """
    if limit <= 0:
        return []

    needle = normalise(query)
    statement = select(Place).options(selectinload(Place.aliases))
    if category is not None:
        statement = statement.join(Category).where(
            _category_condition(normalise(category))
        )
    statement = statement.where(Place.active.is_(True))

    if needle:
        statement = statement.where(_match_condition(needle))

    places = list(session.scalars(statement))
    if not needle:
        places.sort(key=lambda place: (not place.verified, normalise(place.name)))
        return places[:limit]

    ranked: list[tuple[bool, bool, str, Place]] = []
    for place in places:
        display_name = normalise(place.name)
        values = [
            normalise(place.normalized_name or place.name),
            normalise(place.building or ""),
            *(normalise(alias.normalized_alias) for alias in place.aliases),
        ]
        exact = any(value == needle for value in values)
        if exact or any(needle in value for value in values):
            ranked.append((not exact, not place.verified, display_name, place))
    ranked.sort(key=lambda row: row[:3])
    return [row[3] for row in ranked[:limit]]


def get_place(session: Session, place_id: str) -> Place | None:
    """Return the place with ``place_id`` or None when it does not exist."""
    return session.get(Place, place_id)


def list_categories(session: Session) -> list[Category]:
    """Return categories in their configured display order."""
    return list(
        session.scalars(
            select(Category).order_by(Category.sort_order.asc(), Category.name.asc())
        )
    )

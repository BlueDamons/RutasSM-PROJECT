"""Deterministic offline snapshot export for the RutaSM browser client.

The snapshot mirrors the public API response shapes so ``assets/api.js`` can
fall back to plain JavaScript objects when the API is unreachable. It is an ES
module, not JSON, because the browser imports it directly.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db import get_session
from backend.models import Category, GraphEdge, GraphNode, Place, PlaceAlias
from backend.schemas import CategoryOut, place_detail

DEFAULT_PATH = Path(__file__).resolve().parent.parent / "assets" / "campus-snapshot.js"
MODULE_PREFIX = "export const CAMPUS_SNAPSHOT = "


def _aliases(session: Session, place_ids: set[str]) -> list[dict]:
    """Read aliases for exported places in a stable, database-independent order."""

    rows = session.scalars(
        select(PlaceAlias)
        .where(PlaceAlias.place_id.in_(place_ids))
        .order_by(
            PlaceAlias.place_id.asc(),
            PlaceAlias.normalized_alias.asc(),
            PlaceAlias.alias.asc(),
            PlaceAlias.id.asc(),
        )
    )
    return [
        {
            "id": row.id,
            "place_id": row.place_id,
            "alias": row.alias,
            "normalized_alias": row.normalized_alias,
            "kind": row.kind,
        }
        for row in rows
    ]


def _categories(session: Session, counts: dict[str, int]) -> list[dict]:
    """Read categories with active-place counts, in display order."""

    rows = session.scalars(
        select(Category).order_by(Category.sort_order.asc(), Category.name.asc())
    )
    return [
        CategoryOut(
            id=row.id,
            name=row.name,
            slug=row.slug,
            icon=row.icon,
            parent_id=row.parent_id,
            sort_order=row.sort_order,
            place_count=counts.get(row.id, 0),
        ).model_dump(mode="json")
        for row in rows
    ]


def _nodes(session: Session) -> list[dict]:
    """Read the pedestrian graph nodes in stable identifier order."""

    rows = session.scalars(select(GraphNode).order_by(GraphNode.id.asc()))
    return [
        {
            "id": row.id,
            "place_id": row.place_id,
            "x": float(row.x),
            "y": float(row.y),
            "label": row.label,
            "is_poi": bool(row.is_poi),
        }
        for row in rows
    ]


def _edges(session: Session) -> list[dict]:
    """Read the pedestrian graph edges in stable identifier order."""

    rows = session.scalars(select(GraphEdge).order_by(GraphEdge.id.asc()))
    return [
        {
            "id": row.id,
            "from_node": row.from_node,
            "to_node": row.to_node,
            "distance_m": float(row.distance_m),
            "stairs": bool(row.stairs),
            "work": bool(row.work),
            "kind": row.kind,
        }
        for row in rows
    ]


def export_snapshot(session: Session, path: str) -> int:
    """Write the campus snapshot to ``path`` and return the exported place count."""

    places = list(
        session.scalars(select(Place).where(Place.active.is_(True)).order_by(Place.id.asc()))
    )
    place_ids = {place.id for place in places}
    aliases = _aliases(session, place_ids)

    details = []
    for place in places:
        detail = place_detail(place).model_dump(mode="json")
        detail["aliases"] = sorted(
            detail["aliases"], key=lambda item: (item["alias"], item["id"])
        )
        details.append(detail)

    counts: dict[str, int] = {}
    for place in places:
        if place.category_id:
            counts[place.category_id] = counts.get(place.category_id, 0) + 1

    snapshot = {
        "places": details,
        "aliases": aliases,
        "categories": _categories(session, counts),
        "nodes": _nodes(session),
        "edges": _edges(session),
    }
    text = MODULE_PREFIX + json.dumps(snapshot, ensure_ascii=False, indent=2) + ";\n"

    destination = Path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(text, encoding="utf-8")
    return len(places)


def main(argv: Sequence[str] | None = None) -> None:
    """Regenerate the checked-in snapshot from the configured database."""

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "path",
        nargs="?",
        default=str(DEFAULT_PATH),
        help=f"output ES module (default: {DEFAULT_PATH})",
    )
    args = parser.parse_args(argv)

    session = get_session()()
    try:
        count = export_snapshot(session, args.path)
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
    print(f"Snapshot exported: {count} places -> {args.path}")


if __name__ == "__main__":
    main()

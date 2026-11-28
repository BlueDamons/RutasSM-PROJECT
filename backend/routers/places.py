"""Public catalogue endpoints: categories, search, place detail and trends."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models import AnalyticsEvent, Category, Place
from backend.repository import get_place, list_categories, search_places
from backend.schemas import (
    CategoryOut,
    PlaceDetail,
    PlaceSummary,
    RecentPlaceOut,
    place_detail,
    place_summary,
)

router = APIRouter(prefix="/api", tags=["catalogue"])


@router.get("/categories", response_model=list[CategoryOut])
def categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    """Return the category tree with counts of active places."""
    counts = dict(
        db.execute(
            select(Category.id, func.count(Place.id))
            .outerjoin(
                Place,
                and_(Place.category_id == Category.id, Place.active.is_(True)),
            )
            .group_by(Category.id)
        ).all()
    )
    return [
        CategoryOut(
            id=category.id,
            name=category.name,
            slug=category.slug,
            icon=category.icon,
            parent_id=category.parent_id,
            sort_order=category.sort_order,
            place_count=counts.get(category.id, 0),
        )
        for category in list_categories(db)
    ]


@router.get("/places", response_model=list[PlaceSummary])
def places(
    q: str = Query(default="", max_length=200),
    category: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=40, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[PlaceSummary]:
    """Search names, buildings and aliases; record an anonymous popularity hit."""

    results = search_places(db, q, category, limit)
    if q.strip() and results:
        db.add(AnalyticsEvent(event_type="place_search", place_id=results[0].id))
        db.commit()
    return [place_summary(place) for place in results]


@router.get("/places/{place_id}", response_model=PlaceDetail)
def place(place_id: str, db: Session = Depends(get_db)) -> PlaceDetail:
    """Return the full place sheet, or 404 for an unknown/inactive place."""

    row = get_place(db, place_id)
    if row is None or not row.active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Place not found"
        )
    return place_detail(row)


@router.get("/recent", response_model=list[RecentPlaceOut])
def recent(db: Session = Depends(get_db)) -> list[RecentPlaceOut]:
    """Return the most searched places from anonymous aggregate counters."""

    rows = db.execute(
        select(Place.id, Place.name, func.count(AnalyticsEvent.id).label("searches"))
        .join(AnalyticsEvent, AnalyticsEvent.place_id == Place.id)
        .where(AnalyticsEvent.event_type == "place_search")
        .group_by(Place.id, Place.name)
        .order_by(func.count(AnalyticsEvent.id).desc(), Place.name.asc())
        .limit(10)
    ).all()
    return [
        RecentPlaceOut(place_id=row.id, name=row.name, searches=row.searches)
        for row in rows
    ]

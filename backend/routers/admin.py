"""Token-protected CRUD for catalogue, closures and reports."""

from __future__ import annotations

from math import hypot

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.auth import require_admin
from backend.db import get_db
from backend.models import (
    Category,
    Closure,
    GraphEdge,
    GraphNode,
    Place,
    PlaceAlias,
    Report,
)
from backend.schemas import (
    AliasCreate,
    AliasRecordOut,
    AliasUpdate,
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ClosureCreate,
    ClosureOut,
    ClosureUpdate,
    DeletedOut,
    PlaceCreate,
    PlaceSummary,
    PlaceUpdate,
    ReportOut,
    ReportStatusUpdate,
    place_summary,
)
from backend.services.router import edge_key
from backend.services.search import normalise

# Same local projection as assets/data.js (metres east/north of campus origin).
ORIGIN_LAT = -12.054
ORIGIN_LNG = -77.087
METRES_PER_DEG_LAT = 110600
METRES_PER_DEG_LNG = 108900

router = APIRouter(
    prefix="/api/admin",
    tags=["admin"],
    dependencies=[Depends(require_admin)],
)


def _missing(entity: str) -> HTTPException:
    """Build a 404 for a missing administrative resource."""
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{entity} not found")


def _conflict(entity: str) -> HTTPException:
    """Build a 409 for a duplicate administrative resource."""
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"{entity} already exists")


def _check_category(db: Session, category_id: str | None) -> None:
    """Reject a category reference that does not exist."""

    if category_id is not None and db.get(Category, category_id) is None:
        raise _missing("Category")


def _check_unique_place_name(
    db: Session, normalized_name: str, exclude_id: str | None = None
) -> None:
    """Reject another place with the same folded name (409, not 500)."""

    statement = select(Place.id).where(Place.normalized_name == normalized_name)
    if exclude_id is not None:
        statement = statement.where(Place.id != exclude_id)
    if db.scalar(statement) is not None:
        raise _conflict("Place name")


def _local_xy(lat: float, lng: float) -> tuple[float, float]:
    """Project geographic coordinates with assets/data.js's campus transform."""

    return (
        (lng - ORIGIN_LNG) * METRES_PER_DEG_LNG,
        (ORIGIN_LAT - lat) * METRES_PER_DEG_LAT,
    )


def _nearest_node(db: Session, x: float, y: float, exclude_id: str) -> GraphNode | None:
    """Find the closest node that touches at least one non-stair edge."""

    non_stair = {
        endpoint
        for edge in db.scalars(select(GraphEdge)).all()
        if not edge.stairs
        for endpoint in (edge.from_node, edge.to_node)
    }
    nodes = [
        node
        for node in db.scalars(select(GraphNode)).all()
        if node.id != exclude_id
    ]
    candidates = [node for node in nodes if node.id in non_stair] or nodes
    if not candidates:
        return None
    return min(candidates, key=lambda node: hypot(node.x - x, node.y - y))


def _ensure_routable_node(db: Session, place: Place) -> None:
    """Give a new place a node and one access edge to the nearest safe node."""

    if db.get(GraphNode, place.id) is not None:
        return
    x, y = _local_xy(place.lat, place.lng)
    db.add(
        GraphNode(
            id=place.id,
            place_id=place.id,
            x=x,
            y=y,
            label=place.name,
            is_poi=True,
        )
    )
    db.flush()
    target = _nearest_node(db, x, y, place.id)
    if target is None:
        return
    key = edge_key(place.id, target.id)
    if db.get(GraphEdge, key) is None:
        db.add(
            GraphEdge(
                id=key,
                from_node=target.id,
                to_node=place.id,
                distance_m=hypot(x - target.x, y - target.y),
                stairs=False,
                work=False,
                kind="access",
            )
        )


def _sync_node_position(db: Session, place: Place) -> None:
    """Keep an edited place's graph node and generated access edge in step."""

    node = db.get(GraphNode, place.id)
    if node is None or place.lat is None or place.lng is None:
        return
    x, y = _local_xy(place.lat, place.lng)
    node.x, node.y = x, y
    edge = db.scalar(
        select(GraphEdge).where(
            GraphEdge.kind == "access",
            or_(
                GraphEdge.from_node == place.id,
                GraphEdge.to_node == place.id,
            ),
        )
    )
    if edge is None:
        return
    target_id = edge.to_node if edge.from_node == place.id else edge.from_node
    target = db.get(GraphNode, target_id)
    if target is not None:
        edge.distance_m = hypot(x - target.x, y - target.y)


# Places -------------------------------------------------------------------


@router.get("/places", response_model=list[PlaceSummary])
def admin_places(db: Session = Depends(get_db)) -> list[PlaceSummary]:
    """List all places, including inactive ones."""

    rows = db.scalars(select(Place).order_by(Place.id)).all()
    return [place_summary(row) for row in rows]


@router.post("/places", response_model=PlaceSummary, status_code=status.HTTP_201_CREATED)
def admin_create_place(payload: PlaceCreate, db: Session = Depends(get_db)) -> PlaceSummary:
    """Create a place record with a normalised search name."""

    if db.get(Place, payload.id) is not None:
        raise _conflict("Place")
    _check_category(db, payload.category_id)

    values = payload.model_dump()
    values["normalized_name"] = normalise(values["name"])
    _check_unique_place_name(db, values["normalized_name"])

    place = Place(**values)
    db.add(place)
    try:
        db.flush()
        _ensure_routable_node(db, place)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _conflict("Place name or graph node") from None
    db.refresh(place)
    return place_summary(place)


@router.patch("/places/{place_id}", response_model=PlaceSummary)
def admin_update_place(
    place_id: str, payload: PlaceUpdate, db: Session = Depends(get_db)
) -> PlaceSummary:
    """Apply a partial place edit, refreshing the normalised name if needed."""

    place = db.get(Place, place_id)
    if place is None:
        raise _missing("Place")

    values = payload.model_dump(exclude_unset=True)
    if "name" in values:
        values["normalized_name"] = normalise(values["name"])
        _check_unique_place_name(db, values["normalized_name"], exclude_id=place.id)
    if "category_id" in values:
        _check_category(db, values["category_id"])
    for field, value in values.items():
        setattr(place, field, value)
    _sync_node_position(db, place)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _conflict("Place name") from None
    db.refresh(place)
    return place_summary(place)


@router.delete("/places/{place_id}", response_model=DeletedOut)
def admin_delete_place(place_id: str, db: Session = Depends(get_db)) -> DeletedOut:
    """Delete a place and detach any graph node that pointed at it."""

    place = db.get(Place, place_id)
    if place is None:
        raise _missing("Place")
    for alias in db.scalars(
        select(PlaceAlias).where(PlaceAlias.place_id == place_id)
    ).all():
        db.delete(alias)
    for node in db.scalars(
        select(GraphNode).where(GraphNode.place_id == place_id)
    ).all():
        node.place_id = None
        node.label = node.label or place.name
    db.delete(place)
    db.commit()
    return DeletedOut(deleted=True)


# Aliases ------------------------------------------------------------------


@router.get("/aliases", response_model=list[AliasRecordOut])
def admin_aliases(db: Session = Depends(get_db)) -> list[AliasRecordOut]:
    """List every alias, grouped by place ID."""

    return list(
        db.scalars(
            select(PlaceAlias).order_by(PlaceAlias.place_id, PlaceAlias.normalized_alias)
        ).all()
    )


@router.post(
    "/places/{place_id}/aliases",
    response_model=AliasRecordOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_alias(
    place_id: str, payload: AliasCreate, db: Session = Depends(get_db)
) -> PlaceAlias:
    """Add an alias to an existing place."""

    if db.get(Place, place_id) is None:
        raise _missing("Place")
    normalized = normalise(payload.alias)
    duplicate = db.scalar(
        select(PlaceAlias.id).where(
            PlaceAlias.place_id == place_id,
            PlaceAlias.normalized_alias == normalized,
        )
    )
    if duplicate is not None:
        raise _conflict("Alias")
    alias = PlaceAlias(
        place_id=place_id,
        alias=payload.alias,
        normalized_alias=normalized,
        kind=payload.kind,
    )
    db.add(alias)
    db.commit()
    db.refresh(alias)
    return alias


@router.patch("/aliases/{alias_id}", response_model=AliasRecordOut)
def admin_update_alias(
    alias_id: int, payload: AliasUpdate, db: Session = Depends(get_db)
) -> PlaceAlias:
    """Edit an alias label or kind."""

    alias = db.get(PlaceAlias, alias_id)
    if alias is None:
        raise _missing("Alias")
    values = payload.model_dump(exclude_unset=True)
    if "alias" in values:
        normalized = normalise(values["alias"])
        duplicate = db.scalar(
            select(PlaceAlias.id).where(
                PlaceAlias.place_id == alias.place_id,
                PlaceAlias.normalized_alias == normalized,
                PlaceAlias.id != alias_id,
            )
        )
        if duplicate is not None:
            raise _conflict("Alias")
        alias.normalized_alias = normalized
    for field, value in values.items():
        setattr(alias, field, value)
    db.commit()
    db.refresh(alias)
    return alias


@router.delete("/aliases/{alias_id}", response_model=DeletedOut)
def admin_delete_alias(alias_id: int, db: Session = Depends(get_db)) -> DeletedOut:
    """Delete an alias."""

    alias = db.get(PlaceAlias, alias_id)
    if alias is None:
        raise _missing("Alias")
    db.delete(alias)
    db.commit()
    return DeletedOut(deleted=True)


# Categories ---------------------------------------------------------------


@router.get("/categories", response_model=list[CategoryOut])
def admin_categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    """List categories in display order."""

    return list(
        db.scalars(
            select(Category).order_by(Category.sort_order, Category.name)
        ).all()
    )


@router.post(
    "/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED
)
def admin_create_category(
    payload: CategoryCreate, db: Session = Depends(get_db)
) -> Category:
    """Create a category."""

    if db.get(Category, payload.id) is not None:
        raise _conflict("Category")
    if db.scalar(select(Category.id).where(Category.slug == payload.slug)) is not None:
        raise _conflict("Category slug")
    if payload.parent_id is not None and db.get(Category, payload.parent_id) is None:
        raise _missing("Parent category")
    category = Category(**payload.model_dump())
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def admin_update_category(
    category_id: str, payload: CategoryUpdate, db: Session = Depends(get_db)
) -> Category:
    """Apply a partial category edit."""

    category = db.get(Category, category_id)
    if category is None:
        raise _missing("Category")
    values = payload.model_dump(exclude_unset=True)
    if "slug" in values:
        duplicate = db.scalar(
            select(Category.id).where(
                Category.slug == values["slug"], Category.id != category_id
            )
        )
        if duplicate is not None:
            raise _conflict("Category slug")
    if values.get("parent_id") == category_id:
        raise HTTPException(
            status_code=422,
            detail="A category cannot be its own parent",
        )
    if "parent_id" in values:
        _check_category(db, values["parent_id"])
    for field, value in values.items():
        setattr(category, field, value)
    db.commit()
    db.refresh(category)
    return category


@router.delete("/categories/{category_id}", response_model=DeletedOut)
def admin_delete_category(
    category_id: str, db: Session = Depends(get_db)
) -> DeletedOut:
    """Delete a category, clearing its references first."""

    category = db.get(Category, category_id)
    if category is None:
        raise _missing("Category")
    for place in db.scalars(
        select(Place).where(Place.category_id == category_id)
    ).all():
        place.category_id = None
    for child in db.scalars(
        select(Category).where(Category.parent_id == category_id)
    ).all():
        child.parent_id = None
    db.delete(category)
    db.commit()
    return DeletedOut(deleted=True)


# Closures -----------------------------------------------------------------


@router.get("/closures", response_model=list[ClosureOut])
def admin_closures(db: Session = Depends(get_db)) -> list[Closure]:
    """List authoritative closures maintained by administrators."""

    return list(db.scalars(select(Closure).order_by(Closure.id)).all())


@router.post(
    "/closures", response_model=ClosureOut, status_code=status.HTTP_201_CREATED
)
def admin_create_closure(
    payload: ClosureCreate, db: Session = Depends(get_db)
) -> Closure:
    """Create a real closure; route-request what-ifs never use this endpoint."""

    if db.get(GraphEdge, payload.edge_id) is None:
        raise _missing("Graph edge")
    closure = Closure(
        edge_id=payload.edge_id,
        reason=payload.reason,
        active_since=payload.active_since,
        active_until=payload.active_until,
    )
    db.add(closure)
    db.commit()
    db.refresh(closure)
    return closure


@router.patch("/closures/{closure_id}", response_model=ClosureOut)
def admin_update_closure(
    closure_id: int, payload: ClosureUpdate, db: Session = Depends(get_db)
) -> Closure:
    """Edit a closure reason or validity window."""

    closure = db.get(Closure, closure_id)
    if closure is None:
        raise _missing("Closure")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(closure, field, value)
    db.commit()
    db.refresh(closure)
    return closure


@router.delete("/closures/{closure_id}", response_model=DeletedOut)
def admin_delete_closure(
    closure_id: int, db: Session = Depends(get_db)
) -> DeletedOut:
    """Remove an authoritative closure."""

    closure = db.get(Closure, closure_id)
    if closure is None:
        raise _missing("Closure")
    db.delete(closure)
    db.commit()
    return DeletedOut(deleted=True)


# Reports ------------------------------------------------------------------


@router.get("/reports", response_model=list[ReportOut])
def admin_reports(db: Session = Depends(get_db)) -> list[Report]:
    """List anonymous community reports for moderation."""

    return list(
        db.scalars(select(Report).order_by(Report.created_at.desc(), Report.id.desc())).all()
    )


@router.patch("/reports/{report_id}", response_model=ReportOut)
def admin_update_report(
    report_id: int, payload: ReportStatusUpdate, db: Session = Depends(get_db)
) -> Report:
    """Move an anonymous report to another workflow status."""

    report = db.get(Report, report_id)
    if report is None:
        raise _missing("Report")
    report.status = payload.status
    db.commit()
    db.refresh(report)
    return report

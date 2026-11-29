"""Pydantic request and response models for the RutaSM HTTP API."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Mode = Literal["fast", "short", "accessible"]
Profile = Literal["standard", "reduced", "wheelchair"]
AliasKind = Literal["formal", "student", "old"]
ReportType = Literal["obstacle", "closure", "lighting", "signage", "other"]
ReportStatus = Literal["open", "in_progress", "resolved"]

ShortText = Annotated[str, Field(min_length=1, max_length=200)]
Identifier = Annotated[str, Field(min_length=1, max_length=64)]


class HealthOut(BaseModel):
    """Liveness and database connectivity snapshot."""

    status: str
    database: str
    service: str


class PublicConfigOut(BaseModel):
    """Safe browser bootstrap values; the strict shape blocks secret leakage."""

    supabase_url: str
    publishable_key: str
    storage_bucket: str


class CategoryOut(BaseModel):
    """Category record with its active-place count."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    slug: str
    icon: str | None = None
    parent_id: str | None = None
    sort_order: int = 0
    place_count: int = 0


class AliasOut(BaseModel):
    """Student or formal alias shown on a place sheet."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    alias: str
    kind: str

    @classmethod
    def from_orm_alias(cls, alias: Any) -> AliasOut:
        """Build a response from a PlaceAlias row."""
        return cls(id=alias.id, alias=alias.alias, kind=alias.kind)


class PlaceSummary(BaseModel):
    """Compact place card used by search and admin lists."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    short_name: str | None = None
    category_id: str | None = None
    category_name: str | None = None
    building: str | None = None
    floor: str | None = None
    lat: float | None = None
    lng: float | None = None
    icon: str | None = None
    photo_url: str | None = None
    verified: bool = False
    active: bool = True


class PlaceDetail(PlaceSummary):
    """Full place sheet, including aliases and the approximation notice."""

    normalized_name: str | None = None
    description: str | None = None
    hours: str | None = None
    approximate_location: bool = True
    aliases: list[AliasOut] = Field(default_factory=list)


class StepOut(BaseModel):
    """Spanish turn-by-turn instruction produced by the routing engine."""

    text: str
    from_: int = Field(alias="from")
    to: int
    distance: float
    icon: str

    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)


class RouteRequest(BaseModel):
    """Route payload; ``from`` and ``to`` accept place or graph node IDs."""

    model_config = ConfigDict(populate_by_name=True)

    origin: Identifier = Field(alias="from")
    destination: Identifier = Field(alias="to")
    mode: Mode = "fast"
    profile: Profile = "standard"
    via: list[Identifier] = Field(default_factory=list, max_length=6)
    closures: list[ShortText] = Field(default_factory=list, max_length=64)


class RouteResponse(BaseModel):
    """Computed route with statistics and Spanish instructions."""

    path: list[str]
    order: list[str]
    itinerary: list[str]
    mode: Mode
    profile: Profile
    cost: float
    distance: float
    duration: float
    minutes: int
    stairs: int
    explored: int
    steps: list[StepOut]


class RecentPlaceOut(BaseModel):
    """Anonymous aggregate of place searches."""

    place_id: str
    name: str
    searches: int


class ReportCreate(BaseModel):
    """Anonymous issue report; no personal fields are accepted."""

    place_id: Identifier | None = None
    node_id: Identifier | None = None
    type: ReportType = "other"
    detail: Annotated[str, Field(min_length=1, max_length=1000)]

    @model_validator(mode="after")
    def require_location(self) -> ReportCreate:
        """Require a place or node so the report can be acted on."""
        if self.place_id is None and self.node_id is None:
            raise ValueError("place_id or node_id is required")
        return self


class ReportOut(BaseModel):
    """Stored issue report."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    place_id: str | None = None
    node_id: str | None = None
    type: str
    detail: str
    status: str
    created_at: datetime


class ReportStatusUpdate(BaseModel):
    """Administrative change of a report's workflow status."""

    status: ReportStatus


class _StrictUpdate(BaseModel):
    """Base for partial updates that reject explicit nulls on required columns."""

    _NON_NULL_FIELDS: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="before")
    @classmethod
    def reject_explicit_nulls(cls, data: Any) -> Any:
        """Treat an explicit null on a non-nullable field as invalid input."""
        if isinstance(data, dict):
            for field in cls._NON_NULL_FIELDS:
                if field in data and data[field] is None:
                    raise ValueError(f"{field} cannot be null")
        return data


class PlaceCreate(BaseModel):
    """Administrative creation of a place record.

    Latitude and longitude are required so the new place gets a graph node.
    """

    id: Identifier
    name: ShortText
    short_name: str | None = None
    category_id: Identifier | None = None
    lat: float
    lng: float
    building: str | None = None
    floor: str | None = None
    description: str | None = None
    hours: str | None = None
    icon: str | None = None
    photo_url: str | None = None
    verified: bool = False
    active: bool = True


class PlaceUpdate(_StrictUpdate):
    """Partial administrative edit; unset fields are left untouched."""

    _NON_NULL_FIELDS = frozenset({"name", "verified", "active"})

    name: ShortText | None = None
    short_name: str | None = None
    category_id: Identifier | None = None
    lat: float | None = None
    lng: float | None = None
    building: str | None = None
    floor: str | None = None
    description: str | None = None
    hours: str | None = None
    icon: str | None = None
    photo_url: str | None = None
    verified: bool | None = None
    active: bool | None = None


class AliasRecordOut(BaseModel):
    """Administrative alias record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    place_id: str
    alias: str
    normalized_alias: str
    kind: str


class AliasCreate(BaseModel):
    """New alias for an existing place."""

    alias: ShortText
    kind: AliasKind = "student"


class AliasUpdate(_StrictUpdate):
    """Partial alias edit."""

    _NON_NULL_FIELDS = frozenset({"alias", "kind"})

    alias: ShortText | None = None
    kind: AliasKind | None = None


class CategoryCreate(BaseModel):
    """New category."""

    id: Identifier
    name: ShortText
    slug: Identifier
    icon: str | None = None
    parent_id: Identifier | None = None
    sort_order: int = 0


class CategoryUpdate(_StrictUpdate):
    """Partial category edit."""

    _NON_NULL_FIELDS = frozenset({"name", "slug", "sort_order"})

    name: ShortText | None = None
    slug: Identifier | None = None
    icon: str | None = None
    parent_id: Identifier | None = None
    sort_order: int | None = None


class ClosureCreate(BaseModel):
    """Real closure maintained by an administrator (never a what-if request)."""

    edge_id: ShortText
    reason: str | None = None
    active_since: datetime | None = None
    active_until: datetime | None = None


class ClosureUpdate(_StrictUpdate):
    """Partial closure edit; null values only clear the optional bound."""

    _NON_NULL_FIELDS = frozenset({"active_since"})

    reason: str | None = None
    active_since: datetime | None = None
    active_until: datetime | None = None


class ClosureOut(BaseModel):
    """Stored closure record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    edge_id: str
    reason: str | None = None
    active_since: datetime
    active_until: datetime | None = None


class DeletedOut(BaseModel):
    """Confirmation of a successful administrative deletion."""

    deleted: bool


def place_summary(place: Any) -> PlaceSummary:
    """Convert an ORM Place row into a compact API response."""
    category = getattr(place, "category", None)
    return PlaceSummary(
        id=place.id,
        name=place.name,
        short_name=place.short_name,
        category_id=place.category_id,
        category_name=category.name if category else None,
        building=place.building,
        floor=place.floor,
        lat=place.lat,
        lng=place.lng,
        icon=place.icon,
        photo_url=place.photo_url,
        verified=place.verified,
        active=place.active,
    )


def place_detail(place: Any) -> PlaceDetail:
    """Convert an ORM Place row into a full place-sheet response."""
    return PlaceDetail(
        **place_summary(place).model_dump(),
        normalized_name=place.normalized_name,
        description=place.description,
        hours=place.hours,
        approximate_location=not place.verified,
        aliases=[AliasOut.from_orm_alias(alias) for alias in place.aliases],
    )

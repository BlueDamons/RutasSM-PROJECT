"""Public route computation endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models import AnalyticsEvent
from backend.schemas import RouteRequest, RouteResponse, StepOut
from backend.services.router import build_steps, find_route

router = APIRouter(prefix="/api", tags=["routes"])


def _duration_bucket(minutes: int) -> str:
    """Coarse anonymous bucket recorded with a route computation."""

    if minutes < 5:
        return "under-5"
    if minutes < 10:
        return "5-10"
    return "over-10"


@router.post("/routes", response_model=RouteResponse)
def route(payload: RouteRequest, db: Session = Depends(get_db)) -> RouteResponse:
    """Compute an optimal route; what-if closures are never written to SQL."""

    result = find_route(
        db,
        payload.origin,
        payload.destination,
        mode=payload.mode,
        profile=payload.profile,
        via=payload.via,
        closures=payload.closures,
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Route not found"
        )

    steps = [StepOut(**step) for step in build_steps(result.path, db)]
    db.add(
        AnalyticsEvent(
            event_type="route_computed",
            mode=payload.mode,
            duration_bucket=_duration_bucket(result.minutes),
        )
    )
    db.commit()

    return RouteResponse(
        path=result.path,
        order=result.order,
        itinerary=result.itinerary,
        mode=payload.mode,
        profile=payload.profile,
        cost=result.cost,
        distance=result.distance,
        duration=result.duration,
        minutes=result.minutes,
        stairs=result.stairs,
        explored=result.explored,
        steps=steps,
    )

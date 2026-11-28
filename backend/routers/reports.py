"""Anonymous community issue reports."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models import GraphNode, Place, Report
from backend.schemas import ReportCreate, ReportOut

router = APIRouter(prefix="/api", tags=["reports"])


@router.post("/reports", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def create_report(payload: ReportCreate, db: Session = Depends(get_db)) -> Report:
    """Store a report with no personal or identifying fields."""

    if payload.place_id is not None and db.get(Place, payload.place_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Place not found"
        )
    if payload.node_id is not None and db.get(GraphNode, payload.node_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Graph node not found"
        )

    report = Report(
        place_id=payload.place_id,
        node_id=payload.node_id,
        type=payload.type,
        detail=payload.detail,
        status="open",
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report

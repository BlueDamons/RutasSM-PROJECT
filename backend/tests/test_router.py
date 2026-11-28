"""Python routing engine contract tests on a seeded SQLite graph."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.models import Base, Closure
from backend.seed import seed_database
from backend.services.router import (
    dijkstra_reference,
    find_route,
)


@pytest.fixture
def session():
    """Provide an isolated in-memory database seeded for each routing test."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        seed_database(db)
        yield db
    engine.dispose()


def test_astar_matches_dijkstra_for_all_modes(session):
    for mode in ("fast", "short", "accessible"):
        a = find_route(session, "g1", "zul", mode=mode)
        d = dijkstra_reference(session, "g1", "zul", mode=mode)
        assert abs(a.cost - d.cost) < 1e-6


def test_accessible_and_reduced_profiles_avoid_stairs(session):
    for opts in ({"mode": "accessible"}, {"profile": "reduced"}, {"profile": "wheelchair"}):
        route = find_route(session, "g1", "ind", **opts)
        assert route.stairs == 0


def test_what_if_closure_changes_route_without_database_writes(session):
    before = session.query(Closure).count()
    open_route = find_route(session, "pk", "g2", mode="short")
    closed = find_route(session, "pk", "g2", mode="short", closures=("pk|js",))
    assert closed.cost >= open_route.cost
    assert session.query(Closure).count() == before


def test_informal_place_is_routable_and_via_order_optimized(session):
    assert find_route(session, "mat", "tubos") is not None
    r = find_route(session, "g1", "zul", via=("edu", "mat"))
    assert len(r.order) == 2


def _add_closure(session, edge_id, *, since=None, until=None):
    """Store a closure with explicit UTC validity bounds."""

    session.add(Closure(edge_id=edge_id, active_since=since, active_until=until))
    session.flush()


def test_expired_database_closure_is_ignored(session):
    now = datetime.now(timezone.utc)
    expected = find_route(session, "g1", "zul")
    _add_closure(
        session, "am|g1",
        since=now - timedelta(hours=2),
        until=now - timedelta(minutes=1),
    )

    route = find_route(session, "g1", "zul")
    assert route is not None
    assert route.path == expected.path
    assert route.cost == expected.cost


def test_future_database_closure_is_ignored(session):
    now = datetime.now(timezone.utc)
    _add_closure(session, "am|g1", since=now + timedelta(hours=1))

    assert find_route(session, "g1", "zul") is not None


def test_open_ended_database_closure_applies(session):
    now = datetime.now(timezone.utc)
    _add_closure(session, "am|g1", since=now - timedelta(minutes=1))

    assert find_route(session, "g1", "zul") is None


def test_request_what_if_closure_applies_without_persistence(session):
    before = session.query(Closure).count()
    open_route = find_route(session, "mat", "ind", mode="short")
    closed = find_route(session, "mat", "ind", mode="short", closures=("ac_fis|mat",))

    assert closed.cost > open_route.cost
    assert session.query(Closure).count() == before

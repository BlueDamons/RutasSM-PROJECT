"""Idempotency and routing-target checks for the RutaSM campus seed."""

import unicodedata

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.db import connect_args_for_url
from backend.models import Base, GraphEdge, GraphNode, Place, PlaceAlias
from backend.seed import load_seed, seed_database


@pytest.fixture
def session():
    """Provide an isolated in-memory database for each seed test."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        yield db


SEED = load_seed()
DATASET_PLACES = [place for place in SEED["places"] if place["source"] == "dataset"]
NEW_PLACES = [place for place in SEED["places"] if place["source"] == "new"]
DECANATO_PLACES = [place for place in SEED["places"] if place["id"].startswith("decanato_")]
DATASET_BY_ID = {place["id"]: place for place in DATASET_PLACES}
VERIFIED_FACULTIES = [
    place for place in DATASET_PLACES
    if place["verified"] and place["category_id"] == "facultades"
]
NON_FACULTY_VERIFIED = [
    place for place in DATASET_PLACES
    if place["verified"] and place["category_id"] != "facultades"
]
PLACE_IDS = {place["id"] for place in SEED["places"]}
REQUIRED_ALIASES = {"tubos", "los tubos", "bosque de letras", "bienestar", "decanato"}

EXPECTED_PLACES = len(SEED["places"])
EXPECTED_ALIASES = len(SEED["aliases"])
EXPECTED_NODES = len(SEED["nodes"])
EXPECTED_EDGES = len(SEED["edges"])


def _fold(value: str) -> str:
    """Apply the same accent folding as the browser dataset's normalise()."""
    return "".join(
        char for char in unicodedata.normalize("NFD", value)
        if unicodedata.category(char) != "Mn"
    ).lower()


def _is_normalized(value: str) -> bool:
    """Return True for accent-free lowercase text."""
    return value == _fold(value)


def test_pooler_connect_args_disable_prepared_statements():
    """The Supabase transaction pooler cannot share psycopg prepared statements."""
    for driver in ("psycopg", "psycopg_async"):
        url = f"postgresql+{driver}://u:p@pooler.example:6543/d"
        assert connect_args_for_url(url) == {"prepare_threshold": None}
    assert connect_args_for_url("postgresql+psycopg2://u:p@pooler.example:6543/d") == {}
    assert connect_args_for_url("sqlite://") == {}


def test_seed_definition_uses_derived_counts():
    """Decanatos belong only to verified faculties; all text is normalised."""
    assert len(DATASET_PLACES) == 37
    assert len(NEW_PLACES) == 3 + len(DECANATO_PLACES)
    assert len(DECANATO_PLACES) == len(VERIFIED_FACULTIES)

    faculty_ids = {place["id"] for place in VERIFIED_FACULTIES}
    for decanato in DECANATO_PLACES:
        assert decanato["id"] == f"decanato_{decanato['related_place_id']}"
        assert decanato["related_place_id"] in faculty_ids
    assert all(
        f"decanato_{place['id']}" not in PLACE_IDS for place in NON_FACULTY_VERIFIED
    )

    assert EXPECTED_PLACES == len(DATASET_PLACES) + len(NEW_PLACES)
    assert EXPECTED_ALIASES == len(SEED["aliases"])
    assert EXPECTED_NODES == len(SEED["nodes"])
    assert EXPECTED_EDGES == len(SEED["edges"])
    assert all(_is_normalized(place["normalized_name"]) for place in SEED["places"])

    normalized_aliases = {alias["normalized_alias"] for alias in SEED["aliases"]}
    assert REQUIRED_ALIASES <= normalized_aliases
    assert all(_is_normalized(alias) for alias in normalized_aliases)
    for decanato in DECANATO_PLACES:
        faculty = DATASET_BY_ID[decanato["related_place_id"]]
        qualified = _fold(f"decanato {faculty['short_name']}")
        own_aliases = [
            alias["normalized_alias"] for alias in SEED["aliases"]
            if alias["place_id"] == decanato["id"]
        ]
        assert "decanato" in own_aliases
        assert qualified in own_aliases


def test_seed_is_idempotent_and_links_informal_place(session):
    first = seed_database(session)
    second = seed_database(session)
    assert first.places == second.places == EXPECTED_PLACES
    assert first.aliases == second.aliases == EXPECTED_ALIASES
    assert first.nodes == second.nodes == EXPECTED_NODES
    assert first.edges == second.edges == EXPECTED_EDGES

    assert session.query(Place).count() == EXPECTED_PLACES
    assert session.query(PlaceAlias).count() == EXPECTED_ALIASES
    assert session.query(GraphNode).count() == EXPECTED_NODES
    assert session.query(GraphEdge).count() == EXPECTED_EDGES
    assert all(_is_normalized(place.normalized_name) for place in session.query(Place).all())
    assert REQUIRED_ALIASES <= {
        alias.normalized_alias for alias in session.query(PlaceAlias).all()
    }

    tubos = session.query(Place).filter_by(id="tubos").one()
    assert tubos.verified is False
    assert any(a.normalized_alias == "los tubos" for a in tubos.aliases)
    assert session.query(GraphNode).filter_by(id="tubos").one() is not None
    assert session.query(GraphEdge).filter_by(to_node="tubos").count() >= 1


def test_every_new_place_is_unverified_and_routable(session):
    seed_database(session)
    for place in NEW_PLACES:
        place_id = place["id"]
        stored = session.query(Place).filter_by(id=place_id).one()
        assert stored.verified is False
        assert session.query(GraphNode).filter_by(id=place_id).one() is not None
        access_edges = (
            session.query(GraphEdge)
            .filter_by(to_node=place_id, kind="access", stairs=False)
            .all()
        )
        assert access_edges, place_id


def test_reseed_preserves_admin_edits(session):
    """A repeat seed is additive: existing rows keep administrator changes."""
    seed_database(session)
    tubos = session.query(Place).filter_by(id="tubos").one()
    tubos.verified = True
    tubos.hours = "09:00-17:00"
    tubos.active = False
    alias = tubos.aliases[0]
    alias.kind = "old"
    session.flush()

    report = seed_database(session)
    session.expire_all()

    stored = session.query(Place).filter_by(id="tubos").one()
    assert stored.verified is True
    assert stored.hours == "09:00-17:00"
    assert stored.active is False
    assert any(a.kind == "old" for a in stored.aliases)
    assert report.places == EXPECTED_PLACES
    assert session.query(Place).count() == EXPECTED_PLACES
    assert session.query(PlaceAlias).count() == EXPECTED_ALIASES
    assert session.query(GraphNode).count() == EXPECTED_NODES
    assert session.query(GraphEdge).count() == EXPECTED_EDGES

"""Snapshot export contract tests on an isolated, seeded SQLite database."""

import json

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.export_snapshot import export_snapshot
from backend.models import Base
from backend.seed import load_seed, seed_database


@pytest.fixture
def session():
    """Provide an isolated in-memory database seeded for each snapshot test."""

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    try:
        with factory() as db:
            seed_database(db)
            yield db
    finally:
        engine.dispose()


def _read_snapshot(path):
    """Parse the generated ES module into a plain Python dictionary."""

    text = path.read_text(encoding="utf-8")
    prefix = "export const CAMPUS_SNAPSHOT = "
    suffix = ";\n"
    assert text.startswith(prefix)
    assert text.endswith(suffix)
    return text, json.loads(text[len(prefix):-len(suffix)])


def test_snapshot_contains_all_seeded_places_and_aliases(session, tmp_path):
    """The generated module exposes every seeded place, including informal aliases."""

    path = tmp_path / "campus-snapshot.js"
    count = export_snapshot(session, str(path))
    text = path.read_text(encoding="utf-8")

    assert count == len(load_seed()["places"])
    assert "export const CAMPUS_SNAPSHOT" in text
    assert "los tubos" in text


def test_snapshot_is_deterministic_and_covers_every_collection(session, tmp_path):
    """Repeated exports are byte-identical and preserve all five catalogues."""

    first = tmp_path / "first.js"
    second = tmp_path / "second.js"
    assert export_snapshot(session, str(first)) == export_snapshot(session, str(second))

    first_text, snapshot = _read_snapshot(first)
    assert first_text == second.read_text(encoding="utf-8")

    seed = load_seed()
    assert len(snapshot["places"]) == len(seed["places"])
    assert len(snapshot["aliases"]) == len(seed["aliases"])
    assert len(snapshot["categories"]) == len(seed["categories"])
    assert len(snapshot["nodes"]) == len(seed["nodes"])
    assert len(snapshot["edges"]) == len(seed["edges"])
    assert {place["id"] for place in snapshot["places"]} == {
        place["id"] for place in seed["places"]
    }
    assert any(
        alias["alias"] == "los tubos" and alias["place_id"] == "tubos"
        for alias in snapshot["aliases"]
    )


def test_snapshot_records_api_shapes_for_offline_fallback(session, tmp_path):
    """Snapshot fields match the public API responses consumed by the client."""

    path = tmp_path / "campus-snapshot.js"
    export_snapshot(session, str(path))
    _, snapshot = _read_snapshot(path)

    place = next(item for item in snapshot["places"] if item["id"] == "tubos")
    assert place["normalized_name"] == "los tubos"
    assert place["approximate_location"] is True
    expected_aliases = sorted(
        (
            {"id": alias["id"], "alias": alias["alias"], "kind": alias["kind"]}
            for alias in snapshot["aliases"]
            if alias["place_id"] == "tubos"
        ),
        key=lambda item: item["id"],
    )
    assert sorted(place["aliases"], key=lambda item: item["id"]) == expected_aliases
    assert all("place_count" in category for category in snapshot["categories"])
    assert all({"id", "x", "y", "label"} <= node.keys() for node in snapshot["nodes"])
    assert all(
        {"id", "from_node", "to_node", "distance_m", "stairs", "work", "kind"}
        <= edge.keys()
        for edge in snapshot["edges"]
    )

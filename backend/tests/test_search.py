"""Search service and place repository contract tests."""

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.models import Base, Category, Place, PlaceAlias
from backend.repository import get_place, list_categories
from backend.seed import load_seed, seed_database
from backend.services.search import normalise, search_places


@pytest.fixture
def session():
    """Provide an isolated in-memory database seeded for each search test."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    try:
        with factory() as db:
            seed_database(db)
            yield db
    finally:
        engine.dispose()


def _add_place(session, place_id, name, verified, aliases=()):
    """Add a competing place with folded name and aliases."""
    session.add(Place(
        id=place_id,
        name=name,
        normalized_name=normalise(name),
        verified=verified,
        active=True,
    ))
    session.flush()
    for alias in aliases:
        session.add(PlaceAlias(
            place_id=place_id,
            alias=alias,
            normalized_alias=normalise(alias),
            kind="student",
        ))
    session.flush()


def test_normalise_folds_accents_case_and_whitespace():
    assert normalise("  Á É Ì Ó Ú   \tBosque  ") == "a e i o u bosque"


def test_alias_search_is_accent_and_case_insensitive(session):
    assert "tubos" in [p.id for p in search_places(session, "LOS TUBOS")]
    assert "bosque_letras" in [p.id for p in search_places(session, "bosque de letras")]


def test_exact_normalised_match_beats_verified_partial_match(session):
    _add_place(session, "tubos_norte", "Tubos Norte", True, ("tubos norte",))
    results = search_places(session, "tubos")
    assert results[0].id == "tubos"
    assert "tubos_norte" in [p.id for p in results]


def test_verified_results_precede_unverified_then_sort_by_name(session):
    for place_id, name, verified in (
        ("zprueba_alfa", "Zprueba Alfa", False),
        ("zprueba_zeta", "Zprueba Zeta", True),
        ("zprueba_beta", "Zprueba Beta", True),
    ):
        _add_place(session, place_id, name, verified)
    assert [p.id for p in search_places(session, "zprueba")] == [
        "zprueba_beta", "zprueba_zeta", "zprueba_alfa"
    ]


def test_building_search_finds_place(session):
    _add_place(session, "sala_pruebas", "Sala de Pruebas", True)
    session.get(Place, "sala_pruebas").building = "Edificio de Ingeniería"
    session.flush()
    assert "sala_pruebas" in [p.id for p in search_places(session, "ingenieria")]


def test_search_deduplicates_places_with_multiple_matching_aliases(session):
    _add_place(session, "los_tubos_sur", "Los Tubos Sur", True,
               ("los tubos", "tubos sur"))
    ids = [p.id for p in search_places(session, "los tubos")]
    assert ids.count("tubos") == 1
    assert ids.count("los_tubos_sur") == 1
    assert len(ids) == len(set(ids))


def test_search_honours_limit(session):
    assert len(search_places(session, "", limit=5)) == 5
    assert search_places(session, "", limit=0) == []


def test_category_filter_accepts_name_or_slug_case_insensitively(session):
    for value in ("Servicios", "servicios", " SERVICES "):
        results = search_places(session, "", value)
        if value.strip().lower() == "services":
            assert results == []
        else:
            assert results
            assert all(p.category.name == "Servicios" for p in results)


def test_category_filter_folds_accented_stored_name(session):
    session.get(Category, "servicios").name = "Sérvicios"
    session.flush()
    results = search_places(session, "", "servicios")
    assert results
    assert all(p.category_id == "servicios" for p in results)


def test_list_categories_and_missing_place(session):
    categories = list_categories(session)
    assert {c.slug for c in categories} == {"facultades", "servicios", "accesos", "lugares"}
    assert all(isinstance(c, Category) for c in categories)
    assert get_place(session, "missing") is None
    assert get_place(session, "tubos").id == "tubos"


def test_empty_query_honours_limit_against_seeded_catalogue(session):
    """Counts come from the seed definition, not a hard-coded stale literal."""
    expected = len(load_seed()["places"])
    assert len(search_places(session, "", limit=expected)) == expected
    assert len(search_places(session, "")) == 40

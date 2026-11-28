"""Metadata checks for the RutaSM SQL models."""

from backend.models import Base
from migrations.geometry import include_object, is_migration_owned


def test_all_tables_declared():
    expected = {"categories", "places", "place_aliases", "graph_nodes",
                "graph_edges", "closures", "reports", "analytics_events", "admin_users"}
    assert expected <= set(Base.metadata.tables)


def test_edge_columns():
    columns = Base.metadata.tables["graph_edges"].columns
    assert {"distance_m", "stairs", "work", "kind"} <= set(columns.keys())


def test_autogenerate_filter_ignores_migration_owned_geometry():
    for name in ("ix_places_geom", "ix_graph_nodes_geom"):
        assert is_migration_owned(name, "index") is True
        assert include_object(None, name, "index", False, None) is False
    assert is_migration_owned("geom", "column") is True
    assert include_object(None, "geom", "column", True, None) is False
    assert is_migration_owned("spatial_ref_sys", "table") is True
    assert include_object(None, "spatial_ref_sys", "table", True, None) is False


def test_autogenerate_filter_keeps_orm_objects():
    assert include_object(None, "places", "table", False, None) is True
    assert include_object(None, "lat", "column", False, None) is True
    assert include_object(None, "ix_places_normalized_name", "index", False, None) is True

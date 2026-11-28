"""Autogenerate filter for migration-owned PostGIS objects.

The ``geom`` columns, their GIST indexes and PostGIS's ``spatial_ref_sys``
table are created by the migration/extension, not by the ORM metadata. This
filter keeps ``alembic revision --autogenerate`` from proposing their removal,
which would destroy spatial data.
"""

from typing import Any

MIGRATION_OWNED_TABLES = frozenset({"spatial_ref_sys"})
MIGRATION_OWNED_COLUMNS = frozenset({"geom"})
MIGRATION_OWNED_INDEXES = frozenset({"ix_places_geom", "ix_graph_nodes_geom"})


def is_migration_owned(name: str | None, type_: str) -> bool:
    """Return True for geometry objects owned exclusively by migrations."""
    if type_ == "table":
        return name in MIGRATION_OWNED_TABLES
    if type_ == "column":
        return name in MIGRATION_OWNED_COLUMNS
    if type_ == "index":
        return name in MIGRATION_OWNED_INDEXES
    return False


def include_object(
    obj: Any,
    name: str | None,
    type_: str,
    reflected: bool,
    compare_to: Any,
) -> bool:
    """Alembic ``include_object`` callback that protects spatial objects."""
    return not is_migration_owned(name, type_)

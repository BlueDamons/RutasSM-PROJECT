"""Initial RutaSM schema with PostGIS point columns.

Revision ID: 0001_initial
Revises: None
Create Date: 2026-11-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "0001_initial"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _postgis_name(name: str, extension_schema: str | None) -> str:
    """Qualify a PostGIS object when the extension lives outside ``public``."""
    if extension_schema and extension_schema != "public":
        return f'"{extension_schema}".{name}'
    return name


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")

    # Supabase sometimes installs PostGIS in a dedicated schema. Keep the
    # default search path untouched (public must stay first for the tables)
    # and qualify only the PostGIS type/functions instead.
    extension_schema: str | None = None
    if not context.is_offline_mode():
        extension_schema = op.get_bind().execute(
            sa.text(
                "SELECT n.nspname FROM pg_extension AS e "
                "JOIN pg_namespace AS n ON n.oid = e.extnamespace "
                "WHERE e.extname = 'postgis'"
            )
        ).scalar()
    geometry_type = _postgis_name("geometry", extension_schema)
    make_point = _postgis_name("ST_MakePoint", extension_schema)
    set_srid = _postgis_name("ST_SetSRID", extension_schema)

    op.create_table(
        "categories",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("slug", sa.String(64), nullable=False),
        sa.Column("icon", sa.String(16), nullable=True),
        sa.Column("parent_id", sa.String(64), sa.ForeignKey("categories.id"), nullable=True),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
        sa.UniqueConstraint("slug", name="uq_categories_slug"),
    )

    op.create_table(
        "places",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("normalized_name", sa.String(200), nullable=False),
        sa.Column("short_name", sa.String(120), nullable=True),
        sa.Column("category_id", sa.String(64), sa.ForeignKey("categories.id"), nullable=True),
        sa.Column("lat", sa.Float, nullable=True),
        sa.Column("lng", sa.Float, nullable=True),
        sa.Column("building", sa.String(120), nullable=True),
        sa.Column("floor", sa.String(40), nullable=True),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("hours", sa.String(200), nullable=True),
        sa.Column("icon", sa.String(16), nullable=True),
        sa.Column("photo_url", sa.String(500), nullable=True),
        sa.Column("verified", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("active", sa.Boolean, nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_places_normalized_name", "places", ["normalized_name"], unique=True)

    op.create_table(
        "place_aliases",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column(
            "place_id",
            sa.String(64),
            sa.ForeignKey("places.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("alias", sa.String(200), nullable=False),
        sa.Column("normalized_alias", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False, server_default="student"),
    )
    op.create_index(
        "ux_place_aliases_place_normalized_alias",
        "place_aliases",
        ["place_id", "normalized_alias"],
        unique=True,
    )

    op.create_table(
        "graph_nodes",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "place_id",
            sa.String(64),
            sa.ForeignKey("places.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("x", sa.Float, nullable=False),
        sa.Column("y", sa.Float, nullable=False),
        sa.Column("label", sa.String(200), nullable=True),
        sa.Column("is_poi", sa.Boolean, nullable=False, server_default=sa.false()),
    )

    op.create_table(
        "graph_edges",
        sa.Column("id", sa.String(129), primary_key=True),
        sa.Column(
            "from_node",
            sa.String(64),
            sa.ForeignKey("graph_nodes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "to_node",
            sa.String(64),
            sa.ForeignKey("graph_nodes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("distance_m", sa.Float, nullable=False),
        sa.Column("stairs", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("work", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("kind", sa.String(32), nullable=False, server_default="path"),
    )
    op.create_index("ix_graph_edges_from_node", "graph_edges", ["from_node"])
    op.create_index("ix_graph_edges_to_node", "graph_edges", ["to_node"])

    op.create_table(
        "closures",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column(
            "edge_id",
            sa.String(129),
            sa.ForeignKey("graph_edges.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("reason", sa.String(300), nullable=True),
        sa.Column("active_since", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("active_until", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "reports",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("place_id", sa.String(64), sa.ForeignKey("places.id", ondelete="SET NULL"), nullable=True),
        sa.Column("node_id", sa.String(64), sa.ForeignKey("graph_nodes.id", ondelete="SET NULL"), nullable=True),
        sa.Column("type", sa.String(64), nullable=False),
        sa.Column("detail", sa.Text, nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="open"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "analytics_events",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("place_id", sa.String(64), sa.ForeignKey("places.id", ondelete="SET NULL"), nullable=True),
        sa.Column("mode", sa.String(32), nullable=True),
        sa.Column("duration_bucket", sa.String(32), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "admin_users",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("username", sa.String(120), nullable=False),
        sa.Column("token_hash", sa.String(200), nullable=False),
        sa.Column("role", sa.String(32), nullable=False, server_default="admin"),
        sa.Column("active", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("username", name="uq_admin_users_username"),
    )

    # PostGIS columns stay outside the ORM; the application reads/writes lat/lng.
    op.execute(f"ALTER TABLE places ADD COLUMN geom {geometry_type}(Point, 4326)")
    op.execute(f"ALTER TABLE graph_nodes ADD COLUMN geom {geometry_type}(Point, 4326)")
    op.execute(
        f"UPDATE places SET geom = {set_srid}({make_point}(lng, lat), 4326) "
        "WHERE lat IS NOT NULL AND lng IS NOT NULL"
    )
    op.execute("CREATE INDEX ix_places_geom ON places USING GIST (geom)")
    op.execute("CREATE INDEX ix_graph_nodes_geom ON graph_nodes USING GIST (geom)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_graph_nodes_geom")
    op.execute("DROP INDEX IF EXISTS ix_places_geom")
    op.execute("ALTER TABLE graph_nodes DROP COLUMN IF EXISTS geom")
    op.execute("ALTER TABLE places DROP COLUMN IF EXISTS geom")

    op.drop_table("admin_users")
    op.drop_table("analytics_events")
    op.drop_table("reports")
    op.drop_table("closures")
    op.drop_index("ix_graph_edges_to_node", table_name="graph_edges")
    op.drop_index("ix_graph_edges_from_node", table_name="graph_edges")
    op.drop_table("graph_edges")
    op.drop_table("graph_nodes")
    op.drop_index("ux_place_aliases_place_normalized_alias", table_name="place_aliases")
    op.drop_table("place_aliases")
    op.drop_index("ix_places_normalized_name", table_name="places")
    op.drop_table("places")
    op.drop_table("categories")
    # The PostGIS extension is shared infrastructure and is intentionally kept.

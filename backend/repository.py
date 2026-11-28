"""Read-only repository for RutaSM catalogue lookups.

The public functions are implemented in :mod:`backend.services.search` and
re-exported here so API and service code can depend on a stable repository
surface.
"""

from backend.services.search import get_place, list_categories, normalise, search_places

__all__ = ["get_place", "list_categories", "normalise", "search_places"]

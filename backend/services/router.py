"""Pure pedestrian routing engine for the RutaSM campus graph.

The graph is read from SQL on every public call so administrator edits to nodes,
edges and closures take effect immediately. The algorithms mirror
``assets/router.js``: A* with an admissible straight-line heuristic, a
zero-heuristic Dijkstra reference, exact Held-Karp ordering of intermediate
stops, and Spanish turn-by-turn instructions.

For time-based modes an edge costs ``distance_m / speed + 20 s`` when it has
stairs; ``short`` minimises metres. Closures remove edges from the graph before
expansion and are never persisted by this module.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime, timezone
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from sqlalchemy import or_, select

from backend.models import Closure, GraphEdge, GraphNode
from backend.seed import load_seed

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

MODES = ("fast", "short", "accessible")
MODE_LABELS = {
    "fast": "Más rápida",
    "short": "Más corta",
    "accessible": "Accesible",
}
STAIRS_PENALTY_SECONDS = 20
MAX_WALKING_SPEED = 1.4
MAX_STOPS = 6


@dataclass(frozen=True, slots=True)
class Profile:
    """Walking speed and stair tolerance of a mobility profile."""

    label: str
    speed: float
    allows_stairs: bool


PROFILES = {
    "standard": Profile("Peatón estándar", 1.4, True),
    "reduced": Profile("Movilidad reducida", 1.05, False),
    "wheelchair": Profile("Silla de ruedas", 0.9, False),
}


@dataclass(frozen=True, slots=True)
class RouteResult:
    """Optimal route and the statistics needed by the API response."""

    path: list[str]
    cost: float
    order: list[str] = field(default_factory=list)
    itinerary: list[str] = field(default_factory=list)
    distance: float = 0.0
    duration: float = 0.0
    minutes: int = 0
    stairs: int = 0
    explored: int = 0


@dataclass(frozen=True, slots=True)
class _Node:
    x: float
    y: float
    name: str


@dataclass(frozen=True, slots=True)
class _Edge:
    a: str
    b: str
    distance: float
    stairs: bool
    work: bool
    kind: str
    id: str


@dataclass(frozen=True, slots=True)
class _SearchResult:
    path: list[str]
    cost: float
    explored: int


@dataclass(frozen=True, slots=True)
class _Graph:
    nodes: dict[str, _Node]
    adjacency: dict[str, tuple[tuple[str, _Edge], ...]]
    edges: dict[str, _Edge]


class MinHeap:
    """Binary min-heap ordered by (priority, tie), as in the JS engine."""

    __slots__ = ("items",)

    def __init__(self) -> None:
        self.items: list[tuple[float, float, str]] = []

    @property
    def size(self) -> int:
        return len(self.items)

    def push(self, priority: float, tie: float, value: str) -> None:
        item = (priority, tie, value)
        items = self.items
        items.append(item)
        index = len(items) - 1
        while index > 0:
            parent = (index - 1) // 2
            if not _is_before(item, items[parent]):
                break
            items[index] = items[parent]
            index = parent
        items[index] = item

    def pop(self) -> str:
        items = self.items
        root = items[0]
        last = items.pop()
        if items:
            items[0] = last
            index = 0
            while True:
                left = index * 2 + 1
                right = left + 1
                smallest = index
                if left < len(items) and _is_before(items[left], items[smallest]):
                    smallest = left
                if right < len(items) and _is_before(items[right], items[smallest]):
                    smallest = right
                if smallest == index:
                    break
                items[index], items[smallest] = items[smallest], items[index]
                index = smallest
        return root[2]


def _is_before(a: tuple[float, float, str], b: tuple[float, float, str]) -> bool:
    return a[0] < b[0] or (a[0] == b[0] and a[1] < b[1])


def edge_key(a: str, b: str) -> str:
    """Stable undirected edge key, matching ``edgeKey`` in ``assets/data.js``."""

    return "|".join(sorted((str(a), str(b))))


def _normalise_key(value: str) -> str:
    """Accept either endpoint order for a request or database closure key."""

    parts = str(value).split("|")
    if len(parts) == 2 and all(parts):
        return edge_key(parts[0].strip(), parts[1].strip())
    return str(value).strip()


def _profile_for(profile: str | Profile | None) -> Profile:
    if isinstance(profile, Profile):
        return profile
    if isinstance(profile, Mapping):
        return Profile(
            str(profile.get("label", "")),
            float(profile.get("speed", 1.4)),
            bool(profile.get("allowsStairs", profile.get("allows_stairs", True))),
        )
    return PROFILES.get(profile or "standard", PROFILES["standard"])


def _mode_for(mode: str | None) -> str:
    """Unknown modes fall back to time minimisation, as in the JS engine."""

    return mode if mode in MODES else "fast"


def speed_for(mode: str, profile: str | Profile | None) -> float:
    """Walking speed used for time-based weights (capped at 1 m/s in accessible mode)."""

    walking = _profile_for(profile).speed
    if _mode_for(mode) == "accessible":
        return min(1.0, walking)
    return walking


def is_edge_traversable(
    edge: _Edge,
    mode: str,
    profile: str | Profile | None,
    closed_keys: set[str],
) -> bool:
    """Return False for closed edges and for stair edges under mobility limits."""

    if edge.id in closed_keys or edge_key(edge.a, edge.b) in closed_keys:
        return False
    if edge.stairs and (_mode_for(mode) == "accessible" or not _profile_for(profile).allows_stairs):
        return False
    return True


def weight_for(edge: _Edge, mode: str, profile: str | Profile | None) -> float:
    """Cost of an edge for the selected mode and mobility profile."""

    if _mode_for(mode) == "short":
        return edge.distance
    return edge.distance / speed_for(mode, profile) + (
        STAIRS_PENALTY_SECONDS if edge.stairs else 0.0
    )


def time_for(edge: _Edge, profile: str | Profile | None) -> float:
    """Realistic crossing time used to report ``duration`` in distance mode."""

    return edge.distance / _profile_for(profile).speed + (
        STAIRS_PENALTY_SECONDS if edge.stairs else 0.0
    )


def _round_half_up(value: float) -> int:
    """Match JavaScript's ``Math.round`` (halves round towards +infinity)."""

    return math.floor(value + 0.5)


def _load_graph(session: Session) -> _Graph:
    """Read the complete graph from SQL, including node names for step text."""

    nodes = {
        row.id: _Node(float(row.x), float(row.y), row.label or row.id)
        for row in session.scalars(select(GraphNode))
    }
    adjacency: dict[str, list[tuple[str, _Edge]]] = {node_id: [] for node_id in nodes}
    edges: dict[str, _Edge] = {}
    for row in session.scalars(select(GraphEdge)):
        if row.from_node not in nodes or row.to_node not in nodes:
            continue
        edge = _Edge(
            row.from_node,
            row.to_node,
            float(row.distance_m),
            bool(row.stairs),
            bool(row.work),
            row.kind,
            row.id,
        )
        key = edge_key(edge.a, edge.b)
        edges[key] = edge
        adjacency[edge.a].append((edge.b, edge))
        adjacency[edge.b].append((edge.a, edge))
    return _Graph(
        nodes,
        {node_id: tuple(items) for node_id, items in adjacency.items()},
        edges,
    )


def _prepare(session: Session, closures: Iterable[str] = ()) -> tuple[_Graph, set[str]]:
    """Load the graph and combine active SQL closures with the what-if layer.

    Database closures apply only inside their validity window; a null
    ``active_since`` is already active and a null ``active_until`` is open-ended.
    Request closures are unconditional and are never written to the database.
    """

    graph = _load_graph(session)
    now = datetime.now(timezone.utc)
    active = select(Closure.edge_id).where(
        or_(Closure.active_since.is_(None), Closure.active_since <= now),
        or_(Closure.active_until.is_(None), Closure.active_until >= now),
    )
    closed = {_normalise_key(row) for row in session.scalars(active)}
    closed.update(_normalise_key(key) for key in closures)
    return graph, closed


def heuristic(node_id: str, destination_id: str, mode: str, graph: _Graph) -> float:
    """Straight-line lower bound, admissible for every supported mode."""

    a = graph.nodes[node_id]
    b = graph.nodes[destination_id]
    distance = math.hypot(a.x - b.x, a.y - b.y)
    return distance if _mode_for(mode) == "short" else distance / MAX_WALKING_SPEED


def _search(
    graph: _Graph,
    closed: set[str],
    from_id: str,
    to_id: str,
    mode: str,
    profile: str | Profile | None,
    use_heuristic: bool,
) -> _SearchResult | None:
    mode = _mode_for(mode)
    if from_id not in graph.nodes or to_id not in graph.nodes:
        return None
    if from_id == to_id:
        return _SearchResult([from_id], 0.0, 0)

    costs: dict[str, float] = {node_id: math.inf for node_id in graph.nodes}
    parents: dict[str, str] = {}
    visited: set[str] = set()
    open_set = MinHeap()
    costs[from_id] = 0.0
    start_tie = heuristic(from_id, to_id, mode, graph)
    open_set.push(start_tie if use_heuristic else 0.0, start_tie, from_id)
    explored = 0

    while open_set.size:
        node = open_set.pop()
        if node in visited:
            continue
        visited.add(node)
        explored += 1
        if node == to_id:
            path = [node]
            while path[0] in parents:
                path.insert(0, parents[path[0]])
            return _SearchResult(path, costs[node], explored)

        for neighbour, edge in graph.adjacency[node]:
            if neighbour in visited or not is_edge_traversable(edge, mode, profile, closed):
                continue
            candidate = costs[node] + weight_for(edge, mode, profile)
            if candidate < costs[neighbour]:
                costs[neighbour] = candidate
                parents[neighbour] = node
                tie = heuristic(neighbour, to_id, mode, graph)
                open_set.push(candidate + tie if use_heuristic else candidate, tie, neighbour)
    return None


def _with_stats(
    result: _SearchResult,
    mode: str,
    profile: str | Profile | None,
    graph: _Graph,
    *,
    order: Sequence[str] = (),
    itinerary: Sequence[str] | None = None,
) -> RouteResult:
    """Accumulate distance, duration, stair count and rounded minutes along a path."""

    mode = _mode_for(mode)
    distance = 0.0
    duration = 0.0
    stairs = 0
    for index, node_id in enumerate(result.path[:-1]):
        edge = graph.edges[edge_key(node_id, result.path[index + 1])]
        distance += edge.distance
        duration += time_for(edge, profile) if mode == "short" else weight_for(edge, mode, profile)
        if edge.stairs:
            stairs += 1
    return RouteResult(
        path=list(result.path),
        cost=float(result.cost),
        order=list(order),
        itinerary=list(itinerary if itinerary is not None else result.path),
        distance=distance,
        duration=duration,
        minutes=max(1, _round_half_up(duration / 60)),
        stairs=stairs,
        explored=result.explored,
    )


def _normalise_via(
    via: Iterable[str],
    from_id: str,
    to_id: str,
) -> list[str]:
    """Deduplicate stops, drop endpoints, and enforce the six-stop limit."""

    seen: set[str] = set()
    stops: list[str] = []
    for stop in via:
        if not stop or stop in (from_id, to_id) or stop in seen:
            continue
        seen.add(stop)
        stops.append(stop)
    return stops[:MAX_STOPS]


def _optimise_stops(
    session: Session,
    from_id: str,
    to_id: str,
    mode: str,
    profile: str | Profile | None,
    via: Iterable[str],
    closures: Iterable[str],
) -> RouteResult | None:
    """Exact Held-Karp ordering followed by A* legs over the chained itinerary."""

    stops = _normalise_via(via, from_id, to_id)
    if not stops:
        return None

    graph, closed = _prepare(session, closures)
    mode = _mode_for(mode)
    points = [from_id, *stops, to_id]
    count = len(stops)
    size = 1 << count
    infinity = math.inf
    matrix = [[infinity] * len(points) for _ in points]
    for i, start in enumerate(points):
        for j, end in enumerate(points):
            if i == j:
                matrix[i][j] = 0.0
                continue
            result = _search(graph, closed, start, end, mode, profile, False)
            if result is not None:
                matrix[i][j] = result.cost

    dp = [[infinity] * count for _ in range(size)]
    previous = [[-1] * count for _ in range(size)]
    for last in range(count):
        dp[1 << last][last] = matrix[0][last + 1]

    for mask in range(1, size):
        for last in range(count):
            if not (mask & (1 << last)) or not math.isfinite(dp[mask][last]):
                continue
            for next_index in range(count):
                if mask & (1 << next_index):
                    continue
                next_mask = mask | (1 << next_index)
                cost = dp[mask][last] + matrix[last + 1][next_index + 1]
                if cost < dp[next_mask][next_index]:
                    dp[next_mask][next_index] = cost
                    previous[next_mask][next_index] = last

    best_last = -1
    best_cost = infinity
    for last in range(count):
        total = dp[size - 1][last] + matrix[last + 1][count + 1]
        if total < best_cost:
            best_cost = total
            best_last = last
    if best_last < 0 or not math.isfinite(best_cost):
        return None

    reversed_order: list[str] = []
    mask = size - 1
    cursor = best_last
    while cursor >= 0:
        reversed_order.append(stops[cursor])
        previous_cursor = previous[mask][cursor]
        mask ^= 1 << cursor
        cursor = previous_cursor
    order = list(reversed(reversed_order))
    itinerary = [from_id, *order, to_id]

    path = [from_id]
    explored = 0
    for index, start in enumerate(itinerary[:-1]):
        leg = _search(graph, closed, start, itinerary[index + 1], mode, profile, True)
        if leg is None:
            return None
        path.extend(leg.path[1:])
        explored += leg.explored
    return _with_stats(
        _SearchResult(path, best_cost, explored),
        mode,
        profile,
        graph,
        order=order,
        itinerary=itinerary,
    )


def find_route(
    session: Session,
    from_id: str,
    to_id: str,
    *,
    mode: str = "fast",
    profile: str | Profile | None = "standard",
    via: Iterable[str] = (),
    closures: Iterable[str] = (),
) -> RouteResult | None:
    """Return the optimal route, optionally visiting ``via`` stops in any order.

    Closures from the ``closures`` table are authoritative; the ``closures``
    argument is an additive what-if layer and is never written to the database.
    """

    mode = _mode_for(mode)
    stops = _normalise_via(tuple(via), from_id, to_id)
    if stops:
        return _optimise_stops(session, from_id, to_id, mode, profile, stops, closures)

    graph, closed = _prepare(session, closures)
    result = _search(graph, closed, from_id, to_id, mode, profile, True)
    return _with_stats(result, mode, profile, graph) if result else None


def dijkstra_reference(
    session: Session,
    from_id: str,
    to_id: str,
    *,
    mode: str = "fast",
    profile: str | Profile | None = "standard",
    via: Iterable[str] = (),
    closures: Iterable[str] = (),
) -> RouteResult | None:
    """Reference search over the same graph with a zero heuristic."""

    mode = _mode_for(mode)
    stops = _normalise_via(tuple(via), from_id, to_id)
    if stops:
        return _optimise_stops(session, from_id, to_id, mode, profile, stops, closures)

    graph, closed = _prepare(session, closures)
    result = _search(graph, closed, from_id, to_id, mode, profile, False)
    return _with_stats(result, mode, profile, graph) if result else None


def _steps_graph(session: Session | None) -> _Graph:
    """Use SQL when a session is supplied; otherwise the identical seed graph."""

    if session is not None:
        return _load_graph(session)
    seed = load_seed()
    nodes = {
        row["id"]: _Node(float(row["x"]), float(row["y"]), row.get("label") or row["id"])
        for row in seed["nodes"]
    }
    adjacency: dict[str, list[tuple[str, _Edge]]] = {node_id: [] for node_id in nodes}
    edges: dict[str, _Edge] = {}
    for row in seed["edges"]:
        if row["from_node"] not in nodes or row["to_node"] not in nodes:
            continue
        edge = _Edge(
            row["from_node"],
            row["to_node"],
            float(row["distance_m"]),
            bool(row["stairs"]),
            bool(row["work"]),
            row["kind"],
            row["id"],
        )
        key = edge_key(edge.a, edge.b)
        edges[key] = edge
        adjacency[edge.a].append((edge.b, edge))
        adjacency[edge.b].append((edge.a, edge))
    return _Graph(nodes, {key: tuple(items) for key, items in adjacency.items()}, edges)


def build_steps(path: Sequence[str], session: Session | None = None) -> list[dict]:
    """Group a path into Spanish turn-by-turn instructions.

    ``session`` selects SQL-backed node names and edges; without it the seed
    definition is used so the function stays callable with just a path.
    """

    if not path:
        return []
    graph = _steps_graph(session)
    steps: list[dict] = []
    first_index = 0
    accumulated = 0.0
    action = "Sal y avanza"
    uses_stairs = False

    for index in range(len(path) - 1):
        edge = graph.edges[edge_key(path[index], path[index + 1])]
        accumulated += edge.distance
        uses_stairs = uses_stairs or edge.stairs
        is_last = index + 1 == len(path) - 1
        turn = 0.0
        if not is_last:
            a = graph.nodes[path[index]]
            b = graph.nodes[path[index + 1]]
            c = graph.nodes[path[index + 2]]
            incoming = (b.x - a.x, b.y - a.y)
            outgoing = (c.x - b.x, c.y - b.y)
            cross = incoming[0] * outgoing[1] - incoming[1] * outgoing[0]
            dot = incoming[0] * outgoing[0] + incoming[1] * outgoing[1]
            turn = math.degrees(math.atan2(cross, dot))

        if is_last or abs(turn) > 35:
            prefix = "Sube o baja las escaleras · " if uses_stairs else ""
            icon = "🪜" if uses_stairs else "➡️" if turn > 35 else "⬅️" if turn < -35 else "⬆️"
            steps.append({
                "text": f"{prefix}{action} {_round_half_up(accumulated)} m",
                "from": first_index,
                "to": index + 1,
                "distance": accumulated,
                "icon": icon,
            })
            first_index = index + 1
            accumulated = 0.0
            uses_stairs = False
            action = "Gira a la derecha y avanza" if turn > 0 else "Gira a la izquierda y avanza"

    destination = graph.nodes[path[-1]].name
    steps.append({
        "text": f"Llegaste: {destination}",
        "from": len(path) - 1,
        "to": len(path) - 1,
        "distance": 0,
        "icon": "🏁",
    })
    return steps


def demo_closure_keys(session: Session) -> list[str]:
    """Return the keys of edges flagged as temporary works in the database."""

    return [
        edge_key(row.from_node, row.to_node)
        for row in session.scalars(select(GraphEdge).where(GraphEdge.work.is_(True)))
    ]

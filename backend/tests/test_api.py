"""API contract tests on an isolated, seeded SQLite database."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.models import Base, Closure
from backend.seed import seed_database


@pytest.fixture
def session():
    """Provide one seeded in-memory database shared by the app and the test."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        seed_database(db)
        yield db
    engine.dispose()


@pytest.fixture
def client(session):
    """Serve the app with its database dependency bound to the test session."""
    from backend.app import app, get_db

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def test_public_routes(client):
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/places?q=tubos").json()[0]["id"] == "tubos"
    r = client.post("/api/routes", json={"from": "g1", "to": "zul", "mode": "fast"})
    assert r.status_code == 200 and r.json()["path"][0] == "g1"


def test_what_if_closures_are_not_persisted(client, session):
    before = session.query(Closure).count()
    client.post("/api/routes", json={"from": "pk", "to": "g2", "closures": ["pk|js"]})
    assert session.query(Closure).count() == before


def test_admin_requires_valid_token(client):
    assert client.patch("/api/admin/places/tubos", json={"verified": True}).status_code == 401


@pytest.fixture
def admin_client(session):
    """Serve admin endpoints with a bearer header and fake verifier."""
    from fastapi.testclient import TestClient

    from backend.app import app, get_db
    from backend.auth import get_token_verifier

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_token_verifier] = lambda: lambda token: {
        "sub": "test-admin",
        "aud": "authenticated",
    }
    try:
        with TestClient(
            app, headers={"Authorization": "Bearer test-token"}
        ) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def test_admin_page_and_openapi(client):
    assert client.get("/admin").status_code == 200
    assert client.get("/docs").status_code == 200
    assert "/api/routes" in client.get("/openapi.json").json()["paths"]


def test_categories_place_detail_and_recent(client):
    from backend.seed import load_seed

    expected = load_seed()
    categories = client.get("/api/categories")
    assert categories.status_code == 200
    assert {c["id"] for c in categories.json()} == {
        c["id"] for c in expected["categories"]
    }

    detail = client.get("/api/places/tubos")
    assert detail.status_code == 200
    body = detail.json()
    assert body["id"] == "tubos"
    assert body["approximate_location"] is True
    assert any(alias["alias"].lower() == "tubos" for alias in body["aliases"])

    client.get("/api/places?q=tubos")
    recent = client.get("/api/recent")
    assert recent.status_code == 200
    assert any(item["place_id"] == "tubos" for item in recent.json())


def test_route_with_via_and_spanish_steps(client):
    response = client.post(
        "/api/routes",
        json={
            "from": "g1",
            "to": "zul",
            "via": ["edu", "mat"],
            "mode": "short",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["order"]) == 2
    assert body["path"][0] == "g1" and body["path"][-1] == "zul"
    assert body["steps"][-1]["text"].startswith("Llegaste:")
    assert "from" in body["steps"][0]


def test_steps_use_database_labels(client, session):
    from backend.models import GraphNode

    node = session.get(GraphNode, "zul")
    node.label = "Zona de Prueba"
    session.commit()

    response = client.post("/api/routes", json={"from": "g1", "to": "zul"})
    assert response.status_code == 200
    assert response.json()["steps"][-1]["text"] == "Llegaste: Zona de Prueba"


def test_reports_store_no_personal_fields(client):
    response = client.post(
        "/api/reports",
        json={
            "place_id": "tubos",
            "type": "obstacle",
            "detail": "Escalera bloqueada",
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "open"
    assert body["detail"] == "Escalera bloqueada"
    assert set(body) == {
        "id", "place_id", "node_id", "type", "detail", "status", "created_at"
    }


def test_report_requires_a_location(client):
    response = client.post("/api/reports", json={"detail": "Sin ubicación"})
    assert response.status_code == 422


def test_all_admin_endpoints_require_a_token(client):
    requests = (
        ("get", "/api/admin/places"),
        ("post", "/api/admin/places"),
        ("get", "/api/admin/aliases"),
        ("get", "/api/admin/categories"),
        ("get", "/api/admin/closures"),
        ("get", "/api/admin/reports"),
    )
    for method, path in requests:
        assert getattr(client, method)(path).status_code == 401


def test_admin_crud_with_injected_verifier(admin_client, session):
    from backend.models import Place

    response = admin_client.patch(
        "/api/admin/places/tubos",
        json={"verified": True, "hours": "08:00-17:00"},
    )
    assert response.status_code == 200
    assert response.json()["verified"] is True
    session.expire_all()
    assert session.get(Place, "tubos").hours == "08:00-17:00"

    created = admin_client.post(
        "/api/admin/places",
        json={
            "id": "sala_prueba",
            "name": "Sala de Prueba",
            "lat": -12.0604,
            "lng": -77.0820,
        },
    )
    assert created.status_code == 201
    assert created.json()["name"] == "Sala de Prueba"

    aliased = admin_client.post(
        "/api/admin/places/sala_prueba/aliases",
        json={"alias": "salita", "kind": "student"},
    )
    assert aliased.status_code == 201
    assert aliased.json()["normalized_alias"] == "salita"

    closure = admin_client.post(
        "/api/admin/closures",
        json={"edge_id": "r0|r1", "reason": "Obras"},
    )
    assert closure.status_code == 201
    closure_id = closure.json()["id"]
    edited = admin_client.patch(
        f"/api/admin/closures/{closure_id}", json={"reason": "Cerrado"}
    )
    assert edited.json()["reason"] == "Cerrado"
    assert admin_client.delete(f"/api/admin/closures/{closure_id}").status_code == 200


def test_verify_admin_token_checks_signature_audience_and_expiry(monkeypatch):
    """Verify JWT rules locally by replacing PyJWKClient, with no network."""
    import time
    from types import SimpleNamespace

    import jwt as pyjwt
    from cryptography.hazmat.primitives.asymmetric import rsa
    from fastapi import HTTPException

    import backend.auth as auth
    from backend.config import Settings

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()

    class FakeJWKClient:
        def __init__(self, url):
            assert url == "https://jwks.invalid"

        def get_signing_key_from_jwt(self, token):
            return SimpleNamespace(key=public_key)

    monkeypatch.setattr(auth.jwt, "PyJWKClient", FakeJWKClient)
    monkeypatch.setattr(
        auth,
        "load_settings",
        lambda: Settings("", "", "", "https://jwks.invalid", ""),
    )

    now = int(time.time())

    def make_token(**overrides):
        claims = {"sub": "admin", "aud": "authenticated", "exp": now + 300}
        claims.update(overrides)
        return pyjwt.encode(claims, private_key, algorithm="RS256", headers={"kid": "test"})

    assert auth.verify_admin_token(make_token())["sub"] == "admin"
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    bad_tokens = (
        make_token(aud="wrong-audience"),
        make_token(exp=now - 10),
        pyjwt.encode(
            {"sub": "admin", "aud": "authenticated", "exp": now + 300},
            other_key,
            algorithm="RS256",
            headers={"kid": "test"},
        ),
        "not-a-jwt",
    )
    for token in bad_tokens:
        with pytest.raises(HTTPException) as error:
            auth.verify_admin_token(token)
        assert error.value.status_code == 401


def test_admin_created_place_is_routable(admin_client, session):
    from backend.models import GraphEdge, GraphNode
    from backend.services.router import find_route

    response = admin_client.post(
        "/api/admin/places",
        json={
            "id": "sala_prueba",
            "name": "Sala de Prueba",
            "lat": -12.0604,
            "lng": -77.0820,
        },
    )
    assert response.status_code == 201
    session.expire_all()

    node = session.get(GraphNode, "sala_prueba")
    assert node is not None and node.place_id == "sala_prueba"
    access_edges = [
        edge
        for edge in session.query(GraphEdge).all()
        if edge.kind == "access" and "sala_prueba" in (edge.from_node, edge.to_node)
    ]
    assert len(access_edges) == 1

    route = find_route(session, "sala_prueba", "g1")
    assert route is not None and route.path[0] == "sala_prueba"
    assert admin_client.post(
        "/api/routes", json={"from": "sala_prueba", "to": "g1"}
    ).status_code == 200


def test_admin_patch_rejects_explicit_nulls(admin_client, session):
    from sqlalchemy import select

    from backend.models import PlaceAlias

    alias_id = session.scalar(
        select(PlaceAlias.id).where(PlaceAlias.place_id == "tubos")
    )
    closure = admin_client.post(
        "/api/admin/closures", json={"edge_id": "r0|r1"}
    ).json()

    cases = (
        ("/api/admin/places/tubos", {"name": None}),
        (f"/api/admin/aliases/{alias_id}", {"alias": None}),
        ("/api/admin/categories/servicios", {"name": None}),
        (f"/api/admin/closures/{closure['id']}", {"active_since": None}),
    )
    for path, payload in cases:
        assert admin_client.patch(path, json=payload).status_code == 422


def test_admin_rejects_duplicate_normalized_names(admin_client):
    payload = {
        "id": "sala_prueba",
        "name": "Sala de Prueba",
        "lat": -12.0604,
        "lng": -77.0820,
    }
    assert admin_client.post("/api/admin/places", json=payload).status_code == 201

    duplicate = admin_client.post(
        "/api/admin/places",
        json={**payload, "id": "sala_prueba_2", "name": "  sala   DE prueba  "},
    )
    assert duplicate.status_code == 409

    rename = admin_client.patch(
        "/api/admin/places/tubos", json={"name": "SALA DE PRUEBA"}
    )
    assert rename.status_code == 409


def test_admin_allowlist_trust_on_first_use(client, session):
    from backend.app import app
    from backend.auth import get_token_verifier
    from backend.models import AdminUser

    app.dependency_overrides[get_token_verifier] = lambda: lambda token: {
        "sub": token,
        "aud": "authenticated",
    }

    def headers(user):
        return {"Authorization": f"Bearer {user}"}

    assert client.get("/api/admin/places", headers=headers("first-user")).status_code == 200
    assert client.get("/api/admin/places", headers=headers("second-user")).status_code == 403
    assert client.get("/api/admin/places", headers=headers("first-user")).status_code == 200
    assert client.get("/api/admin/places").status_code == 401

    session.expire_all()
    assert {
        row.username for row in session.query(AdminUser).filter(AdminUser.active.is_(True))
    } == {"first-user"}


def test_admin_allowlist_from_env(monkeypatch, client):
    import backend.auth as auth
    from backend.app import app
    from backend.auth import get_token_verifier
    from backend.config import Settings

    monkeypatch.setattr(
        auth,
        "load_settings",
        lambda: Settings("", "", "", "", "", "env-admin, second-env-admin"),
    )
    app.dependency_overrides[get_token_verifier] = lambda: lambda token: {
        "sub": token,
        "aud": "authenticated",
    }

    def headers(user):
        return {"Authorization": f"Bearer {user}"}

    assert client.get("/api/admin/places", headers=headers("env-admin")).status_code == 200
    assert client.get("/api/admin/places", headers=headers("second-env-admin")).status_code == 200
    assert client.get("/api/admin/places", headers=headers("intruder")).status_code == 403


def test_public_config_exposes_only_browser_values(monkeypatch, client):
    """Browser config carries public values only, never backend credentials."""

    import backend.app as app_module
    from backend.config import Settings

    settings = Settings(
        "https://project.supabase.co",
        "public-test-key",
        "secret-test-key",
        "https://jwks.invalid",
        "postgresql://user:password@db.invalid/rutasm",
        "admin-id-a,admin-id-b",
    )
    monkeypatch.setattr(app_module, "load_settings", lambda: settings)

    response = client.get("/api/config")
    assert response.status_code == 200
    assert response.json() == {
        "supabase_url": "https://project.supabase.co",
        "publishable_key": "public-test-key",
        "storage_bucket": "place-photos",
    }
    for forbidden in (
        "secret-test-key",
        "postgresql://",
        "jwks.invalid",
        "admin-id-a",
    ):
        assert forbidden not in response.text


def test_admin_script_is_served_next_to_page(client):
    """The admin HTML loads a real, dependency-free script from the backend."""

    page = client.get("/admin")
    assert page.status_code == 200
    assert 'src="/admin/app.js"' in page.text

    script = client.get("/admin/app.js")
    assert script.status_code == 200
    assert "javascript" in script.headers["content-type"]
    assert "grant_type=password" in script.text

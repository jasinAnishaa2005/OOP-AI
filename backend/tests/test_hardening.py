import json
import logging

from fastapi.testclient import TestClient

from app.api.routes import health as health_routes
from app.config import Settings
from app.core.observability import JsonFormatter, RequestContextMiddleware, request_id_var
from app.db import engine


def test_liveness_needs_no_database(client):
    from sqlalchemy import event

    statements: list[str] = []

    def record(_conn, _cursor, statement, *_a):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        r = client.get("/api/health")
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert r.status_code == 200 and r.json() == {"status": "ok"}
    assert statements == []


def _stamp(version: str | None):
    from sqlalchemy import text

    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS alembic_version (version_num VARCHAR(32) NOT NULL)"))
        conn.execute(text("DELETE FROM alembic_version"))
        if version:
            conn.execute(text("INSERT INTO alembic_version VALUES (:v)"), {"v": version})


def _drop_stamp():
    from sqlalchemy import text

    with engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS alembic_version"))


def test_readiness_checks_database_and_migration_head(client):
    head = next(iter(health_routes.migration_heads()))
    try:
        _stamp(head)
        r = client.get("/api/ready")
        assert r.status_code == 200
        assert r.json() == {"status": "ok", "checks": {"database": "ok", "migrations": "ok"}}

        _stamp("0000_old")
        r = client.get("/api/ready")
        assert r.status_code == 503 and r.json()["checks"]["migrations"] == "outdated"
    finally:
        _drop_stamp()

    r = client.get("/api/ready")
    assert r.status_code == 503 and r.json()["checks"] == {"database": "ok", "migrations": "missing"}


def test_readiness_reports_database_outage(client):
    from app.db import get_db
    from app.main import app

    class Down:
        def execute(self, *_a, **_k):
            raise ConnectionError("db down at 10.0.0.5 password=hunter2")

    app.dependency_overrides[get_db] = lambda: Down()
    try:
        r = client.get("/api/ready")
    finally:
        app.dependency_overrides.pop(get_db, None)
    assert r.status_code == 503
    assert r.json() == {"status": "unavailable", "checks": {"database": "error"}}
    assert "hunter2" not in r.text


def test_security_headers_and_no_store(client):
    r = client.get("/api/health")
    h = r.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"
    assert h["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert h["cache-control"] == "no-store"
    assert "strict-transport-security" not in h  # only in production, behind HTTPS
    # Errors get them too.
    missing = client.get("/api/does-not-exist")
    assert missing.status_code == 404 and missing.headers["x-content-type-options"] == "nosniff"
    assert missing.headers["x-request-id"]


def test_docs_page_keeps_working_outside_production(client):
    r = client.get("/api/docs")
    assert r.status_code == 200 and "content-security-policy" not in r.headers


def test_hsts_and_docs_off_in_production(monkeypatch):
    from fastapi import FastAPI

    prod = Settings(
        environment="production",
        jwt_secret_key="x" * 40,
        ai_provider="gemini",
        generation_execution="worker",
    )
    assert prod.docs_enabled is False
    assert (
        Settings(
            environment="production",
            jwt_secret_key="x" * 40,
            ai_provider="gemini",
            generation_execution="worker",
            api_docs_enabled=True,
        ).docs_enabled
        is True
    )
    assert Settings(jwt_secret_key="x" * 40).docs_enabled is True

    app = FastAPI()
    app.get("/x")(lambda: {"ok": True})
    app.add_middleware(RequestContextMiddleware, hsts=True)
    r = TestClient(app).get("/x")
    assert r.headers["strict-transport-security"] == "max-age=31536000; includeSubDomains"

    import app.main as main_module

    monkeypatch.setattr(main_module, "get_settings", lambda: prod)
    prod_app = main_module.create_app()
    with TestClient(prod_app) as c:
        assert c.get("/api/docs").status_code == 404
        assert c.get("/api/openapi.json").status_code == 404


def test_request_id_generated_or_propagated(client):
    r = client.get("/api/health")
    generated = r.headers["x-request-id"]
    assert len(generated) == 32

    r = client.get("/api/health", headers={"X-Request-ID": "proxy-abc.123"})
    assert r.headers["x-request-id"] == "proxy-abc.123"

    # Anything that could forge log lines or bloat logs is replaced, not echoed.
    for bad in ["a" * 65, "x\r\nevil: 1", "with space", "<script>"]:
        r = client.get("/api/health", headers={"X-Request-ID": bad})
        assert r.headers["x-request-id"] != bad and len(r.headers["x-request-id"]) == 32


def test_cors_preflight_allows_and_exposes_request_id(client):
    r = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:8081",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "X-Request-ID",
        },
    )
    assert r.status_code == 200 and "x-request-id" in r.headers["access-control-allow-headers"].lower()
    r = client.get("/api/health", headers={"Origin": "http://localhost:8081"})
    assert "x-request-id" in r.headers["access-control-expose-headers"].lower()


def test_access_log_is_structured_and_omits_query_and_secrets(client, caplog):
    with caplog.at_level(logging.INFO, logger="app.access"):
        r = client.post(
            "/api/auth/login?token=leak",
            json={"identifier": "nobody@example.com", "password": "Sup3r-secret!"},
            headers={"X-Request-ID": "req-1"},
        )
    records = [rec for rec in caplog.records if rec.name == "app.access"]
    assert records, "one access-log entry per request"
    rec = records[-1]
    assert rec.method == "POST" and rec.path == "/api/auth/login" and rec.status == r.status_code
    assert rec.duration_ms >= 0
    line = JsonFormatter().format(rec)
    entry = json.loads(line)
    assert entry["path"] == "/api/auth/login" and entry["status"] == r.status_code
    assert "leak" not in line and "Sup3r-secret!" not in line and "nobody@example.com" not in line


def test_json_formatter_includes_request_id_extras_and_exceptions():
    logger = logging.getLogger("test.json")
    token = request_id_var.set("rid-42")
    try:
        record = logger.makeRecord(
            "test.json", logging.ERROR, __file__, 1, "boom %s", ("x",), None, extra={"exam_id": "e1"}
        )
        from app.core.observability import _RequestIdFilter

        _RequestIdFilter().filter(record)
        try:
            raise ValueError("bad")
        except ValueError:
            import sys

            record.exc_info = sys.exc_info()
        entry = json.loads(JsonFormatter().format(record))
    finally:
        request_id_var.reset(token)
    assert entry["message"] == "boom x" and entry["level"] == "ERROR" and entry["logger"] == "test.json"
    assert entry["request_id"] == "rid-42" and entry["exam_id"] == "e1"
    assert "ValueError: bad" in entry["exception"]


def test_sandbox_runner_gets_request_ids_and_headers():
    from app.sandbox.server import app as runner

    r = TestClient(runner).get("/health")
    assert r.status_code == 200 and r.headers["x-request-id"] and r.headers["x-content-type-options"] == "nosniff"


def test_unhandled_errors_get_request_id_and_security_headers():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.core.observability import RequestContextMiddleware

    inner = FastAPI()

    @inner.get("/boom")
    def boom():
        raise RuntimeError("boom")

    inner.add_middleware(RequestContextMiddleware)
    res = TestClient(inner, raise_server_exceptions=False).get("/boom", headers={"X-Request-ID": "abc-1"})
    assert res.status_code == 500 and res.json() == {"detail": "Internal server error"}
    assert res.headers["x-request-id"] == "abc-1"
    assert res.headers["cache-control"] == "no-store" and res.headers["x-content-type-options"] == "nosniff"

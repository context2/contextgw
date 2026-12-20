# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import pytest
from fastapi.testclient import TestClient

from contextgw.gateway.main import build_app
from contextgw.providers.sql import PostgresStore


def test_health_is_public_and_openapi_is_served(client):
    assert client.get("/cx/v1/health").json()["status"] == "ok"
    paths = client.get("/cx/v1/openapi.json").json()["paths"]
    assert {"/cx/v1/search", "/cx/v1/spaces", "/cx/v1/documents/{document_id}"} <= set(paths)


def test_liveness_and_readiness(client, needs_services):
    assert client.get("/cx/v1/health/live").json() == {"status": "ok"}
    ready = client.get("/cx/v1/health/ready")
    assert ready.status_code == 200 and ready.json()["components"]["postgres"] == "ok"


def test_not_ready_while_the_database_is_down(cfg, monkeypatch, needs_services):
    monkeypatch.setattr(PostgresStore, "ping", lambda self: "unavailable")
    with TestClient(build_app(cfg)) as c:
        ready = c.get("/cx/v1/health/ready")
        assert ready.status_code == 503 and ready.json()["components"]["postgres"] == "unavailable"
        assert c.get("/cx/v1/health/live").status_code == 200


def test_search_end_to_end(client, auth):
    r = client.post("/cx/v1/search", json={"query": "roll back a deployment", "token_budget": 200},
                    headers=auth("dev-assistant", groups=["engineering"]))
    assert r.status_code == 200
    assert r.json()["results"][0]["document_id"] == "service-deployment"
    assert r.json()["usage"]["tokens_returned"] <= 200


def test_ingest_fetch_related_delete(client, auth):
    h = auth("dev-assistant", groups=["engineering"])
    doc = {"space_id": "engineering", "document_id": "cache-flush", "content": "# Cache flush\nflush redis cache"}
    assert client.post("/cx/v1/documents", json=doc, headers=h).status_code == 201
    got = client.get("/cx/v1/documents/cache-flush", headers=h).json()
    assert "flush redis cache" in got["content"]
    hit = client.post("/cx/v1/search", json={"query": "redis"}, headers=h).json()["results"][0]
    assert client.get(f"/cx/v1/chunks/{hit['chunk_id']}/related", headers=h).status_code == 200
    assert client.delete("/cx/v1/documents/cache-flush", headers=h).json()["deleted"] is True



def test_a_pushed_csv_is_indexed_row_by_row_with_its_columns(client, auth):
    h = auth("dev-assistant", groups=["engineering"])
    doc = {"space_id": "engineering", "document_id": "launches", "content_type": "text/csv",
           "content": "year,vehicle\n2010,Falcon 9 zebraquokka\n2012,Dragon"}
    assert client.post("/cx/v1/documents", json=doc, headers=h).status_code == 201
    got = client.get("/cx/v1/documents/launches", headers=h).json()
    assert "year=2010; vehicle=Falcon 9 zebraquokka" in got["content"]
    bad = client.post("/cx/v1/documents", json={**doc, "content_type": "application/zip"}, headers=h)
    assert bad.status_code == 400
    tables = client.get("/cx/v1/tables", headers=h).json()["tables"]
    assert "engineering__launches" in {t["table"] for t in tables}
    sql = {"sql": "SELECT vehicle FROM engineering__launches WHERE year = 2012"}
    rows = client.post("/cx/v1/tables/query", json=sql, headers=h).json()["rows"]
    assert rows == [["Dragon"]]
    client.delete("/cx/v1/documents/launches", headers=h)
    assert "engineering__launches" not in {t["table"] for t in client.get("/cx/v1/tables", headers=h).json()["tables"]}


def test_graph_endpoint(client, auth):
    spaces = client.get("/cx/v1/graph?space=company", headers=auth("random-bot")).json()["spaces"]
    assert [s["space_id"] for s in spaces] == ["company"]
    assert all(d["sections"] and d["source_url"] for d in spaces[0]["documents"])


@pytest.mark.parametrize("method,path,body,status,code", [
    ("get", "/cx/v1/spaces", None, 401, "unauthenticated"),
    ("post", "/cx/v1/search", {"query": "x", "filters": {"zz": 1}}, 400, "invalid_request"),
    ("post", "/cx/v1/search", [1, 2], 400, "invalid_request"),
    ("get", "/cx/v1/documents/x?token_budget=lots", None, 400, "invalid_request"),
    ("post", "/cx/v1/search", {"query": "x", "spaces": ["finance"]}, 403, "forbidden"),
    ("get", "/cx/v1/documents/service-deployment", None, 404, "not_found"),
    ("post", "/cx/v1/documents", {"space_id": "company", "document_id": "x", "content": "y"}, 403, "forbidden"),
])
def test_error_shape(client, auth, method, path, body, status, code):
    headers = {} if status == 401 else auth("random-bot")
    r = client.request(method.upper(), path, json=body, headers=headers)
    assert r.status_code == status
    err = r.json()["error"]
    assert err["code"] == code and err["request_id"].startswith("req_") and err["message"]


def test_memory_over_rest(client, auth):
    alice, bob = auth("dev-assistant", act="alice"), auth("dev-assistant", act="bob")
    r = client.post("/cx/v1/memories", json={"messages": "I prefer Postgres"}, headers=alice)
    assert r.status_code == 201
    mid = r.json()["memories"][0]["memory_id"]
    found = client.get("/cx/v1/memories", params={"query": "postgres"}, headers=alice).json()["results"]
    assert found[0]["chunk_id"] == mid
    assert client.get("/cx/v1/memories", headers=bob).json()["results"] == []
    assert client.delete("/cx/v1/memories", params={"memory_id": mid}, headers=bob).status_code == 404
    assert client.delete("/cx/v1/memories", params={"memory_id": mid}, headers=alice).json()["forgotten"] == [mid]


def test_admin_usage_and_webhook_routes(client, auth):
    admin, dev = auth("ops-bot", role="admin"), auth("dev-assistant", groups=["engineering"])
    assert client.post("/cx/v1/admin/sync?force=true", headers=admin).json()["chunks"] > 0
    assert {s["space_id"] for s in client.get("/cx/v1/admin/status", headers=admin).json()["spaces"]} >= {"company"}
    client.post("/cx/v1/search", json={"query": "deploy"}, headers=dev)
    records = client.get("/cx/v1/admin/audit", params={"op": "search"}, headers=admin).json()["records"]
    assert records and records[0]["op"] == "search"
    assert client.get("/cx/v1/admin/status", headers=dev).status_code == 403
    usage = client.get("/cx/v1/usage", headers=dev).json()
    assert usage == {"agent": "dev-assistant", "requests_today": usage["requests_today"],
                     "rate_per_minute": None, "tokens_per_day": None}
    assert client.post("/cx/v1/hooks/engineering", content=b"{}").status_code == 401  # no secret, no webhooks


def test_version_routes(client, auth):
    admin = auth("ops-bot", role="admin")
    listed = client.get("/cx/v1/admin/spaces/company/versions", headers=admin).json()
    assert listed["active"] == "v1"  # the startup sync made the first version
    snap = client.post("/cx/v1/admin/spaces/company/snapshot", params={"label": "golden"}, headers=admin).json()
    assert snap["active"] == "v2"
    rolled = client.post("/cx/v1/admin/spaces/company/rollback", params={"to": "v1"}, headers=admin).json()
    assert rolled["active"] == "v1" and rolled["pinned"]
    assert client.post("/cx/v1/admin/spaces/company/rollback", headers=admin).status_code == 400
    assert client.post("/cx/v1/admin/spaces/company/resume", headers=admin).json()["pinned"] is False
    assert client.get("/cx/v1/admin/spaces/company/versions", headers=auth("dev-assistant")).status_code == 403

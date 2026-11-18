import pytest


def test_health_is_public_and_openapi_is_served(client):
    assert client.get("/cxi/v1/health").json()["status"] == "ok"
    paths = client.get("/cxi/v1/openapi.json").json()["paths"]
    assert {"/cxi/v1/search", "/cxi/v1/spaces", "/cxi/v1/documents/{document_id}"} <= set(paths)


def test_search_end_to_end(client, auth):
    r = client.post("/cxi/v1/search", json={"query": "roll back a deployment", "token_budget": 200},
                    headers=auth("dev-assistant", groups=["engineering"]))
    assert r.status_code == 200
    assert r.json()["results"][0]["document_id"] == "service-deployment"
    assert r.json()["usage"]["tokens_returned"] <= 200


def test_ingest_fetch_related_delete(client, auth):
    h = auth("dev-assistant", groups=["engineering"])
    doc = {"space_id": "engineering", "document_id": "cache-flush", "content": "# Cache flush\nflush redis cache"}
    assert client.post("/cxi/v1/documents", json=doc, headers=h).status_code == 201
    got = client.get("/cxi/v1/documents/cache-flush", headers=h).json()
    assert "flush redis cache" in got["content"]
    hit = client.post("/cxi/v1/search", json={"query": "redis"}, headers=h).json()["results"][0]
    assert client.get(f"/cxi/v1/chunks/{hit['chunk_id']}/related", headers=h).status_code == 200
    assert client.delete("/cxi/v1/documents/cache-flush", headers=h).json()["deleted"] is True


def test_graph_endpoint(client, auth):
    spaces = client.get("/cxi/v1/graph?space=company", headers=auth("random-bot")).json()["spaces"]
    assert [s["space_id"] for s in spaces] == ["company"]
    assert all(d["sections"] and d["source_url"] for d in spaces[0]["documents"])


@pytest.mark.parametrize("method,path,body,status,code", [
    ("get", "/cxi/v1/spaces", None, 401, "unauthenticated"),
    ("post", "/cxi/v1/search", {"query": "x", "filters": {"zz": 1}}, 400, "invalid_request"),
    ("post", "/cxi/v1/search", [1, 2], 400, "invalid_request"),
    ("get", "/cxi/v1/documents/x?token_budget=lots", None, 400, "invalid_request"),
    ("post", "/cxi/v1/search", {"query": "x", "spaces": ["finance"]}, 403, "forbidden"),
    ("get", "/cxi/v1/documents/service-deployment", None, 404, "not_found"),
    ("post", "/cxi/v1/documents", {"space_id": "company", "document_id": "x", "content": "y"}, 403, "forbidden"),
])
def test_error_shape(client, auth, method, path, body, status, code):
    headers = {} if status == 401 else auth("random-bot")
    r = client.request(method.upper(), path, json=body, headers=headers)
    assert r.status_code == status
    err = r.json()["error"]
    assert err["code"] == code and err["request_id"].startswith("req_") and err["message"]

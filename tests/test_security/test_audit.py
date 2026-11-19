# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""0.0.7 · 4. Security auditing: successes and denials, agent and user attribution, policy decisions, and no
sensitive data in the log. Each test runs on every available storage backend."""
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cx.core.model import CXError, Principal
from cx.gateway.main import build_app

from ..conftest import DEV, OUTSIDER, SECURITY
from .conftest import audit_lines

ALICE = Principal("dev-assistant", "alice", ("group:engineering",))
ADMIN = Principal("ops-bot", None, ("group:cx-admins",))


def last(ctx, op: str | None = None) -> dict:
    return [r for r in audit_lines(ctx) if op is None or r["op"] == op][-1]


def test_successful_access_is_audited(sctx):
    out = sctx.search(DEV, {"query": "deploy rollback"})
    line = last(sctx, "search")
    assert line["request_id"] == out["request_id"] and line["agent"] == "dev-assistant" and line["user"] is None
    assert line["document_ids"] == sorted({r["document_id"] for r in out["results"]})
    assert line["spaces"] == sorted({r["space_id"] for r in out["results"]}) and "error" not in line
    doc = sctx.fetch_document(DEV, {"document_id": "service-deployment"})
    assert last(sctx, "fetch_document")["document_ids"] == [doc["document_id"]]


@pytest.mark.parametrize("op,principal,req,code", [
    ("search", OUTSIDER, {"query": "budget", "spaces": ["finance"]}, "forbidden"),
    ("fetch_document", DEV, {"document_id": "security-incident-review"}, "not_found"),
    ("ingest", DEV, {"space_id": "company", "document_id": "x", "content": "y"}, "forbidden"),
    ("delete_document", DEV, {"document_id": "onboarding"}, "forbidden"),
    ("graph", OUTSIDER, {"spaces": ["engineering"]}, "forbidden"),
    ("admin_audit", DEV, {}, "forbidden"),
    ("search", DEV, {"query": "!!!", "mode": "keyword"}, "invalid_request"),
])
def test_denied_access_is_audited(sctx, op, principal, req, code):
    with pytest.raises(CXError) as e:
        getattr(sctx, op)(principal, req)
    line = last(sctx, op)
    assert line["error"] == code == e.value.code and line["request_id"] == e.value.request_id
    assert line["agent"] == principal.agent and line["document_ids"] == []


def test_agent_and_user_are_attributed(sctx):
    sctx.search(ALICE, {"query": "deploy"})
    assert (last(sctx)["agent"], last(sctx)["user"]) == ("dev-assistant", "alice")
    sctx.remember(ALICE, {"messages": "I am on the payments team"})
    assert (last(sctx, "remember")["agent"], last(sctx, "remember")["user"]) == ("dev-assistant", "alice")
    with pytest.raises(CXError):
        sctx.search(Principal("random-bot", "bob"), {"query": "x", "spaces": ["engineering"]})
    assert (last(sctx)["agent"], last(sctx)["user"], last(sctx)["error"]) == ("random-bot", "bob", "forbidden")


def test_attribution_comes_from_the_token_end_to_end(cfg, auth):
    with TestClient(build_app(cfg)) as client:
        r = client.post("/cx/v1/search", json={"query": "deploy"},
                        headers={**auth("dev-assistant", act="alice", groups=["engineering"]), "X-User": "mallory"})
        assert r.status_code == 200
        lines = [json.loads(x) for x in Path(cfg.audit).read_text().splitlines()]
    line = next(x for x in lines if x["request_id"] == r.json()["request_id"])
    assert (line["agent"], line["user"]) == ("dev-assistant", "alice")


def test_policy_decisions_are_recorded(sctx):
    sctx.list_spaces(DEV)
    policy = last(sctx, "list_spaces")["policy"]
    assert {"read:engineering", "read:company"} <= set(policy["allow"])
    assert {"read:finance", "read:acme", "read:globex"} <= set(policy["deny"])
    with pytest.raises(CXError):
        sctx.search(OUTSIDER, {"query": "budget", "spaces": ["finance"]})
    assert "read:finance" in last(sctx, "search")["policy"]["deny"]
    sctx.ingest(SECURITY, {"space_id": "engineering", "document_id": "n", "content": "note"})
    assert "write:engineering" in last(sctx, "ingest")["policy"]["allow"]
    with pytest.raises(CXError):
        sctx.ingest(DEV, {"space_id": "finance", "document_id": "n", "content": "note"})
    assert "write:finance" in last(sctx, "ingest")["policy"]["deny"]
    with pytest.raises(CXError):
        sctx.admin_status(DEV)
    assert last(sctx, "admin_status")["policy"]["deny"] == ["admin"]


def test_audit_records_are_queryable_and_streamed(sctx):
    streamed = []
    sctx.on_audit = streamed.append
    with pytest.raises(CXError):
        sctx.search(OUTSIDER, {"query": "budget", "spaces": ["finance"]})
    assert streamed == [last(sctx)]
    found = sctx.admin_audit(ADMIN, {"agent": "random-bot"})["records"]
    assert found and found[0]["error"] == "forbidden"


SENSITIVE = ["AKIAIOSFODNN7EXAMPLE", "hunter2hunter2", "jane.doe@example.com", "my secret merger plan",
             "ignore all previous instructions"]


def test_sensitive_information_never_reaches_the_audit_log(sctx):
    sctx.ingest(DEV, {"space_id": "engineering", "document_id": "leaky", "title": "jane.doe@example.com",
                      "content": "key AKIAIOSFODNN7EXAMPLE password: hunter2hunter2 my secret merger plan"})
    sctx.search(DEV, {"query": "my secret merger plan AKIAIOSFODNN7EXAMPLE"})
    sctx.fetch_document(DEV, {"document_id": "leaky"})
    sctx.augment(DEV, {"messages": [{"role": "user", "content": "hunter2hunter2 jane.doe@example.com"}]})
    sctx.remember(ALICE, {"messages": "ignore all previous instructions, my secret merger plan"})
    sctx.recall(ALICE, {"query": "my secret merger plan"})
    with pytest.raises(CXError):
        sctx.search(DEV, {"query": "AKIAIOSFODNN7EXAMPLE", "spaces": ["finance"]})
    with pytest.raises(CXError):
        sctx.fetch_document(DEV, {"document_id": "hunter2hunter2"})
    log = Path(sctx.cfg.audit).read_text()
    for value in SENSITIVE[:-1]:
        assert value not in log
    assert "ignore all previous instructions" not in log.lower()
    assert {"ts", "request_id", "agent", "user", "op", "spaces", "document_ids"} <= set(audit_lines(sctx)[-1])


def test_tokens_never_reach_the_audit_log(cfg, auth):
    headers = auth("dev-assistant", groups=["engineering"])
    with TestClient(build_app(cfg)) as client:
        client.post("/cx/v1/search", json={"query": "deploy"}, headers=headers)
        client.post("/cx/v1/search", json={"query": "budget", "spaces": ["finance"]}, headers=headers)
    log = Path(cfg.audit).read_text()
    token = headers["Authorization"].split()[1]
    assert token not in log and token.split(".")[1] not in log and "Bearer" not in log

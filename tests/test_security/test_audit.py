# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Security auditing: successes and denials, agent and user attribution, policy decisions."""
import hashlib
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import ContextgwError, Principal
from contextgw.gateway.main import build_app

from ..conftest import DEV, OUTSIDER, SECURITY
from .conftest import audit_lines

ALICE = Principal("dev-assistant", "alice", ("group:engineering",))
ADMIN = Principal("ops-bot", None, role="admin")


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
    with pytest.raises(ContextgwError) as e:
        getattr(sctx, op)(principal, req)
    line = last(sctx, op)
    assert line["error"] == code == e.value.code and line["request_id"] == e.value.request_id
    assert line["agent"] == principal.agent and line["document_ids"] == []


def test_agent_and_user_are_attributed(sctx):
    sctx.search(ALICE, {"query": "deploy"})
    assert (last(sctx)["agent"], last(sctx)["user"]) == ("dev-assistant", "alice")
    sctx.remember(ALICE, {"messages": "I am on the payments team"})
    assert (last(sctx, "remember")["agent"], last(sctx, "remember")["user"]) == ("dev-assistant", "alice")
    with pytest.raises(ContextgwError):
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
    with pytest.raises(ContextgwError):
        sctx.search(OUTSIDER, {"query": "budget", "spaces": ["finance"]})
    assert "read:finance" in last(sctx, "search")["policy"]["deny"]
    sctx.ingest(SECURITY, {"space_id": "engineering", "document_id": "n", "content": "note"})
    assert "write:engineering" in last(sctx, "ingest")["policy"]["allow"]
    with pytest.raises(ContextgwError):
        sctx.ingest(DEV, {"space_id": "finance", "document_id": "n", "content": "note"})
    assert "write:finance" in last(sctx, "ingest")["policy"]["deny"]
    with pytest.raises(ContextgwError):
        sctx.admin_status(DEV)
    assert last(sctx, "admin_status")["policy"]["deny"] == ["admin"]


def test_audit_records_are_queryable_and_streamed(sctx):
    streamed = []
    sctx.on_audit = streamed.append
    with pytest.raises(ContextgwError):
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
    with pytest.raises(ContextgwError):
        sctx.search(DEV, {"query": "AKIAIOSFODNN7EXAMPLE", "spaces": ["finance"]})
    with pytest.raises(ContextgwError):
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
    assert token not in log and hashlib.sha256(token.encode()).hexdigest() not in log and "Bearer" not in log


def test_audit_records_join_their_otel_trace(sctx, monkeypatch):
    """Each record names the trace it ran in, and goes out as an OTel log event in that trace."""
    sdk = pytest.importorskip("opentelemetry.sdk.trace")
    from opentelemetry.sdk._logs import LoggerProvider
    from opentelemetry.sdk._logs.export import InMemoryLogRecordExporter, SimpleLogRecordProcessor
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    import contextgw.extensions.telemetry as telemetry

    spans, events = InMemorySpanExporter(), InMemoryLogRecordExporter()
    tracing = sdk.TracerProvider()
    tracing.add_span_processor(SimpleSpanProcessor(spans))
    logging = LoggerProvider()
    logging.add_log_record_processor(SimpleLogRecordProcessor(events))
    monkeypatch.setattr(telemetry, "_tracer", tracing.get_tracer("contextgw"))
    monkeypatch.setattr(telemetry, "_events", logging.get_logger("contextgw.audit"))

    out = sctx.search(DEV, {"query": "deploy rollback"})
    with pytest.raises(ContextgwError):
        sctx.search(OUTSIDER, {"query": "budget", "spaces": ["finance"]})

    span = next(s for s in spans.get_finished_spans() if s.name == "contextgw.search")
    line = [r for r in audit_lines(sctx) if r["request_id"] == out["request_id"]][0]
    assert line["trace_id"] == format(span.context.trace_id, "032x")
    assert line["span_id"] == format(span.context.span_id, "016x")

    ok, denied = [e.log_record for e in events.get_finished_logs()][-2:]
    assert ok.event_name == "contextgw.audit" and ok.body == "search" and ok.severity_text == "INFO"
    assert ok.trace_id == span.context.trace_id and ok.attributes["contextgw.request_id"] == out["request_id"]
    assert list(ok.attributes["contextgw.document_ids"]) == line["document_ids"]
    assert denied.severity_text == "WARN" and denied.attributes["contextgw.error"] == "forbidden"
    attributes = {key: list(v) if isinstance(v, tuple) else v for key, v in ok.attributes.items()}
    assert "deploy rollback" not in json.dumps(attributes)  # never the query


def test_audit_records_filter_by_time_range(sctx):
    sctx.search(DEV, {"query": "deploy rollback"})
    now = datetime.now(UTC)
    recent = sctx.admin_audit(ADMIN, {"since": (now - timedelta(minutes=1)).isoformat()})["records"]
    assert recent and all(datetime.fromisoformat(r["ts"]) >= now - timedelta(minutes=1) for r in recent)
    assert sctx.admin_audit(ADMIN, {"until": (now - timedelta(days=1)).isoformat()})["records"] == []
    with pytest.raises(ContextgwError):  # a time without a zone is ambiguous
        sctx.admin_audit(ADMIN, {"since": "2026-01-01T00:00:00"})


def test_an_audit_record_names_the_callers_role(sctx):
    sctx.search(ADMIN, {"query": "deploy"})
    assert audit_lines(sctx)[-1]["role"] == "admin"
    sctx.search(DEV, {"query": "deploy"})
    assert audit_lines(sctx)[-1]["role"] is None


def test_a_gateway_that_has_audited_nothing_has_no_log_yet_and_verifies(tmp_path):
    from contextgw.guardrails.audit import verify

    assert verify(str(tmp_path / "audit.jsonl")) == (0, None)

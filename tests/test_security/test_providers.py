# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Provider guardrails: connector credential isolation, and timeouts, bounded retries and circuit breakers. Sources
are live HTTP stand-ins that record every request they receive."""
import json
import logging
import threading
import time
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx
import pytest

from cx.core.config import Space
from cx.core.model import CXError, Principal
from cx.guardrails.authorization import OpaPolicy
from cx.models.llm import chat
from cx.providers import resilience
from cx.providers.apis import JsonConnector
from cx.providers.resilience import Breaker, CircuitOpen, public_url, request
from cx.providers.saas import ConfluenceConnector, GitHubConnector

from ..conftest import OUTSIDER
from .conftest import make_context

GH_TOKEN, FEED_TOKEN, URL_KEY, RECORD_TOKEN = "ghp_" + "G" * 36, "feedtoken-F1F2F3F4F5", "urlkey-K1K2K3K4", "rec-R1R2R3"
CREDENTIALS = [GH_TOKEN, FEED_TOKEN, URL_KEY, RECORD_TOKEN]


class Stub:
    """A local HTTP source: `routes[path]` returns (status, headers, body) or is a list consumed one reply per call."""

    def __init__(self):
        self.routes: dict = {}
        self.seen: list[tuple[str, dict]] = []
        self.delay = 0.0
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def _serve(self):
                stub.seen.append((self.path, {k.lower(): v for k, v in self.headers.items()}))
                if n := int(self.headers.get("Content-Length") or 0):
                    self.rfile.read(n)
                time.sleep(stub.delay)
                route = stub.routes.get(self.path.split("?")[0], (404, {}, b"{}"))
                status, headers, body = route.pop(0) if isinstance(route, list) else route
                self.send_response(status)
                for k, v in headers.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())

            do_GET = do_POST = _serve  # noqa: N815

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def hits(self, path: str) -> int:
        return sum(1 for p, _ in self.seen if p.split("?")[0] == path)


@pytest.fixture
def stub():
    s = Stub()
    yield s
    s.server.shutdown()


@pytest.fixture
def other():
    s = Stub()
    yield s
    s.server.shutdown()


@pytest.fixture(autouse=True)
def fresh_breaker(monkeypatch):
    """Each test gets its own breaker, and backoff sleeps are recorded instead of slept."""
    waits: list[float] = []
    monkeypatch.setattr(resilience, "BREAKER", Breaker())
    monkeypatch.setattr(resilience, "sleep", waits.append)
    return waits


def serve_sources(stub: Stub) -> None:
    stub.routes["/repos/acme/docs/git/trees/main"] = (200, {}, {"tree": [
        {"path": "docs/runbook.md", "type": "blob", "sha": "s1"}]})
    stub.routes["/raw/acme/docs/main/docs/runbook.md"] = (200, {}, b"# Runbook\n\nRestart the ledger worker safely.")
    stub.routes["/api/items"] = (200, {}, {"data": [{"id": "r1", "title": "Refunds", "content": "Refund policy details",
                                                    "url": f"{stub.url}/items/1?token={RECORD_TOKEN}&lang=en"}]})


def source_config(cfg, stub: Stub, feed_url: str | None = None):
    github = {"type": "github", "repo": "acme/docs", "token": GH_TOKEN, "api": stub.url, "raw": f"{stub.url}/raw"}
    feed = {"type": "json", "name": "feed", "url": feed_url or f"{stub.url}/api/items?api_key={URL_KEY}&page=1",
            "items": "$.data[*]", "headers": {"Authorization": f"Bearer {FEED_TOKEN}"}}
    spaces = {"code": Space("code", "Code", read=["*"], connectors=[github]),
              "feed": Space("feed", "Feed", read=["*"], connectors=[feed]),
              "company": cfg.spaces["company"]}
    return replace(cfg, spaces=spaces)


# Connector credential isolation

def test_each_credential_reaches_only_its_own_source(cfg, stub):
    serve_sources(stub)
    make_context(source_config(cfg, stub), "sqlite")
    github = [h for p, h in stub.seen if not p.startswith("/api/")]
    feed = [h for p, h in stub.seen if p.startswith("/api/")]
    assert github and feed
    assert all(h["authorization"] == f"Bearer {GH_TOKEN}" for h in github)
    assert all(h["authorization"] == f"Bearer {FEED_TOKEN}" for h in feed)


def test_credentials_never_reach_callers_audit_or_status(cfg, stub, caplog):
    serve_sources(stub)
    ctx = make_context(source_config(cfg, stub), "sqlite")
    reader = Principal("reader")
    admin = Principal("ops", None, ("group:cx-admins",))
    seen = [ctx.search(reader, {"query": "ledger worker refund policy"}), ctx.graph(reader), ctx.list_spaces(reader),
            ctx.fetch_document(reader, {"document_id": "r1"}), ctx.admin_status(admin), ctx.pipeline.status,
            ctx.augment(reader, {"messages": [{"role": "user", "content": "refund policy"}]}),
            Path(ctx.cfg.audit).read_text(), caplog.text]
    dumped = json.dumps(seen, default=str)
    assert "Refund policy details" in dumped and "ledger worker" in dumped
    for secret in CREDENTIALS:
        assert secret not in dumped
    urls = {r["metadata"]["source_url"] for r in seen[0]["results"]}
    assert f"{stub.url}/items/1?lang=en" in urls  # the record's own token is stripped, the rest kept


def test_credentials_are_dropped_on_cross_origin_redirects(stub, other):
    stub.routes["/api/items"] = (302, {"Location": f"{other.url}/api/items"}, b"")
    other.routes["/api/items"] = (200, {}, {"data": []})
    connector = JsonConnector(f"{stub.url}/api/items", items="$.data[*]",
                              headers={"Authorization": f"Bearer {FEED_TOKEN}"})
    assert list(connector.list_changes()) == []
    assert stub.seen[0][1]["authorization"] == f"Bearer {FEED_TOKEN}"
    assert other.seen and "authorization" not in other.seen[0][1]


def test_connector_instances_never_share_headers():
    gh = GitHubConnector("acme/docs", token=GH_TOKEN)
    anonymous = ConfluenceConnector("https://wiki.example.com", "ENG")
    feed = JsonConnector("https://api.example.com/items")
    assert not (getattr(anonymous, "headers", None) or {}) and feed.headers == {}
    feed.headers["X-Extra"] = "1"
    assert "X-Extra" not in gh.headers and not (getattr(anonymous, "headers", None) or {})
    assert GH_TOKEN not in repr(vars(anonymous)) + repr(vars(feed))


def test_failed_connector_logs_are_redacted(cfg, stub, caplog):
    serve_sources(stub)
    stub.routes["/api/items"] = (401, {}, {"error": "bad key"})
    with caplog.at_level(logging.ERROR, "cx"):
        ctx = make_context(source_config(cfg, stub), "sqlite")
        ctx.pipeline.sync(spaces=["feed"])
    assert ctx.pipeline.status["feed"]["failed_connectors"] == ["feed"]
    assert "connector feed failed" in caplog.text and "HTTPStatusError" in caplog.text
    for secret in CREDENTIALS:
        assert secret not in caplog.text


def test_confluence_citations_carry_no_credentials(monkeypatch):
    cf = ConfluenceConnector("https://bot:hunter2@wiki.example.com", "ENG")
    page = {"results": [{"id": "1", "title": "T", "body": {"storage": {"value": "<p>x</p>"}}, "version": {"when": "w"},
                         "_links": {"webui": "/pages/1?access_token=abc123"}}], "_links": {}}
    monkeypatch.setattr(cf, "fetch_json", lambda url: page)
    doc = next(cf.list_changes())
    assert doc.metadata["source_url"] == "https://wiki.example.com/pages/1"


@pytest.mark.parametrize("url,public", [
    ("https://u:p@api.x.com:8443/v1?api_key=s&page=2&author=me&X-Amz-Signature=z&access-token=t#f",
     "https://api.x.com:8443/v1?page=2&author=me#f"),
    ("https://wiki.example.com/x?sig=1&keyword=a&code=9", "https://wiki.example.com/x?keyword=a"),
    ("cx://engineering/doc", "cx://engineering/doc"), ("file:///srv/docs/a.md", "file:///srv/docs/a.md"),
])
def test_public_url(url, public):
    assert public_url(url) == public


# Timeouts and bounded retries

def test_transient_failures_are_retried_with_backoff(stub, fresh_breaker):
    stub.routes["/flaky"] = [(503, {}, b""), (429, {"Retry-After": "2"}, b""), (200, {}, b"ok")]
    assert request("GET", f"{stub.url}/flaky").content == b"ok"
    assert stub.hits("/flaky") == 3 and fresh_breaker == [0.5, 2.0]


def test_retries_are_bounded_and_retry_after_is_capped(stub, fresh_breaker):
    stub.routes["/down"] = (503, {"Retry-After": "3600"}, b"")
    with pytest.raises(httpx.HTTPStatusError):
        request("GET", f"{stub.url}/down", attempts=3)
    assert stub.hits("/down") == 3 and fresh_breaker == [resilience.MAX_WAIT] * 2


def test_client_errors_are_not_retried(stub):
    stub.routes["/missing"] = (404, {}, b"")
    with pytest.raises(httpx.HTTPStatusError):
        request("GET", f"{stub.url}/missing")
    assert stub.hits("/missing") == 1


def test_slow_providers_time_out(stub):
    stub.delay = 1.0
    started = time.monotonic()
    with pytest.raises(httpx.TimeoutException):
        request("GET", f"{stub.url}/slow", timeout=0.2, attempts=2)
    assert time.monotonic() - started < 1.5 and stub.hits("/slow") == 2


def test_unreachable_providers_fail_after_bounded_attempts():
    with pytest.raises(httpx.TransportError):
        request("GET", "http://127.0.0.1:9/x", attempts=2, timeout=1)


# Circuit breakers

def test_breaker_opens_fails_fast_then_half_opens(stub):
    now = [0.0]
    breaker = Breaker(threshold=2, cooldown=30, clock=lambda: now[0])
    stub.routes["/svc"] = (503, {}, b"")
    for _ in range(2):
        with pytest.raises(httpx.HTTPStatusError):
            request("GET", f"{stub.url}/svc", attempts=1, breaker=breaker)
    assert breaker.state(resilience.host(stub.url)) == "open"
    with pytest.raises(CircuitOpen):
        request("GET", f"{stub.url}/svc", breaker=breaker)
    assert stub.hits("/svc") == 2  # failed fast: the provider was not called
    now[0] += 31
    stub.routes["/svc"] = (200, {}, b"ok")
    assert request("GET", f"{stub.url}/svc", breaker=breaker).content == b"ok"  # one trial call closes it
    assert breaker.state(resilience.host(stub.url)) == "closed"


def test_a_failing_trial_reopens_the_breaker(stub):
    now = [0.0]
    breaker = Breaker(threshold=1, cooldown=10, clock=lambda: now[0])
    stub.routes["/svc"] = (500, {}, b"")
    with pytest.raises(httpx.HTTPStatusError):
        request("GET", f"{stub.url}/svc", attempts=1, breaker=breaker)
    now[0] += 11
    with pytest.raises(httpx.HTTPStatusError):
        request("GET", f"{stub.url}/svc", attempts=3, breaker=breaker)  # the trial fails, so no further attempts
    assert stub.hits("/svc") == 2
    with pytest.raises(CircuitOpen):
        request("GET", f"{stub.url}/svc", breaker=breaker)


def test_one_failing_provider_does_not_trip_another(stub, other):
    breaker = Breaker(threshold=1)
    stub.routes["/svc"] = (503, {}, b"")
    other.routes["/svc"] = (200, {}, b"fine")
    with pytest.raises(httpx.HTTPStatusError):
        request("GET", f"{stub.url}/svc", attempts=1, breaker=breaker)
    assert request("GET", f"{other.url}/svc", breaker=breaker).content == b"fine"


def test_sync_with_a_failing_provider_keeps_the_served_version(cfg, stub):
    serve_sources(stub)
    ctx = make_context(source_config(cfg, stub), "sqlite")
    reader = Principal("reader")
    assert {r["document_id"] for r in ctx.search(reader, {"query": "refund policy", "spaces": ["feed"]})["results"]}
    stub.routes["/api/items"] = (503, {}, b"")
    for _ in range(3):  # retries, then the open circuit: each sync fails fast and changes nothing
        ctx.pipeline.sync(spaces=["feed"])
    assert ctx.pipeline.status["feed"]["failed_connectors"] == ["feed"]
    assert stub.hits("/api/items") <= 1 + resilience.BREAKER.threshold
    assert "r1" in {r["document_id"] for r in ctx.search(reader, {"query": "refund policy"})["results"]}
    assert ctx.search(OUTSIDER, {"query": "ledger worker"})["results"]  # the other provider is unaffected


def test_llm_upstream_retries_then_fails_fast(cfg, stub):
    stub.routes["/v1/chat/completions"] = (503, {}, b"")
    llm = replace(cfg, llm_upstream=f"{stub.url}/v1", llm_api_key="sk-" + "L" * 24)
    with pytest.raises(CXError) as e:
        chat(llm, "system", "user")
    assert e.value.code == "unavailable" and "sk-" not in e.value.message
    assert stub.hits("/v1/chat/completions") == 3
    with pytest.raises(CXError):
        chat(llm, "system", "user")
    calls = stub.hits("/v1/chat/completions")
    assert calls <= resilience.BREAKER.threshold + 1
    with pytest.raises(CXError) as e:
        chat(llm, "system", "user")
    assert stub.hits("/v1/chat/completions") == calls and "skipped" in e.value.message  # open: not called


def test_opa_breaker_denies_without_waiting(stub):
    stub.routes["/v1/data/cx/allow"] = (500, {}, b"")
    policy = OpaPolicy(f"{stub.url}/v1/data/cx/allow", threshold=2, cooldown=60)
    p = Principal("a")
    assert [policy.allows(p, "s", "read") for _ in range(5)] == [False] * 5
    assert stub.hits("/v1/data/cx/allow") == 2  # the rest were denied by the open circuit
    stub.routes["/v1/data/cx/allow"] = (200, {}, {"result": True})
    policy.breaker.cooldown = 0
    assert policy.allows(p, "s", "read") is True

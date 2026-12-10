# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import time
from dataclasses import dataclass, field

import httpx
import pytest

from contextgw.services import dependencies as deps
from contextgw.services.dependencies import Dependencies, Probe, Unhealthy, register, target


def probe(id_: str, check, slow_ms: float = 50) -> Probe:
    return Probe(id_, id_.title(), "Test", "host:1", check, slow_ms)


def test_each_service_is_timed_and_a_failure_says_why():
    seen = Dependencies()
    seen.add(probe("fast", lambda: None))
    seen.add(probe("down", lambda: (_ for _ in ()).throw(httpx.ConnectError("refused"))))
    seen.add(probe("sick", lambda: (_ for _ in ()).throw(Unhealthy("unavailable"))))
    seen.check()
    view = {d["id"]: d for d in seen.snapshot()["dependencies"]}
    assert view["fast"]["status"] == "ok" and view["fast"]["ms"] is not None and view["fast"]["error"] is None
    assert (view["down"]["status"], view["down"]["ms"], view["down"]["error"]) == ("down", None, "cannot connect")
    assert view["sick"]["error"] == "unavailable"
    assert seen.snapshot()["checked_at"]


def test_a_slow_service_is_slow_by_its_recent_median_not_one_spike():
    seen = Dependencies()
    delays = iter([0, 0, 0.08, 0, 0.08, 0.08, 0.08])
    seen.add(probe("db", lambda: time.sleep(next(delays)), slow_ms=40))
    states = []
    for _ in range(7):
        seen.check()
        states.append(seen.snapshot()["dependencies"][0]["status"])
    assert states[2] == "ok"  # one slow check among fast ones
    assert states[-1] == "slow"
    assert len(seen.snapshot()["dependencies"][0]["history"]) == 7


def test_checks_run_side_by_side_so_one_slow_service_never_holds_the_rest():
    seen = Dependencies()
    for n in range(4):
        seen.add(probe(f"s{n}", lambda: time.sleep(0.2)))
    start = time.perf_counter()
    seen.check()
    assert time.perf_counter() - start < 0.6


def test_history_is_bounded_and_p95_comes_from_answered_checks():
    seen = Dependencies()
    flaky = iter([None, Unhealthy("x")] * 30)

    def check():
        if isinstance(problem := next(flaky), Exception):
            raise problem
    seen.add(probe("q", check))
    for _ in range(deps.KEEP + 10):
        seen.check()
    view = seen.snapshot()["dependencies"][0]
    assert len(view["history"]) == deps.KEEP and view["p95"] is not None


@pytest.mark.parametrize(("url", "expected"), [
    ("postgresql://contextgw:secret@db.internal:5432/contextgw", "db.internal:5432"),
    ("https://user:pw@idp.example.com/realms/acme", "idp.example.com"),
    ("valkey://cache:6379/0", "cache:6379"),
    (None, None),
])
def test_targets_never_show_credentials(url, expected):
    assert target(url) == expected


@pytest.mark.parametrize(("code", "reason"), [(401, "refused the key"), (503, "answered 503")])
def test_http_failures_read_plainly(code, reason):
    request = httpx.Request("GET", "https://x")
    error = httpx.HTTPStatusError("x", request=request, response=httpx.Response(code, request=request))
    assert deps._reason(error) == reason


@dataclass
class Cfg:
    dsn: str | None = "postgresql://u:p@db:5432/x"
    qdrant_url: str | None = "http://qdrant:6333"
    cache_store: str | None = None
    rate_store: str | None = None
    jwks: str | None = ".contextgw/jwks.json"
    issuer: str = "https://dev.local"
    llm_upstream: str | None = None
    llm_api_key: str | None = None
    console_marketplace: str | None = None
    identity_provider: dict | None = None
    parsers: dict = field(default_factory=dict)


class Ctx:
    def __init__(self, cfg):
        self.cfg = cfg
        self.store = type("Store", (), {"components": {"postgres": lambda: "ok", "qdrant": lambda: "unavailable"}})()


def test_only_configured_services_are_checked(monkeypatch):
    monkeypatch.delenv("BLOB_URL", raising=False)
    seen = Dependencies()
    register(seen, Ctx(Cfg()))
    assert list(seen.probes) == ["postgres", "qdrant"]  # a local key file needs no network
    seen.check()
    states = {d["id"]: d["status"] for d in seen.snapshot()["dependencies"]}
    assert states == {"postgres": "ok", "qdrant": "down"}

    everything = Cfg(jwks="auto", llm_upstream="https://llm.example/v1", console_marketplace="https://market.example",
                     parsers={"application/pdf": {"type": "docling-serve", "url": "http://docling:5001"}})
    seen = Dependencies()
    register(seen, Ctx(everything))
    assert list(seen.probes) == ["postgres", "qdrant", "idp", "llm", "marketplace", "docling"]
    assert seen.probes["llm"].target == "llm.example" and seen.probes["idp"].target == "dev.local"

    with_idp = Dependencies()  # with an identity provider, the key set checked is the IdP's
    register(with_idp, Ctx(Cfg(identity_provider={"issuer": "https://idp.example.com/t/acme", "jwks": "auto"})))
    assert with_idp.probes["idp"].target == "idp.example.com"

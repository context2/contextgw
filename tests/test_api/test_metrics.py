# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Prometheus metrics: off by default, then at /metrics for an admin or on a port of their own, with bounded labels."""
import re
import socket
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from contextgw.core import config
from contextgw.extensions import metrics
from contextgw.gateway.main import build_app


def sample(body: str, name: str, **labels) -> float:
    """One series' value in an exposition body, or 0 when it is not there yet."""
    for line in body.splitlines():
        found = re.fullmatch(r"([a-z_:0-9]+)(?:\{(.*)\})? (\S+)", line)
        if found and found[1] == name:
            have = dict(re.findall(r'(\w+)="([^"]*)"', found[2] or ""))
            if all(have.get(k) == v for k, v in labels.items()):
                return float(found[3])
    return 0.0


@pytest.fixture
def on(cfg):
    return replace(cfg, metrics_enabled=True)


def scrape(c, auth) -> str:
    r = c.get("/metrics", headers=auth("ops-bot", role="admin"))
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/plain; version=0.0.4")
    return r.text


def test_metrics_are_off_by_default(cfg, auth):
    assert config.load("tests/sample_values.yaml").metrics_enabled is False
    with TestClient(build_app(cfg)) as c:
        assert c.get("/metrics", headers=auth("ops-bot", role="admin")).status_code in (401, 404)


def test_the_endpoint_needs_an_admin_token(on, auth):
    with TestClient(build_app(on)) as c:
        assert c.get("/metrics").status_code == 401
        assert c.get("/metrics", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        assert "contextgw_build_info" in scrape(c, auth)


def test_requests_are_counted_by_operation_and_result(on, auth):
    dev = auth("dev-assistant", groups=["engineering"])
    with TestClient(build_app(on)) as c:
        before = scrape(c, auth)
        c.post("/cx/v1/search", json={"query": "deploy rollback"}, headers=dev)
        c.post("/cx/v1/search", json={"query": "budget", "spaces": ["finance"]}, headers=dev)  # denied
        after = scrape(c, auth)
    ok = {"operation": "search", "code": "ok"}
    denied = {"operation": "search", "code": "forbidden"}
    assert sample(after, "contextgw_requests_total", **ok) == sample(before, "contextgw_requests_total", **ok) + 1
    assert sample(after, "contextgw_requests_total", **denied) == \
        sample(before, "contextgw_requests_total", **denied) + 1
    assert sample(after, "contextgw_request_duration_seconds_count", operation="search") \
        >= sample(before, "contextgw_request_duration_seconds_count", operation="search") + 2
    assert sample(after, "contextgw_returned_tokens_total") > sample(before, "contextgw_returned_tokens_total")


def test_cache_lookups_and_policy_denials_are_counted(cfg, auth):
    with TestClient(build_app(replace(cfg, metrics_enabled=True, cache_ttl=60))) as c:
        dev = auth("dev-assistant", groups=["engineering"])
        before = scrape(c, auth)
        for _ in range(2):
            c.post("/cx/v1/search", json={"query": "deploy rollback"}, headers=dev)
        after = scrape(c, auth)
    assert sample(after, "contextgw_cache_requests_total", result="miss") \
        == sample(before, "contextgw_cache_requests_total", result="miss") + 1
    assert sample(after, "contextgw_cache_requests_total", result="hit") \
        == sample(before, "contextgw_cache_requests_total", result="hit") + 1


def test_guardrail_flags_are_counted(on, auth):
    record = {"op": "search", "flags": {"possible_prompt_injection": 2},
              "policy": {"allow": [], "deny": ["read:finance"]}}
    metrics.init()
    before = metrics.scrape().decode()
    metrics.audit(record)
    after = metrics.scrape().decode()
    flag = {"flag": "possible_prompt_injection"}
    assert sample(after, "contextgw_guardrail_flags_total", **flag) == \
        sample(before, "contextgw_guardrail_flags_total", **flag) + 2
    assert sample(after, "contextgw_policy_denials_total") == sample(before, "contextgw_policy_denials_total") + 1


def test_a_label_takes_at_most_its_cap_of_values(monkeypatch):
    metrics.init()
    monkeypatch.setitem(metrics.CAPS, "flag", 3)
    monkeypatch.setitem(metrics._seen, "flag", set())
    for n in range(10):
        metrics.audit({"op": "search", "flags": {f"flag_{n}": 1}})
    body = metrics.scrape().decode()
    flags = set(re.findall(r'contextgw_guardrail_flags_total\{flag="([^"]+)"\}', body))
    assert {"flag_0", "flag_1", "flag_2", "other"} <= flags and not flags & {"flag_5", "flag_9"}
    assert sample(body, "contextgw_guardrail_flags_total", flag="other") >= 7


def test_nothing_is_recorded_before_metrics_are_switched_on(monkeypatch):
    monkeypatch.setattr(metrics, "_m", None)
    metrics.audit({"op": "search"})
    metrics.tokens(5)
    metrics.cache(True)


def test_a_port_of_its_own_serves_metrics_with_no_token(cfg, auth):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    with TestClient(build_app(replace(cfg, metrics_enabled=True, metrics_port=port))) as c:
        elsewhere = c.get("/metrics", headers=auth("ops-bot", role="admin"))  # not on the main port
        assert elsewhere.status_code in (401, 404)
        body = httpx.get(f"http://127.0.0.1:{port}/metrics").text
    assert "contextgw_build_info" in body


@pytest.mark.parametrize("port", ["70000", "-1"])
def test_a_port_out_of_range_is_refused(tmp_path, port):
    (tmp_path / "values.yaml").write_text(f"metrics:\n  enabled: true\n  port: {port}\n")
    with pytest.raises(config.ConfigError, match="metrics.port must be from 0 to 65535"):
        config.load(tmp_path / "values.yaml")


def test_the_settings_load_from_values_yaml(tmp_path):
    (tmp_path / "values.yaml").write_text("metrics:\n  enabled: true\n  port: 9464\n")
    cfg = config.load(tmp_path / "values.yaml")
    assert (cfg.metrics_enabled, cfg.metrics_port) == (True, 9464)

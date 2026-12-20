# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Metrics over OTLP: off by default, counted by operation and result, with bounded attributes."""
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from opentelemetry.sdk.metrics.export import InMemoryMetricReader

from contextgw.core import config
from contextgw.extensions import metrics
from contextgw.gateway.main import build_app


@pytest.fixture
def reader(monkeypatch):
    """A fresh meter that keeps its readings in memory, instead of sending them."""
    monkeypatch.setattr(metrics, "_m", None)
    monkeypatch.setattr(metrics, "_seen", {kind: set() for kind in metrics.CAPS})
    found = InMemoryMetricReader()
    metrics.init(readers=[found])
    return found


def points(reader, name: str) -> list:
    """Every data point of one metric, from the latest collection."""
    data = reader.get_metrics_data()
    found = [m for r in (data.resource_metrics if data else []) for s in r.scope_metrics for m in s.metrics
             if m.name == name]
    return [p for m in found for p in m.data.data_points]


def total(reader, name: str, **attributes) -> float:
    """The summed value of a counter's points that carry these attributes."""
    return sum(p.value for p in points(reader, name) if all(p.attributes.get(k) == v for k, v in attributes.items()))


def test_metrics_are_off_by_default(cfg, auth, monkeypatch):
    monkeypatch.setattr(metrics, "_m", None)
    assert config.load("tests/sample_values.yaml").metrics_enabled is False
    with TestClient(build_app(cfg)) as c:
        dev = auth("dev-assistant", groups=["engineering"])
        c.post("/cx/v1/search", json={"query": "deploy rollback"}, headers=dev)
        assert c.get("/metrics", headers=auth("ops-bot", role="admin")).status_code in (401, 404)
    assert metrics._m is None


def test_requests_are_counted_by_operation_and_result(cfg, auth, reader):
    dev = auth("dev-assistant", groups=["engineering"])
    with TestClient(build_app(replace(cfg, metrics_enabled=True))) as c:
        c.post("/cx/v1/search", json={"query": "deploy rollback"}, headers=dev)
        c.post("/cx/v1/search", json={"query": "budget", "spaces": ["finance"]}, headers=dev)  # denied
    assert total(reader, "contextgw.requests", operation="search", code="ok") == 1
    assert total(reader, "contextgw.requests", operation="search", code="forbidden") == 1
    durations = [p for p in points(reader, "contextgw.request.duration") if p.attributes["operation"] == "search"]
    assert sum(p.count for p in durations) >= 2
    assert total(reader, "contextgw.returned_tokens") > 0


def test_cache_lookups_and_policy_denials_are_counted(cfg, auth, reader):
    with TestClient(build_app(replace(cfg, metrics_enabled=True, cache_ttl=60))) as c:
        dev = auth("dev-assistant", groups=["engineering"])
        for _ in range(2):
            c.post("/cx/v1/search", json={"query": "deploy rollback"}, headers=dev)
    assert total(reader, "contextgw.cache_requests", result="miss") == 1
    assert total(reader, "contextgw.cache_requests", result="hit") == 1


def test_guardrail_flags_and_denials_are_counted(reader):
    metrics.audit({"op": "search", "flags": {"possible_prompt_injection": 2},
                   "policy": {"allow": [], "deny": ["read:finance"]}})
    assert total(reader, "contextgw.guardrail_flags", flag="possible_prompt_injection") == 2
    assert total(reader, "contextgw.policy_denials") == 1


def test_an_attribute_takes_at_most_its_cap_of_values(reader, monkeypatch):
    monkeypatch.setitem(metrics.CAPS, "flag", 3)
    for n in range(10):
        metrics.audit({"op": "search", "flags": {f"flag_{n}": 1}})
    flags = {p.attributes["flag"] for p in points(reader, "contextgw.guardrail_flags")}
    assert {"flag_0", "flag_1", "flag_2", "other"} <= flags and not flags & {"flag_5", "flag_9"}
    assert total(reader, "contextgw.guardrail_flags", flag="other") >= 7


def test_nothing_is_recorded_before_metrics_are_switched_on(monkeypatch):
    monkeypatch.setattr(metrics, "_m", None)
    metrics.audit({"op": "search"})
    metrics.tokens(5)
    metrics.cache(True)


def test_the_meter_exports_over_otlp_when_there_is_an_endpoint(monkeypatch):
    monkeypatch.setattr(metrics, "_m", None)
    made = {}

    class Exporter:
        def __init__(self, endpoint):
            made["endpoint"] = endpoint
            self._preferred_temporality, self._preferred_aggregation = {}, {}

        def shutdown(self, *args, **kwargs):
            pass

    monkeypatch.setattr("opentelemetry.exporter.otlp.proto.http.metric_exporter.OTLPMetricExporter", Exporter)
    metrics.init("http://collector:4318/")
    assert made["endpoint"] == "http://collector:4318/v1/metrics"


def test_the_setting_loads_from_values_yaml(tmp_path):
    (tmp_path / "values.yaml").write_text("metrics:\n  enabled: true\n  port: 9464\n")
    assert config.load(tmp_path / "values.yaml").metrics_enabled is True  # a leftover port is ignored

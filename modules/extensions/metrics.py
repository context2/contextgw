# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Prometheus metrics, off by default: at /metrics for an admin token, or on a port of their own inside the cluster."""
import logging
import threading

from fastapi import APIRouter, Response
from opentelemetry import trace
from opentelemetry.sdk.trace import SpanProcessor

from contextgw.core.model import VERSION, ContextgwError

log = logging.getLogger("contextgw")
PREFIX = "contextgw_"
CAPS = {"operation": 128, "code": 48, "flag": 48}  # distinct values a label may take; any more count as "other"
BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30)

_m: dict | None = None  # the metrics, made once they are switched on
_lock = threading.Lock()
_seen: dict[str, set[str]] = {kind: set() for kind in CAPS}


def _bounded(kind: str, value: str) -> str:
    """A label value, or "other" once the label has its cap of distinct values, so the series count cannot grow."""
    with _lock:
        seen = _seen[kind]
        if value in seen or len(seen) < CAPS[kind]:
            seen.add(value)
            return value
    return "other"


def init():
    """Make the registry and the metrics, once; the process, platform and garbage collector series come with it."""
    global _m
    with _lock:
        if _m:
            return _m
        from prometheus_client import (
            CollectorRegistry,
            Counter,
            Gauge,
            GCCollector,
            Histogram,
            PlatformCollector,
            ProcessCollector,
        )
        registry = CollectorRegistry()
        for collector in (ProcessCollector, PlatformCollector, GCCollector):
            collector(registry=registry)
        Gauge(f"{PREFIX}build_info", "The running version", ["version"], registry=registry).labels(VERSION).set(1)
        _m = {
            "registry": registry,
            "requests": Counter(f"{PREFIX}requests", "Audited operations, by result code (ok or an error code)",
                                ["operation", "code"], registry=registry),
            "duration": Histogram(f"{PREFIX}request_duration_seconds", "Time an operation took", ["operation"],
                                  buckets=BUCKETS, registry=registry),
            "tokens": Counter(f"{PREFIX}returned_tokens", "Tokens returned to callers", registry=registry),
            "cache": Counter(f"{PREFIX}cache_requests", "Search cache lookups", ["result"], registry=registry),
            "flags": Counter(f"{PREFIX}guardrail_flags", "Guardrail flags raised on returned content", ["flag"],
                             registry=registry),
            "denials": Counter(f"{PREFIX}policy_denials", "Policy decisions that denied access", registry=registry),
        }
        return _m


def audit(record: dict) -> None:
    """Count one audit record: the operation and its result, guardrail flags and policy denials."""
    if not _m:
        return
    _m["requests"].labels(_bounded("operation", record["op"]), _bounded("code", record.get("error") or "ok")).inc()
    for flag, count in (record.get("flags") or {}).items():
        _m["flags"].labels(_bounded("flag", flag)).inc(count)
    if denied := len((record.get("policy") or {}).get("deny", ())):
        _m["denials"].inc(denied)


def tokens(count: int) -> None:
    if _m and count:
        _m["tokens"].inc(count)


def cache(hit: bool) -> None:
    if _m:
        _m["cache"].labels("hit" if hit else "miss").inc()


class Durations(SpanProcessor):
    """Times every `contextgw.<operation>` span, so each operation has a latency histogram."""

    def on_end(self, span) -> None:
        operation = span.name.removeprefix("contextgw.")
        ours = operation != span.name and "." not in operation  # an operation, not one of the store's spans
        if _m and ours and span.end_time and span.start_time:
            _m["duration"].labels(_bounded("operation", operation)).observe((span.end_time - span.start_time) / 1e9)


def scrape() -> bytes:
    from prometheus_client import generate_latest
    return generate_latest(init()["registry"])


def mount(app, ctx, P) -> None:
    """Switch metrics on when `metrics.enabled` is set: serve them on `metrics.port`, or at /metrics for an admin."""
    cfg = ctx.cfg
    if not cfg.metrics_enabled:
        return
    try:
        init()
    except ImportError:
        raise RuntimeError("metrics.enabled needs prometheus-client: pip install 'contextgw[metrics]'") from None
    trace.get_tracer_provider().add_span_processor(Durations())
    if cfg.metrics_port:
        from prometheus_client import start_http_server
        start_http_server(cfg.metrics_port, addr="0.0.0.0", registry=_m["registry"])
        log.info("metrics on port %d, with no token: keep it off the public network", cfg.metrics_port)
        return
    from contextgw.guardrails import identity  # here, since telemetry imports this module before the guardrails exist
    api = APIRouter()

    @api.get("/metrics", include_in_schema=False)
    def metrics(p: P):
        if not identity.is_admin(p):
            raise ContextgwError("forbidden", "metrics need an admin token")
        return Response(scrape(), media_type="text/plain; version=0.0.4; charset=utf-8")

    app.include_router(api)

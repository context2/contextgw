# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Metrics over OTLP, off by default: sent with the traces and audit events to `telemetry.otlp_endpoint`."""
import logging
import threading

from opentelemetry import trace
from opentelemetry.sdk.trace import SpanProcessor

from contextgw.core.model import VERSION

log = logging.getLogger("contextgw")
PREFIX = "contextgw."
INTERVAL = 60_000  # milliseconds between exports
CAPS = {"operation": 128, "code": 48, "flag": 48}  # distinct values a label may take; any more count as "other"
BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30]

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


def init(endpoint: str | None = None, readers: list | None = None):
    """Make the meter and the instruments, once. `endpoint` exports over OTLP; `readers` are extra readers (tests)."""
    global _m
    with _lock:
        if _m:
            return _m
        from opentelemetry.sdk.metrics import MeterProvider
        from opentelemetry.sdk.resources import Resource

        readers = list(readers or [])
        if endpoint:
            from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
            from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader

            exporter = OTLPMetricExporter(endpoint=f"{endpoint.rstrip('/')}/v1/metrics")
            readers.append(PeriodicExportingMetricReader(exporter, export_interval_millis=INTERVAL))
        provider = MeterProvider(resource=Resource.create({"service.name": "contextgw", "service.version": VERSION}),
                                 metric_readers=readers)
        meter = provider.get_meter("contextgw", VERSION)
        _m = {
            "provider": provider,
            "requests": meter.create_counter(f"{PREFIX}requests", "{request}",
                                             "Audited operations, by result code (ok or an error code)"),
            "duration": meter.create_histogram(f"{PREFIX}request.duration", "s", "Time an operation took",
                                               explicit_bucket_boundaries_advisory=BUCKETS),
            "tokens": meter.create_counter(f"{PREFIX}returned_tokens", "{token}", "Tokens returned to callers"),
            "cache": meter.create_counter(f"{PREFIX}cache_requests", "{request}", "Search cache lookups"),
            "flags": meter.create_counter(f"{PREFIX}guardrail_flags", "{flag}",
                                          "Guardrail flags raised on returned content"),
            "denials": meter.create_counter(f"{PREFIX}policy_denials", "{decision}",
                                            "Policy decisions that denied access"),
        }
        try:  # CPU, memory and garbage collector series, when the extra is installed
            from opentelemetry.instrumentation.system_metrics import SystemMetricsInstrumentor
            SystemMetricsInstrumentor().instrument(meter_provider=provider)
        except ImportError:
            log.info("no process metrics: pip install 'contextgw[metrics]' adds them")
        return _m


def audit(record: dict) -> None:
    """Count one audit record: the operation and its result, guardrail flags and policy denials."""
    if not _m:
        return
    operation, code = _bounded("operation", record["op"]), _bounded("code", record.get("error") or "ok")
    _m["requests"].add(1, {"operation": operation, "code": code})
    for flag, count in (record.get("flags") or {}).items():
        _m["flags"].add(count, {"flag": _bounded("flag", flag)})
    if denied := len((record.get("policy") or {}).get("deny", ())):
        _m["denials"].add(denied)


def tokens(count: int) -> None:
    if _m and count:
        _m["tokens"].add(count)


def cache(hit: bool) -> None:
    if _m:
        _m["cache"].add(1, {"result": "hit" if hit else "miss"})


class Durations(SpanProcessor):
    """Times every `contextgw.<operation>` span, so each operation has a latency histogram."""

    def on_end(self, span) -> None:
        operation = span.name.removeprefix("contextgw.")
        ours = operation != span.name and "." not in operation  # an operation, not one of the store's spans
        if _m and ours and span.end_time and span.start_time:
            seconds = (span.end_time - span.start_time) / 1e9
            _m["duration"].record(seconds, {"operation": _bounded("operation", operation)})


def mount(app, ctx, P) -> None:
    """Switch metrics on when `metrics.enabled` is set: they go to `telemetry.otlp_endpoint` every minute."""
    cfg = ctx.cfg
    if not cfg.metrics_enabled:
        return
    if not cfg.otlp_endpoint:
        log.warning("metrics.enabled is set but telemetry.otlp_endpoint is not: metrics are recorded and not sent")
    init(cfg.otlp_endpoint)
    trace.get_tracer_provider().add_span_processor(Durations())

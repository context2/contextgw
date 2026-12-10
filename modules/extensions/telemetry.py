# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""OpenTelemetry for every operation, always on: every request runs in a trace, so every audit record carries a
trace id and a span id. Exporting is what `telemetry.otlp_endpoint` turns on; without one, traces stay in-process.

- Spans join the caller's trace through W3C Trace Context (`traceparent`, `tracestate`).
- Each audit record carries its span's trace and span ids, and is emitted as an OTel log event (`contextgw.audit`)
  in that trace, so a collector holds the audit trail beside the traces it explains.
- The latest spans stay in memory for the console's trace view: each replica keeps the ones it handled."""

import threading
from collections import deque
from datetime import UTC, datetime

from opentelemetry import _logs, trace
from opentelemetry._logs import SeverityNumber
from opentelemetry.sdk.trace import SpanProcessor
from opentelemetry.trace import StatusCode

_tracer = trace.get_tracer("contextgw")
_events = _logs.get_logger("contextgw.audit")


def span(name: str, **attributes):
    return _tracer.start_as_current_span(name, attributes={k: v for k, v in attributes.items() if v is not None})


def ids() -> dict:
    """The current span's W3C trace and span ids, in hex; none outside a trace."""
    context = trace.get_current_span().get_span_context()
    if not context.is_valid:
        return {}
    return {"trace_id": format(context.trace_id, "032x"), "span_id": format(context.span_id, "016x")}


def audit(record: dict) -> None:
    """An audit record as an OTel log event in the current trace. Its attributes are the record's fields, which
    never hold content, queries or tokens."""
    attributes = {}
    for key, value in record.items():
        if key == "policy":
            attributes["contextgw.policy.allow"] = value["allow"]
            attributes["contextgw.policy.deny"] = value["deny"]
        elif key not in ("ts", "trace_id", "span_id") and value is not None:
            attributes[f"contextgw.{key}"] = value
    failed = "error" in record
    _events.emit(event_name="contextgw.audit", body=record["op"], attributes=attributes,
                 severity_number=SeverityNumber.WARN if failed else SeverityNumber.INFO,
                 severity_text="WARN" if failed else "INFO")


class RecentSpans(SpanProcessor):
    """The latest finished spans in this process."""

    def __init__(self, size: int = 5000):
        self.spans: deque[dict] = deque(maxlen=size)
        self.lock = threading.Lock()

    def on_end(self, span) -> None:
        context, parent = span.get_span_context(), span.parent
        record = {"trace_id": format(context.trace_id, "032x"), "span_id": format(context.span_id, "016x"),
                  "parent_id": format(parent.span_id, "016x") if parent else None, "name": span.name,
                  "start": span.start_time, "end": span.end_time, "error": span.status.status_code == StatusCode.ERROR,
                  "attributes": dict(span.attributes or {})}
        with self.lock:
            self.spans.append(record)

    def snapshot(self) -> list[dict]:
        with self.lock:
            return list(self.spans)


RECENT = RecentSpans()


def _iso(ns: int) -> str:
    return datetime.fromtimestamp(ns / 1e9, UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _by_trace() -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = {}
    for record in RECENT.snapshot():
        grouped.setdefault(record["trace_id"], []).append(record)
    return grouped


def traces(limit: int = 200, hidden: tuple[str, ...] = ()) -> list[dict]:
    """Recent traces, newest first, each summarised by its root span; roots named with a `hidden` prefix are left
    out."""
    out = []
    for trace_id, members in _by_trace().items():
        ids = {m["span_id"] for m in members}
        root = min((m for m in members if m["parent_id"] not in ids), key=lambda m: m["start"], default=members[0])
        if root["name"].startswith(hidden):
            continue
        start, end = min(m["start"] for m in members), max(m["end"] for m in members)
        out.append({"trace_id": trace_id, "name": root["name"], "start": _iso(start),
                    "duration_ms": round((end - start) / 1e6, 3), "spans": len(members),
                    "error": any(m["error"] for m in members), "attributes": root["attributes"]})
    out.sort(key=lambda t: t["start"], reverse=True)
    return out[:limit]


def trace_spans(trace_id: str) -> list[dict]:
    """One trace's spans in start order, timed from the trace's start; empty when it is no longer held."""
    members = sorted(_by_trace().get(trace_id, []), key=lambda m: m["start"])
    if not members:
        return []
    origin = members[0]["start"]
    return [{"span_id": m["span_id"], "parent_id": m["parent_id"], "name": m["name"], "start": _iso(m["start"]),
             "offset_ms": round((m["start"] - origin) / 1e6, 3), "duration_ms": round((m["end"] - m["start"]) / 1e6, 3),
             "error": m["error"], "attributes": m["attributes"]} for m in members]


_ready = False


def setup(endpoint: str | None, service: str = "contextgw") -> None:
    """Trace every operation, so each one has real trace and span ids; export spans and audit events over OTLP when
    an endpoint is configured. The providers are global, so only the first call sets them."""
    global _ready
    if _ready:
        return
    from opentelemetry.sdk._logs import LoggerProvider
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider

    resource = Resource.create({"service.name": service})
    spans = TracerProvider(resource=resource)
    events = LoggerProvider(resource=resource)
    spans.add_span_processor(RECENT)
    if endpoint:
        from opentelemetry.exporter.otlp.proto.http._log_exporter import OTLPLogExporter
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        base = endpoint.rstrip("/")
        spans.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=f"{base}/v1/traces")))
        events.add_log_record_processor(BatchLogRecordProcessor(OTLPLogExporter(endpoint=f"{base}/v1/logs")))
    trace.set_tracer_provider(spans)
    _logs.set_logger_provider(events)
    _ready = True


def propagate(app) -> None:
    """Continue the caller's W3C trace: each request's spans become children of its `traceparent`."""
    from opentelemetry import context
    from opentelemetry.propagate import extract

    @app.middleware("http")
    async def trace_context(request, call_next):
        token = context.attach(extract(dict(request.headers)))
        try:
            return await call_next(request)
        finally:
            context.detach(token)

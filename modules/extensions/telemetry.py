# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""OpenTelemetry for every operation, always on: every request runs in a trace, so every audit record carries a
trace id and a span id. Exporting is what `telemetry.otlp_endpoint` turns on; without one, traces stay in-process.

- Spans join the caller's trace through W3C Trace Context (`traceparent`, `tracestate`).
- Each audit record carries its span's trace and span ids, and is emitted as an OTel log event (`cx.audit`) in that
  trace, so a collector holds the audit trail beside the traces it explains."""

from opentelemetry import _logs, trace
from opentelemetry._logs import SeverityNumber

_tracer = trace.get_tracer("cx")
_events = _logs.get_logger("cx.audit")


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
            attributes["cx.policy.allow"] = value["allow"]
            attributes["cx.policy.deny"] = value["deny"]
        elif key not in ("ts", "trace_id", "span_id") and value is not None:
            attributes[f"cx.{key}"] = value
    failed = "error" in record
    _events.emit(event_name="cx.audit", body=record["op"], attributes=attributes,
                 severity_number=SeverityNumber.WARN if failed else SeverityNumber.INFO,
                 severity_text="WARN" if failed else "INFO")


_ready = False


def setup(endpoint: str | None, service: str = "cx") -> None:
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

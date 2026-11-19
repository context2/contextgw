# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""OpenTelemetry spans for every operation when the API is installed, joined to the caller's trace through W3C Trace
Context (`traceparent`, `tracestate`); a no-op otherwise."""

from contextlib import nullcontext

try:
    from opentelemetry import trace

    _tracer = trace.get_tracer("cx")
except ImportError:  # optional `otel` extra
    _tracer = None


def span(name: str, **attributes):
    if _tracer is None:
        return nullcontext()
    return _tracer.start_as_current_span(name, attributes={k: v for k, v in attributes.items() if v is not None})


def setup(endpoint: str | None, service: str = "cx") -> None:
    """Export spans over OTLP when an endpoint is configured."""
    if not endpoint or _tracer is None:
        return
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    provider = TracerProvider(resource=Resource.create({"service.name": service}))
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=f"{endpoint.rstrip('/')}/v1/traces")))
    trace.set_tracer_provider(provider)


def propagate(app) -> None:
    """Continue the caller's W3C trace: each request's spans become children of its `traceparent`."""
    if _tracer is None:
        return
    from opentelemetry import context
    from opentelemetry.propagate import extract

    @app.middleware("http")
    async def trace_context(request, call_next):
        token = context.attach(extract(dict(request.headers)))
        try:
            return await call_next(request)
        finally:
            context.detach(token)

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""OpenTelemetry spans for every operation when the API is installed; a no-op otherwise."""
from __future__ import annotations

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

---
title: Observability
---

## Health

```bash
curl -s localhost:8080/cx/v1/health
```

```json
{"status": "ok", "version": "0.0.2", "components": {"store": "sqlite", "events": "connected"}}
```

No token is needed. Optional components report their state (for example `events: connecting` or `connected`), so orchestrators can wait for readiness.

## Admin status

```bash
curl -s localhost:8080/cx/v1/admin/status -H "Authorization: Bearer $ADMIN_TOKEN"
```

Per space: `document_count`, `last_updated`, active `version`, `pinned` and `last_sync` (`synced_at`, `chunks_written`, `failed_connectors`, `unparsed`, `version`, and `quarantined` if any). Also memory counts per owner. Admins are those holding an [`admin` grant](identity-provider.md#admins).

## Audit log

Every operation, including denials, appends one JSON line to `storage.audit` (default `.cx/audit.jsonl`):

```json
{"ts": "2026-11-18T06:00:00.123+00:00", "request_id": "req_0123456789ab", "agent": "dev-assistant",
 "user": "alice", "op": "search", "spaces": ["engineering"], "document_ids": ["service-deployment"],
 "policy": {"allow": ["read:engineering"], "deny": ["read:finance"]},
 "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736", "span_id": "00f067aa0ba902b7"}
```

Records may also carry `flags` (counts) and `error` (the code). They never hold content, queries, tokens or error messages. `capabilities`, `health` and `usage` are not audited. Flags on chat replies appear as op `chat_reply`.

Query it, newest first:

```bash
curl -s "localhost:8080/cx/v1/admin/audit?agent=dev-assistant&op=search&since=2026-11-01T00:00:00Z&limit=50" \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

Filters: `agent`, `user`, `op`, `since`, `until` (ISO 8601 with a zone) and `limit` (100, up to 1000). The file is not rotated by the gateway.

## Traces and audit events

Every request is traced with OpenTelemetry. Export is off until you set an OTLP/HTTP endpoint:

```yaml
telemetry:
  otlp_endpoint: env:OTLP_ENDPOINT    # for example http://localhost:4318
```

- Spans are named `cx.<operation>`, with `agent`, `user` and `request_id`, and join the caller's W3C `traceparent`.
- Each audit record carries `trace_id` and `span_id`, and is also exported as an OTel log event, `cx.audit`.
- Traces go to `/v1/traces` and logs to `/v1/logs`. The service name is `cx`.
- OpenTelemetry is part of the base install.

## Bundled collector and Jaeger

```bash
docker compose -f deploy/compose.yaml up --build
open http://localhost:16686      # Jaeger UI
```

`deploy/otel/collector.yaml` receives OTLP (HTTP 4318, gRPC 4317), sends traces to Jaeger and summarises logs on stdout. To send the audit trail to your own system, add an exporter to the `logs` pipeline.

On Kubernetes:

```bash
kubectl -n cx-system logs deploy/cx -c provider
kubectl -n cx-system port-forward svc/jaeger 16686:16686
```

Jaeger there keeps traces in memory. It and Valkey have no authentication, so restrict them with a NetworkPolicy.

## Stream audit records over NATS

With `events.nats` set (`nats` extra), each record is published to `cx.audit` as a CloudEvents 1.0 binary-mode message: `ce-type: cx.audit`, `ce-source: /cx`, `ce-id` the request id, `ce-subject` the operation, with the record as data. See [NATS ingestion](../userguide/connectors.md#push-changes-over-nats).

## Request ids

Responses and errors carry `request_id`. Search the audit log for it when a caller reports a problem.

The console's Overview, Agents and Audit log pages show the same data, and its Quality page runs the golden set and conformance kit. See [Console](console.md) and [Troubleshooting](../troubleshooting.md).

## Verify the audit log

Each audit line carries a digest of the line before it. Set `AUDIT_KEY` so that someone who can write the file cannot recompute the chain.

```bash
cx audit-verify
```

It exits non-zero at the first edited, removed or reordered line. It cannot detect lines removed from the end, and it expects one gateway process per log file.

---
title: Observability
---

## Health

```bash
curl -s localhost:8080/cx/v1/health
```

```json
{"status": "ok", "version": "0.7.8", "components": {"store": "postgres+qdrant", "postgres": "ok", "qdrant": "ok", "events": "connected"}}
```

No token is needed. `postgres` and `qdrant` report each database. `events` appears when NATS is configured. Optional components report their state (for example `events: connecting` or `connected`).

For probes, use the two routes below. Neither needs a token.

| Route | Answers | Use it for |
|---|---|---|
| `GET /cx/v1/health/live` | 200 `{"status": "ok"}` while the process serves | Liveness and startup probes |
| `GET /cx/v1/health/ready` | The health body: 200, or 503 while PostgreSQL or Qdrant is unreachable | Readiness probes and load balancers |

A replica that loses a database stops getting traffic but is not restarted, and comes back when the database does. NATS does not affect readiness.

## Store consistency

PostgreSQL holds the content and Qdrant the vectors. Vector writes happen inside the PostgreSQL transaction, but the two cannot commit together, so a failure between them can leave a vector behind. Check them against each other:

```bash
cx store check            # report; exit status 1 when they disagree
cx store check --repair   # fix it
```

```json
{"rows": 1520, "points": 1521, "stray": 1, "missing": 0, "stale": 0, "repaired": false}
```

PostgreSQL is the source of truth. `stray` points belong to no row and are deleted. `missing` rows have no vector and are embedded again with the configured model; without an embedding model they are not counted. `stale` points carry the wrong spaces or grants and are rewritten. If the Qdrant collection is lost, `--repair` rebuilds it from PostgreSQL. Writes wait while the check runs, on every replica; searches do not.

## Admin status

```bash
curl -s localhost:8080/cx/v1/admin/status -H "Authorization: Bearer $ADMIN_TOKEN"
```

Per space: `document_count`, `last_updated`, active `version`, `pinned` and `last_sync` (`synced_at`, `chunks_written`, `failed_connectors`, `unparsed`, `version`, and `quarantined` if any). Also memory counts per owner. Admin only.

## Audit log

Every operation, including denials, appends one JSON line to `storage.audit` (default `.contextgw/audit.jsonl`, in the data directory):

```json
{"ts": "2026-11-18T06:00:00.123+00:00", "request_id": "req_0123456789ab", "agent": "dev-assistant",
 "user": "alice", "op": "search", "spaces": ["engineering"], "document_ids": ["service-deployment"],
 "policy": {"allow": ["read:engineering"], "deny": ["read:finance"]},
 "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736", "span_id": "00f067aa0ba902b7"}
```

Records carry the caller's `role` (`admin`, `developer`, `member`, or none for an agent token without one), and may also carry `flags` (counts) and `error` (the code). `admin_override` counts results an admin received that its own grants would not have reached, and the record's `policy.allow` lists `admin_override:<action>:<space>` for each space an admin used only as an admin. They never hold content, queries, tokens or error messages. `capabilities`, `health` and `usage` are not audited. Flags on chat replies appear as op `chat_reply`.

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

- Spans are named `contextgw.<operation>`, with `agent`, `user` and `request_id`, and join the caller's W3C `traceparent`.
- Each audit record carries `trace_id` and `span_id`, and is also exported as an OTel log event, `contextgw.audit`.
- Traces go to `/v1/traces` and logs to `/v1/logs`. The service name is `contextgw`.
- OpenTelemetry is part of the base install.

## Metrics

Prometheus metrics are off until you turn them on. The image has what they need; on a plain install, add the `metrics` extra (`pip install 'contextgw[metrics]'`).

```yaml
metrics:
  enabled: true
  port: 0          # 0: /metrics on the main port; a number: a port of its own
```

With `port: 0`, `GET /metrics` needs an admin token. Prometheus sends it as a bearer token:

```yaml
scrape_configs:
  - job_name: contextgw
    authorization: {credentials_file: /etc/prometheus/contextgw-token}   # from `cx token me --role admin --ttl 31536000`
    static_configs: [{targets: ["contextgw:8080"]}]
```

With a port number, the gateway serves metrics on that port only, with no token, and not on the main port. Keep that port inside the cluster and out of any public ingress or route.

| Series | Labels | Counts |
|---|---|---|
| `contextgw_requests_total` | `operation`, `code` | Audited operations. `code` is `ok` or the error code |
| `contextgw_request_duration_seconds` | `operation` | A histogram of how long operations took |
| `contextgw_returned_tokens_total` | none | Tokens returned to callers |
| `contextgw_cache_requests_total` | `result` (`hit`, `miss`) | Search cache lookups |
| `contextgw_guardrail_flags_total` | `flag` | Guardrail flags raised on returned content |
| `contextgw_policy_denials_total` | none | Policy decisions that denied access |
| `contextgw_build_info` | `version` | Always 1 |

Process, platform and garbage collector series come with them (the `process_` ones only on Linux).

Labels never hold a user, an agent, a query or a document. A label also takes at most a fixed number of distinct values, and any further ones count as `other`, so the series count cannot grow. `capabilities`, `health` and `usage` are not audited, so they are not in `contextgw_requests_total`.

## Traces in the console

The console's **Traces** page (Observability) lists the requests this gateway handled recently: operation, agent, status, span count and duration. Open one to see its spans as a waterfall: the operation, then the store's keyword search, the Qdrant vector search, the row lookup and the cache, each with its attributes. An audit record's trace ID links to its trace.

- Each gateway keeps its latest 5,000 spans in memory, so the page shows what that replica handled since it started. For a cluster-wide history, forward traces with `OTLP_ENDPOINT`.
- The console's own calls are left out.
- Span attributes never hold content, queries or tokens.

## The bundled collector

The image carries the OpenTelemetry Collector. When `OTLP_ENDPOINT` is set, the entrypoint starts it on `127.0.0.1:4318`, points the gateway at it, and the collector batches and forwards traces and audit events to `OTLP_ENDPOINT`. Unset, the collector does not run and traces stay in the console. Its configuration is `/etc/contextgw/otel/collector.yaml`; mount your own over it to add backends, headers or sampling.

To send the audit trail to your own system, point `OTLP_ENDPOINT` at your collector and route the `contextgw.audit` log events there.

On Kubernetes:

```bash
kubectl -n contextgw logs deploy/contextgw
```

Set `OTLP_ENDPOINT` on the Deployment to export traces.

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

After a [retention](storage.md#retention) sweep, the lines that were kept are chained again, so it passes. It exits non-zero at the first edited, removed or reordered line. It cannot detect lines removed from the end, and it expects one gateway process per log file.

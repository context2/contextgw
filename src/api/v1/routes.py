# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""REST binding at /cx/v1: each route authenticates the caller and passes the request to `Context`."""
import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

from contextgw.api.v1 import schemas as rq
from contextgw.services.context import Context

READY_TTL = 3.0  # seconds a readiness answer is reused: a database that goes down shows within this


def reused(check: Callable[[], dict], ttl: float = READY_TTL) -> Callable[[], Awaitable[dict]]:
    """`check` run in a thread at most once per `ttl`; callers that come while it runs share that one round."""
    last: list = [0.0, None]
    running: list = [None]

    async def get() -> dict:
        if last[1] is not None and time.monotonic() - last[0] < ttl:
            return last[1]
        task = running[0]
        if task is None or task.done() or task.get_loop() is not asyncio.get_running_loop():
            task = running[0] = asyncio.ensure_future(asyncio.to_thread(check))
        body = await asyncio.shield(task)
        last[:] = [time.monotonic(), body]
        return body
    return get


def rest_router(ctx: Context, P) -> APIRouter:
    """`P` is the authenticated-caller parameter type (see dependencies)."""
    api = APIRouter(prefix="/cx/v1")

    def route(method: str, path: str, op: str, name: str, schema=None, status: int = 200) -> None:
        """A route straight onto one operation; a request body, if any, is validated by `schema`."""
        if schema is None:
            def endpoint(p: P):
                return getattr(ctx, op)(p)
        else:
            def endpoint(p: P, req: schema):
                return getattr(ctx, op)(p, req)
        api.add_api_route(path, endpoint, methods=[method], name=name, status_code=status)

    for spec in (("GET", "/capabilities", "capabilities", "capabilities"), ("GET", "/spaces", "list_spaces", "spaces"),
                 ("POST", "/search", "search", "search", rq.SearchRequest),
                 ("POST", "/documents", "ingest", "ingest", rq.IngestRequest, 201),
                 ("GET", "/tables", "list_tables", "tables"),
                 ("POST", "/tables/query", "query_table", "table_query", rq.TableQuery),
                 ("POST", "/tables/ask", "ask_table", "table_ask", rq.TableQuestion),
                 ("GET", "/admin/status", "admin_status", "admin_status"), ("GET", "/usage", "usage", "usage"),
                 ("POST", "/memories", "remember", "remember", rq.RememberRequest, 201)):
        route(*spec)

    # Each intelligence_<op> operation at /cx/v1/intelligence/<path>
    for method, path, op, *schema in (
            ("POST", "classify", "classify", rq.ClassifyRequest), ("POST", "route", "route", rq.RouteRequest),
            ("POST", "score", "score", rq.ScoreRequest), ("POST", "evaluate", "evaluate", rq.ScoreRequest),
            ("POST", "risk", "risk", rq.RiskRequest), ("POST", "discover", "discover", rq.DiscoverRequest),
            ("GET", "usage", "usage"), ("GET", "policies", "policies"),
            ("PUT", "policies", "policy_update", rq.PolicyUpdate),
            ("PUT", "features", "feature_update", rq.FeatureUpdate),
            ("POST", "policies/compare", "compare", rq.PolicyCompare), ("POST", "review", "review", rq.ReviewAction),
            ("POST", "lifecycle", "lifecycle", rq.LifecycleRequest),
            ("POST", "contradictions", "contradictions", rq.LifecycleRequest),
            ("POST", "intent", "intent", rq.IntentRequest), ("POST", "expand", "expand", rq.ExpandRequest),
            ("POST", "budget", "budget", rq.BudgetRequest), ("POST", "freshness", "freshness", rq.FreshnessRequest),
            ("GET", "trust", "trust"), ("POST", "gate", "gate", rq.GateRequest),
            ("POST", "guard", "guard", rq.GuardRequest), ("POST", "judge", "judge", rq.JudgeRequest),
            ("POST", "consistency", "consistency", rq.ConsistencyRequest), ("POST", "tune", "tune", rq.TuneRequest)):
        route(method, f"/intelligence/{path}", f"intelligence_{op}", f"intelligence_{op}", *schema)

    @api.get("/intelligence/decisions")
    def intelligence_decisions(p: P, req: Annotated[rq.DecisionQuery, Query()]):
        return ctx.intelligence_decisions(p, req)

    @api.get("/agents/{agent}/discovery")
    def agent_discovery(p: P, agent: str):
        return ctx.intelligence_discovery(p, {"agent": agent})

    @api.put("/agents/{agent}/discovery")
    def agent_discovery_update(p: P, agent: str, req: rq.DiscoverySettings):
        return ctx.intelligence_discovery_update(p, {"agent": agent, **req.model_dump(exclude_none=True)})

    @api.get("/intelligence/gaps")
    def intelligence_gaps(p: P, req: Annotated[rq.GapQuery, Query()]):
        return ctx.intelligence_gaps(p, req)

    @api.get("/intelligence/review")
    def intelligence_reviews(p: P, req: Annotated[rq.ReviewQuery, Query()]):
        return ctx.intelligence_reviews(p, req)

    @api.get("/documents/{document_id}")
    def fetch(p: P, document_id: str, section: str | None = None, token_budget: int | None = None):
        return ctx.fetch_document(p, {"document_id": document_id, "section": section, "token_budget": token_budget})

    @api.get("/chunks/{chunk_id}/related")
    def related(p: P, chunk_id: str, top_k: int | None = None):
        return ctx.get_related(p, {"chunk_id": chunk_id, "top_k": top_k})

    @api.get("/graph")
    def graph(p: P, space: Annotated[list[str] | None, Query()] = None):
        return ctx.graph(p, {"spaces": space})

    @api.delete("/documents/{document_id}")
    def delete(p: P, document_id: str):
        return ctx.delete_document(p, {"document_id": document_id})

    @api.post("/augment")
    def augment(p: P, req: rq.AugmentRequest):
        out = ctx.augment(p, req)
        return JSONResponse(out["body"], headers={"X-Request-Id": out["request_id"]})

    @api.get("/memories")
    def recall(p: P, req: Annotated[rq.RecallRequest, Query()]):
        return ctx.recall(p, req)

    @api.delete("/memories")
    def forget(p: P, memory_id: str | None = None):
        return ctx.forget(p, {"memory_id": memory_id})

    @api.post("/admin/sync")
    def admin_sync(p: P, force: bool = False):
        return ctx.sync(p, {"force": force})

    @api.get("/admin/audit")
    def admin_audit(p: P, req: Annotated[rq.AuditQuery, Query()]):
        return ctx.admin_audit(p, req)

    @api.get("/admin/spaces/{space_id}/versions")
    def versions(p: P, space_id: str):
        return ctx.admin_versions(p, {"space_id": space_id})

    @api.post("/admin/spaces/{space_id}/{action}")
    def version_action(p: P, space_id: str, action: str, to: str | None = None, label: str | None = None):
        """`snapshot` (optional `label`), `rollback` (`to`, e.g. v3; pins the space) or `resume`."""
        return ctx.admin_versions(p, {"space_id": space_id, "action": action, "version": to, "label": label})

    @api.post("/hooks/{space_id}", status_code=202)
    async def hook(space_id: str, request: Request):
        """Signed webhook from a source system (Standard Webhooks or GitHub): re-sync the space now."""
        return ctx.webhook(space_id, await request.body(), dict(request.headers))

    @api.get("/health")
    def health():
        return ctx.health()

    @api.get("/health/live")
    async def live():
        return {"status": "ok"}

    checked = reused(ctx.health)

    @api.get("/health/ready", description="503 while PostgreSQL is unreachable; checked at most every few seconds")
    async def ready():
        body = await checked()
        return JSONResponse(body, 503 if "unavailable" in body["components"].values() else 200)

    return api

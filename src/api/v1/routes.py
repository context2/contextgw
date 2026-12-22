# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""REST binding at /cx/v1: each route authenticates the caller and passes the request to `Context`."""
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

from contextgw.api.v1 import schemas as rq
from contextgw.services.context import Context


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

    for spec in (("POST", "/intelligence/classify", "intelligence_classify", "intelligence_classify",
                  rq.ClassifyRequest),
                 ("POST", "/intelligence/route", "intelligence_route", "intelligence_route", rq.RouteRequest),
                 ("POST", "/intelligence/score", "intelligence_score", "intelligence_score", rq.ScoreRequest),
                 ("POST", "/intelligence/evaluate", "intelligence_evaluate", "intelligence_evaluate", rq.ScoreRequest),
                 ("POST", "/intelligence/risk", "intelligence_risk", "intelligence_risk", rq.RiskRequest),
                 ("POST", "/intelligence/discover", "intelligence_discover", "intelligence_discover",
                  rq.DiscoverRequest),
                 ("GET", "/intelligence/usage", "intelligence_usage", "intelligence_usage"),
                 ("GET", "/intelligence/policies", "intelligence_policies", "intelligence_policies"),
                 ("PUT", "/intelligence/policies", "intelligence_policy_update", "intelligence_policy_update",
                  rq.PolicyUpdate),
                 ("PUT", "/intelligence/features", "intelligence_feature_update", "intelligence_feature_update",
                  rq.FeatureUpdate),
                 ("POST", "/intelligence/policies/compare", "intelligence_compare", "intelligence_compare",
                  rq.PolicyCompare),
                 ("POST", "/intelligence/review", "intelligence_review", "intelligence_review", rq.ReviewAction),
                 ("POST", "/intelligence/lifecycle", "intelligence_lifecycle", "intelligence_lifecycle",
                  rq.LifecycleRequest),
                 ("POST", "/intelligence/contradictions", "intelligence_contradictions",
                  "intelligence_contradictions", rq.LifecycleRequest),
                 ("POST", "/intelligence/intent", "intelligence_intent", "intelligence_intent", rq.IntentRequest),
                 ("POST", "/intelligence/expand", "intelligence_expand", "intelligence_expand", rq.ExpandRequest),
                 ("POST", "/intelligence/budget", "intelligence_budget", "intelligence_budget", rq.BudgetRequest),
                 ("POST", "/intelligence/freshness", "intelligence_freshness", "intelligence_freshness",
                  rq.FreshnessRequest),
                 ("GET", "/intelligence/trust", "intelligence_trust", "intelligence_trust"),
                 ("POST", "/intelligence/gate", "intelligence_gate", "intelligence_gate", rq.GateRequest),
                 ("POST", "/intelligence/guard", "intelligence_guard", "intelligence_guard", rq.GuardRequest),
                 ("POST", "/intelligence/judge", "intelligence_judge", "intelligence_judge", rq.JudgeRequest),
                 ("POST", "/intelligence/consistency", "intelligence_consistency", "intelligence_consistency",
                  rq.ConsistencyRequest),
                 ("POST", "/intelligence/tune", "intelligence_tune", "intelligence_tune", rq.TuneRequest)):
        route(*spec)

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
    def live():
        return {"status": "ok"}

    @api.get("/health/ready", description="503 while PostgreSQL is unreachable")
    def ready():
        return JSONResponse(body := ctx.health(), 503 if "unavailable" in body["components"].values() else 200)

    return api

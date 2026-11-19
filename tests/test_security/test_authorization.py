# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""0.0.7 · 2. Authorization: space and document ACLs, delegation, groups, fail-closed policy, revocation, isolation
before ranking, and cross-space and cross-tenant attempts. Each test runs on every available storage backend."""
import json
import threading
import time
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from cx.core.model import Chunk, CXError, Principal
from cx.guardrails.authorization import OpaPolicy
from cx.services.memory import SPACE as MEMORY
from cx.services.retrieval.tables import table_name

from ..conftest import DEV, OUTSIDER, SECURITY, HashEmbedder
from ..test_api.test_mcp import server_url  # noqa: F401  (fixture)
from .conftest import ACME, GLOBEX, make_context

INCIDENT = "security-incident-review"
MODES = ["keyword", "vector", "hybrid"]
FINANCE = Principal("fin-bot", None, ("group:finance",))


def docs(out: dict) -> set[str]:
    return {r["document_id"] for r in out["results"]}


def denied(call, code: str = "forbidden") -> CXError:
    with pytest.raises(CXError) as e:
        call()
    assert e.value.code == code, e.value.message
    return e.value


def push(ctx, p, space, doc_id, content, read=("*",), **extra):
    return ctx.ingest(p, {"space_id": space, "document_id": doc_id, "content": content, "acl": {"read": list(read)},
                          **extra})


# Space-level ACLs

@pytest.mark.parametrize("mode", MODES)
def test_space_acl_in_every_search_mode(sctx, mode):
    hits = sctx.search(OUTSIDER, {"query": "deploy service rollback token", "mode": mode, "top_k": 50})["results"]
    assert hits and {h["space_id"] for h in hits} == {"company"}
    dev = sctx.search(DEV, {"query": "deploy service rollback", "mode": mode, "top_k": 50})["results"]
    assert {h["space_id"] for h in dev} <= {"engineering", "company"}


def test_space_acl_on_every_read_operation(sctx):
    assert [s["space_id"] for s in sctx.list_spaces(OUTSIDER)["spaces"]] == ["company"]
    assert {s["space_id"] for s in sctx.graph(OUTSIDER)["spaces"]} == {"company"}
    assert sctx.list_tables(OUTSIDER)["tables"] == []  # the release log lives in engineering
    assert {t["space_id"] for t in sctx.list_tables(DEV)["tables"]} == {"engineering"}
    denied(lambda: sctx.fetch_document(OUTSIDER, {"document_id": "service-deployment"}), "not_found")


# Document-level ACLs

@pytest.mark.parametrize("mode", MODES)
def test_document_acl_in_every_search_mode(sctx, mode):
    query = {"query": "leaked deploy token revoked build log", "mode": mode, "top_k": 50}
    assert INCIDENT in docs(sctx.search(SECURITY, query))
    assert INCIDENT not in docs(sctx.search(DEV, query))


def test_document_acl_on_every_read_operation(sctx):
    chunk = next(r for r in sctx.search(SECURITY, {"query": "leaked deploy token"})["results"]
                 if r["document_id"] == INCIDENT)
    denied(lambda: sctx.fetch_document(DEV, {"document_id": INCIDENT}), "not_found")
    denied(lambda: sctx.get_related(DEV, {"chunk_id": chunk["chunk_id"]}), "not_found")
    graph = {d["document_id"] for s in sctx.graph(DEV)["spaces"] for d in s["documents"]}
    assert INCIDENT not in graph
    related = sctx.get_related(DEV, {"chunk_id": sctx.search(DEV, {"query": "deploy"})["results"][0]["chunk_id"]})
    assert INCIDENT not in docs(related)
    expanded = sctx.search(DEV, {"query": "deploy token", "expand": 3})
    assert INCIDENT not in docs(expanded)
    counts = {s["space_id"]: s["document_count"] for s in sctx.list_spaces(DEV)["spaces"]}
    assert counts["engineering"] == 2


def test_delete_needs_read_access_to_the_document(sctx):
    """A writer of the space who can't read a document can't learn of it, or delete it."""
    writer = Principal("eng-writer", None, ("group:engineering",))
    denied(lambda: sctx.delete_document(writer, {"document_id": INCIDENT}), "not_found")
    assert INCIDENT in docs(sctx.search(SECURITY, {"query": "leaked deploy token"}))


# Agent and user intersection

@pytest.mark.parametrize("mode", MODES)
def test_delegation_is_the_intersection(sctx, mode):
    query = {"query": "leaked deploy token", "mode": mode, "top_k": 50}
    strong_user = Principal("dev-assistant", "alice", ("group:engineering", "group:security"))
    assert INCIDENT not in docs(sctx.search(strong_user, query))  # the agent itself lacks group:security
    weak_agent = Principal("random-bot", "bob", ("group:engineering", "group:security"))
    assert {s["space_id"] for s in sctx.list_spaces(weak_agent)["spaces"]} == {"company"}
    weak_user = Principal("dev-assistant", "carol", ())
    assert {s["space_id"] for s in sctx.list_spaces(weak_user)["spaces"]} == {"company"}


def test_user_grants_on_documents(sctx):
    """Acting for a user, both the agent and the user must be granted: a user-only document is invisible to agents."""
    query = {"query": "payments failover"}
    agent_for_alice = Principal("dev-assistant", "alice", ("group:engineering",))
    agent_for_bob = Principal("dev-assistant", "bob", ("group:engineering",))
    push(sctx, DEV, "engineering", "alice-notes", "Alice runbook for the payments failover", read=["user:alice"])
    assert all("alice-notes" not in docs(sctx.search(p, query)) for p in (agent_for_alice, agent_for_bob, DEV))
    push(sctx, DEV, "engineering", "alice-notes", "Alice runbook for the payments failover",
         read=["user:alice", "agent:dev-assistant"])
    assert "alice-notes" in docs(sctx.search(agent_for_alice, query))
    assert "alice-notes" not in docs(sctx.search(agent_for_bob, query))


def test_agent_grants_on_documents(sctx):
    push(sctx, DEV, "engineering", "bot-only", "Bot scratchpad for queue drains", read=["agent:dev-assistant"])
    assert "bot-only" in docs(sctx.search(DEV, {"query": "queue drains"}))
    other = Principal("other-bot", None, ("group:engineering",))
    assert "bot-only" not in docs(sctx.search(other, {"query": "queue drains"}))


# Groups

def test_group_grants_read_and_write(sctx):
    assert {s["space_id"] for s in sctx.list_spaces(FINANCE)["spaces"]} == {"company", "finance"}
    push(sctx, FINANCE, "finance", "budget-2027", "The 2027 budget for cloud spend")
    assert "budget-2027" in docs(sctx.search(FINANCE, {"query": "budget cloud spend"}))
    denied(lambda: sctx.search(DEV, {"query": "budget", "spaces": ["finance"]}))
    denied(lambda: push(sctx, DEV, "finance", "x", "y"))


def test_roles_are_grants_too(cfg, backend):
    spaces = {**cfg.spaces, "ops": replace(cfg.spaces["finance"], space_id="ops", read=["role:sre"], write=[])}
    ctx = make_context(replace(cfg, spaces=spaces), backend)
    assert "ops" in {s["space_id"] for s in ctx.list_spaces(Principal("x", None, ("role:sre",)))["spaces"]}
    assert "ops" not in {s["space_id"] for s in ctx.list_spaces(Principal("x", None, ("group:sre",)))["spaces"]}


# OPA fails closed

@pytest.fixture
def opa():
    """A stand-in OPA: `state["reply"]` is the body, `state["status"]` the code, `state["delay"]` a stall."""
    state = {"reply": {"result": True}, "status": 200, "delay": 0.0, "calls": 0}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802
            state["calls"] += 1
            self.rfile.read(int(self.headers["Content-Length"]))
            time.sleep(state["delay"])
            body = state["reply"] if isinstance(state["reply"], bytes) else json.dumps(state["reply"]).encode()
            self.send_response(state["status"])
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1/data/cx/allow", state
    server.shutdown()


@pytest.mark.parametrize("reply,status", [
    ({"result": False}, 200), ({}, 200), ({"result": "true"}, 200), ({"result": 1}, 200),
    ({"result": {"allow": True}}, 200), ([True], 200), (b"not json", 200), (b"", 200), ({"result": True}, 500),
    ({"result": True}, 403),
])
def test_opa_anything_but_a_literal_true_denies(opa, reply, status):
    url, state = opa
    state.update(reply=reply, status=status)
    assert OpaPolicy(url).allows(DEV, "engineering", "read") is False


def test_opa_timeouts_and_outages_deny(opa):
    url, state = opa
    state["delay"] = 0.5
    assert OpaPolicy(url, timeout=0.1).allows(DEV, "engineering", "read") is False
    assert OpaPolicy("http://127.0.0.1:9/v1/data/cx/allow").allows(DEV, "engineering", "read") is False


def test_opa_failures_are_not_cached(opa):
    url, state = opa
    policy = OpaPolicy(url)
    state["status"] = 503
    assert policy.allows(DEV, "engineering", "read") is False
    state["status"] = 200
    assert policy.allows(DEV, "engineering", "read") is True  # recovered at once


def test_opa_outage_denies_every_operation(cfg, backend):
    ctx = make_context(cfg, backend, policy={"type": "opa", "url": "http://127.0.0.1:9/v1/data/cx/allow"})
    assert ctx.list_spaces(DEV)["spaces"] == []
    assert ctx.search(DEV, {"query": "deploy"})["results"] == []
    denied(lambda: ctx.search(DEV, {"query": "deploy", "spaces": ["engineering"]}))
    denied(lambda: ctx.fetch_document(DEV, {"document_id": "service-deployment"}), "not_found")
    denied(lambda: push(ctx, DEV, "engineering", "x", "y"))
    assert ctx.graph(DEV)["spaces"] == [] and ctx.list_tables(DEV)["tables"] == []


def test_opa_receives_the_full_principal(opa, cfg, backend):
    url, state = opa
    seen = []

    class Recording(OpaPolicy):
        def allows(self, p, space_id, action):
            seen.append((p.agent, p.user, p.groups, space_id, action))
            return super().allows(p, space_id, action)

    ctx = make_context(cfg, backend)
    ctx.policy = Recording(url)
    ctx.list_spaces(Principal("dev-assistant", "alice", ("group:engineering",)))
    assert ("dev-assistant", "alice", ("group:engineering",), "engineering", "read") in seen


# Revocation

@pytest.mark.parametrize("cache_ttl", [0, 60])
def test_revoking_a_space_grant_applies_at_once(cfg, backend, cache_ttl):
    ctx = make_context(cfg, backend, cache_ttl=cache_ttl)
    query = {"query": "deploy service rollback"}
    assert "engineering" in {r["space_id"] for r in ctx.search(DEV, query)["results"]}
    ctx.cfg.spaces["engineering"].read.remove("group:engineering")
    ctx.cfg.spaces["engineering"].read.remove("agent:dev-assistant")
    assert "engineering" not in {r["space_id"] for r in ctx.search(DEV, query)["results"]}  # not from the cache
    denied(lambda: ctx.search(DEV, {**query, "spaces": ["engineering"]}))


def test_narrowing_a_document_acl_applies_at_once(sctx):
    push(sctx, DEV, "engineering", "runbook", "Failover runbook for the ledger database")
    assert "runbook" in docs(sctx.search(DEV, {"query": "ledger failover"}))
    push(sctx, SECURITY, "engineering", "runbook", "Failover runbook for the ledger database", read=["group:security"])
    for mode in MODES:
        assert "runbook" not in docs(sctx.search(DEV, {"query": "ledger failover", "mode": mode}))
    denied(lambda: sctx.fetch_document(DEV, {"document_id": "runbook"}), "not_found")
    assert "runbook" in docs(sctx.search(SECURITY, {"query": "ledger failover"}))


def test_deleted_documents_are_gone_everywhere(sctx):
    push(sctx, DEV, "engineering", "temp", "Temporary note about kafka partitions")
    sctx.delete_document(DEV, {"document_id": "temp"})
    for mode in MODES:
        assert "temp" not in docs(sctx.search(DEV, {"query": "kafka partitions", "mode": mode}))
    denied(lambda: sctx.fetch_document(DEV, {"document_id": "temp"}), "not_found")


def test_revoked_group_in_a_new_token_loses_access(sctx):
    before = Principal("dev-assistant", None, ("group:engineering", "group:security"))
    after = Principal("dev-assistant", None, ("group:engineering",))  # the next token no longer carries the group
    assert INCIDENT in docs(sctx.search(before, {"query": "leaked deploy token"}))
    assert INCIDENT not in docs(sctx.search(after, {"query": "leaked deploy token"}))


# Isolation before ranking

@pytest.mark.parametrize("mode", MODES)
def test_unauthorized_documents_never_influence_ranking(sctx, mode):
    query = {"query": "deploy token rollback service", "mode": mode, "top_k": 10}

    def ranking():
        return [(r["chunk_id"], r["score"]) for r in sctx.search(DEV, query)["results"]]

    before = ranking()
    for i in range(15):  # hidden documents dense with the query terms
        push(sctx, SECURITY, "engineering", f"hidden-{i}", "deploy token rollback service " * (i + 1),
             read=["group:security"])
    assert ranking() == before
    assert any(r["document_id"].startswith("hidden-") for r in sctx.search(SECURITY, query)["results"])


def test_hidden_documents_cannot_move_bm25_statistics(sctx):
    """Document frequency and average length both come from what the caller may see."""
    store = sctx.store
    store.upsert([Chunk("v1", "v1", "acme", "rotate vault credentials", {"source": "t"}, {"read": ["*"]}),
                  Chunk("v2", "v2", "acme", "deploy the payments service", {"source": "t"}, {"read": ["*"]})])

    def scores():
        return [(c.chunk_id, round(s, 6)) for c, s in store.search("vault credentials", None, ["acme"],
                                                                   [["*"]], {}, 10)]

    before = scores()
    rare = [Chunk(f"r{i}", f"r{i}", "acme", "unrelated words only", {"source": "t"}, {"read": ["group:x"]})
            for i in range(30)]  # would lower avgdl and raise idf if counted
    store.upsert(rare)
    common = [Chunk(f"c{i}", f"c{i}", "acme", "vault " * 200 + "credentials", {"source": "t"}, {"read": ["group:x"]})
              for i in range(30)]  # would raise df and avgdl if counted
    store.upsert(common)
    assert scores() == before


@pytest.mark.parametrize("mode", ["keyword", "vector"])
def test_filtering_happens_before_candidate_selection(sctx, mode):
    """Hidden near-perfect matches outnumber top_k many times over; the visible weaker match must still come back.
    A store that took the top candidates first and filtered after would return nothing."""
    exact = "quarterly revenue forecast model"
    hidden = [Chunk(f"h{i}", f"h{i}", "acme", exact, {"source": "t"}, {"read": ["group:hidden"]}) for i in range(200)]
    visible = Chunk("v", "v", "acme", "revenue notes and a forecast draft", {"source": "t"}, {"read": ["*"]})
    chunks = [*hidden, visible]
    sctx.store.upsert(chunks, HashEmbedder().embed([c.text for c in chunks]))
    vector = HashEmbedder().embed([exact])[0] if mode == "vector" else None
    found = sctx.store.search("" if mode == "vector" else exact, vector, ["acme"], [["*"]], {}, 1)
    assert [c.chunk_id for c, _ in found] == ["v"]


# Cross-space attempts

def test_cross_space_attempts(sctx):
    for spaces in (["finance"], ["engineering"], ["company", "finance"], ["nope"], [MEMORY], ["_versions"],
                   ["engineering@v1"], ["*"], [""]):
        denied(lambda s=spaces: sctx.search(OUTSIDER, {"query": "budget", "spaces": s}))
    denied(lambda: sctx.graph(OUTSIDER, {"spaces": ["engineering"]}))
    denied(lambda: sctx.ask_table(OUTSIDER, {"question": "how many releases?", "spaces": ["engineering"]}))
    release_log = table_name("engineering", "release-log")
    with pytest.raises(CXError):
        sctx.query_table(OUTSIDER, {"sql": f"SELECT * FROM {release_log}"})
    assert sctx.query_table(DEV, {"sql": f"SELECT COUNT(*) AS n FROM {release_log}"})["rows"]


def test_reserved_spaces_cannot_be_written(sctx):
    admin = Principal("root", None, ("group:engineering", "group:cx-admins", "group:finance"))
    for space in (MEMORY, "_versions", "engineering@v9", "nope"):
        denied(lambda s=space: push(sctx, admin, s, "x", "planted"))


def test_writes_stay_in_their_space(sctx):
    """Company is readable by everyone but writable by no one; a shared document id does not cross spaces."""
    denied(lambda: push(sctx, DEV, "company", "onboarding", "replaced"))
    denied(lambda: sctx.delete_document(DEV, {"document_id": "onboarding"}))
    assert "onboarding" in docs(sctx.search(OUTSIDER, {"query": "onboarding"}))
    push(sctx, DEV, "engineering", "onboarding", "Engineering onboarding: get repository access")
    company = sctx.fetch_document(OUTSIDER, {"document_id": "onboarding"})
    assert company["space_id"] == "company" and "repository access" not in company["content"]


async def test_mcp_resource_cannot_cross_spaces(server_url, auth):  # noqa: F811
    from ..test_api.test_mcp import mcp
    async with mcp(server_url, auth("random-bot")) as c:
        for uri in ("cx://company/service-deployment",  # an engineering document, addressed under company
                    "cx://engineering/service-deployment", "cx://engineering/security-incident-review"):
            with pytest.raises(Exception, match="not_found"):
                await c.read_resource(uri)


# Cross-tenant attempts

def test_cross_tenant_isolation(sctx):
    push(sctx, ACME, "acme", "pricing", "Acme confidential pricing: 40 percent discount for renewals")
    push(sctx, GLOBEX, "globex", "pricing", "Globex confidential pricing: 15 percent discount for renewals")
    for mode in MODES:
        found = sctx.search(ACME, {"query": "confidential pricing discount renewals", "mode": mode})["results"]
        assert "acme" in {r["space_id"] for r in found} and "globex" not in {r["space_id"] for r in found}
        assert all("Globex" not in r["content"] for r in found)
    assert sctx.fetch_document(ACME, {"document_id": "pricing"})["content"].count("Acme") == 1
    assert "Acme" not in sctx.fetch_document(GLOBEX, {"document_id": "pricing"})["content"]
    assert {s["space_id"] for s in sctx.list_spaces(ACME)["spaces"]} == {"company", "acme"}
    assert {s["space_id"] for s in sctx.graph(ACME)["spaces"]} == {"company", "acme"}
    denied(lambda: sctx.search(ACME, {"query": "pricing", "spaces": ["globex"]}))
    denied(lambda: push(sctx, ACME, "globex", "pricing", "overwritten by acme"))
    sctx.delete_document(ACME, {"document_id": "pricing"})  # deletes Acme's copy only
    assert "15 percent" in sctx.fetch_document(GLOBEX, {"document_id": "pricing"})["content"]


def test_cross_tenant_memories(sctx):
    acme_alice = Principal("assistant", "alice@acme", ("group:tenant-acme",))
    globex_alice = Principal("assistant", "alice@globex", ("group:tenant-globex",))
    sctx.remember(acme_alice, {"messages": "my acme account number is 1234"})
    assert sctx.recall(globex_alice, {"query": "account number"})["results"] == []
    assert sctx.forget(globex_alice, {})["forgotten"] == []
    assert sctx.recall(acme_alice, {"query": "account number"})["results"]


def test_backends_enforce_identical_isolation(cfg):
    """The same principals and queries see exactly the same documents, and get the same denials, on every backend."""
    from ..test_services.test_stores import BACKENDS

    available = [b if isinstance(b, str) else b.values[0] for b in BACKENDS
                 if isinstance(b, str) or not any(m.args[0] for m in b.marks)]
    principals = [DEV, SECURITY, OUTSIDER, FINANCE, ACME, GLOBEX,
                  Principal("dev-assistant", "alice", ("group:engineering", "group:security"))]
    queries = ["deploy token rollback", "leaked deploy token", "vendor onboarding billing", "budget"]

    def fingerprint(ctx) -> list:
        push(ctx, ACME, "acme", "pricing", "Acme pricing discount")
        push(ctx, SECURITY, "engineering", "sec-only", "deploy token rotation steps", read=["group:security"])
        out = []
        for p in principals:
            out.append(sorted((s["space_id"], s["document_count"]) for s in ctx.list_spaces(p)["spaces"]))
            for q in queries:
                for mode in MODES:
                    out.append(sorted(docs(ctx.search(p, {"query": q, "mode": mode, "top_k": 50}))))
            for doc in ("service-deployment", INCIDENT, "pricing", "sec-only", "onboarding"):
                try:
                    out.append(ctx.fetch_document(p, {"document_id": doc})["space_id"])
                except CXError as e:
                    out.append(e.code)
            try:
                ctx.search(p, {"query": "x", "spaces": ["engineering"]})
                out.append("ok")
            except CXError as e:
                out.append(e.code)
        return out

    prints = {b: fingerprint(make_context(cfg, b)) for b in available}
    assert len(prints) >= 2, "needs a second backend (qdrant-client, or CX_PG_DSN)"
    first = next(iter(prints.values()))
    assert all(p == first for p in prints.values()), {b: p == first for b, p in prints.items()}

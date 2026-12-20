# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Isolation guarantees: hidden content never leaks, not even through ranking."""
import pytest

from contextgw.core.model import ContextgwError, Principal

from ..conftest import DEV, OUTSIDER, SECURITY

INCIDENT = "security-incident-review"


def ids(results):
    return {r["document_id"] for r in results["results"]}


def test_outsider_sees_only_the_company_space(ctx):
    assert {s["space_id"] for s in ctx.list_spaces(OUTSIDER)["spaces"]} == {"company"}
    hits = ctx.search(OUTSIDER, {"query": "deploy service rollback"})["results"]
    assert hits and {h["space_id"] for h in hits} == {"company"}


def test_document_acl_narrows_inside_a_readable_space(ctx):
    query = {"query": "leaked deploy token"}
    assert INCIDENT in ids(ctx.search(SECURITY, query))
    assert INCIDENT not in ids(ctx.search(DEV, query))


def test_space_counts_hide_unreadable_documents(ctx):
    counts = {s["space_id"]: s["document_count"] for s in ctx.list_spaces(DEV)["spaces"]}
    assert counts["engineering"] == 2  # the guide and the release log, not the incident review


def test_delegation_is_the_intersection_of_agent_and_user(ctx):
    acting = Principal("dev-assistant", "alice", ("group:engineering", "group:security"))
    assert INCIDENT not in ids(ctx.search(acting, {"query": "leaked deploy token"}))
    weak_agent = Principal("random-bot", "bob", ("group:engineering",))
    assert {s["space_id"] for s in ctx.list_spaces(weak_agent)["spaces"]} == {"company"}


def test_graph_shows_only_visible_partitions(ctx):
    dev = {s["space_id"]: {d["document_id"] for d in s["documents"]} for s in ctx.graph(DEV)["spaces"]}
    assert dev == {"engineering": {"service-deployment", "release-log"},
                   "company": {"onboarding", "vendor-integrations", "legacy-billing"}}
    sec = {s["space_id"]: {d["document_id"] for d in s["documents"]} for s in ctx.graph(SECURITY)["spaces"]}
    assert INCIDENT in sec["engineering"]


def test_unauthorised_document_and_chunk_are_not_found(ctx):
    secret = ctx.search(SECURITY, {"query": "leaked deploy token"})["results"][0]
    for call in (lambda: ctx.fetch_document(DEV, {"document_id": secret["document_id"]}),
                 lambda: ctx.get_related(DEV, {"chunk_id": secret["chunk_id"]})):
        with pytest.raises(ContextgwError) as e:
            call()
        assert e.value.code == "not_found"


def test_unknown_and_forbidden_spaces_are_indistinguishable(ctx):
    errors = []
    for space in ("finance", "does-not-exist"):
        with pytest.raises(ContextgwError) as e:
            ctx.search(OUTSIDER, {"query": "budget", "spaces": [space]})
        errors.append((e.value.code, e.value.message.replace(space, "<s>")))
    assert errors[0] == errors[1] == ("forbidden", "space '<s>' is not accessible")

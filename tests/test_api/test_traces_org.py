# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Traces are per organization: a tenant reads its own, in product words, and never another's."""

import json

import pytest

from contextgw.extensions import telemetry, trace_view

from .test_console import BASE, managed_app

FORBIDDEN = ("control:", "u-0a1b2c3d4e5f", "/srv/contextgw", "CONTEXTGW_", "values.yaml", "helm", "gpt-4o", "bge-large",
             "claude", "openai", "sentence-transformers", "postgres", "pgvector", "opentelemetry")


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    folder.mkdir()
    (folder / "index.html").write_text("<!doctype html><title>Context Gateway console</title>")
    return folder


@pytest.fixture
def admin(auth):
    return auth("ops-bot", role="admin")


def spans_of(org: str) -> list[dict]:
    return [s for s in telemetry.RECENT.snapshot() if s["attributes"].get("org") == org and s["parent_id"] is None]


def test_a_tenant_reads_its_own_traces_and_never_another_organizations(cfg, dist, auth):
    c = managed_app(cfg, dist)
    try:
        ada, bob = auth("ada-admin", role="admin", org="ada"), auth("bob-admin", role="admin", org="bob")
        c.get("/cx/v1/spaces", headers=ada)
        c.get("/cx/v1/spaces", headers=bob)
        ours = c.get(f"{BASE}/traces", headers=ada).json()["traces"]
        theirs = c.get(f"{BASE}/traces", headers=bob).json()["traces"]
        assert ours and theirs and not {t["trace_id"] for t in ours} & {t["trace_id"] for t in theirs}
        bobs = {s["trace_id"] for s in spans_of("bob")}
        assert bobs and {t["trace_id"] for t in ours}.isdisjoint(bobs)
        for trace_id in bobs:
            assert c.get(f"{BASE}/traces/{trace_id}", headers=ada).status_code == 404
        mine = next(iter({t["trace_id"] for t in theirs} & bobs))
        assert c.get(f"{BASE}/traces/{mine}", headers=bob).status_code == 200
    finally:
        c.__exit__(None, None, None)


def test_a_tenant_never_sees_the_platforms_traces_and_the_operator_sees_all(cfg, dist, admin, auth):
    c = managed_app(cfg, dist)
    try:
        ada = auth("ada-admin", role="admin", org="ada")
        c.get("/cx/v1/spaces", headers=ada)
        c.get("/cx/v1/spaces", headers=admin)  # the platform's own call
        platform = max((s for s in telemetry.RECENT.snapshot() if s["attributes"].get("org") == "root"
                        and s["parent_id"] is None and s["name"] == "contextgw.list_spaces"),
                       key=lambda s: s["start"])  # the call just made, not an older one from another test
        assert c.get(f"{BASE}/traces/{platform['trace_id']}", headers=ada).status_code == 404
        everything = {t["trace_id"] for t in c.get(f"{BASE}/traces", headers=admin).json()["traces"]}
        own = c.get(f"{BASE}/traces", headers=ada).json()["traces"]
        assert platform["trace_id"] in everything and len(everything) > len(own)
    finally:
        c.__exit__(None, None, None)


def test_a_developer_sees_traces_and_a_member_does_not(cfg, dist, auth):
    c = managed_app(cfg, dist)
    try:
        dev, member = auth("ada-dev", role="developer", org="ada"), auth("ada-member", role="member", org="ada")
        c.get("/cx/v1/spaces", headers=dev)
        assert c.get(f"{BASE}/traces", headers=dev).status_code == 200
        assert c.get(f"{BASE}/traces", headers=member).status_code == 403
    finally:
        c.__exit__(None, None, None)


INTERNAL = [
    {"trace_id": "a" * 32, "span_id": "1" * 16, "parent_id": None, "name": "contextgw.search", "start": "t",
     "offset_ms": 0, "duration_ms": 12.5, "error": False,
     "attributes": {"agent": "control:plane", "user": "u-0a1b2c3d4e5f", "request_id": "r1", "limit": 5,
                    "model": "gpt-4o", "embedder": "bge-large", "path": "/srv/contextgw/data", "env": "CONTEXTGW_KEY"}},
    {"trace_id": "a" * 32, "span_id": "2" * 16, "parent_id": "1" * 16, "name": "contextgw.store.vectors", "start": "t",
     "offset_ms": 1, "duration_ms": 4, "error": True,
     "attributes": {"agent": "values.yaml via helm", "user": "see values.yaml then helm upgrade", "model": "gpt-4o",
                    "chunks": 3, "reranker": "cross-encoder"}},
    {"trace_id": "a" * 32, "span_id": "3" * 16, "parent_id": "1" * 16, "name": "contextgw.secret_module.sbert",
     "start": "t", "offset_ms": 2, "duration_ms": 1, "error": False, "attributes": {"agent": "dev-assistant"}},
]


def test_the_sanitiser_strips_every_internal_detail():
    out = json.dumps(trace_view.spans(INTERNAL)).lower()
    for word in FORBIDDEN:
        assert word.lower() not in out, word
    names = [s["name"] for s in trace_view.spans(INTERNAL)]
    assert names == ["Search", "Retrieve passages", "Processing"]
    shown = trace_view.spans(INTERNAL)
    assert shown[2]["attributes"] == {"agent": "dev-assistant"}
    assert shown[0]["attributes"] == {"agent": "An agent", "Limit": 5}  # a value with an internal identity is dropped
    assert shown[1]["attributes"] == {"agent": "An agent", "Passages": 3}
    row = trace_view.summary({"trace_id": "a" * 32, "name": "contextgw.augment", "start": "t", "duration_ms": 9,
                              "spans": 3, "error": False, "attributes": INTERNAL[0]["attributes"]})
    assert row["name"] == "Add context" and not any(w.lower() in json.dumps(row).lower() for w in FORBIDDEN)


def test_a_clean_agent_and_user_are_kept_as_they_are():
    span = {**INTERNAL[2], "attributes": {"agent": "support-bot", "user": "ada@example.com"}}
    assert trace_view.spans([span])[0]["attributes"] == {"agent": "support-bot", "user": "ada@example.com"}
    plane = {**INTERNAL[2], "attributes": {"agent": "control:cp", "user": "u-0a1b2c3d4e5f"}}
    assert trace_view.spans([plane])[0]["attributes"] == {"agent": "An agent"}


def test_a_customers_own_labels_survive_even_when_they_name_a_product():
    span = {**INTERNAL[2], "attributes": {"agent": "claude", "user": "claude for alice", "model": "bge-large"}}
    assert trace_view.spans([span])[0]["attributes"] == {"agent": "claude", "user": "claude for alice"}

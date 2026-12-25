# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What a customer's console calls return: product words only, never modules, setup, models or the plane itself."""
from .conftest import agent_headers

BASE = "/cx/v1/control"
INTERNAL = ("presidio", "values.yaml", "env:", "typesafe", "jev-", "control:", "pip ", "identity.sso")
SEEN = ("/cx/v1/admin/console/guardrails", "/cx/v1/admin/status", "/cx/v1/admin/console/spaces/acme-wiki",
        "/cx/v1/admin/console/playground", "/cx/v1/admin/console/agents", "/cx/v1/admin/console/orgs",
        "/cx/v1/admin/console/orgs/acme", "/cx/v1/admin/console/tokens", "/cx/v1/admin/audit?limit=500")


def test_a_tenant_sees_no_modules_setup_models_or_control_plane(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plane.put(f"{BASE}/orgs/acme", json={"name": "Acme", "plan": {"id": "pro", "models": {"embedder": "bge-small"}}})
    plane.post(f"{BASE}/orgs/acme/tokens", json={"subject": "acme-bot"})
    admin = agent_headers(tcfg, "acme-admin", "acme", role="admin")
    plane.post("/cx/v1/search", json={"query": "onboarding"}, headers=admin)
    for path in SEEN:
        shown = plane.get(path, headers=admin)
        assert shown.status_code == 200, (path, shown.text)
        text = shown.text.lower()
        for word in INTERNAL:
            assert word not in text, (path, word)
    guardrails = plane.get(SEEN[0], headers=admin).json()
    assert all(g["extra"] is None and g["requires"] == [] for g in guardrails["available"])
    assert guardrails["settings"] == {} and all(set(t["missing"]) <= {"unavailable"} for t in guardrails["templates"])
    assert set(plane.get("/cx/v1/admin/console/playground", headers=admin).json()) - {"request_id"} == {"agents"}


def test_a_tenant_cannot_open_models_or_plugins(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    admin = agent_headers(tcfg, "acme-admin", "acme", role="admin")
    for path in ("/cx/v1/admin/console/models", "/cx/v1/admin/console/modules", "/cx/v1/admin/console/runtime"):
        assert plane.get(path, headers=admin).status_code == 403, path


def test_the_operator_keeps_the_full_detail(plane, tcfg):
    operator = agent_headers(tcfg, "ops", None, role="admin")
    found = plane.get("/cx/v1/admin/console/guardrails", headers=operator).json()
    assert any(g["extra"] for g in found["available"]) and "rate_per_minute" in found["settings"]

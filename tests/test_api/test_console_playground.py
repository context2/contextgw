# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console playground: search as any agent, without charging the agent."""
import json
from pathlib import Path

from . import test_console
from .test_console import BASE, app_for

admin, dist = test_console.admin, test_console.dist  # the fixtures they use


def issue(c, admin, subject, groups, **more):
    made = c.post(f"{BASE}/tokens", json={"subject": subject, "groups": groups, "ttl_hours": 1, **more}, headers=admin)
    assert made.status_code in (200, 201), made.text
    return made.json()


def test_the_playground_lists_the_agents(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        issue(c, admin, "dev-assistant", ["engineering"])
        seen = c.get(f"{BASE}/playground", headers=admin).json()
        assert set(seen) - {"request_id"} == {"agents"}
        assert {"agent": "dev-assistant", "groups": ["engineering"]} in seen["agents"]


def test_search_runs_as_the_agent_with_its_groups_and_costs_it_nothing(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        issue(c, admin, "outsider-bot", [])
        body = {"query": "deploy canary rollback", "top_k": 20}
        mine = c.post(f"{BASE}/playground/search", json=body, headers=admin).json()
        as_agent = c.post(f"{BASE}/playground/search", json=body | {"agent": "outsider-bot"}, headers=admin).json()
        assert as_agent["as"] == {"agent": "outsider-bot", "user": None, "groups": [], "scopes": [],
                                  "admin": False, "self": False}
        assert "engineering" in {r["space_id"] for r in mine["results"]}  # an admin reads every space
        assert "engineering" not in {r["space_id"] for r in as_agent["results"]}  # the agent does not
        assert as_agent["ms"] >= 0 and mine["as"]["self"] is True
        records = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
        assert not [r for r in records if r["agent"] == "outsider-bot"]  # nothing is recorded as the agent
        assert any(r["op"] == "console_playground_search" for r in records)


def test_a_token_scope_that_forbids_search_forbids_it_in_the_playground(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        issue(c, admin, "writer-bot", ["engineering"], scopes=["cx:write"])
        r = c.post(f"{BASE}/playground/search", json={"query": "deploy", "agent": "writer-bot"}, headers=admin)
        assert r.status_code == 403


def test_the_playground_is_for_admins_and_only_searches(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        agent = auth("dev-assistant", groups=["engineering"])
        assert c.get(f"{BASE}/playground", headers=agent).status_code == 403
        assert c.post(f"{BASE}/playground/search", json={"query": "x"}, headers=agent).status_code == 403
        assert c.post(f"{BASE}/playground/ask", json={"query": "x"}, headers=admin).status_code in (404, 405)

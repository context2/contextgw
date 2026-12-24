# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import time
from dataclasses import replace
from datetime import UTC, datetime

import jwt
import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import Org
from contextgw.gateway.main import build_app
from contextgw.tenancy.service import Tenancy

from .conftest import AUDIENCE, ISSUER, SECRET, agent_headers

BASE = "/cx/v1/control"


def test_without_a_control_plane_configured_the_routes_do_not_exist(cfg):
    with TestClient(build_app(cfg)) as c:
        assert c.get(f"{BASE}/manifest").status_code == 404
        assert c.post(f"{BASE}/connect", json={"name": "x"}).status_code == 404


def now_claims(**changes):
    now = int(time.time())
    return {"iss": ISSUER, "aud": AUDIENCE, "sub": "control-plane", "iat": now, "exp": now + 120, "scope": "control",
            **changes}


def forged(claims: dict, key=SECRET, alg="HS256") -> str:
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, alg)


@pytest.mark.parametrize("header", [
    None,
    "Bearer not-a-token",
    "Bearer " + forged(now_claims(), key="x" * 40),
    "Bearer " + forged(now_claims(exp=int(time.time()) - 10, iat=int(time.time()) - 100)),
    "Bearer " + forged(now_claims(aud="someone-else")),
    "Bearer " + forged(now_claims(iss="someone-else")),
    "Bearer " + forged(now_claims(exp=int(time.time()) + 100_000)),
    "Bearer " + forged(now_claims(scope="cx:read")),
    "Bearer " + forged(now_claims(scope=None)),
    "Bearer " + forged(now_claims(iat=None)),
    "Bearer " + jwt.encode(now_claims(), None, "none"),
])
def test_a_control_call_without_a_good_token_is_refused(plane, header):
    headers = {"Authorization": header} if header else {"Authorization": ""}
    reply = plane.get(f"{BASE}/manifest", headers=headers)
    assert reply.status_code == 401 and reply.json()["code"] == "unauthenticated"


def test_a_user_or_agent_token_cannot_call_the_control_api(plane, auth):
    assert plane.get(f"{BASE}/manifest", headers=auth("dev-assistant", groups=["engineering"])).status_code == 401


def test_the_control_token_cannot_be_used_as_an_agent_token(plane):
    assert plane.post("/cx/v1/search", json={"query": "onboarding"}).status_code == 401


def test_the_manifest_tells_the_control_plane_what_it_can_set(plane):
    body = plane.get(f"{BASE}/manifest").json()
    assert body["adapter"] == 3 and body["connected"] is False
    assert {"spaces", "tokens", "documents", "requests_per_minute", "searches_per_day"} <= set(body["limits"])
    assert set(body["features"]) == {"intelligence", "memory", "skills", "connectors"}
    assert "searches" in body["counters"] and body["org_statuses"] == ["active", "suspended"]


def test_organizations_and_usage_need_a_connection_first(plane):
    for path in ("/orgs", "/orgs/acme", "/usage"):
        reply = plane.get(BASE + path)
        assert reply.status_code == 400 and "connect" in reply.json()["detail"]


def test_connecting_turns_managed_mode_on_and_disconnecting_turns_it_off(plane, auth):
    headers = auth("dev-assistant", groups=["engineering"])
    assert plane.get("/cx/v1/capabilities", headers=headers).json()["control_plane"] == {"configured": True,
                                                                                         "connected": False}
    done = plane.post(f"{BASE}/connect", json={"name": "admin.example", "console_url": "https://console.example"})
    assert done.status_code == 200 and done.json()["connected"] is True
    caps = plane.get("/cx/v1/capabilities", headers=headers).json()
    assert caps["control_plane"]["connected"] is True and caps["organization"]["org_id"] == "root"
    assert plane.delete(f"{BASE}/connect").json()["connected"] is False
    assert plane.get("/cx/v1/capabilities", headers=headers).json()["control_plane"]["connected"] is False


def test_an_organization_is_created_updated_and_removed_by_the_control_plane(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plan = {"id": "pro", "name": "Ultimate", "limits": {"spaces": 5, "searches_per_day": 1000},
            "features": {"memory": True, "connectors": ["files"]}, "models": {"intelligence": "jev-1.16.0"}}
    made = plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": plan})
    assert made.status_code == 200 and made.json()["created"] is True
    assert made.json()["managed"] is True and made.json()["plan"]["limits"]["spaces"] == 5
    # a change that names no plan keeps it; an empty plan clears it
    kept = plane.put(f"{BASE}/orgs/initech", json={"name": "Initech Inc", "status": "suspended"}).json()
    assert kept["created"] is False and kept["status"] == "suspended" and kept["plan"]["id"] == "pro"
    assert plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": {}}).json()["plan"] == {}
    assert plane.get(f"{BASE}/orgs/initech").json()["name"] == "Initech"
    assert "initech" in {o["org_id"] for o in plane.get(f"{BASE}/orgs").json()["orgs"]}
    assert plane.delete(f"{BASE}/orgs/initech").json()["deleted"] is True
    assert plane.get(f"{BASE}/orgs/initech").status_code == 404


@pytest.mark.parametrize("plan, message", [
    ({"price": 10}, "price"),
    ({"limits": {"seats": 3}}, "not one of"),
    ({"limits": {"spaces": -1}}, "whole number"),
    ({"limits": {"spaces": True}}, "whole number"),
    ({"limits": {"spaces": 1.5}}, "whole number"),
    ({"features": {"teleport": True}}, "not one of"),
    ({"features": {"memory": "yes"}}, "true or false"),
    ({"features": {"connectors": "files"}}, "connectors"),
])
def test_a_plan_the_gateway_cannot_enforce_is_refused_not_ignored(plane, plan, message):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    reply = plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": plan})
    assert reply.status_code == 400 and message in reply.json()["detail"]


def test_a_plan_has_any_id_and_the_gateways_own_plans_keep_their_names(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    for plan in ({"name": "Pro"}, {"id": "Bad Id"}, {"id": "gold", "name": "x" * 81}):
        reply = plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": plan})
        assert reply.status_code == 400, plan
    made = plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": {"id": "basic", "name": "Whatever"}})
    assert made.json()["plan"] == {"id": "basic", "name": "Standard"}
    gold = plane.put(f"{BASE}/orgs/initech", json={"plan": {"id": "gold", "name": "Gold", "limits": {"spaces": 9}}})
    assert gold.json()["plan"] == {"id": "gold", "name": "Gold", "limits": {"spaces": 9}}
    assert plane.put(f"{BASE}/orgs/initech", json={"plan": {"id": "enterprise"}}).json()["plan"]["name"] == "enterprise"
    assert plane.get(f"{BASE}/manifest").json()["plans"] == {"free": "Basic", "basic": "Standard", "pro": "Ultimate"}


def test_a_change_leaves_out_nothing_it_does_not_name(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "description": "d", "logo_url": "https://x/l.png",
                                           "status": "suspended", "plan": {"id": "pro"}})
    plane.put(f"{BASE}/orgs/initech-eu", json={"name": "EU", "parent": "initech"})
    kept = plane.put(f"{BASE}/orgs/initech", json={"plan": {"id": "basic"}}).json()
    assert (kept["name"], kept["description"], kept["logo_url"], kept["status"]) == ("Initech", "d", "https://x/l.png",
                                                                                    "suspended")
    assert plane.put(f"{BASE}/orgs/initech-eu", json={"name": "Europe"}).json()["parent"] == "initech"
    assert plane.put(f"{BASE}/orgs/initech-eu", json={"parent": None}).json()["parent"] is None
    assert plane.put(f"{BASE}/orgs/initech", json={"status": "active"}).json()["status"] == "active"


def test_a_plan_names_models_that_are_kept_and_listed(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plan = {"id": "pro", "models": {"embedder": "bge-base", "reranker": "bge-reranker"}}
    plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": plan})
    listed = plane.get(f"{BASE}/models").json()
    assert listed["routing"] is False and listed["orgs"]["initech"]["embedder"] == "bge-base"
    assert set(listed["running"]) == {"embedder", "reranker"}
    bad = plane.put(f"{BASE}/orgs/initech", json={"plan": {"id": "pro", "models": {"embedder": 3}}})
    assert bad.status_code == 400 and "models" in bad.json()["detail"]


def test_deleting_an_organization_with_purge_removes_its_spaces_first(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plane.put(f"{BASE}/orgs/initech", json={"name": "Initech"})
    tcfg.spaces["initech-wiki"] = replace(tcfg.spaces["company"], space_id="initech-wiki", org="initech")
    assert plane.delete(f"{BASE}/orgs/initech").status_code == 400
    out = plane.delete(f"{BASE}/orgs/initech", params={"purge": True}).json()
    assert out["deleted"] is True and out["purged_spaces"] == ["initech-wiki"]
    assert "initech-wiki" not in tcfg.spaces and plane.get(f"{BASE}/orgs/initech").status_code == 404


def test_purge_stops_at_an_organization_with_children(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plane.put(f"{BASE}/orgs/initech", json={"name": "Initech"})
    plane.put(f"{BASE}/orgs/initech-eu", json={"name": "EU", "parent": "initech"})
    assert plane.delete(f"{BASE}/orgs/initech", params={"purge": True}).status_code == 400
    assert plane.get(f"{BASE}/orgs/initech").status_code == 200


def test_modules_are_listed_and_changed_through_the_control_plane_only(plane, tcfg):
    assert plane.get(f"{BASE}/modules").status_code == 400  # not connected yet
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    listed = plane.get(f"{BASE}/modules").json()
    assert "modules" in listed and "extras" in listed
    unknown = plane.post(f"{BASE}/modules/install", json={"extra": "no-such-module"})
    assert unknown.status_code == 404 and "no module" in unknown.json()["detail"]
    assert plane.get(f"{BASE}/manifest").json()["modules"] == ["install", "update", "uninstall"]
    admin = agent_headers(tcfg, "ops-bot", None, role="admin")
    refused = plane.post("/cx/v1/admin/console/modules/install", json={"extra": "no-such-module"}, headers=admin)
    assert refused.status_code == 403 and "control plane" in refused.json()["detail"]
    assert plane.post(f"{BASE}/modules/install", json={"extra": "x"}, headers=admin).status_code == 401


def test_the_console_installs_again_after_the_control_plane_disconnects(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plane.delete(f"{BASE}/connect")
    admin = agent_headers(tcfg, "ops-bot", None, role="admin")
    reply = plane.post("/cx/v1/admin/console/modules/install", json={"extra": "no-such-module"}, headers=admin)
    assert reply.status_code == 404


def test_a_restart_waits_for_the_control_plane_to_connect(plane):
    assert plane.post(f"{BASE}/restart").status_code == 400


def test_a_platform_admin_works_inside_one_organization_with_a_header(tclient, tcfg):
    spaces = lambda **h: {s["space_id"] for s in tclient.get("/cx/v1/spaces", headers=h).json()["spaces"]}  # noqa: E731
    admin = agent_headers(tcfg, "ops-bot", None, role="admin")
    assert spaces(**admin) == set(tcfg.spaces)
    assert spaces(**admin, **{"X-CX-Org": "acme"}) == {"acme-wiki", "acme-eu-wiki"}
    listed = tclient.get("/cx/v1/admin/console/orgs", headers={**admin, "X-CX-Org": "acme"}).json()
    assert listed["current"] == "acme" and {o["org_id"] for o in listed["orgs"]} == {"root", "acme", "globex"}
    member = agent_headers(tcfg, "a-bot", None)
    assert spaces(**member, **{"X-CX-Org": "acme"}) == spaces(**member) == {"company"}
    inside = agent_headers(tcfg, "g-admin", "globex", role="admin")
    assert spaces(**inside, **{"X-CX-Org": "acme"}) == {"globex-wiki"}


def test_the_header_is_ignored_once_a_control_plane_is_connected(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    admin = agent_headers(tcfg, "ops-bot", None, role="admin")
    got = plane.get("/cx/v1/spaces", headers={**admin, "X-CX-Org": "acme"}).json()["spaces"]
    assert {s["space_id"] for s in got} == {"engineering", "company", "finance"}


def test_an_organization_declared_in_values_cannot_be_changed_by_the_control_plane(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    assert plane.put(f"{BASE}/orgs/acme", json={"name": "Acme"}).status_code == 400
    assert plane.delete(f"{BASE}/orgs/acme").status_code == 400
    assert plane.put(f"{BASE}/orgs/root", json={"name": "Root"}).status_code == 400


def test_a_bad_organization_is_refused(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    assert plane.put(f"{BASE}/orgs/Bad_Id", json={"name": "x"}).status_code == 400
    assert plane.put(f"{BASE}/orgs/new", json={"name": "x", "parent": "nowhere"}).status_code == 400
    assert plane.put(f"{BASE}/orgs/new", json={"name": "x", "status": "gone"}).status_code == 400


def test_usage_is_reported_per_organization_and_day_and_is_safe_to_read_again(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    for _ in range(3):
        sent = plane.post("/cx/v1/search", json={"query": "onboarding"}, headers=agent_headers(tcfg, "a-bot", "acme"))
        assert sent.status_code == 200
    plane.post("/cx/v1/search", json={"query": "onboarding"}, headers=agent_headers(tcfg, "g-bot", "globex"))
    day = datetime.now(UTC).strftime("%Y-%m-%d")
    rows = {r["org"]: r for r in plane.get(f"{BASE}/usage", params={"since": day}).json()["usage"]}
    assert rows["acme"]["counts"]["searches"] == 3 and rows["acme"]["day"] == day
    assert rows["globex"]["counts"]["searches"] == 1
    assert rows["acme"]["counts"]["context_tokens"] > 0
    again = {r["org"]: r for r in plane.get(f"{BASE}/usage", params={"since": day}).json()["usage"]}
    assert again["acme"]["counts"]["searches"] == 3
    only = plane.get(f"{BASE}/usage", params={"org": "globex"}).json()["usage"]
    assert {r["org"] for r in only} == {"globex"}
    detail = plane.get(f"{BASE}/orgs/acme/usage").json()
    assert detail["today"]["searches"] == 3 and detail["gauges"]["spaces"] == 1 and detail["gauges"]["documents"] > 0
    assert plane.get(f"{BASE}/usage", params={"since": "yesterday"}).status_code == 400


def test_the_control_plane_mints_the_first_token_of_an_organization(plane, tcfg):
    from contextgw.guardrails import identity
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    made = plane.post(f"{BASE}/orgs/acme/tokens", json={"subject": "acme-owner", "role": "admin", "ttl_hours": 2})
    assert made.status_code == 201 and made.json()["org_id"] == "acme" and made.json()["expires_in"] == 7200
    who = identity.authenticate(f"Bearer {made.json()['token']}", tcfg)
    assert (who.agent, who.org, who.role) == ("acme-owner", "acme", "admin")
    assert plane.post(f"{BASE}/orgs/nowhere/tokens", json={"subject": "x"}).status_code == 404
    assert plane.post(f"{BASE}/orgs/acme/tokens", json={"subject": "x", "scopes": ["cx:admin"]}).status_code == 400
    assert plane.post(f"{BASE}/orgs/acme/tokens", json={"subject": "x", "ttl_hours": 10**6}).status_code == 400


def test_what_was_connected_and_counted_survives_a_restart(tcfg):
    first_orgs = dict(tcfg.orgs)
    one = Tenancy(tcfg)
    one.connect("plane", None)
    one.put(Org("initech", "Initech", managed=True, plan={"id": "pro"}))
    one.meter.add("initech", searches=4, requests=4)
    one.meter.flush()
    two = Tenancy(replace(tcfg, orgs=first_orgs))
    assert two.managed is True and two.connection["name"] == "plane"
    assert two.cfg.orgs["initech"].managed is True and two.plan_of("initech")["id"] == "pro"
    assert two.meter.used("initech", "searches") == 4
    two.meter.add("initech", searches=1)
    assert two.meter.used("initech", "searches") == 5


def test_a_console_host_sends_its_root_to_the_console(tcfg):
    with TestClient(build_app(replace(tcfg, control_console_host="console.example.com"))) as c:
        there = c.get("/", headers={"host": "console.example.com"}, follow_redirects=False)
        assert there.status_code == 308 and there.headers["location"] == "/console/"
        elsewhere = c.get("/", headers={"host": "api.example.com"}, follow_redirects=False)
        assert elsewhere.status_code != 308


def test_a_managed_gateway_never_names_the_model_behind_a_decision(tcfg):
    from .conftest import context, person
    ctx = context(replace(tcfg, intelligence_enabled=True, intelligence_cache_ttl=0))
    caller = person("dev-assistant", None, groups=("group:engineering",))
    plain = ctx.intelligence_route(caller, {"query": "how do I deploy a service"})["decision"]
    assert plain["provider"] == "rules" and "model" in plain["metadata"]
    ctx.tenancy.connect("plane", None)
    managed = ctx.intelligence_route(caller, {"query": "how do I deploy a service"})["decision"]
    assert "provider" not in managed and "model" not in managed["metadata"]
    assert managed["decision_type"] == "context_routing" and "latency_ms" in managed["metadata"]


def test_an_organization_admin_is_not_shown_which_models_its_plan_names(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plan = {"id": "pro", "models": {"embedder": "some-embedder", "reranker": "some-reranker"}}
    plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "plan": plan})
    admin = agent_headers(tcfg, "ops-bot", "initech", role="admin")
    listed = plane.get("/cx/v1/admin/console/orgs", headers=admin).json()
    shown = next(o for o in listed["orgs"] if o["org_id"] == "initech")
    assert shown["plan"]["id"] == "pro" and "models" not in shown["plan"]
    assert "some-embedder" not in plane.get("/cx/v1/capabilities", headers=admin).text
    assert plane.get(f"{BASE}/models").json()["orgs"]["initech"]["embedder"] == "some-embedder"


def test_the_control_plane_adopts_the_tenants_people_made_by_signing_in(tcfg):
    from contextgw.providers.users import table
    from contextgw.tenancy.control import plan_checked
    with TestClient(build_app(tcfg)) as c:
        c.headers["Authorization"] = f"Bearer {forged(now_claims())}"
        c.post(f"{BASE}/connect", json={"name": "plane"})
        uid = "u_" + "b" * 24
        table(tcfg, "users").put(uid, {"iss": "https://idp", "sub": "s-1", "email": "ada@example.com",
                                       "subject": "ada@example.com", "name": "Ada", "role": "admin",
                                       "org": "u-bbbbbbbbbbbb", "org_role": "admin", "status": "active"})
        tenancy = Tenancy(tcfg)  # the same store the gateway reads, as another replica would
        top = tenancy.create_tenant(uid, {"name": "Ada"}, plan_checked({"id": "free", "limits": {"orgs": 3}}))
        tenancy.put(Org("ada-research", "Research", parent=top.org_id, origin="console", created_at="2026-12-23"))
        table(tcfg, "invites").put("linus@example.com", {"org": "ada-research", "role": "developer",
                                                         "invited_by": "ada@example.com", "created_at": 1,
                                                         "expires_at": 2})
        time.sleep(2.1)  # an unknown organization is read again after two seconds
        [row] = c.get(f"{BASE}/tenants").json()["tenants"]
        assert row["org_id"] == row["name"] == top.org_id and row["status"] == "active"
        assert row["hidden"] is True and row["kind"] == "root" and row["org_count"] == 1 and row["max_orgs"] == 3
        assert [o["documents"] for o in row["orgs"]] == [0, 0]
        assert "plan" not in row and row["limit"] == {"orgs": 3, "used": 1}  # only visible organizations count
        assert row["owner"] == {"user_id": uid, "iss": "https://idp", "sub": "s-1", "email": "ada@example.com",
                                "email_verified": True, "name": "Ada"}
        assert [o["org_id"] for o in row["orgs"]] == [top.org_id, "ada-research"]
        assert row["orgs"][1]["parent"] == top.org_id
        assert [(o["hidden"], o["kind"]) for o in row["orgs"]] == [(True, "root"), (False, "org")]
        assert row["members"] == [{"user_id": uid, "sub": "s-1", "iss": "https://idp", "email": "ada@example.com",
                                   "name": "Ada", "org": top.org_id, "role": "admin", "relation": "owner",
                                   "joined_at": top.created_at, "status": "active"}]
        assert [o["plan"] for o in row["orgs"]] == [{}, {"id": "free", "name": "Basic"}]  # the root has none
        assert row["orgs"][0]["billing"] == {}
        assert row["invites"][0]["email"] == "linus@example.com" and row["invites"][0]["created_at"].startswith("1970")
        assert c.get(f"{BASE}/tenants", params={"root": "acme"}).json() == {"tenants": []}  # made here, not owned
        rooted = c.get(f"{BASE}/orgs", params={"root": top.org_id}).json()["orgs"]
        assert {o["org_id"] for o in rooted} == {top.org_id, "ada-research"}
        assert rooted[0]["owner"]["user_id"] == uid and rooted[0]["origin"] == "signup"
        assert (rooted[0]["hidden"], rooted[0]["kind"], rooted[0]["plan"]) == (True, "root", {})
        assert (rooted[1]["hidden"], rooted[1]["kind"]) == (False, "org")
        everyone = {o["org_id"]: o for o in c.get(f"{BASE}/orgs").json()["orgs"]}
        assert everyone["acme"]["origin"] == "config" and everyone["acme"]["owner"] is None
        assert (everyone["acme"]["hidden"], everyone["acme"]["kind"]) == (False, "org")
        assert c.get(f"{BASE}/orgs", params={"root": "nowhere"}).status_code == 404
        pushed = c.put(f"{BASE}/orgs/{top.org_id}", json={"status": "active", "plan": {
            "id": "basic", "limits": {"orgs": 3, "spaces": 3}, "features": {}, "models": {}}})
        assert pushed.status_code == 200 and pushed.json()["created"] is False
        kept = c.get(f"{BASE}/orgs/{top.org_id}").json()
        assert kept["owner"]["user_id"] == uid and kept["created_at"] and kept["hidden"] is True
        assert kept["origin"] == "signup" and kept["plan"] == {} and kept["managed"] is True  # never billed
        assert c.get(f"{BASE}/tenants").json()["tenants"][0]["limit"] == {"orgs": 3, "used": 1}


def test_the_manifest_lists_what_adapter_two_adds(plane):
    body = plane.get(f"{BASE}/manifest").json()
    assert body["adapter"] == 3 and body["tenants"] is body["module_jobs"] is body["agents"] is True
    assert body["max_orgs"] == 3
    assert body["limits"]["orgs"].startswith("organizations a person creates")  # the key stays, a plan never sets it


def test_the_agents_a_gateway_saw_come_from_its_audit_records(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    for who, org in (("calendar-agent", "acme"), ("calendar-agent", "acme-eu"), ("mail-agent", "globex")):
        plane.post("/cx/v1/search", json={"query": "onboarding"}, headers=agent_headers(tcfg, who, org))
    found = {a["agent"]: a for a in plane.get(f"{BASE}/agents").json()["agents"]}
    assert set(found["calendar-agent"]["orgs"]) == {"acme", "acme-eu"} and found["calendar-agent"]["last_seen"]
    assert not any(a.startswith("control:") for a in found)
    only = plane.get(f"{BASE}/agents", params={"org": "globex"}).json()["agents"]
    assert [a["agent"] for a in only] == ["mail-agent"]
    assert plane.get(f"{BASE}/agents", params={"limit": 0}).status_code == 400

# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Skills on hosted plans: a plan with them off is refused in plain words, Basic, Standard and Ultimate are on, caps and gauges apply."""
import pytest

from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import skills
from contextgw.tenancy.control import gauges, plan_checked, skills_of

from ..skills_support import b64, files_of, skill_md
from .conftest import ACME, ACME_ADMIN

BASE = "/cx/v1/control"
TEXT = "Skills are not on this plan."


def plan(ctx, org="acme", **parts) -> None:
    ctx.tenancy.put(Org(org, org.title(), managed=True, plan=parts))


def make(ctx, name="pdf-forms", who=ACME_ADMIN, **kw):
    return skills.console_skills_create(ctx, who, {"name": name, "skill_md": skill_md(name), **kw})


def refused(call, code, *args):
    with pytest.raises(ContextgwError) as e:
        call(*args)
    assert e.value.code == code
    return e.value


def test_plan_with_skills_off_refused_with_plain_message(connected):
    plan(connected, id="free", name="Basic", limits={"spaces": 1}, features={"skills": False})
    asks = ((skills.console_skills_list, ACME_ADMIN, {}),
            (skills.console_skills_create, ACME_ADMIN, {"name": "a", "skill_md": skill_md("a")}),
            (skills.skills_list, ACME, {}), (skills.skills_get, ACME, {"name": "a"}),
            (skills.skills_search, ACME, {"query": "a"}))
    for call, who, req in asks:
        error = refused(call, "plan_required", connected, who, req)
        assert error.message == TEXT and error.status == 402
    assert connected.search(ACME, {"query": "onboarding"})["results"]  # everything else stays on


def test_plan_without_key_follows_plan_id(connected):
    for plan_id, allowed in (("free", True), ("basic", True), ("pro", True)):
        plan(connected, id=plan_id, name=plan_id)
        if allowed:
            assert skills.console_skills_list(connected, ACME_ADMIN, {})["skills"] == []
        else:
            refused(skills.console_skills_list, "plan_required", connected, ACME_ADMIN, {})
    plan(connected, id="pro", name="Ultimate", features={"skills": False})
    assert refused(skills.skills_list, "plan_required", connected, ACME, {}).message == TEXT
    plan(connected, id="free", name="Basic", features={"skills": False})
    assert refused(skills.skills_list, "plan_required", connected, ACME, {}).message == TEXT
    plan(connected, id="custom", name="Custom")  # only the plans that predate skills and name them are on
    refused(skills.skills_list, "plan_required", connected, ACME, {})
    connected.tenancy.put(Org("acme", "Acme", managed=True))  # no plan at all: nothing to refuse
    assert skills.skills_list(connected, ACME, {})["skills"] == []


def test_skill_count_limit(connected):
    plan(connected, id="basic", limits={"skills": 2})
    make(connected, "one")
    make(connected, "two")
    error = refused(make, "quota_exceeded", connected, "three")
    assert error.message == "Your plan allows up to 2 skills."
    skills.console_skills_publish(connected, ACME_ADMIN, {"name": "one", "skill_md": skill_md("one", body="# New\n")})
    shown = skills.console_skills_list(connected, ACME_ADMIN, {})["limits"]["skills"]
    assert shown == {"used": 2, "cap": 2}
    skills.console_skills_delete(connected, ACME_ADMIN, {"name": "two"})
    assert make(connected, "three")["version"] == 1  # a deleted skill frees its place


def test_skill_bytes_limit(connected):
    plan(connected, id="basic", limits={"skill_bytes": 1_000_000})
    big = [{"path": "SKILL.md", "data": b64(skill_md())}, {"path": "a.txt", "data": b64("a" * 600_000)}]
    assert skills.console_skills_create(connected, ACME_ADMIN, {"name": "pdf-forms", "files": big})["version"] == 1
    again = [big[0], {"path": "a.txt", "data": b64("a" * 600_000)}]  # the same file is stored once
    assert skills.console_skills_create(connected, ACME_ADMIN, {"name": "other", "files": [
        {"path": "SKILL.md", "data": b64(skill_md("other"))}, again[1]]})["version"] == 1
    more = [big[0], {"path": "a.txt", "data": b64("b" * 600_000)}]
    error = refused(skills.console_skills_publish, "quota_exceeded", connected, ACME_ADMIN, {
        "name": "pdf-forms", "files": more})
    assert error.message == "Your plan allows up to 1 MB of skills."
    limits = skills.console_skills_list(connected, ACME_ADMIN, {})["limits"]["skill_bytes"]
    assert limits["cap"] == 1_000_000 and 600_000 < limits["used"] < 1_000_000


def test_self_hosted_unlimited(ctx):
    admin = Principal("ops-bot", role="admin")
    for i in range(52):
        skills.console_skills_create(ctx, admin, {"name": f"skill-{i}", "files": files_of(f"skill-{i}")})
    assert skills.console_skills_list(ctx, admin, {})["limits"]["skills"] == {"used": 52, "cap": None}
    assert skills.skills_list(ctx, Principal("any-agent"), {})["skills"]


def test_manifest_lists_skills_and_limits(plane):
    body = plane.get(f"{BASE}/manifest").json()
    assert "skills" in body["features"] and body["features"]["skills"] == ["skills_", "console_skills_"]
    assert {"skills", "skill_bytes"} <= set(body["limits"])
    assert {"skill_review", "skill_recommendation", "skill_quality", "skill_describe"} <= set(
        body["intelligence_features"])


def test_plan_checked_accepts_skills():
    plan_ = plan_checked({"id": "basic", "limits": {"skills": 50, "skill_bytes": 200_000_000},
                          "features": {"skills": True, "intelligence_features": {"skill_review": False}}})
    assert plan_["limits"]["skills"] == 50 and plan_["features"]["skills"] is True
    with pytest.raises(ContextgwError):
        plan_checked({"id": "basic", "features": {"skills": "yes"}})
    with pytest.raises(ContextgwError):
        plan_checked({"id": "basic", "limits": {"skills": -1}})


def test_explicit_intelligence_features_fail_closed(connected):
    refuse = connected.intelligence.refused_by
    plan(connected, id="basic", features={"intelligence": True})
    for feature in ("skill_review", "skill_recommendation", "skill_quality", "skill_describe"):
        assert refuse(ACME, feature) == "basic"  # a plan that never named it does not get it
    assert refuse(ACME, "retrieval_scoring") is None  # the older features stay on by default
    plan(connected, id="pro", features={"intelligence": True, "intelligence_features": {"skill_review": True}})
    assert refuse(ACME, "skill_review") is None and refuse(ACME, "skill_quality") == "pro"
    plan(connected, id="pro", features={"intelligence": True, "intelligence_features": {"skill_review": False}})
    assert refuse(ACME, "skill_review") == "pro"


def test_gauges_include_skills(connected):
    plan(connected, id="basic")
    make(connected)
    held = gauges(connected, "acme")
    assert held["skills"] == 1 and held["skill_bytes"] > 0 and {"spaces", "documents", "tokens"} <= set(held)
    assert gauges(connected, "globex")["skills"] == 0


def test_deleting_an_organization_purges_its_skills(connected):
    plan(connected, id="basic")
    make(connected)
    assert skills_of(connected, "purge_org", "acme") == 1
    assert gauges(connected, "acme")["skills"] == 0 and skills_of(connected, "gauges", "nowhere") == {
        "skills": 0, "skill_bytes": 0}

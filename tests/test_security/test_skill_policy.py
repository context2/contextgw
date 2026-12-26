# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The Skill scan policy: thresholds, locked checks, quarantine, suppressions and rescans, per organization."""
import time

import pytest

from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import skill_policy as sp
from contextgw.extensions import skills
from contextgw.extensions.skills_store import of
from contextgw.guardrails import audit
from contextgw.guardrails import skill_scan as engine
from contextgw.guardrails.skill_scan import SkillFile

from ..test_tenancy.conftest import ACME_ADMIN, GLOBEX_ADMIN, context, customers

MEMBER = Principal("acme-member", role="member", org="acme")
ACL = {"read": ["*"], "write": []}


@pytest.fixture
def ctx(cfg, monkeypatch):
    found = context(customers(cfg))
    found.tenancy.connect("test plane", None)
    for org in ("acme", "globex"):
        plan = {"id": "standard", "name": "Standard", "features": {"skills": True}, "limits": {}}
        found.tenancy.put(Org(org, org.title(), managed=True, plan=plan))
    monkeypatch.setattr(sp, "_later", lambda fn, *args: fn(*args))  # the background work runs where the test can see it
    monkeypatch.setattr(sp, "PAUSE", 0.0)
    return found


def skill_md(name: str, body: str = "", extra: str = "") -> bytes:
    desc = "Handle sample tasks for the team. Use when the user asks about the sample workflow."
    return f"---\nname: {name}\ndescription: {desc}\n{extra}---\n\n# {name}\n\n{body}".encode()


def put(ctx, name: str, body: str = "", extra: str = "", files=(), org: str = "acme", p=ACME_ADMIN) -> dict:
    found = [SkillFile("SKILL.md", skill_md(name, body, extra)), *(SkillFile(*f) for f in files)]
    return skills.publish(ctx, p, org, name, found, {"kind": "upload"}, None, ACL)


def state(ctx, name: str, n: int, org: str = "acme") -> str:
    return of(ctx).version(org, name, n)["state"]


def latest(ctx, name: str, org: str = "acme"):
    return of(ctx).skill(org, name)["latest"]


def set_policy(ctx, p=ACME_ADMIN, **fields) -> dict:
    return sp.console_set_skill_policy(ctx, p, {"block_at": "high", "warn_at": "medium", **fields})


def audited(ctx) -> list[str]:
    return [r["detail"] for r in audit.newest(ctx.cfg.audit) if r.get("op") == "console_skills_state"]


SUDO = ("scripts/prep.sh", b"sudo ls\n")  # one high finding
WIDE = "allowed-tools: Bash(*)\n"  # one medium finding
LOOSE = "Install it with pip install requests\n"  # one medium finding, and no tool escalation


def test_defaults_without_row(ctx):
    policy = sp.policy_of(ctx, "acme")
    assert (policy["block_at"], policy["warn_at"]) == ("high", "medium")
    assert policy["trusted_hosts"] == [] and policy["rules"] == {} and policy["suppressions"] == []
    assert policy["review"] == {"on": True, "raise_to": "warn"} and policy["updated_by"] is None
    assert sp.policy_hash(policy) == sp.policy_hash(sp.policy_of(ctx, "acme"))


def test_the_view_lists_the_checks_and_who_may_edit(ctx):
    view = sp.console_skill_policy(ctx, MEMBER, {})
    assert not view["can_edit"] and len(view["catalog"]) == len(engine.SKILL_RULES)
    first = view["catalog"][0]
    assert set(first) == {"id", "title", "description", "severity", "locked", "default_on"}
    assert any(c["locked"] for c in view["catalog"]) and "review_available" in view
    text = " ".join(c["title"] + c["description"] for c in view["catalog"]).lower()
    assert not any(w in text for w in ("model", "module", "values.yaml", "provider"))


def test_block_and_warn_thresholds(ctx):
    assert put(ctx, "wide", extra=WIDE)["verdict"] == "warn" and state(ctx, "wide", 1) == "served"
    assert put(ctx, "plain")["verdict"] == "pass"
    assert put(ctx, "risky", files=[SUDO])["verdict"] == "block" and state(ctx, "risky", 1) == "quarantined"
    set_policy(ctx, block_at="medium")
    assert state(ctx, "wide", 1) == "quarantined" and latest(ctx, "wide") is None
    set_policy(ctx, block_at="critical", warn_at="critical")
    assert state(ctx, "wide", 1) == "served" and of(ctx).version("acme", "wide", 1)["scan"]["verdict"] == "pass"
    assert state(ctx, "risky", 1) == "served"


def test_locked_rules_cannot_be_disabled_or_suppressed(ctx):
    error = pytest.raises(ContextgwError, set_policy, ctx, rules={"SK-SEC-001": False}).value
    assert error.code == "invalid_request" and "always on" in str(error)
    key = "AK" + "IA" + "J4Q7ZXWV3N5TB2KD"
    assert put(ctx, "leaky", files=[("a.py", f"KEY = '{key}'\n".encode())])["state"] == "quarantined"
    finding = next(f for f in of(ctx).version("acme", "leaky", 1)["scan"]["findings"] if f["rule"] == "SK-SEC-001")
    refused = pytest.raises(ContextgwError, sp.console_skills_suppress, ctx, ACME_ADMIN,
                            {"name": "leaky", "version": 1, "fingerprint": finding["fingerprint"], "reason": "test"})
    assert refused.value.code == "forbidden"
    set_policy(ctx, block_at="critical", rules={"SK-DST-002": False})  # a locked check still blocks at critical
    assert state(ctx, "leaky", 1) == "quarantined"
    unknown = pytest.raises(ContextgwError, set_policy, ctx, rules={"SK-NOPE-001": False})
    assert unknown.value.code == "invalid_request"


def test_a_check_can_be_switched_off(ctx):
    assert put(ctx, "risky", files=[SUDO])["state"] == "quarantined"
    set_policy(ctx, rules={"SK-DST-002": False})
    assert state(ctx, "risky", 1) == "served" and latest(ctx, "risky") == 1
    assert sp.policy_of(ctx, "acme")["rules"] == {"SK-DST-002": False}


def test_trusted_hosts_quiet_exf002(ctx):
    call = ("scripts/send.py", b'import requests\nrequests.post("https://api.acme.com/in")\n')
    assert put(ctx, "sender", files=[call])["state"] == "quarantined"
    set_policy(ctx, trusted_hosts=["*.acme.com"])
    found = sp.check_version(ctx, "acme", "sender", [SkillFile("SKILL.md", skill_md("sender")), SkillFile(*call)],
                             {"name": "sender", "description": "Handle sample tasks. Use when the user asks."}, None)
    assert found["verdict"] == "pass" and found["rules_version"] == engine.RULES_VERSION
    assert set(found) >= {"verdict", "rules_version", "scanned_at", "counts", "findings", "policy_hash"}
    bad = pytest.raises(ContextgwError, set_policy, ctx, trusted_hosts=["not a host!"])
    assert bad.value.code == "invalid_request"


def test_policy_change_reverdicts_without_rescan(ctx, monkeypatch):
    put(ctx, "wide", extra=WIDE)
    monkeypatch.setattr(type(of(ctx)), "blob", lambda *a: pytest.fail("a re-verdict must not read files"))
    before = of(ctx).version("acme", "wide", 1)["scan"]
    assert sp.reverdict_org(ctx, "acme") == 0  # nothing changed: the stored hash matches
    set_policy(ctx, block_at="medium")
    after = of(ctx).version("acme", "wide", 1)["scan"]
    assert after["findings"] == before["findings"] and after["verdict"] == "block"
    assert after["policy_hash"] != before["policy_hash"] and after["scanned_at"] == before["scanned_at"]


def test_served_to_quarantined_moves_latest_back(ctx):
    put(ctx, "tool")
    put(ctx, "tool", body=LOOSE)
    assert latest(ctx, "tool") == 2
    set_policy(ctx, block_at="medium")
    assert state(ctx, "tool", 2) == "quarantined" and latest(ctx, "tool") == 1
    assert of(ctx).skill("acme", "tool")["pinned"] is False
    set_policy(ctx)
    assert state(ctx, "tool", 2) == "served" and latest(ctx, "tool") == 2


def test_everything_blocked_leaves_nothing_to_serve(ctx):
    put(ctx, "tool", extra=WIDE)
    set_policy(ctx, block_at="medium")
    assert latest(ctx, "tool") is None and state(ctx, "tool", 1) == "quarantined"


def test_a_pinned_latest_stays_when_a_newer_version_is_released(ctx):
    put(ctx, "tool")
    put(ctx, "tool", body=LOOSE)
    set_policy(ctx, block_at="medium")
    store = of(ctx)
    store.set_skill("acme", "tool", latest=1, pinned=True)
    set_policy(ctx)  # v2 is clean again, but the owner pinned v1
    assert state(ctx, "tool", 2) == "served" and latest(ctx, "tool") == 1


def test_quarantined_to_served_on_suppression(ctx):
    assert put(ctx, "risky", files=[SUDO])["state"] == "quarantined"
    assert latest(ctx, "risky") is None
    finding = next(f for f in of(ctx).version("acme", "risky", 1)["scan"]["findings"] if f["rule"] == "SK-DST-002")
    out = sp.console_skills_suppress(ctx, ACME_ADMIN, {"name": "risky", "version": 1, "reason": "needed for setup",
                                                       "fingerprint": finding["fingerprint"]})
    assert out["state"] == "served" and out["verdict"] == "pass" and latest(ctx, "risky") == 1
    (kept,) = sp.policy_of(ctx, "acme")["suppressions"]
    assert kept["skill"] == "risky" and kept["rule"] == "SK-DST-002" and kept["reason"] == "needed for setup"
    assert kept["by"] == "acme-admin" and kept["at"]
    shown = of(ctx).version("acme", "risky", 1)["scan"]["findings"]
    assert [f["suppressed"] for f in shown if f["rule"] == "SK-DST-002"] == [True]


def test_a_suppression_belongs_to_one_skill(ctx):
    put(ctx, "one", files=[SUDO])
    put(ctx, "two", files=[SUDO])
    finding = of(ctx).version("acme", "one", 1)["scan"]["findings"][0]
    sp.console_skills_suppress(ctx, ACME_ADMIN, {"name": "one", "version": 1, "fingerprint": finding["fingerprint"],
                                                 "reason": "needed for setup"})
    assert state(ctx, "one", 1) == "served" and state(ctx, "two", 1) == "quarantined"
    again = put(ctx, "one", body="v2\n", files=[SUDO])
    assert again["state"] == "served"


def test_suppress_needs_an_admin_and_a_real_finding(ctx):
    put(ctx, "risky", files=[SUDO])
    body = {"name": "risky", "version": 1, "fingerprint": "0" * 40, "reason": "needed for setup"}
    assert pytest.raises(ContextgwError, sp.console_skills_suppress, ctx, ACME_ADMIN, body).value.code == "not_found"
    assert pytest.raises(ContextgwError, sp.console_skills_suppress, ctx, MEMBER, body).value.code == "forbidden"
    assert pytest.raises(ContextgwError, sp.console_skills_suppress, ctx, ACME_ADMIN,
                         {**body, "reason": ""}).value.code == "invalid_request"


def test_rescan_reads_the_files_again(ctx):
    put(ctx, "risky", files=[SUDO])
    set_policy(ctx, rules={"SK-DST-002": False})
    out = sp.console_skills_rescan(ctx, ACME_ADMIN, {"name": "risky", "version": 1})
    assert out["verdict"] == "pass" and out["state"] == "served" and "counts" in out
    assert pytest.raises(ContextgwError, sp.console_skills_rescan, ctx, MEMBER, {"name": "risky", "version": 1}
                         ).value.code == "forbidden"


def stale(ctx, name: str, n: int = 1) -> None:
    row = of(ctx).version("acme", name, n)
    of(ctx).set_version("acme", name, n, scan={**row["scan"], "rules_version": "old"})


def test_rescan_lease_single_replica(ctx):
    put(ctx, "tool")
    stale(ctx, "tool")
    store = of(ctx)
    store.jobs.put(f"rescan:{engine.RULES_VERSION}", {"state": "running", "at": time.time()})  # another replica
    assert sp.rescan_stale(ctx) == 0
    assert store.version("acme", "tool", 1)["scan"]["rules_version"] == "old"
    store.jobs.take(f"rescan:{engine.RULES_VERSION}")
    assert sp.rescan_stale(ctx) == 1
    assert store.version("acme", "tool", 1)["scan"]["rules_version"] == engine.RULES_VERSION
    assert store.jobs.get(f"rescan:{engine.RULES_VERSION}")["state"] == "done"
    assert sp.rescan_stale(ctx) == 0  # nothing left to do


def test_a_stale_lease_is_taken_over(ctx):
    put(ctx, "tool")
    stale(ctx, "tool")
    of(ctx).jobs.put(f"rescan:{engine.RULES_VERSION}", {"state": "running", "at": time.time() - 2 * sp.LEASE_SECONDS})
    assert sp.rescan_stale(ctx) == 1


def test_new_rules_quarantine_a_served_version(ctx):
    put(ctx, "tool", files=[SUDO])
    set_policy(ctx, rules={"SK-DST-002": False})
    store = of(ctx)
    row = store.version("acme", "tool", 1)
    old = {**row["scan"], "rules_version": "old", "findings": [], "counts": {}, "verdict": "pass"}
    store.set_version("acme", "tool", 1, scan=old, state="served")
    store.set_skill("acme", "tool", latest=1)
    set_policy(ctx, rules={})  # the check is back on, but the stored scan knows nothing of it
    assert state(ctx, "tool", 1) == "served"
    assert sp.rescan_stale(ctx) == 1
    assert state(ctx, "tool", 1) == "quarantined" and latest(ctx, "tool") is None


def test_policy_is_per_org(ctx):
    set_policy(ctx, block_at="critical", trusted_hosts=["acme.com"])
    assert sp.policy_of(ctx, "acme")["block_at"] == "critical"
    other = sp.policy_of(ctx, "globex")
    assert other["block_at"] == "high" and other["trusted_hosts"] == []
    assert sp.console_skill_policy(ctx, GLOBEX_ADMIN, {})["block_at"] == "high"
    put(ctx, "wide", extra=WIDE, org="globex", p=GLOBEX_ADMIN)
    assert of(ctx).version("globex", "wide", 1)["scan"]["verdict"] == "warn"
    assert sp.reverdict_org(ctx, "globex") == 0 and sp.reverdict_org(ctx, "acme") == 0


def test_member_reads_admin_edits(ctx):
    assert sp.console_skill_policy(ctx, MEMBER, {})["block_at"] == "high"
    refused = pytest.raises(ContextgwError, set_policy, ctx, p=MEMBER)
    assert refused.value.code == "forbidden"
    saved = set_policy(ctx, block_at="critical")
    assert saved["block_at"] == "critical" and saved["updated_by"] == "acme-admin" and saved["can_edit"]


def test_warnings_start_at_or_below_blocking(ctx):
    assert pytest.raises(ContextgwError, set_policy, ctx, block_at="medium", warn_at="high").value.code \
        == "invalid_request"


def test_suppressions_can_be_removed_but_not_added_by_the_policy(ctx):
    put(ctx, "risky", files=[SUDO])
    finding = of(ctx).version("acme", "risky", 1)["scan"]["findings"][0]
    sp.console_skills_suppress(ctx, ACME_ADMIN, {"name": "risky", "version": 1, "reason": "needed for setup",
                                                 "fingerprint": finding["fingerprint"]})
    saved = set_policy(ctx, suppressions=[{"fingerprint": "f" * 40}])
    assert saved["suppressions"] == [] and state(ctx, "risky", 1) == "quarantined"


def test_state_change_audited(ctx):
    put(ctx, "tool", extra=WIDE)
    set_policy(ctx, block_at="medium")
    set_policy(ctx)
    found = audited(ctx)
    assert any("tool v1 served->quarantined (SK-TLS-001)" in d for d in found)
    assert any("tool v1 quarantined->served" in d for d in found)


def test_a_review_that_raised_the_verdict_is_kept(ctx):
    put(ctx, "tool")
    store = of(ctx)
    row = store.version("acme", "tool", 1)
    store.set_version("acme", "tool", 1, scan={**row["scan"], "verdict": "warn", "review": {"verdict": "warn",
                                                                                           "state": "done"}})
    set_policy(ctx, block_at="critical")
    after = store.version("acme", "tool", 1)["scan"]
    assert after["static_verdict"] == "pass" and after["verdict"] == "warn" and after["review"]["state"] == "done"


def test_a_review_that_only_repeated_a_block_does_not_hold_a_cleared_skill(ctx):
    assert put(ctx, "risky", files=[SUDO])["state"] == "quarantined"
    store = of(ctx)
    row = store.version("acme", "risky", 1)
    echoed = {"verdict": "block", "static_verdict": "block", "state": "done", "risks": []}
    store.set_version("acme", "risky", 1, scan={**row["scan"], "review": echoed})
    finding = next(f for f in row["scan"]["findings"] if f["rule"] == "SK-DST-002")
    out = sp.console_skills_suppress(ctx, ACME_ADMIN, {"name": "risky", "version": 1, "reason": "needed for setup",
                                                       "fingerprint": finding["fingerprint"]})
    assert out["state"] == "served" and out["verdict"] == "pass" and latest(ctx, "risky") == 1


def test_a_version_held_without_cause_is_served_again_by_the_next_rescan(ctx):
    put(ctx, "tool")
    store = of(ctx)
    row = store.version("acme", "tool", 1)
    held = {**row["scan"], "verdict": "block", "review": {"verdict": "block", "static_verdict": "block",
                                                           "state": "done"}}
    store.set_version("acme", "tool", 1, scan=held, state="quarantined")
    store.set_skill("acme", "tool", latest=None)
    assert sp.rescan_stale(ctx) == 1
    assert state(ctx, "tool", 1) == "served" and latest(ctx, "tool") == 1


def test_the_policy_routes_are_mounted(ctx):
    from typing import Annotated

    from fastapi import Depends, FastAPI
    from fastapi.testclient import TestClient

    app = FastAPI()
    sp.mount(app, ctx, Annotated[Principal, Depends(lambda: ACME_ADMIN)])
    client = TestClient(app)
    path = "/cx/v1/admin/console/guardrails/org/skills"
    assert client.get(path).json()["block_at"] == "high"
    saved = client.put(path, json={"block_at": "critical", "trusted_hosts": ["acme.com"]})
    assert saved.status_code == 200 and saved.json()["block_at"] == "critical"
    assert client.get(path).json()["trusted_hosts"] == ["acme.com"]

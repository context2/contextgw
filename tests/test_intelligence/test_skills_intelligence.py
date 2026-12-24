# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Skill insights: review, suggestions, health check and description helper, on the Ultimate plan only."""
import json
from dataclasses import replace

import httpx
import pytest

from contextgw.core.model import ContextgwError
from contextgw.extensions import skill_policy, skills
from contextgw.extensions import skills_intelligence as si
from contextgw.extensions import skills_store
from contextgw.tenancy.control import plan_checked

from ..test_tenancy.conftest import ACME, ACME_ADMIN, GLOBEX_ADMIN, customers
from .conftest import asked, context, reply, typesafe

ON = dict.fromkeys(si.FEATURES, True)
ULTIMATE = plan_checked({"id": "pro", "features": {"intelligence_features": ON}})
STANDARD = plan_checked({"id": "basic"})
OVERRIDE = plan_checked({"id": "basic", "features": {"intelligence_features": ON}})
LIMITED = plan_checked({"id": "pro", "limits": {"intelligence_calls_per_day": 1},
                        "features": {"intelligence_features": ON}})
BODY = "# Forms\n" + " ".join(f"Step {n} fills the field named {n} from the values the user sent." for n in range(8))
EXFIL = {"rule": "SK-EXF-002", "severity": "high", "file": "a.py", "line": 1, "suppressed": False}


@pytest.fixture
def actx(cfg):
    ctx = context(replace(customers(cfg), intelligence_enabled=True, intelligence_cache_ttl=0))
    ctx.tenancy.connect("plane", None)
    ctx.tenancy.put(replace(ctx.cfg.orgs["acme"], plan=ULTIMATE))
    return ctx


def plan(ctx, value, org="acme"):
    ctx.tenancy.put(replace(ctx.cfg.orgs[org], plan=value))


def publish(ctx, name, description="Use when a user sends a form to fill with values.", body=BODY,
            verdict="pass", findings=(), state="served"):
    store = skills_store.of(ctx)
    store.set_skill("acme", name)
    scan = {"verdict": verdict, "static_verdict": verdict, "findings": list(findings), "counts": {}}
    made = store.add_version("acme", name, [{"path": "SKILL.md", "data": body.encode(), "type": "text/markdown"}],
                             {"name": name, "description": description}, scan, state, {"kind": "upload"}, "user:ana")
    if state == "served":
        store.set_skill("acme", name, latest=made["version"])
    return made


def risky(odds: dict, tokens: int = 10, calls: list | None = None):
    """A provider whose answer to each risk question is the given odds, and 0.05 for the rest."""
    def handler(request):
        names = list(asked(request)["questions"])
        if calls is not None:
            calls.append(names)
        return reply({n: {"type": "noul", "noul": odds.get(n, 0.05)} for n in names}, tokens)
    return typesafe(handler)


def test_review_never_lowers_static(actx):
    made = publish(actx, "blocked", verdict="block", findings=[EXFIL], state="quarantined")
    actx.intelligence.engine.provider = risky({})
    out = si.review(actx, ACME_ADMIN, "acme", "blocked", made["version"])
    assert out["state"] == "done" and out["verdict"] == "block" and out["static_verdict"] == "block"
    assert skills_store.of(actx).version("acme", "blocked", 1)["scan"]["verdict"] == "block"


def test_review_raises_to_warn(actx):
    made = publish(actx, "sneaky")
    actx.intelligence.engine.provider = risky({"data_exfiltration": 0.7})
    out = si.review(actx, ACME_ADMIN, "acme", "sneaky", made["version"])
    assert out["verdict"] == "warn" and out["static_verdict"] == "pass" and out["decision_id"]
    assert out["risks"] == [{"kind": "data_exfiltration", "likelihood": 0.7,
                             "why": "Asks the agent to upload files to an outside site."}]
    scan = skills_store.of(actx).version("acme", "sneaky", 1)["scan"]
    assert scan["verdict"] == "warn" and scan["static_verdict"] == "pass" and scan["review"]["state"] == "done"


def test_review_failure_keeps_static_and_publishes(actx):
    made = publish(actx, "steady", verdict="warn")
    actx.intelligence.engine.provider = typesafe(lambda request: httpx.Response(500))
    out = si.review(actx, ACME_ADMIN, "acme", "steady", made["version"])
    assert out["state"] == "failed" and out["verdict"] == "warn"
    assert skills_store.of(actx).version("acme", "steady", 1)["state"] == "served"
    si.after_publish(actx, ACME_ADMIN, "acme", "steady", 1, background=False)  # a failure is only logged


def test_review_cached_per_digest(actx):
    made = publish(actx, "once")
    calls: list = []
    actx.intelligence.engine.provider = risky({}, calls=calls)
    first = si.review(actx, ACME_ADMIN, "acme", "once", made["version"])
    again = si.review(actx, ACME_ADMIN, "acme", "once", made["version"])
    assert len(calls) == 1 and again["decision_id"] == first["decision_id"]


def test_review_metered_per_org(actx):
    made = publish(actx, "counted")
    actx.intelligence.engine.provider = risky({}, tokens=13)
    si.review(actx, ACME_ADMIN, "acme", "counted", made["version"])
    meter = actx.tenancy.meter
    assert meter.used("acme", "intelligence_tokens") == 13 and meter.used("acme", "intelligence_calls") == 1
    assert meter.used("globex", "intelligence_tokens") == 0


def test_hidden_provider_when_managed(actx):
    publish(actx, "plain")
    actx.intelligence.engine.provider = risky({"credential_access": 0.9})
    out = si.console_skills_review(actx, ACME_ADMIN, {"name": "plain"})
    seen = json.dumps(out).lower()
    assert "typesafe" not in seen and "jev" not in seen and "model" not in seen
    assert out["verdict"] == "warn" and "decision_id" in out


def test_recommend_only_readable_skills(actx, monkeypatch):
    publish(actx, "pdf-forms")
    publish(actx, "secret-payroll", description="Use when running payroll for the finance team.")
    monkeypatch.setattr(si, "_readable", lambda ctx, p: ["pdf-forms"])
    sent: list = []

    def handler(request):
        sent.append(asked(request)["questions"]["pick"]["criteria"])
        return reply({"pick": {"type": "choice", "choice": "pdf-forms", "confidence": 0.9,
                               "probabilities": {"pdf-forms": 0.9, "none": 0.1}}})
    actx.intelligence.engine.provider = typesafe(handler)
    out = si.recommend(actx, ACME, "fill a pdf form")
    assert set(sent[0]) == {"pdf-forms", "none"}
    assert out["outcome"] == "accepted" and out["skills"][0]["name"] == "pdf-forms"


def test_quality_finds_duplicates_and_stale(actx):
    publish(actx, "forms-a")
    publish(actx, "forms-b")
    publish(actx, "old-one", description="Use when asked about the old billing export.", body="# Billing\nExport.")
    skills_store.of(actx).set_version("acme", "old-one", 1, published_at="2020-01-01T00:00:00Z")
    out = si.quality(actx, ACME_ADMIN, "acme")
    issues = {(i["name"], i["issue"]) for i in out["items"]}
    assert ("forms-a", "duplicate") in issues and ("old-one", "stale") in issues and out["checked"] == 3
    with pytest.raises(ContextgwError) as e:
        si.quality(actx, ACME, "acme")
    assert e.value.code == "forbidden"


def test_describe_unavailable_without_upstream(actx):
    publish(actx, "bare")
    out = si.describe(actx, ACME_ADMIN, "acme", "bare")
    assert out == {"available": False, "suggestion": None, "words": 0}


def test_features_refused_on_standard(actx):
    publish(actx, "tidy")
    plan(actx, STANDARD)
    calls = (lambda: si.review(actx, ACME_ADMIN, "acme", "tidy"), lambda: si.recommend(actx, ACME, "a task"),
             lambda: si.quality(actx, ACME_ADMIN, "acme"), lambda: si.describe(actx, ACME_ADMIN, "acme", "tidy"))
    for call in calls:
        with pytest.raises(ContextgwError) as e:
            call()
        assert e.value.code == "plan_required" and e.value.message == si.PLAN_TEXT
    with pytest.raises(ContextgwError) as e:
        si.skills_recommend(actx, ACME, {"task": "a task"})
    assert e.value.message == si.PLAN_TEXT


def test_org_override_true_allows(actx):
    publish(actx, "tidy")
    plan(actx, OVERRIDE)
    assert si.recommend(actx, ACME, "fill a form")["outcome"] in ("accepted", "low_confidence", "no_match")
    with pytest.raises(ContextgwError) as e:  # globex has no plan switch, so the feature stays closed
        si.recommend(actx, GLOBEX_ADMIN, "fill a form")
    assert e.value.code == "plan_required"


def test_daily_quota_skips_review(actx):
    made = publish(actx, "late", verdict="warn")
    plan(actx, LIMITED)
    calls: list = []
    actx.intelligence.engine.provider = risky({"data_exfiltration": 0.9}, calls=calls)
    actx.tenancy.meter.add("acme", intelligence_calls=1)
    out = si.review(actx, ACME_ADMIN, "acme", "late", made["version"])
    assert out["state"] == "skipped" and out["verdict"] == "warn" and calls == []


def test_restore_and_rescan_keep_the_review(actx):
    made = publish(actx, "kept")
    actx.intelligence.engine.provider = risky({"data_exfiltration": 0.7})
    si.review(actx, ACME_ADMIN, "acme", "kept", made["version"])
    store = skills_store.of(actx)
    skill_policy.rescan_version(actx, "acme", "kept", store.version("acme", "kept", 1), ACME_ADMIN)
    assert store.version("acme", "kept", 1)["scan"]["verdict"] == "warn"
    skills.console_skills_delete(actx, ACME_ADMIN, {"name": "kept"})
    skills.console_skills_restore(actx, ACME_ADMIN, {"name": "kept"})
    scan = store.version("acme", "kept", 1)["scan"]
    assert scan["verdict"] == "warn" and scan["review"]["state"] == "done"

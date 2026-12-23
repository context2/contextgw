# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Agents lists show agents: a person's sign-ins, sessions and personal tokens never become agent rows."""
from contextgw.core.model import Principal, request_id
from contextgw.extensions import console_runtime as runtime
from contextgw.guardrails import audit as audit_log
from contextgw.guardrails import identity
from contextgw.providers.users import table

from .conftest import context

BASE = "/cx/v1/control"


def calls(tcfg):
    """Ada signs in, Linus (a known person) and Bob (a personal token) call, and two agents call."""
    ctx, reg, folder = context(tcfg), identity.registry(tcfg), tcfg.jwks.rsplit("/", 1)[0]
    table(tcfg, "users").put("u_" + "1" * 24, {"sub": "linus", "email": "linus@example.com",
                                               "subject": "linus@example.com", "status": "active"})
    identity.issue(folder, "bob@example.com", org="acme", reg=reg, extra={"kind": "personal"})
    identity.issue(folder, "cal", org="acme", reg=reg)
    for who in (Principal("ada@example.com", kind="session"), Principal("linus@example.com", org="acme"),
                Principal("bob@example.com", org="acme"), Principal("cal", org="acme"),
                Principal("svc-bot", org="globex"), Principal("control:plane")):
        ctx._audit(request_id(), who, "search", [])
    return ctx


def test_a_persons_audit_records_never_become_agents_on_the_control_api(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    calls(tcfg)
    body = plane.get(f"{BASE}/agents").json()
    assert sorted(a["agent"] for a in body["agents"]) == ["cal", "svc-bot"]
    assert [r["subject"] for r in body["registered"]] == ["cal"]  # the registered agent token stays


def test_the_consoles_agents_skip_people_too(tcfg):
    ctx = calls(tcfg)
    assert runtime._seen_agents(ctx, Principal("root", role="admin")) == {"cal", "svc-bot"}


def test_a_person_token_is_marked_in_the_audit_record(tcfg):
    ctx, reg, folder = context(tcfg), identity.registry(tcfg), tcfg.jwks.rsplit("/", 1)[0]
    where = {"reg": reg, "aud": tcfg.audience, "iss": tcfg.issuer}
    token, _ = identity.issue(folder, "ada@example.com", extra={"kind": "personal"}, **where)
    agent, _ = identity.issue(folder, "cal", **where)
    person, bot = identity.authenticate(f"Bearer {token}", tcfg), identity.authenticate(f"Bearer {agent}", tcfg)
    assert person.kind == "personal" and bot.kind is None
    ctx._audit(request_id(), person, "search", [])
    ctx._audit(request_id(), bot, "search", [])
    newest = list(audit_log.newest(tcfg.audit))[:2]
    assert [(r["agent"], r.get("kind")) for r in newest] == [("cal", None), ("ada@example.com", "personal")]

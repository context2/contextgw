# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Plan and usage: an organization's limits and what it uses, for its own people only, as plain figures."""
from contextgw.core.model import Principal
from contextgw.extensions import console_members as members
from contextgw.extensions import console_spaces as spaces
from contextgw.extensions import console_usage as usage

from .conftest import agent_headers, signed_in
from .test_groups import ADA, BOB, LINUS, someone


def setup(ctx):
    ada, bob = someone(ctx, ADA, "ada@example.com", "Ada"), someone(ctx, BOB, "bob@example.com", "Bob")
    someone(ctx, LINUS, "linus@example.com")
    members.join(ctx, LINUS, ada["org"], "member", None)
    return ada["org"], bob["org"]


def test_limits_and_what_is_used_for_the_callers_own_organization(connected):
    ada_org, _ = setup(connected)
    owner = signed_in(connected, ADA, "ada@example.com", ada_org)
    docs = {"space_id": "ada-docs", "name": "Docs", "read": ["user:ada@example.com"]}
    spaces.console_create_space(connected, owner, docs)
    shown = usage.console_usage(connected, owner, {})
    figures = {f["key"]: (f["used"], f["limit"]) for f in shown["stats"]}
    assert shown["plan"] == "Basic" and figures["spaces"] == (1, 1) and figures["documents"][1] == 200
    assert figures["searches_per_day"] == (0, 200) and figures["requests_per_minute"] == (None, 30)
    assert "intelligence_calls_per_day" not in figures  # the plan has no intelligence, so no figure for it
    assert shown["memory"] is True and shown["connectors"] == ["files"]
    assert all(f["at_limit"].endswith(".") and 6 <= len(f["at_limit"].split()) <= 8 for f in shown["stats"])


def test_the_owner_may_upgrade_and_a_member_is_told_whom_to_ask(connected):
    ada_org, _ = setup(connected)
    owner = usage.console_usage(connected, signed_in(connected, ADA, "ada@example.com", ada_org), {})
    member = usage.console_usage(connected, signed_in(connected, LINUS, "linus@example.com", ada_org, "member"), {})
    assert owner["owner"] is True and member["owner"] is False and member["owner_name"] == "ada"


def test_each_tenant_sees_only_its_own_figures(connected):
    ada_org, bob_org = setup(connected)
    spaces.console_create_space(connected, signed_in(connected, ADA, "ada@example.com", ada_org),
                                {"space_id": "ada-docs", "name": "Docs", "read": ["user:ada@example.com"]})
    bobs = usage.console_usage(connected, signed_in(connected, BOB, "bob@example.com", bob_org), {})
    assert {f["key"]: f["used"] for f in bobs["stats"]}["spaces"] == 0
    assert bobs["owner_name"] == "bob" and ada_org not in str(bobs)


def test_the_usage_route_answers_for_the_tokens_organization(plane, tcfg):
    plane.post("/cx/v1/control/connect", json={"name": "plane"})
    shown = plane.get("/cx/v1/admin/console/usage", headers=agent_headers(tcfg, "acme-bot", "acme", role="admin"))
    assert shown.status_code == 200, shown.text
    assert "acme" not in shown.text and "globex" not in shown.text


def test_a_plain_admin_sees_the_default_organization(tctx):
    assert usage.console_usage(tctx, Principal("ops", role="admin"), {})["stats"]

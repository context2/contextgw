# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import pytest

from contextgw.core import config
from contextgw.core.model import ContextgwError, Org, Principal, lineage
from contextgw.guardrails import identity
from contextgw.services import memory

from .conftest import ACME, ACME_ADMIN, EU, GLOBEX, GLOBEX_ADMIN, PLAIN_ADMIN, context, person


def test_a_plain_install_is_one_root_organization(cfg):
    assert list(cfg.orgs) == ["root"] and cfg.default_org == "root"
    assert {s.org for s in cfg.spaces.values()} == {"root"}
    ctx = context(cfg)
    assert set(ctx.spaces_of(Principal("random-bot"))) == set(cfg.spaces)
    assert ctx.tenancy.managed is False


def test_organizations_load_from_values_with_a_hierarchy():
    cfg = config.load("""
orgs:
  acme: {name: Acme}
  acme-eu: {name: Acme EU, parent: acme}
spaces:
  wiki: {name: Wiki, read: ["*"], org: acme-eu}
""")
    assert cfg.orgs["acme-eu"].parent == "acme" and cfg.spaces["wiki"].org == "acme-eu"
    assert lineage(cfg.orgs, "acme-eu") == ["acme-eu", "acme"]


@pytest.mark.parametrize("text, message", [
    ("orgs: {a: {parent: missing}}", "parent is missing"),
    ("orgs: {a: {parent: b}, b: {parent: a}}", "loop"),
    ("orgs: {Bad_Name: {}}", "lower case"),
    ("orgs: {a: {status: gone}}", "status"),
    ("default_org: nowhere", "default_org"),
    ("spaces: {s: {name: S, read: ['*'], org: nowhere}}", "not one of the organizations"),
])
def test_a_bad_organization_setting_is_refused(text, message):
    with pytest.raises(config.ConfigError, match=message):
        config.load("{" + text + "}")  # braces make it the YAML itself, not a file name


def test_a_caller_reaches_only_its_own_organization(tctx):
    assert set(tctx.spaces_of(ACME)) == {"acme-wiki"}
    assert set(tctx.spaces_of(GLOBEX)) == {"globex-wiki"}
    assert set(tctx.spaces_of(EU)) == {"acme-eu-wiki"}


def test_an_admin_reaches_its_descendants_and_nothing_above_or_beside(tctx):
    assert set(tctx.spaces_of(ACME_ADMIN)) == {"acme-wiki", "acme-eu-wiki"}
    assert set(tctx.spaces_of(person("eu-admin", "acme-eu", "admin"))) == {"acme-eu-wiki"}
    assert "acme-wiki" not in tctx.spaces_of(GLOBEX_ADMIN)


def test_a_plain_installs_admin_with_no_organization_reaches_them_all(tctx):
    assert set(tctx.spaces_of(PLAIN_ADMIN)) == set(tctx.cfg.spaces)


def test_once_a_control_plane_connects_an_admin_with_no_organization_reaches_only_root(connected):
    assert set(connected.spaces_of(PLAIN_ADMIN)) == {"engineering", "company", "finance"}


def test_an_organization_the_gateway_does_not_have_reaches_nothing(tctx):
    ghost = person("ghost", "nowhere", "admin")
    assert tctx.spaces_of(ghost) == {}
    assert tctx.readable(ghost) == []


def test_search_never_crosses_organizations_even_for_an_admin(tctx):
    out = tctx.search(ACME_ADMIN, {"query": "onboarding"})
    assert {r["space_id"] for r in out["results"]} <= {"acme-wiki", "acme-eu-wiki"} and out["results"]
    for who, other in ((ACME, "globex-wiki"), (GLOBEX_ADMIN, "acme-wiki")):
        with pytest.raises(ContextgwError) as e:
            tctx.search(who, {"query": "onboarding", "spaces": [other]})
        assert e.value.code == "forbidden"


def test_nothing_of_another_organization_can_be_written_fetched_or_deleted(tctx):
    with pytest.raises(ContextgwError) as e:
        tctx.ingest(GLOBEX_ADMIN, {"space_id": "acme-wiki", "document_id": "d", "title": "T", "content": "x"})
    assert e.value.code == "forbidden"
    tctx.ingest(ACME_ADMIN, {"space_id": "acme-wiki", "document_id": "acme-only", "title": "T", "content": "x"})
    assert tctx.fetch_document(ACME_ADMIN, {"document_id": "acme-only"})["document_id"] == "acme-only"
    for call in (tctx.fetch_document, tctx.delete_document):
        with pytest.raises(ContextgwError) as e:
            call(GLOBEX_ADMIN, {"document_id": "acme-only"})
        assert e.value.code == "not_found"


def test_the_cache_never_serves_one_organizations_result_to_another(tcfg):
    from dataclasses import replace
    ctx = context(replace(tcfg, cache_ttl=60))
    mine = ctx.search(ACME, {"query": "onboarding"})
    theirs = ctx.search(GLOBEX, {"query": "onboarding"})
    assert {r["space_id"] for r in mine["results"]} == {"acme-wiki"}
    assert {r["space_id"] for r in theirs["results"]} == {"globex-wiki"}


def test_listing_spaces_shows_only_the_callers_organization(tctx):
    assert [s["space_id"] for s in tctx.list_spaces(GLOBEX, {})["spaces"]] == ["globex-wiki"]


def test_two_organizations_with_the_same_agent_and_user_keep_separate_memories():
    one, two = Principal("bot", "ann", org="acme"), Principal("bot", "ann", org="globex")
    assert memory.owner(one) != memory.owner(two)
    assert memory.owner(Principal("bot", "ann")) == memory.owner(Principal("bot", "ann", org="root"))


def test_the_audit_log_names_the_organization_and_an_admin_reads_only_its_own(tctx):
    tctx.search(ACME, {"query": "onboarding"})
    tctx.search(GLOBEX, {"query": "onboarding"})
    seen = tctx.admin_audit(ACME_ADMIN, {"limit": 50})["records"]
    assert seen and {r["org"] for r in seen} <= {"acme", "acme-eu"}
    assert "globex-bot" not in {r["agent"] for r in seen}


def test_a_suspended_organization_is_refused_and_reactivating_restores_it(tctx):
    tctx.tenancy.put(Org("acme", "Acme", status="suspended"))
    with pytest.raises(ContextgwError) as e:
        tctx.search(ACME, {"query": "onboarding"})
    assert e.value.code == "org_suspended" and e.value.status == 403
    assert tctx.search(GLOBEX, {"query": "onboarding"})["results"]
    tctx.tenancy.put(Org("acme", "Acme"))
    assert tctx.search(ACME, {"query": "onboarding"})["results"]


def test_parents_cannot_loop_or_be_missing_and_an_organization_in_use_is_kept(tctx):
    with pytest.raises(ContextgwError, match="loop"):
        tctx.tenancy.put(Org("acme", "Acme", parent="acme-eu"))
    with pytest.raises(ContextgwError, match="missing"):
        tctx.tenancy.put(Org("new", "New", parent="nowhere"))
    tctx.tenancy.put(Org("zeta", "Zeta"))
    tctx.tenancy.put(Org("zeta-sub", "Zeta sub", parent="zeta"))
    with pytest.raises(ContextgwError, match="children"):
        tctx.tenancy.remove("zeta", 0)
    with pytest.raises(ContextgwError, match="spaces"):
        tctx.tenancy.remove("zeta-sub", 1)
    with pytest.raises(ContextgwError, match="declared"):
        tctx.tenancy.remove("globex", 0)
    with pytest.raises(ContextgwError, match="root"):
        tctx.tenancy.remove("root", 0)
    tctx.tenancy.remove("zeta-sub", 0)
    tctx.tenancy.remove("zeta", 0)
    assert "zeta" not in tctx.cfg.orgs


def test_what_spans_every_organization_is_not_an_organization_admins(tctx):
    for permission in ("models:edit", "modules:manage", "runtime:edit", "users:manage", "settings:view"):
        assert identity.has(ACME_ADMIN, permission) is False
        assert identity.has(PLAIN_ADMIN, permission) is True
    assert identity.has(ACME_ADMIN, "tokens:manage") is True
    for operation in ("intelligence_policies", "intelligence_gaps", "intelligence_decisions"):
        with pytest.raises(ContextgwError) as e:
            getattr(tctx, operation)(ACME_ADMIN, {})
        assert e.value.code == "forbidden"

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Organizations: a space and a token belong to one organization, and only admins work across all of them."""
from dataclasses import replace

import pytest

from contextgw.core.config import Org
from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import console_orgs as orgs
from contextgw.extensions import console_spaces as spaces
from contextgw.guardrails import identity

from ..conftest import DEV, OUTSIDER
from .conftest import make_context

ADMIN = Principal("root-admin", None, ("group:admins",))


def denied(call, code: str):
    with pytest.raises(ContextgwError) as e:
        call()
    assert e.value.code == code, e.value.message


@pytest.fixture
def octx(cfg):
    """The sample spaces, with engineering moved into an organization of its own."""
    moved = {**cfg.spaces, "engineering": replace(cfg.spaces["engineering"], org="acme")}
    return make_context(replace(cfg, spaces=moved, orgs={**cfg.orgs, "acme": Org("acme", "Acme")}))


def ids(ctx, p) -> set[str]:
    return {s["space_id"] for s in ctx.list_spaces(p)["spaces"]}


def test_a_token_without_an_org_is_in_root(octx):
    assert octx.cfg.orgs["root"].name == "root"
    assert ids(octx, DEV) == {"company"}
    assert ids(octx, OUTSIDER) == {"company"}


def test_a_token_sees_only_the_org_it_names(octx):
    acme = replace(DEV, org="acme")
    assert ids(octx, acme) == {"engineering"}
    assert {s["space_id"] for s in octx.graph(acme)["spaces"]} == {"engineering"}
    found = octx.search(acme, {"query": "company onboarding policy", "top_k": 50})["results"]
    assert {r["space_id"] for r in found} <= {"engineering"}


def test_another_orgs_space_is_forbidden_by_name_and_never_searched(octx):
    denied(lambda: octx.search(DEV, {"query": "deploy", "spaces": ["engineering"]}), "forbidden")
    found = octx.search(DEV, {"query": "deploy service rollback", "top_k": 50})["results"]
    assert "engineering" not in {r["space_id"] for r in found}
    denied(lambda: octx.fetch_document(DEV, {"document_id": "service-deployment"}), "not_found")
    denied(lambda: octx.ingest(DEV, {"space_id": "engineering", "document_id": "x", "content": "x"}), "forbidden")


def test_admins_reach_every_org_or_the_one_they_pick(octx):
    assert {"engineering", "company"} <= ids(octx, ADMIN)
    assert ids(octx, replace(ADMIN, org="acme")) == {"engineering"}
    assert "engineering" not in ids(octx, replace(ADMIN, org="root"))
    status = {s["space_id"] for s in octx.admin_status(replace(ADMIN, org="acme"))["spaces"]}
    assert status == {"engineering"}
    denied(lambda: octx.admin_versions(replace(ADMIN, org="root"), {"space_id": "engineering"}), "not_found")


def test_only_admins_may_pick_an_org_per_request(cfg):
    assert identity.select_org(ADMIN, cfg, None).org is None
    assert identity.select_org(ADMIN, cfg, "root").org == "root"
    assert identity.select_org(DEV, cfg, "root").org is None  # not an admin: the header is ignored
    denied(lambda: identity.select_org(ADMIN, cfg, "nowhere"), "not_found")


def test_the_org_claim_is_read_and_checked(cfg, token):
    p = identity.authenticate(f"Bearer {token('bot', org='acme')}", cfg)
    assert p.org == "acme"
    assert identity.authenticate(f"Bearer {token('bot')}", cfg).org is None
    denied(lambda: identity.authenticate(f"Bearer {token('bot', org='Not Valid!')}", cfg), "unauthenticated")


def test_audit_records_the_org_and_admins_read_one_org_at_a_time(octx):
    octx.search(replace(DEV, org="acme"), {"query": "deploy"})
    octx.search(DEV, {"query": "onboarding"})
    acme = octx.admin_audit(replace(ADMIN, org="acme"), {"op": "search"})["records"]
    assert acme and {r["org"] for r in acme} == {"acme"}
    root = octx.admin_audit(replace(ADMIN, org="root"), {"op": "search"})["records"]
    assert root and {r["org"] for r in root} == {"root"}


def test_organizations_are_created_renamed_and_deleted_in_the_console(octx):
    orgs.console_create_org(octx, ADMIN, {"org_id": "globex", "name": "Globex"})
    assert {o["org_id"] for o in orgs.console_orgs(octx, ADMIN, {})["orgs"]} == {"root", "acme", "globex"}
    denied(lambda: orgs.console_create_org(octx, ADMIN, {"org_id": "globex", "name": "Again"}), "invalid_request")
    orgs.console_rename_org(octx, ADMIN, {"org_id": "globex", "name": "Globex Inc"})
    assert octx.cfg.orgs["globex"].name == "Globex Inc"
    denied(lambda: orgs.console_delete_org(octx, ADMIN, {"org_id": "root"}), "invalid_request")
    denied(lambda: orgs.console_delete_org(octx, ADMIN, {"org_id": "acme"}), "invalid_request")  # it has a space
    orgs.console_delete_org(octx, ADMIN, {"org_id": "globex"})
    assert "globex" not in octx.cfg.orgs
    denied(lambda: orgs.console_create_org(octx, DEV, {"org_id": "x", "name": "X"}), "forbidden")


def test_a_new_space_belongs_to_its_creators_org(octx):
    maker = replace(DEV, scopes=("cx:spaces",), org="acme")
    made = {"space_id": "acme-docs", "name": "Acme docs", "read": ["*"]}
    spaces.console_create_space(octx, maker, made)
    assert octx.cfg.spaces["acme-docs"].org == "acme"
    denied(lambda: spaces.console_create_space(octx, maker, {**made, "space_id": "other", "org": "root"}), "forbidden")
    spaces.console_create_space(octx, ADMIN, {**made, "space_id": "root-docs"})
    assert octx.cfg.spaces["root-docs"].org == "root"
    spaces.console_create_space(octx, ADMIN, {**made, "space_id": "far-docs", "org": "acme"})
    assert octx.cfg.spaces["far-docs"].org == "acme"
    denied(lambda: spaces.console_delete_space(octx, replace(ADMIN, org="root"), {"space_id": "acme-docs"}),
           "not_found")


def test_any_organization_can_be_the_default(octx):
    assert octx.cfg.default_org == "root" and ids(octx, DEV) == {"company"}
    orgs.console_default_org(octx, ADMIN, {"org_id": "acme"})
    assert octx.cfg.default_org == "acme"
    assert ids(octx, DEV) == {"engineering"}  # a token without an org claim now belongs to the default
    assert [o["org_id"] for o in orgs.console_orgs(octx, ADMIN, {})["orgs"] if o["default"]] == ["acme"]
    denied(lambda: orgs.console_delete_org(octx, ADMIN, {"org_id": "acme"}), "invalid_request")
    denied(lambda: orgs.console_default_org(octx, ADMIN, {"org_id": "nowhere"}), "not_found")
    denied(lambda: orgs.console_default_org(octx, DEV, {"org_id": "root"}), "forbidden")

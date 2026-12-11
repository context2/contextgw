# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Token scopes limit which operations a caller may run."""
import pytest

from contextgw.core.model import ContextgwError, Principal
from contextgw.guardrails.identity import authenticate

SEARCHER = Principal("dev-assistant", None, ("group:engineering",), ("cx:search",))


def test_a_search_only_token_cannot_fetch_write_or_administer(ctx):
    assert ctx.search(SEARCHER, {"query": "deploy rollback"})["results"]
    for call, request in [(ctx.fetch_document, {"document_id": "service-deployment"}),
                          (ctx.remember, {"messages": "x"}), (ctx.admin_status, {})]:
        with pytest.raises(ContextgwError) as e:
            call(SEARCHER, request)
        assert e.value.code == "forbidden"
    admin = Principal("ops", None, ("group:admins",), ("cx:read",))
    with pytest.raises(ContextgwError):
        ctx.require_admin(admin)


def test_scopes_come_from_the_token_and_other_scopes_do_not_limit(cfg, token):
    limited = authenticate(f"Bearer {token('a', scopes=['cx:search', 'openid'])}", cfg)
    assert limited.scopes == ("cx:search",)
    assert authenticate(f"Bearer {token('a', scopes=['openid'])}", cfg).scopes == ()


def test_creating_spaces_needs_an_admin_or_the_spaces_permission():
    from contextgw.guardrails.identity import manages_spaces, permits
    admin = ["group:admins"]
    builder = Principal("builder", None, (), ("cx:spaces",))
    assert manages_spaces(builder, admin) and permits(builder, "console_connect_source")
    assert not permits(builder, "ingest") and not permits(builder, "search")
    everything = Principal("root-bot", None, (), ("cx:*",))
    assert manages_spaces(everything, admin) and permits(everything, "ingest") and permits(everything, "search")
    assert not manages_spaces(Principal("dev-assistant", None, ("group:engineering",)), admin)
    assert not manages_spaces(Principal("ops", None, ("group:admins",), ("cx:read",)), admin)
    assert manages_spaces(Principal("ops", None, ("group:admins",)), admin)


def test_an_agent_with_the_spaces_permission_changes_only_spaces_it_may_write(cfg, tmp_path):
    from dataclasses import replace

    from contextgw.db.crud import open_store
    from contextgw.extensions import console_spaces as spaces
    from contextgw.services.context import Context
    live = Context(replace(cfg, console_spaces_file=str(tmp_path / "s.yaml")), open_store(cfg))
    builder = Principal("builder", None, ("group:engineering",), ("cx:spaces",))
    with pytest.raises(ContextgwError) as e:
        spaces.console_disconnect_source(live, builder, {"space_id": "finance", "name": "files"})
    assert e.value.code == "forbidden"
    made = spaces.console_create_space(live, builder, {"space_id": "notes", "name": "Notes", "read": ["*"],
                                                       "write": ["group:engineering"]})
    assert made == {"space_id": "notes", "created": True}

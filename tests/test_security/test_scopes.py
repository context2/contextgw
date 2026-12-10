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

# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What agents see over MCP on a hosted gateway: the console's checks, plain errors, nothing of the operator's."""
import json

import pytest
from fastmcp import FastMCP

from contextgw.core.model import ContextgwError
from contextgw.extensions import console_spaces as spaces

from .conftest import ACME, ACME_ADMIN, PLAIN_ADMIN


def refused(call, *args) -> str:
    with pytest.raises(ContextgwError) as e:
        call(*args)
    assert e.value.code == "invalid_request"
    return e.value.message


async def described(hosted: bool) -> dict:
    """The space tools as an agent lists them, registered the way build_mcp registers them."""
    server = FastMCP("t")

    def tool(fn=None, **options):
        return server.tool(fn, **options) if fn else lambda f: server.tool(f, **options)
    spaces.mcp_tools(tool, lambda *a, **k: k, hosted)
    return {t.name: t for t in await server.list_tools()}


def test_a_customer_never_connects_a_gateway_folder_or_reads_its_environment(connected):
    folder = {"type": "files", "path": "examples/knowledge/company"}
    secret = {"type": "github", "repo": "acme/docs", "token": "env:HOME"}
    feed = {"type": "json", "name": "feed", "url": "https://example.com/a.json", "headers": {"X-Key": "env:HOME"}}
    assert "folders on the gateway" in refused(spaces.console_connect_source, connected, ACME_ADMIN,
                                               {"space_id": "acme-wiki", "source": folder})
    assert "tokens cannot be saved" in refused(spaces.console_connect_source, connected, ACME_ADMIN,
                                               {"space_id": "acme-wiki", "source": secret})
    assert "tokens cannot be saved" in refused(spaces.console_test_source, connected, ACME_ADMIN, {"source": feed})
    assert "folders on the gateway" in refused(spaces.console_create_space, connected, ACME_ADMIN,
                                               {"space_id": "acme-two", "name": "Two", "read": ["*"],
                                                "sources": [folder]})
    assert spaces.console_test_source(connected, PLAIN_ADMIN, {"source": folder})["ok"] is True  # the operator may


def test_a_wrong_reader_is_explained_in_plain_words_without_roles(connected):
    message = refused(spaces.console_create_space, connected, ACME_ADMIN,
                      {"space_id": "acme-two", "name": "Two", "read": ["everyone"]})
    assert '"*" for everyone' in message and "role" not in message and "pattern" not in message
    message = refused(spaces.console_create_space, connected, ACME_ADMIN,
                      {"space_id": "acme-two", "name": "Two", "read": ["role:admin"]})
    assert "not a group, person or agent of this organization" in message and '"*" for everyone' in message
    assert spaces.console_create_space(connected, ACME_ADMIN, {"space_id": "acme-two", "name": "Two",
                                                               "read": ["*"]})["created"]


def test_a_customer_sees_neither_the_control_plane_nor_the_operators_agents(connected):
    assert "control_plane" not in connected.capabilities(ACME, {})
    assert "control_plane" in connected.capabilities(PLAIN_ADMIN, {})
    connected.cfg.intelligence_agents = [{"name": "ops-runbook-agent", "description": "Operator runbooks"}]
    assert "ops-runbook-agent" not in connected.intelligence._agents(ACME)
    assert "ops-runbook-agent" in connected.intelligence._agents(PLAIN_ADMIN)


def test_a_source_the_customer_did_not_add_is_named_without_internals(connected):
    listed = spaces.console_list_sources(connected, ACME_ADMIN, {"space_id": "acme-wiki"})["sources"]
    assert listed and {s["added_by"] for s in listed} == {"gateway"}
    with pytest.raises(ContextgwError) as e:
        spaces.console_update_source(connected, ACME_ADMIN, {"space_id": "acme-wiki", "name": "files",
                                                             "changes": {"path": "x"}})
    assert "values.yaml" not in e.value.message and "list_sources" in e.value.message


async def test_space_tools_are_worded_for_each_kind_of_gateway():
    plain, hosted = await described(False), await described(True)
    assert set(plain) == set(hosted) == {"test_source", "create_space", "connect_source", "list_sources",
                                         "sync_space", "update_source", "disconnect_source"}
    for tools in (plain, hosted):
        text = json.dumps([[t.description, t.parameters] for t in tools.values()])
        assert "role:" not in text and "<sub>" not in text and "values.yaml" not in text and "·" not in text
        read = tools["create_space"].parameters["properties"]["read"]["description"]
        assert '"*" for everyone' in read and "agent:<name>" in read and "group:<name>" in read
    assert "env:NAME" in plain["connect_source"].parameters["properties"]["source"]["description"]
    source = hosted["connect_source"].parameters["properties"]["source"]["description"]
    assert "env:" not in source and "Tokens cannot be saved" in source
    assert "Your plan" in hosted["create_space"].description and "plan" not in plain["create_space"].description

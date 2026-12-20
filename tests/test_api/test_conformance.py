# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The conformance kit, run against contextgw over real HTTP."""
import pytest

from contextgw.extensions.conformance import Schemas, report, run

from .test_mcp import server_url  # noqa: F401  (fixture)


def test_contextgw_passes_the_conformance_kit(server_url, token):  # noqa: F811
    base = server_url.removesuffix("/mcp")
    checks = run(base, token("dev-assistant", groups=["engineering", "security"]), token("random-bot"))
    assert all(c.passed for c in checks), report(checks)
    names = " ".join(c.name for c in checks)
    assert "isolation" in names and "MCP" in names and "RFC 9728" in names
    assert "levels met: core, standard, extended, context, memory" in report(checks)


def test_the_kit_catches_a_provider_that_leaks(server_url, token):  # noqa: F811
    """Swap the tokens: the 'restricted' one now sees more than the full one, so isolation must fail."""
    base = server_url.removesuffix("/mcp")
    checks = run(base, token("random-bot"), token("dev-assistant", groups=["engineering", "security"]))
    assert not next(c for c in checks if c.name.startswith("isolation: a restricted")).passed


@pytest.mark.parametrize("name", ["Problem", "Results", "Capabilities", "Discovery", "SearchRequest", "Health"])
def test_schemas_resolve_and_reject_empty_objects(name):
    assert Schemas().errors(name, {})  # every one of them has required members

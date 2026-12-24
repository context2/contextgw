# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The skills registry: versioned skill folders an organization publishes and its agents load over MCP."""
from contextgw.services.context import Context


def gauges(ctx: Context, org_id: str) -> dict:
    return {"skills": 0, "skill_bytes": 0}


def purge_org(ctx: Context, org_id: str) -> int:
    return 0


def mcp_tools(tool, call, mcp) -> None:
    return None


def mount(app, ctx: Context, P) -> None:
    return None

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Virtual MCP servers: a named bundle of spaces and tools served at /mcp/<name>, narrower than /mcp."""
import logging
import re
from contextlib import AsyncExitStack, asynccontextmanager
from contextvars import ContextVar

log = logging.getLogger("contextgw")
SCOPE: ContextVar[frozenset[str] | None] = ContextVar("scope", default=None)  # the only spaces that exist right now
TOOLS = ("ask", "search", "fetch_document", "get_related", "graph", "list_spaces", "capabilities")  # a bundle may list
LEFT_OUT = ("list_tables", "query_table", "ingest", "delete_document", "remember", "recall", "forget")  # never offered
OPERATIONS = {"search", "fetch_document", "get_related", "graph", "list_spaces", "capabilities"}  # run inside a scope
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
KEYS = {"description", "spaces", "tools"}


def check(servers) -> dict:
    """The `mcp_servers` setting, validated: each name maps to its spaces and, optionally, its tools and description."""
    from contextgw.core.config import ConfigError
    if not servers:
        return {}
    if not isinstance(servers, dict):
        raise ConfigError("mcp_servers must map a server name to its settings")
    checked = {}
    for name, s in servers.items():
        if not NAME.fullmatch(str(name)):
            raise ConfigError(f"mcp_servers name {name!r} must be lowercase letters, digits and hyphens, up to 40")
        if not isinstance(s, dict) or set(s) - KEYS:
            raise ConfigError(f"mcp_servers.{name} takes only {', '.join(sorted(KEYS))}")
        spaces, tools = s.get("spaces"), s.get("tools", list(TOOLS))
        if not isinstance(spaces, list) or not spaces or not all(isinstance(x, str) and x for x in spaces):
            raise ConfigError(f"mcp_servers.{name}.spaces must list at least one space id")
        if not isinstance(tools, list) or not tools or not set(tools) <= set(TOOLS):
            raise ConfigError(f"mcp_servers.{name}.tools must be a non-empty list of {', '.join(TOOLS)}")
        checked[str(name)] = {"description": str(s.get("description") or ""), "spaces": list(dict.fromkeys(spaces)),
                              "tools": list(dict.fromkeys(tools))}
    return checked


class Settings:
    """The gateway's settings as one bundle sees them: no console tools, since a bundle only reads."""

    console_enabled = False

    def __init__(self, cfg):
        self._cfg = cfg

    def __getattr__(self, name):
        return getattr(self._cfg, name)


class Scoped:
    """The context as one bundle sees it: each operation runs with the bundle's spaces as the only ones there are."""

    def __init__(self, ctx, spaces: list[str]):
        self._ctx, self._spaces, self.cfg = ctx, frozenset(spaces), Settings(ctx.cfg)

    def __getattr__(self, name):
        attr = getattr(self._ctx, name)
        if name not in OPERATIONS:
            return attr

        def run(p, req):
            token = SCOPE.set(self._spaces)
            try:
                return attr(p, req)
            finally:
                SCOPE.reset(token)
        return run


class Dispatch:
    """Sends /mcp/<name> to its server and every other path to the main one; one lifespan starts them all."""

    def __init__(self, main, servers: dict):
        self.main, self.servers = main, servers

    async def __call__(self, scope, receive, send):
        app = self.servers.get(scope["path"].rstrip("/")) if scope["type"] == "http" else None
        await (app or self.main)(scope, receive, send)

    @asynccontextmanager
    async def lifespan(self, app):
        async with AsyncExitStack() as stack:
            for child in (self.main, *self.servers.values()):
                await stack.enter_async_context(child.lifespan(app))
            yield


def add(ctx, main):
    """The main MCP app, or when `mcp_servers` is set, one that also serves each bundle at /mcp/<name>."""
    if not ctx.cfg.mcp_servers:
        return main
    from contextgw.api.mcp import INSTRUCTIONS, build_mcp
    apps = {}
    for name, s in ctx.cfg.mcp_servers.items():
        if missing := [sid for sid in s["spaces"] if sid not in ctx.cfg.spaces]:
            log.warning("mcp_servers.%s lists spaces that do not exist (yet): %s", name, ", ".join(missing))
        server = build_mcp(Scoped(ctx, s["spaces"]))
        server.disable(names=set(LEFT_OUT) | (set(TOOLS) - set(s["tools"])), components={"tool"})
        server.instructions = f"{s['description']} Covers the spaces {', '.join(s['spaces'])}. {INSTRUCTIONS}".strip()
        apps[f"/mcp/{name}"] = server.http_app(path=f"/mcp/{name}", stateless_http=True, json_response=True)
    return Dispatch(main, apps)

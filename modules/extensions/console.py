# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The web console (`console.enabled` in cx.yaml): the built UI at /console, and admin endpoints for modules and
guardrails under /cx/v1/admin/console. Every endpoint is an operation, so it is validated, rate-limited, audited and
admin-only. Installing modules runs pip on this host, so it is off unless `console.allow_install` is set."""

import importlib
import importlib.metadata
import importlib.util
import logging
import re
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, FastAPI
from fastapi.staticfiles import StaticFiles

from cx.api.v1 import schemas as rq
from cx.core import plugins
from cx.core.config import Config
from cx.core.model import CXError
from cx.guardrails.content import SecretsRedaction, guard
from cx.services.context import Context, operation
from cx.services.ingest.pipeline import DEFAULT_PARSERS

log = logging.getLogger("cx")

PACKAGE = "context-gateway"
HIDDEN_EXTRAS = ("all", "dev")  # bundles for people, not modules
# Built-in plugins that need an optional extra installed.
NEEDS = {"sentence-transformers": "vector", "cross-encoder": "vector", "tiktoken": "tiktoken",
         "presidio-pii": "presidio", "docling": "docling"}
# Modules that are not registry plugins: (module, kind, name, extra).
OTHER_MODULES = [("providers", "store", "sqlite", None), ("providers", "store", "postgres", "postgres"),
                 ("providers", "store", "qdrant", "qdrant"), ("providers", "events", "nats", "nats"),
                 ("guardrails", "limits", "shared-rate-limits", "valkey"),
                 ("core", "analyzer", "snowball", "multilingual"), ("extensions", "telemetry", "otel", "otel"),
                 ("extensions", "quality", "eval-and-train", "quality"),
                 ("extensions", "conformance", "conformance-kit", "conformance")]
# One import per extra that tells whether it is installed.
PROBES = {"vector": "sentence_transformers", "train": "datasets", "postgres": "psycopg", "qdrant": "qdrant_client",
          "nats": "nats", "valkey": "redis", "otel": "opentelemetry.sdk", "tiktoken": "tiktoken",
          "multilingual": "snowballstemmer", "docling": "docling", "presidio": "presidio_analyzer",
          "quality": "ranx", "conformance": "jsonschema"}


class GuardrailUpdate(rq.Request):
    guardrails: list[str]


class GuardrailTry(rq.Request):
    text: rq.Text


class Install(rq.Request):
    extra: rq.Text


# What is available, installed and in use

def extras() -> dict[str, list[str]]:
    """Each optional extra and the requirements it installs, from this package's own metadata."""
    found: dict[str, list[str]] = {}
    for requirement in importlib.metadata.metadata(PACKAGE).get_all("Requires-Dist") or []:
        marker = re.search(r"""extra\s*==\s*["']([\w-]+)["']""", requirement)
        if marker and marker.group(1) not in HIDDEN_EXTRAS:
            found.setdefault(marker.group(1), []).append(requirement.split(";")[0].strip())
    return found


def installed(extra: str | None) -> bool:
    if extra is None:
        return True
    probe = PROBES.get(extra)
    try:
        return probe is not None and importlib.util.find_spec(probe) is not None
    except ModuleNotFoundError:  # a missing parent package, for a dotted probe
        return False


def _name(spec) -> str | None:
    """A plugin spec's name: "headings", or {"type": "github", ...} -> "github"."""
    if isinstance(spec, dict):
        return spec.get("type")
    return spec


def in_use(cfg: Config) -> set[tuple[str, str]]:
    """(kind, name) of every part the configuration uses."""
    used = {("store", cfg.backend), ("policy", _name(cfg.policy)), ("tokenizer", _name(cfg.tokenizer)),
            ("reranker", _name(cfg.reranker)), ("embedder", _name(cfg.embedder)), ("memory", _name(cfg.memory)),
            ("contextualizer", _name(cfg.contextualizer)), ("extractor", _name(cfg.extractor)),
            ("rewriter", _name(cfg.rewriter)), ("summarizer", _name(cfg.summarizer))}
    used |= {("guardrail", _name(g)) for g in cfg.guardrails}
    used |= {("parser", _name(spec)) for spec in {**DEFAULT_PARSERS, **cfg.parsers}.values()}
    for space in cfg.spaces.values():
        used.add(("chunker", _name(space.chunker)))
        if space.path:
            used.add(("connector", "files"))
        used |= {("connector", _name(c)) for c in space.connectors}
    optional = {("events", "nats"): cfg.nats, ("limits", "shared-rate-limits"): cfg.rate_store,
                ("telemetry", "otel"): cfg.otlp_endpoint, ("analyzer", "snowball"): cfg.analyzer.startswith("snowball")}
    used |= {part for part, on in optional.items() if on}
    return used


def _guardrails(ctx: Context) -> dict:
    available = [{"name": name, "extra": NEEDS.get(name), "installed": installed(NEEDS.get(name))}
                 for name in plugins.BUILTIN["guardrail"]]
    return {"active": [_name(g) for g in ctx.cfg.guardrails], "available": available}


# Operations

@operation(rq.Empty)
def console_modules(ctx: Context, p, req) -> dict:
    """Every module part: which module it belongs to, the extra it needs, and whether it is installed and in use."""
    ctx.require_admin(p)
    used = in_use(ctx.cfg)
    parts = []
    for kind, names in plugins.BUILTIN.items():
        for name, target in names.items():
            module = target.split(".")[1]  # cx.<module>.<file>:Class
            parts.append(("core" if module == "services" else module, kind, name, NEEDS.get(name)))
    modules = [{"module": module, "kind": kind, "name": name, "extra": extra, "installed": installed(extra),
                "active": (kind, name) in used} for module, kind, name, extra in parts + OTHER_MODULES]
    bundles = [{"name": name, "packages": packages, "installed": installed(name)}
               for name, packages in sorted(extras().items())]
    return {"modules": modules, "extras": bundles, "install_enabled": ctx.cfg.console_allow_install}


@operation(Install)
def console_install(ctx: Context, p, req: Install) -> dict:
    """Install one optional extra's requirements into this server's environment with pip."""
    ctx.require_admin(p)
    if not ctx.cfg.console_allow_install:
        raise CXError("forbidden", "installing modules is off; set console.allow_install in cx.yaml")
    packages = extras().get(req.extra)
    if not packages:
        raise CXError("not_found", f"no optional module '{req.extra}'")
    done = subprocess.run([sys.executable, "-m", "pip", "install", *packages], capture_output=True, text=True,
                          timeout=900)
    importlib.invalidate_caches()
    if done.returncode:
        tail = SecretsRedaction().apply(done.stderr.strip()[-600:])[0]  # pip output can echo index credentials
        raise CXError("unavailable", f"pip failed: {tail}")
    return {"extra": req.extra, "packages": packages, "installed": installed(req.extra)}


@operation(rq.Empty)
def console_guardrails(ctx: Context, p, req) -> dict:
    ctx.require_admin(p)
    return _guardrails(ctx)


@operation(GuardrailUpdate)
def console_set_guardrails(ctx: Context, p, req: GuardrailUpdate) -> dict:
    """Replace the guardrail chain, in order, until the next restart."""
    ctx.require_admin(p)
    try:
        chain = [plugins.load("guardrail", name) for name in req.guardrails]
    except (ImportError, ValueError) as e:
        raise CXError("invalid_request", f"cannot load guardrail: {e}") from None
    ctx.guardrails = chain
    ctx.cfg.guardrails = list(req.guardrails)
    ctx.pipeline.changed()  # cached results went through the old chain
    return _guardrails(ctx)


@operation(GuardrailTry)
def console_try_guardrails(ctx: Context, p, req: GuardrailTry) -> dict:
    """Run text through the active chain, as retrieved content would be."""
    ctx.require_admin(p)
    text, flags = guard(req.text, ctx.guardrails)
    return {"text": text, "flags": flags}


# Wiring

def mount(app: FastAPI, ctx: Context, P) -> None:
    """Add the console's endpoints, and serve its build at /console when there is one."""
    api = APIRouter(prefix="/cx/v1/admin/console")

    @api.get("/modules")
    def modules(p: P):
        return console_modules(ctx, p)

    @api.post("/modules/install")
    def install(p: P, req: Install):
        return console_install(ctx, p, req)

    @api.get("/guardrails")
    def guardrails(p: P):
        return console_guardrails(ctx, p)

    @api.put("/guardrails")
    def set_guardrails(p: P, req: GuardrailUpdate):
        return console_set_guardrails(ctx, p, req)

    @api.post("/guardrails/try")
    def try_guardrails(p: P, req: GuardrailTry):
        return console_try_guardrails(ctx, p, req)

    app.include_router(api)
    dist = Path(ctx.cfg.console_path)
    if (dist / "index.html").exists():
        app.mount("/console", StaticFiles(directory=dist, html=True), name="console")
    else:
        log.warning("console.enabled is set, but %s has no build; run `make console`", dist)

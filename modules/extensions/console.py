# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The web console (`console.enabled` in cx.yaml): the built UI at /console, and admin endpoints for modules and
guardrails under /cx/v1/admin/console. Every endpoint is an operation, so it is validated, rate-limited, audited and
admin-only. Installing modules runs pip on this host, so it is off unless `console.allow_install` is set."""

import asyncio
import base64
import hashlib
import importlib
import importlib.metadata
import importlib.util
import json
import logging
import re
import subprocess
import sys
import tempfile
import threading
import time
from collections import deque
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal

import jwt
from cryptography.hazmat.primitives.serialization import load_pem_public_key
from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from packaging.specifiers import InvalidSpecifier, SpecifierSet
from packaging.version import InvalidVersion, Version
from pydantic import Field

from cx.api.v1 import schemas as rq
from cx.core import plugins
from cx.core.config import Config
from cx.core.model import CXError, Principal
from cx.extensions import console_documents as documents
from cx.extensions import console_models as models
from cx.extensions import console_runtime as runtime
from cx.extensions import console_security as security
from cx.extensions import console_spaces as spaces
from cx.guardrails import identity
from cx.guardrails.content import SecretsRedaction, guard
from cx.providers import resilience
from cx.providers.resilience import public_url
from cx.services.context import Context, operation
from cx.services.ingest.pipeline import DEFAULT_PARSERS
from cx.services.retrieval.models import auto, auto_embedder

log = logging.getLogger("cx")

PACKAGE = "cx"  # the distribution name: pip install "cx[<extra>]"
MODULE_PREFIX = "cx-module-"  # marketplace modules are distributions named cx-module-<extra>
CATALOG_TTL = 60.0  # seconds the marketplace index is cached
_catalog: dict = {}
HIDDEN_EXTRAS = ("all", "dev", "otel", "valkey", "publish")  # bundles, always-installed extras, release tooling
# Built-in plugins that need an optional extra installed, and plugins whose code is a marketplace module.
NEEDS = {"sentence-transformers": "vector", "cross-encoder": "vector", "onnx": "onnx", "tiktoken": "tiktoken",
         "pdf": "documents", "docx": "documents", "injection-classifier": "onnx",
         "presidio-pii": "presidio", "docling": "docling",
         **{name: module for (_, name), module in plugins.MARKETPLACE.items()}}
# Marketplace modules that carry code instead of only requirements: installable only from the marketplace.
CODE_MODULES = sorted(set(plugins.MARKETPLACE.values()))
# Modules that are not registry plugins: (module, kind, name, extra).
OTHER_MODULES = [("providers", "store", "sqlite", None), ("providers", "store", "postgres", "postgres"),
                 ("providers", "store", "qdrant", "qdrant"), ("providers", "events", "nats", "nats"),
                 ("guardrails", "limits", "shared-rate-limits", None),
                 ("core", "analyzer", "snowball", "multilingual"), ("extensions", "telemetry", "otel", None),
                 ("extensions", "quality", "eval-and-train", "quality"),
                 ("extensions", "conformance", "conformance-kit", "conformance")]
# What each optional module is for: (title, description).
EXTRA_INFO = {
    "onnx": ("Small Models", "The default embedder (bge-small, 34 MB) and reranker (MiniLM, 23 MB) as int8 ONNX "
             "on the CPU, with no PyTorch."),
    "vector": ("Vector Search", "Sentence-transformers embeddings for vector and hybrid search, and a cross-encoder "
               "reranker."),
    "train": ("Embedding Fine-Tuning", "Fine-tune the embedding model on your own knowledge with `cx train`."),
    "postgres": ("PostgreSQL Store", "Keep spaces in PostgreSQL with pgvector, for production and many replicas."),
    "qdrant": ("Qdrant Store", "Keep spaces in Qdrant for large vector collections, filtered before scoring."),
    "nats": ("NATS Events", "Take document changes in over NATS, and stream audit records out as CloudEvents."),
    "tiktoken": ("Exact Token Counts", "Count tokens with OpenAI's tokenizer, so token budgets are exact."),
    "multilingual": ("Multilingual Search", "Snowball stemming, so keyword search works beyond English."),
    "documents": ("PDF and Word Text", "Reads the text of PDF (page by page) and Word files, with no models."),
    "docling": ("PDF and Office Parsing", "Layout-aware parsing of PDF and Word files with Docling, in process."),
    "presidio": ("Presidio PII Detection", "Find names, addresses and other personal data with Microsoft Presidio, "
                 "then redact it."),
    "quality": ("Retrieval Evaluation", "Score retrieval against a golden set with `cx eval`, and gate CI on it."),
    "conformance": ("Conformance Kit", "Check any context provider for discovery, schemas, errors, auth and "
                    "isolation."),
    "github": ("GitHub", "Files, issues, pull requests and discussions from GitHub repositories."),
    "confluence": ("Confluence", "Pages from Confluence spaces, keeping their read restrictions."),
    "gitlab": ("GitLab", "Files from GitLab projects, on gitlab.com or your own server."),
    "jira": ("Jira Cloud", "Issues of Jira Cloud projects, except those with a security level."),
    "notion": ("Notion", "Pages shared with a Notion integration."),
    "slack": ("Slack", "Messages of public Slack channels, grouped by day."),
    "sitemap": ("Websites", "Web pages listed in a sitemap, from the sitemap's own host."),
    "json-api": ("JSON APIs", "Records from any JSON API, mapped to documents with JSONPath."),
    "sharepoint": ("SharePoint and OneDrive", "Files from SharePoint and OneDrive through Microsoft Graph, keeping "
                   "each file's permissions."),
    "google-drive": ("Google Drive", "Files from Google Drive folders and shared drives, keeping each file's "
                     "permissions."),
    "s3": ("S3 and Compatible Storage", "Objects in Amazon S3, Cloudflare R2, MinIO or Google Cloud Storage, with "
           "access set per prefix."),
    "zendesk": ("Zendesk", "Help Center articles, with user segments mapped to groups."),
    "servicenow": ("ServiceNow", "Knowledge articles, with user criteria mapped to groups."),
}
# What each plugin does, by (kind, name).
PLUGIN_INFO = {
    ("connector", "files"): "Documents in a local folder, with front-matter for titles and access.",
    ("connector", "upload"): "Files uploaded in the console, organised in folders inside each space.",
    ("connector", "json"): "Records from any JSON API, mapped to documents with JSONPath.",
    ("connector", "github"): "Files from a GitHub repository.",
    ("connector", "confluence"): "Pages from a Confluence space, keeping their read restrictions.",
    ("connector", "gitlab"): "Files from a GitLab project.",
    ("connector", "jira"): "Issues of a Jira Cloud project, except those with a security level.",
    ("connector", "notion"): "Pages shared with a Notion integration.",
    ("connector", "slack"): "Messages of public Slack channels, grouped by day.",
    ("connector", "sitemap"): "Web pages listed in a sitemap.",
    ("connector", "github-issues"): "Issues, pull requests and discussions of a GitHub repository.",
    ("connector", "sharepoint"): "Files in SharePoint or OneDrive, keeping each file's permissions.",
    ("connector", "google-drive"): "Files in a Google Drive folder or shared drive, keeping each file's permissions.",
    ("connector", "s3"): "Objects in S3, R2, MinIO or Cloud Storage, with access set per prefix.",
    ("connector", "zendesk"): "Help Center articles, with user segments mapped to groups.",
    ("connector", "servicenow"): "Knowledge articles, with user criteria mapped to groups.",
    ("parser", "markdown"): "Markdown, split into sections by heading.",
    ("parser", "text"): "Plain text, as one section.",
    ("parser", "html"): "HTML converted to Markdown, then split by heading.",
    ("parser", "csv"): "CSV rows as searchable text, and as tables for SQL.",
    ("parser", "docling"): "PDF and Office files, with their layout, inside the gateway.",
    ("parser", "pdf"): "A PDF's text layer, one section per page. No models.",
    ("parser", "docx"): "A Word file's paragraphs and tables, split at its headings.",
    ("parser", "docling-serve"): "Docling as its own service: layout, tables and OCR, with no PyTorch in the gateway.",
    ("contextualizer", "lead"): "Adds the document's title and opening to each chunk before indexing.",
    ("contextualizer", "none"): "Indexes chunks as they are.",
    ("contextualizer", "llm"): "An LLM writes a sentence placing each chunk in its document.",
    ("extractor", "links"): "Links between documents, and entities declared in front-matter.",
    ("extractor", "llm"): "Links, plus services, teams and people an LLM finds.",
    ("rewriter", "conversation"): "Turns a short follow-up into a standalone query.",
    ("rewriter", "llm"): "An LLM rewrites the conversation as one search query.",
    ("chunker", "headings"): "One chunk per heading section, split when long.",
    ("chunker", "whole"): "The whole document as one chunk, for tickets and threads.",
    ("chunker", "code"): "One chunk per function or class.",
    ("guardrail", "secrets-redaction"): "Removes API keys, tokens, passwords, private keys and credentials in URLs.",
    ("guardrail", "pii-redaction"): "Removes email addresses, phone numbers, card numbers and social security numbers.",
    ("guardrail", "prompt-injection-scan"): "Flags text that tries to instruct the model, so agents treat it as data.",
    ("guardrail", "presidio-pii"): "Finds and removes personal data with Presidio models.",
    ("guardrail", "network-pii"): "Removes IPv4 and IPv6 addresses.",
    ("guardrail", "invisible-text"): "Removes zero-width, tag and bidi characters that hide instructions.",
    ("guardrail", "markup-sanitizer"): "Removes HTML comments, scripts, styles and hidden elements.",
    ("guardrail", "exfiltration-links"): "Neutralizes external images, script URLs and links that carry payloads.",
    ("guardrail", "denylist"): "Removes the terms and patterns you list.",
    ("guardrail", "injection-classifier"): "Flags prompt injection with a small ONNX model on the CPU.",
    ("guardrail", "safety-classifier"): "Flags harmful content with a safety model you host.",
    ("guardrail", "remote"): "Calls a guardrail service of your own, or an adapter to a managed one.",
    ("embedder", "sentence-transformers"): "Embeds text for vector and hybrid search.",
    ("embedder", "onnx"): "bge-small as int8 ONNX: 34 MB, CPU only, no PyTorch. The default.",
    ("embedder", "openai"): "OpenAI-compatible embeddings API, by default llm.upstream; optional HyDE.",
    ("reranker", "onnx"): "MiniLM cross-encoder as int8 ONNX: 23 MB, CPU only.",
    ("reranker", "cross-encoder"): "Re-orders the top results with a cross-encoder.",
    ("tokenizer", "chars"): "Estimates tokens as four characters each.",
    ("tokenizer", "tiktoken"): "Counts tokens exactly, as OpenAI models do.",
    ("policy", "grants"): "Space access from each space's read and write grants.",
    ("policy", "opa"): "Space access decided by Open Policy Agent; denies when it is down.",
    ("memory", "verbatim"): "Keeps what users say as memories, replacing near-duplicates.",
    ("memory", "llm"): "An LLM extracts facts and updates or deletes old ones.",
    ("summarizer", "llm"): "An LLM adds a summary chunk to long documents.",
    ("store", "sqlite"): "One local file, with full-text and vector search. The default.",
    ("store", "postgres"): "PostgreSQL with pgvector and HNSW, for production.",
    ("store", "qdrant"): "Qdrant, for large vector collections.",
    ("events", "nats"): "Ingest over NATS, and the audit stream out.",
    ("limits", "shared-rate-limits"): "Rate limits and quotas shared across replicas.",
    ("analyzer", "snowball"): "Stemming for keyword search in other languages.",
    ("telemetry", "otel"): "OpenTelemetry traces for every operation.",
    ("quality", "eval-and-train"): "`cx eval` and `cx train`.",
    ("conformance", "conformance-kit"): "`cx conformance` against any provider.",
}
# One import per extra that tells whether it is installed.
PROBES = {"onnx": "onnxruntime", "vector": "sentence_transformers", "train": "datasets",
          "postgres": "psycopg", "qdrant": "qdrant_client",
          "nats": "nats", "tiktoken": "tiktoken", "multilingual": "snowballstemmer", "docling": "docling",
          "documents": "pypdfium2", "presidio": "presidio_analyzer", "quality": "ranx", "conformance": "jsonschema",
          **{m: f"cxmodules.{m.replace('-', '_')}" for m in CODE_MODULES}}


class GuardrailUpdate(rq.Request):
    guardrails: list[str]


class UploadBody(rq.Request):
    folder: documents.Folder = ""
    files: list[documents.FileData]


class FolderBody(rq.Request):
    folder: documents.Folder = ""
    name: str


class GuardrailTry(rq.Request):
    text: rq.Text


class Install(rq.Request):
    extra: rq.Text
    version: str | None = Field(None, pattern=r"^\d+\.\d+\.\d+$")  # a marketplace version; the newest that fits if none


NAME = r"^[A-Za-z0-9._@-]{1,128}$"  # a token's subject, user or group


class TokenRequest(rq.Request):
    subject: str = Field(pattern=NAME)  # who the token is for: an agent's name
    groups: list[Annotated[str, Field(pattern=NAME)]] = Field(default_factory=list, max_length=20)
    act: str | None = Field(None, pattern=NAME)  # the user the agent acts for, if any
    ttl_hours: int = Field(24, ge=1, le=720)
    scopes: list[Literal["cx:search", "cx:read", "cx:write", "cx:admin"]] = Field(default_factory=list, max_length=4)


class TokenRef(rq.Request):
    id: str = Field(pattern=r"^[0-9a-f]{32}$")


class Lifetime(rq.Request):
    ttl_hours: int = Field(24, ge=1, le=720)


class TokenRenewal(TokenRef, Lifetime):
    pass


class SpaceRef(rq.Request):
    space_id: rq.Text


# What is available, installed and in use

def extras() -> dict[str, list[str]]:
    """Each optional module and the requirements it installs: the extras in this package's own metadata, plus the
    modules that carry code, which come only from the marketplace."""
    found: dict[str, list[str]] = {}
    for requirement in importlib.metadata.metadata(PACKAGE).get_all("Requires-Dist") or []:
        marker = re.search(r"""extra\s*==\s*["']([\w-]+)["']""", requirement)
        if marker and marker.group(1) not in HIDDEN_EXTRAS:
            found.setdefault(marker.group(1), []).append(requirement.split(";")[0].strip())
    for module in CODE_MODULES:
        found.setdefault(module, [])
    return found


def installed(extra: str | None) -> bool:
    if extra is None:
        return True
    probe = PROBES.get(extra)
    try:
        return probe is not None and importlib.util.find_spec(probe) is not None
    except ModuleNotFoundError:  # a missing parent package, for a dotted probe
        return False


def module_version(extra: str) -> str | None:
    """The marketplace version of a module installed here, if it came from the marketplace."""
    try:
        return importlib.metadata.version(MODULE_PREFIX + extra)
    except importlib.metadata.PackageNotFoundError:
        return None


def catalog(ctx: Context) -> dict:
    """The marketplace's modules and versions from its index.json, cached for a minute; empty without a marketplace."""
    url = (ctx.cfg.console_marketplace or "").rstrip("/")
    if not url:
        return {}
    if _catalog.get("url") == url and time.monotonic() - _catalog["at"] < CATALOG_TTL:
        return _catalog["modules"]
    try:
        index = _signed_index(url, ctx.cfg.console_marketplace_key)
    except Exception as e:  # unreachable, unsigned, expired or rolled back: nothing is offered
        log.warning("marketplace index refused: %s", type(e).__name__)
        return {}
    _catalog.update(url=url, at=time.monotonic(), modules=index.get("modules", {}), updated=index.get("updated", ""))
    return _catalog["modules"]


def _signed_index(url: str, key: str | None) -> dict:
    """The index, only if signed by the configured key, unexpired and no older than the one last seen."""
    if not key:
        raise ValueError("console.marketplace_key is not set")
    body = resilience.request("GET", f"{url}/index.json", timeout=10).content
    signature = resilience.request("GET", f"{url}/index.json.sig", timeout=10).content
    load_pem_public_key(key.encode()).verify(base64.b64decode(signature), body)
    index = json.loads(body)
    if datetime.fromisoformat(index["expires"]) <= datetime.now(UTC):
        raise ValueError("expired")
    if _catalog.get("url") == url and index.get("updated", "") < _catalog.get("updated", ""):
        raise ValueError("older than the index already seen")
    return index


def _fits(entry: dict) -> bool:
    """Whether a published version supports this gateway's version."""
    try:
        return Version(importlib.metadata.version(PACKAGE)) in SpecifierSet(entry.get("requires_cx", ""))
    except (InvalidSpecifier, InvalidVersion):
        return False


def newest(versions: dict) -> str | None:
    """The newest published version that supports this gateway."""
    fitting = [v for v, entry in versions.items() if _fits(entry)]
    return max(fitting, key=Version) if fitting else None


def _chunking(ctx: Context, space) -> dict:
    """A space's chunk sizes: those the console set (none means the chunker's own), and the ones in effect."""
    spec = space.chunker if isinstance(space.chunker, dict) else {}
    chunker = ctx.pipeline.chunkers.get(space.space_id)
    effective = {"size": getattr(chunker, "max_chars", None), "overlap": getattr(chunker, "overlap", None)}
    return {"chunk_size": spec.get("max_chars"), "chunk_overlap": spec.get("overlap"), "chunk_effective": effective}


def _name(spec) -> str | None:
    """A plugin spec's name: "headings", or {"type": "github", ...} -> "github"."""
    if isinstance(spec, dict):
        return spec.get("type")
    return spec


def in_use(cfg: Config) -> set[tuple[str, str]]:
    """(kind, name) of every plugin the configuration uses."""
    embedder = auto_embedder() if cfg.embedder == "auto" else cfg.embedder
    used = {("store", cfg.backend), ("policy", _name(cfg.policy)),
            ("tokenizer", _name(auto("tokenizer", cfg.tokenizer))), ("reranker", _name(auto("reranker", cfg.reranker))),
            ("embedder", _name(embedder)), ("memory", _name(cfg.memory)),
            ("contextualizer", _name(cfg.contextualizer)), ("extractor", _name(cfg.extractor)),
            ("rewriter", _name(cfg.rewriter)), ("summarizer", _name(cfg.summarizer))}
    used |= {("guardrail", _name(g)) for g in cfg.guardrails}
    used |= {("parser", _name(spec)) for spec in {**DEFAULT_PARSERS, **cfg.parsers}.values()}
    for space in cfg.spaces.values():
        used.add(("chunker", _name(space.chunker)))
        if space.path:
            used.add(("connector", "files"))
        used |= {("connector", _name(c)) for c in space.connectors}
        used |= {("guardrail", _name(g)) for g in space.guardrails}
    optional = {("events", "nats"): cfg.nats, ("limits", "shared-rate-limits"): cfg.rate_store,
                ("telemetry", "otel"): cfg.otlp_endpoint, ("analyzer", "snowball"): cfg.analyzer.startswith("snowball")}
    used |= {plugin for plugin, on in optional.items() if on}
    return used


def _guard(name: str, title: str, description: str, on: bool, setting: str, always: bool = False, **shown) -> dict:
    """A guardrail as the console shows it: on or off, where it is set, and its settings (never secrets)."""
    return {"name": name, "title": title, "description": description, "on": on, "always": always, "setting": setting,
            "settings": {key.replace("_", " "): str(value) for key, value in shown.items() if value not in (None, "")}}


def _layers(cfg) -> list[dict]:
    """The guardrails before content, one layer per stage in request order. Each fails closed; they are set in
    cx.yaml, so the console shows them as they are."""
    policy = cfg.policy if isinstance(cfg.policy, dict) else {"type": cfg.policy or "grants"}
    key_source, key_location = security.key_set(cfg.jwks)
    return [
        {"id": "identity", "title": "Identity", "description": "Who is calling. Every request is authenticated here, "
         "even behind a gateway.", "guardrails": [
            _guard("token-verification", "Signed Token Verification", "Checks the bearer token's signature, issuer, "
                   "audience and expiry against this gateway's key set. Identity comes only from the signed token, "
                   "never from headers.", True, "auth", always=True, issuer=cfg.issuer, audience=cfg.audience,
                   key_source=key_source, key_set=key_location)]},
        {"id": "authorization", "title": "Authorization", "description": "What the caller may read and change. "
         "Decided per space, then per document, before anything is ranked.", "guardrails": [
            _guard("space-policy", "Space Policy", "Allows or denies each space for the caller by its read and "
                   "write grants; the bundled Open Policy Agent can then only narrow them. A policy that cannot "
                   "answer denies.", True, "policy", always=True,
                   engine="Grants, then Open Policy Agent" if policy["type"] == "opa" and policy.get("url")
                   else "Grants",
                   policy_url=public_url(policy["url"]) if policy.get("url") else None),
            _guard("document-acls", "Document Access Lists", "Documents that carry their own readers are filtered "
                   "by the store, so a search never ranks what the caller cannot see.", True, "spaces", always=True),
            _guard("admin-grants", "Admin Grants", "Only these grants may call the admin API and use this console.",
                   bool(cfg.admin), "admin", grants=", ".join(cfg.admin) or "none: admin is closed")]},
        {"id": "request", "title": "Request Limits", "description": "How much each agent may ask for, and which "
         "incoming webhooks are trusted.", "guardrails": [
            _guard("rate-limit", "Rate Limit", "Caps the requests each agent makes per minute.",
                   cfg.rate_per_minute > 0, "rate_per_minute",
                   per_agent=f"{cfg.rate_per_minute} a minute" if cfg.rate_per_minute > 0 else None,
                   shared_through=public_url(cfg.rate_store) if cfg.rate_store else "this process"),
            _guard("token-quota", "Daily Token Quota", "Caps the tokens of content each agent receives per day.",
                   cfg.tokens_per_day > 0, "tokens_per_day",
                   per_agent=f"{cfg.tokens_per_day} a day" if cfg.tokens_per_day > 0 else None),
            _guard("webhook-signatures", "Webhook Signatures", "Accepts a push to /cx/v1/hooks only with a valid "
                   "Standard Webhooks or GitHub signature, and refuses replays.", bool(cfg.webhook_secret),
                   "webhook_secret", secret="set (env reference)" if cfg.webhook_secret else None)]},
    ]


def _guardrails(ctx: Context) -> dict:
    available = [{"name": name, "description": PLUGIN_INFO.get(("guardrail", name), ""), "extra": NEEDS.get(name),
                  "installed": installed(NEEDS.get(name))} for name in plugins.BUILTIN["guardrail"]]
    return {"active": [_name(g) for g in ctx.cfg.guardrails], "available": available, "layers": _layers(ctx.cfg),
            "settings": security.current(ctx)}


# Operations

@operation(rq.Empty)
def console_modules(ctx: Context, p, req) -> dict:
    """Every plugin: which module it belongs to, the extra it needs, and whether it is installed and in use."""
    ctx.require_admin(p)
    used = in_use(ctx.cfg)
    found = []
    for kind, names in plugins.BUILTIN.items():
        for name, target in names.items():
            module = "providers" if target.startswith("cxmodules.") else target.split(".")[1]  # cx.<module>.<file>
            found.append(("core" if module == "services" else module, kind, name, NEEDS.get(name)))
    modules = [{"module": module, "kind": kind, "name": name, "description": PLUGIN_INFO.get((kind, name), ""),
                "extra": extra, "installed": installed(extra), "active": (kind, name) in used}
               for module, kind, name, extra in found + OTHER_MODULES]
    published = catalog(ctx)
    bundles = []
    for name, packages in sorted(extras().items()):
        title, description = EXTRA_INFO.get(name, (name, ""))
        enables = [f"{m['kind']}: {m['name']}" for m in modules if m["extra"] == name]
        versions = published.get(name, {}).get("versions", {})
        bundles.append({"name": name, "title": title, "description": description, "packages": packages,
                        "enables": enables, "installed": installed(name),
                        "active": any(m["active"] for m in modules if m["extra"] == name),
                        "version": module_version(name), "latest": newest(versions),
                        "versions": sorted(versions, key=Version, reverse=True)})
    return {"modules": modules, "extras": bundles, "install_enabled": ctx.cfg.console_allow_install,
            "marketplace": public_url(ctx.cfg.console_marketplace) if ctx.cfg.console_marketplace else None}


@operation(Install)
def console_install(ctx: Context, p, req: Install) -> dict:
    """Install one optional extra's requirements into this server's environment with pip."""
    ctx.require_admin(p)
    if not ctx.cfg.console_allow_install:
        raise CXError("forbidden", "installing modules from the console is turned off on this gateway")
    known = extras()
    if req.extra not in known:
        raise CXError("not_found", f"no optional module '{req.extra}'")
    packages = known[req.extra]
    if ctx.cfg.console_marketplace:
        return _install_published(ctx, req)
    if req.extra in CODE_MODULES:
        raise CXError("invalid_request", f"'{req.extra}' is installed only from the marketplace; set "
                      "console.marketplace and console.marketplace_key")
    if req.version:
        raise CXError("invalid_request", "versions come from a marketplace; set console.marketplace to choose one")
    _pip(*packages)
    return {"extra": req.extra, "packages": packages, "installed": installed(req.extra)}


def _install_published(ctx: Context, req: Install) -> dict:
    """Download one module version from the marketplace, check its sha256 against the index, then pip install it."""
    versions = catalog(ctx).get(req.extra, {}).get("versions", {})
    version = req.version or newest(versions)
    entry = versions.get(version or "")
    if not entry:
        raise CXError("not_found", f"the marketplace has no version of '{req.extra}' for this gateway"
                      if not req.version else f"the marketplace has no '{req.extra}' {req.version}")
    if not _fits(entry):
        raise CXError("invalid_request", f"'{req.extra}' {version} needs Context Gateway {entry.get('requires_cx')}")
    url = f"{ctx.cfg.console_marketplace.rstrip('/')}/{entry['file']}"
    data = resilience.request("GET", url, timeout=60).content
    if hashlib.sha256(data).hexdigest() != entry["sha256"]:
        raise CXError("unavailable", f"'{req.extra}' {version} does not match the marketplace index; not installed")
    with tempfile.TemporaryDirectory() as folder:
        wheel = Path(folder) / entry["file"].rsplit("/", 1)[-1]
        wheel.write_bytes(data)
        _pip(str(wheel))
    return {"extra": req.extra, "version": version, "packages": entry.get("requires", []),
            "installed": installed(req.extra)}


def _pip(*args: str) -> None:
    done = subprocess.run([sys.executable, "-m", "pip", "install", *args], capture_output=True, text=True,
                          timeout=900)
    importlib.invalidate_caches()
    if done.returncode:
        tail = SecretsRedaction().apply(done.stderr.strip()[-600:])[0]  # pip output can echo index credentials
        raise CXError("unavailable", f"pip failed: {tail}")


@operation(rq.Empty)
def console_guardrails(ctx: Context, p, req) -> dict:
    ctx.require_admin(p)
    return _guardrails(ctx)


@operation(GuardrailUpdate)
def console_set_guardrails(ctx: Context, p, req: GuardrailUpdate) -> dict:
    """Replace the guardrail chain, in order. It applies at once and is saved, so it outlasts a restart."""
    ctx.require_admin(p)
    try:
        chain = [plugins.load("guardrail", name) for name in req.guardrails]
    except (ImportError, ValueError) as e:
        raise CXError("invalid_request", f"cannot load guardrail: {e}") from None
    ctx.guardrails = chain
    ctx.cfg.guardrails = list(req.guardrails)
    spaces.save_setting(ctx, "guardrails", list(req.guardrails))
    ctx.pipeline.changed()  # cached results went through the old chain
    return _guardrails(ctx)


def local_keys(cfg: Config) -> bool:
    """Whether this gateway signs its own tokens (a local identity.jwks file), so the console can issue them."""
    return cfg.jwks not in (None, "auto") and "://" not in cfg.jwks


@operation(rq.Empty)
def console_connect(ctx: Context, p, req) -> dict:
    """What the Connect page needs: whether tokens can be issued here, and what they must carry."""
    ctx.require_admin(p)
    return {"mint": local_keys(ctx.cfg), "issuer": ctx.cfg.issuer, "audience": ctx.cfg.audience}


@operation(rq.Empty)
def console_grants(ctx: Context, p, req) -> dict:
    """Grants to suggest when editing access: those spaces and admins already use, and the agents and users seen
    calling lately. Identities live in tokens, not here, so this is who the gateway has met, not a directory."""
    ctx.require_admin(p)
    found: dict[str, str] = {}
    for space in ctx.cfg.spaces.values():
        for grant in (*space.read, *space.write):
            found.setdefault(grant, "space")
    for grant in ctx.cfg.admin:
        found.setdefault(grant, "admin")
    audit = Path(ctx.cfg.audit)
    if audit.exists():
        with ctx._lock, open(audit) as f:
            recent = deque(f, maxlen=2000)
        for record in map(json.loads, recent):
            if record["op"].startswith(("admin_", "console_")):  # the console's own calls are not agents at work
                continue
            found.setdefault(f"agent:{record['agent']}", "activity")
            if record.get("user"):
                found.setdefault(f"user:{record['user']}", "activity")
    found.pop("*", None)  # the console offers "everyone" itself
    return {"grants": [{"grant": grant, "from": source} for grant, source in sorted(found.items())]}


@operation(TokenRequest)
def console_create_token(ctx: Context, p, req: TokenRequest) -> dict:
    """An agent token signed with the local key set. The audit record names the operation, never the token."""
    ctx.require_admin(p)
    if not local_keys(ctx.cfg):
        raise CXError("invalid_request", "this gateway verifies tokens from your identity provider; issue them there")
    return _issue(ctx, req.subject, req.groups, req.act, req.ttl_hours, scopes=req.scopes)


def _issue(ctx: Context, subject: str, groups: list[str], act: str | None, ttl_hours: int, renews: str | None = None,
           scopes: list[str] = ()):
    ttl = ttl_hours * 3600
    token = identity.mint(Path(ctx.cfg.jwks).parent, subject, groups=groups, act=act, aud=ctx.cfg.audience,
                          iss=ctx.cfg.issuer, ttl=ttl, renews=renews, scopes=scopes)
    jti = jwt.decode(token, options={"verify_signature": False})["jti"]  # our own token, just signed
    return {"token": token, "id": jti, "subject": subject, "groups": groups, "act": act, "expires_in": ttl}


def _issued(ctx: Context) -> Path:
    if not local_keys(ctx.cfg):
        raise CXError("invalid_request", "this gateway verifies tokens from your identity provider; manage them there")
    return Path(ctx.cfg.jwks).parent


@operation(rq.Empty)
def console_tokens(ctx: Context, p, req) -> dict:
    """Every token issued with this gateway's key set: who it is for, its access, and whether it still works.
    Never the token itself, which is shown once, when issued."""
    ctx.require_admin(p)
    if not local_keys(ctx.cfg):
        return {"managed": False, "tokens": []}
    now = time.time()
    listed = [{"id": jti, **entry, "status": "revoked" if entry["revoked_at"] else
               "expired" if entry["expires_at"] <= now else "active"}
              for jti, entry in identity.tokens(_issued(ctx)).items()]
    return {"managed": True, "tokens": sorted(listed, key=lambda t: t["issued_at"], reverse=True)}


@operation(TokenRef)
def console_revoke_token(ctx: Context, p, req: TokenRef) -> dict:
    """Revoke a token: it is refused from its next request on."""
    ctx.require_admin(p)
    if identity.revoke(_issued(ctx), req.id) is None:
        raise CXError("not_found", "no token with that id was issued here")
    return {"id": req.id, "status": "revoked"}


@operation(TokenRenewal)
def console_renew_token(ctx: Context, p, req: TokenRenewal) -> dict:
    """Issue a new token with the same subject, groups and user, and revoke the old one."""
    ctx.require_admin(p)
    entry = identity.tokens(_issued(ctx)).get(req.id)
    if entry is None:
        raise CXError("not_found", "no token with that id was issued here")
    if entry["revoked_at"]:
        raise CXError("invalid_request", "a revoked token cannot be renewed; issue a new one")
    made = _issue(ctx, entry["subject"], entry["groups"], entry["act"], req.ttl_hours, renews=req.id,
                  scopes=entry.get("scopes", []))  # a renewal never widens a limited token
    identity.revoke(_issued(ctx), req.id)
    return made


@operation(GuardrailTry)
def console_try_guardrails(ctx: Context, p, req: GuardrailTry) -> dict:
    """Run text through the active chain, as retrieved content would be."""
    ctx.require_admin(p)
    text, flags = guard(req.text, ctx.guardrails)
    return {"text": text, "flags": flags}


def _source(connector: dict) -> dict:
    """A connector as the console shows it: its type and where it reads from, never its credentials."""
    target = {"github": lambda c: c.get("repo"), "confluence": lambda c: f"{c.get('base_url')} ({c.get('space_key')})",
              "json": lambda c: c.get("url"), "files": lambda c: c.get("path"),
              "gitlab": lambda c: c.get("project"), "jira": lambda c: f"{c.get('base_url')} ({c.get('project')})",
              "notion": lambda c: "Pages shared with the integration", "sitemap": lambda c: c.get("url"),
              "slack": lambda c: ", ".join(c.get("channels", [])),
              "github-issues": lambda c: c.get("repo"),
              "sharepoint": lambda c: c.get("site") or c.get("user") or c.get("drive"),
              "google-drive": lambda c: c.get("folder") or c.get("drive"),
              "s3": lambda c: f"s3://{c.get('bucket')}/{c.get('prefix', '')}",
              "zendesk": lambda c: c.get("base_url"),
              "servicenow": lambda c: c.get("base_url"),
              "upload": lambda c: "Uploaded in the console"}
    where = target.get(_name(connector), lambda c: None)(connector)
    return {"type": _name(connector), "target": public_url(str(where)) if where else None}


@operation(SpaceRef)
def console_space(ctx: Context, p, req: SpaceRef) -> dict:
    """One space for admins: its access rules and sources, versions, last sync and every document (titles, sources
    and access lists, never content)."""
    ctx.require_admin(p)
    space = ctx.cfg.spaces.get(req.space_id)
    if space is None:
        raise CXError("not_found", f"space '{req.space_id}' not found")
    listed: dict[str, dict] = {}
    for chunk in ctx.store.chunks([space.space_id], []):  # no grant filter: admins see every document
        meta = chunk.metadata
        doc = listed.setdefault(chunk.document_id, {
            "document_id": chunk.document_id, "title": meta.get("title") or chunk.document_id,
            "source": meta.get("source"), "source_url": meta.get("source_url"),
            "last_updated": meta.get("last_updated"), "read": chunk.acl.get("read", []), "chunks": 0})
        doc["chunks"] += 1
    sources = [{"type": "files", "target": space.path}] if space.path else []
    sources += [_source(c) for c in space.connectors]
    own, kept, overridden = spaces.inherited(ctx, space.space_id)
    return {"space_id": space.space_id, "name": space.name, "description": space.description,
            "read": space.read, "write": space.write, "chunker": _name(space.chunker), **_chunking(ctx, space),
            "guardrails": [_name(g) for g in space.guardrails], "guardrails_off": list(space.guardrails_off),
            "sources": sources,
            **ctx.store.versions(space.space_id), "last_sync": ctx.pipeline.status.get(space.space_id),
            "managed": "console" if space.space_id in spaces.managed(ctx) else "config",
            "overridden": overridden, "editable_sources": spaces.stored_sources(ctx, space.space_id),
            "inherited_sources": [{"index": i, **_source(s), "kept": i in kept} for i, s in enumerate(own)],
            "documents": sorted(listed.values(), key=lambda d: d["title"].lower())}


class ExplainAccess(rq.Request):
    document_id: rq.Text
    subject: str = Field(pattern=NAME)
    groups: list[Annotated[str, Field(pattern=NAME)]] = Field(default_factory=list, max_length=20)
    act: str | None = Field(None, pattern=NAME)


@operation(ExplainAccess)
def console_explain(ctx: Context, p, req: ExplainAccess) -> dict:
    """Why a caller can or cannot read a document: the space grant, then the document's own access list."""
    ctx.require_admin(p)
    who = Principal(req.subject, req.act, tuple(f"group:{g}" for g in req.groups))
    found = []
    for space_id in ctx.cfg.spaces:
        chunks = ctx.store.chunks([space_id], [], document_id=req.document_id)
        if not chunks:
            continue
        space = ctx.policy.allows(who, space_id, "read")
        listed = chunks[0].acl.get("read", [])
        document = who.can(listed)
        reason = ("allowed" if space and document else
                  "no read grant on the space" if not space else "not on the document's access list")
        found.append({"space_id": space_id, "allowed": space and document, "reason": reason,
                      "space_read": ctx.cfg.spaces[space_id].read, "document_read": listed})
    if not found:
        raise CXError("not_found", f"document '{req.document_id}' not found")
    return {"document_id": req.document_id, "results": found}


# Console sign-in: the token lives in an HttpOnly cookie, out of reach of page scripts

COOKIE = "cx_console"
MARKER = b"x-cx-console"  # a cross-site page cannot send a custom header without a preflight the gateway never grants


class CookieAuth:
    """Turn the console's cookie into a bearer header, only for requests that carry the console's marker header."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"].startswith("/cx/v1/"):
            headers = dict(scope["headers"])
            if MARKER in headers and b"authorization" not in headers:
                token = Request(scope).cookies.get(COOKIE)
                if token:
                    scope = {**scope, "headers": [*scope["headers"], (b"authorization", f"Bearer {token}".encode())]}
        await self.app(scope, receive, send)


class SignIn(rq.Request):
    token: str = Field(min_length=1, max_length=8192)


# Live updates

class Changes:
    """Counts writes to the store, so the console's event stream can tell when anything it shows is out of date."""

    def __init__(self, ctx: Context):
        self.ctx = ctx
        self.count = 0
        previous = ctx.pipeline.changed

        def changed() -> None:
            previous()
            self.count += 1

        ctx.pipeline.changed = changed

    def fingerprint(self) -> str:
        """Changes whenever a write lands or a sync finishes, whether or not the sync wrote anything."""
        return json.dumps([self.count, self.ctx.pipeline.status], sort_keys=True, default=str)


async def stream(changes: Changes, request: Request, every: float = 1.0, keepalive: float = 15.0):
    """Server-sent events: `changed` each time the store or sync state moves, and a comment now and then so proxies
    keep the connection open. Ends when the browser goes away."""
    seen = changes.fingerprint()
    yield "retry: 3000\nevent: ready\ndata: {}\n\n"
    quiet = 0.0
    while not await request.is_disconnected():
        await asyncio.sleep(every)
        now = changes.fingerprint()
        if now != seen:
            seen, quiet = now, 0.0
            yield f"event: changed\ndata: {json.dumps({'version': changes.count})}\n\n"
        else:
            quiet += every
            if quiet >= keepalive:
                quiet = 0.0
                yield ": keepalive\n\n"


# Wiring

def preload(cfg: Config) -> None:
    """Before the gateway builds anything: the models and runtime settings saved in the console apply."""
    models.preload(cfg)
    runtime.preload(cfg)


def mount(app: FastAPI, ctx: Context, P) -> None:
    """Add the console's endpoints, and serve its build at /console when there is one."""
    api = APIRouter(prefix="/cx/v1/admin/console")
    changes = Changes(ctx)
    app.add_middleware(CookieAuth)

    @app.post("/console/session", include_in_schema=False)
    def sign_in(req: SignIn, request: Request, response: Response):
        who = identity.authenticate(f"Bearer {req.token}", ctx.cfg)
        ctx.require_admin(who)
        response.set_cookie(COOKIE, req.token, httponly=True, samesite="strict", path="/cx/v1",
                            secure=request.url.scheme == "https")
        return jwt.decode(req.token, options={"verify_signature": False})

    @app.delete("/console/session", include_in_schema=False, status_code=204)
    def sign_out(response: Response):
        response.delete_cookie(COOKIE, path="/cx/v1")

    @api.post("/explain")
    def explain(p: P, req: ExplainAccess):
        return console_explain(ctx, p, req)

    @api.get("/events")
    def events(p: P, request: Request):
        ctx.require_admin(p)
        return StreamingResponse(stream(changes, request), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @api.get("/modules")
    def modules(p: P):
        return console_modules(ctx, p)

    @api.post("/modules/install")
    def install(p: P, req: Install):
        return console_install(ctx, p, req)

    @api.get("/connect")
    def connect(p: P):
        return console_connect(ctx, p)

    @api.get("/models")
    def get_models(p: P):
        return models.console_models(ctx, p)

    @api.put("/models")
    def set_models(p: P, req: models.ModelSettings):
        return models.console_set_models(ctx, p, req)

    @api.post("/restart", status_code=202)
    def restart(p: P):
        return models.console_restart(ctx, p)

    @api.get("/grants")
    def grants(p: P):
        return console_grants(ctx, p)

    @api.post("/tokens", status_code=201)
    def create_token(p: P, req: TokenRequest):
        return console_create_token(ctx, p, req)

    @api.get("/tokens")
    def list_tokens(p: P):
        return console_tokens(ctx, p)

    @api.post("/tokens/{token_id}/revoke")
    def revoke_token(p: P, token_id: str):
        return console_revoke_token(ctx, p, {"id": token_id})

    @api.post("/tokens/{token_id}/renew", status_code=201)
    def renew_token(p: P, token_id: str, req: Lifetime | None = None):
        return console_renew_token(ctx, p, {"id": token_id, "ttl_hours": req.ttl_hours if req else 24})

    @api.get("/guardrails")
    def guardrails(p: P):
        return console_guardrails(ctx, p)

    @api.put("/guardrails")
    def set_guardrails(p: P, req: GuardrailUpdate):
        return console_set_guardrails(ctx, p, req)

    @api.get("/spaces/{space_id}")
    def space(p: P, space_id: str):
        return console_space(ctx, p, {"space_id": space_id})

    @api.post("/spaces", status_code=201)
    def create_space(p: P, req: spaces.SpaceConfig):
        return spaces.console_create_space(ctx, p, req)

    @api.put("/spaces/{space_id}")
    def update_space(p: P, space_id: str, req: spaces.SpaceConfig):
        if req.space_id != space_id:
            raise CXError("invalid_request", "the space id in the path and the body differ")
        return spaces.console_update_space(ctx, p, req)

    @api.delete("/spaces/{space_id}")
    def delete_space(p: P, space_id: str):
        return spaces.console_delete_space(ctx, p, {"space_id": space_id})

    @api.get("/spaces-removed")
    def removed_spaces(p: P):
        ctx.require_admin(p)
        return {"spaces": spaces.removed(ctx)}

    @api.post("/spaces/{space_id}/reset")
    def reset_space(p: P, space_id: str):
        return spaces.console_reset_space(ctx, p, {"space_id": space_id})

    @api.get("/spaces/{space_id}/files")
    def files(p: P, space_id: str, folder: str = ""):
        return documents.console_files(ctx, p, {"space_id": space_id, "folder": folder})

    @api.post("/spaces/{space_id}/files", status_code=201)
    def upload(p: P, space_id: str, req: UploadBody):
        files = [f.model_dump() for f in req.files]
        return documents.console_upload(ctx, p, {"space_id": space_id, "folder": req.folder, "files": files})

    @api.post("/spaces/{space_id}/folders", status_code=201)
    def new_folder(p: P, space_id: str, req: FolderBody):
        return documents.console_new_folder(ctx, p, {"space_id": space_id, "folder": req.folder, "name": req.name})

    @api.delete("/spaces/{space_id}/files")
    def delete_file(p: P, space_id: str, path: str):
        return documents.console_delete_file(ctx, p, {"space_id": space_id, "path": path})

    @api.get("/spaces/{space_id}/documents/{document_id:path}")
    def document(p: P, space_id: str, document_id: str):
        return documents.console_document(ctx, p, {"space_id": space_id, "document_id": document_id})

    @api.delete("/spaces/{space_id}/documents/{document_id:path}")
    def remove_document(p: P, space_id: str, document_id: str):
        return documents.console_remove_document(ctx, p, {"space_id": space_id, "document_id": document_id})

    @api.post("/sources/test")
    def test_source(p: P, req: spaces.SourceTest):
        return spaces.console_test_source(ctx, p, req)

    @api.put("/guardrails/settings")
    def set_security(p: P, req: security.SecuritySettings, request: Request):
        ctx.require_admin(p)
        security.check_lockout(ctx, req, request.headers.get("authorization"))
        return security.console_set_security(ctx, p, req)

    @api.post("/guardrails/try")
    def try_guardrails(p: P, req: GuardrailTry):
        return console_try_guardrails(ctx, p, req)

    @api.get("/runtime")
    def get_runtime(p: P):
        return runtime.console_runtime(ctx, p, {})

    @api.put("/runtime")
    def set_runtime(p: P, req: runtime.RuntimeSettings):
        return runtime.console_set_runtime(ctx, p, req)

    @api.post("/sync", status_code=202)
    def sync_now(p: P, req: runtime.SyncNow):
        return runtime.console_sync(ctx, p, req)

    @api.get("/agents")
    def agents(p: P):
        return runtime.console_agents(ctx, p, {})

    @api.post("/memories/forget")
    def forget(p: P, req: runtime.ForgetMemories):
        return runtime.console_forget(ctx, p, req)

    @api.post("/evaluate")
    def evaluate(p: P, req: runtime.EvaluateRequest):
        return runtime.console_evaluate(ctx, p, req)

    @api.post("/conformance")
    def conformance(p: P, request: Request):
        runtime.console_conformance_access(ctx, p, {})
        token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
        return runtime.conformance(ctx, str(request.base_url), token)

    app.include_router(api)
    spaces.load(ctx)  # the spaces created in the console, kept apart from cx.yaml
    security.load(ctx)  # identity, authorization and limits as last saved in the console
    threading.Thread(target=models.reembed, args=(ctx,), daemon=True).start()  # after a new embedding model
    saved = spaces.setting(ctx, "guardrails")
    if saved is not None:  # the chain last saved in the console replaces the starting one
        try:
            ctx.guardrails = [plugins.load("guardrail", name) for name in saved]
            ctx.cfg.guardrails = list(saved)
        except (ImportError, ValueError) as e:
            log.warning("saved guardrails not loaded, keeping the starting chain: %s", e)
    dist = Path(ctx.cfg.console_path)
    if (dist / "index.html").exists():
        @app.get("/console", include_in_schema=False)
        def console_without_slash():  # the UI is served under /console/, so a typed /console lands there too
            return RedirectResponse("/console/", status_code=308)

        app.mount("/console/assets", StaticFiles(directory=dist / "assets", check_dir=False), name="console-assets")
        root = dist.resolve()

        @app.get("/console/{path:path}", include_in_schema=False)
        def console_page(path: str):  # real files as they are; every other path is a console route, so it gets the app
            file = (root / path).resolve()
            if path and file.is_file() and file.is_relative_to(root):
                return FileResponse(file)
            return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})
    else:
        log.warning("console.enabled is set, but %s has no build; run `make console`", dist)


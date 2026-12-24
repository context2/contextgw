# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The web console (`console.enabled` in values.yaml)."""

import asyncio
import functools
import importlib
import importlib.metadata
import importlib.util
import json
import logging
import re
import threading
import time
import urllib.parse
from datetime import UTC, datetime, timedelta
from itertools import islice
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, FastAPI, Header, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import Field

from contextgw.api.openapi import problem
from contextgw.api.v1 import schemas as rq
from contextgw.core import plugins
from contextgw.core.config import ORG_ID, Config, console_prefix
from contextgw.core.model import ContextgwError, Principal, request_id
from contextgw.extensions import console_documents as documents
from contextgw.extensions import console_groups as org_groups
from contextgw.extensions import console_members as members
from contextgw.extensions import console_models as models
from contextgw.extensions import console_orgs as orgs
from contextgw.extensions import console_playground, oauth, sso
from contextgw.extensions import console_runtime as runtime
from contextgw.extensions import console_security as security
from contextgw.extensions import console_spaces as spaces
from contextgw.extensions import console_usage as org_usage
from contextgw.extensions import console_users as people
from contextgw.extensions import marketplace as market
from contextgw.guardrails import audit as audit_log
from contextgw.guardrails import identity
from contextgw.providers.resilience import public_url
from contextgw.providers.users import table
from contextgw.services.context import LOCKED_GUARDRAILS, Context, operation

log = logging.getLogger("contextgw")

# Bundles, always-installed extras and release tooling.
HIDDEN_EXTRAS = ("all", "dev", "otel", "valkey", "postgres", "publish")
# Parts that are not registry plugins: (module, kind, name). The marketplace module each needs is in marketplace.toml.
OTHER_MODULES = [("providers", "store", "postgres"),
                 ("providers", "events", "nats"), ("guardrails", "limits", "shared-rate-limits"),
                 ("core", "analyzer", "snowball"), ("extensions", "telemetry", "otel"),
                 ("extensions", "quality", "eval-and-train"), ("extensions", "conformance", "conformance-kit")]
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
    ("connector", "bookstack"): "Pages of a BookStack wiki.",
    ("connector", "outline"): "Documents of an Outline workspace.",
    ("connector", "mediawiki"): "Pages of a MediaWiki site, all or by category.",
    ("connector", "wikipedia"): "Wikipedia articles, named or by category.",
    ("connector", "discourse"): "Topics and posts of a Discourse forum.",
    ("connector", "canvas"): "Wiki pages of Canvas courses.",
    ("connector", "guru"): "Cards of a Guru team.",
    ("connector", "linear"): "Issues of a Linear workspace or team.",
    ("connector", "asana"): "Tasks of Asana projects.",
    ("connector", "clickup"): "Tasks of ClickUp lists.",
    ("connector", "freshdesk"): "Knowledge base articles and tickets of a Freshdesk account.",
    ("connector", "testrail"): "Test cases of TestRail projects.",
    ("connector", "youtrack"): "Issues of a YouTrack instance.",
    ("connector", "productboard"): "Features of a Productboard workspace.",
    ("connector", "airtable"): "Records of Airtable tables.",
    ("connector", "xenforo"): "Threads and posts of a XenForo forum.",
    ("connector", "zulip"): "Messages of Zulip streams, one document per topic.",
    ("connector", "discord"): "Messages of Discord channels, one document per day.",
    ("connector", "fireflies"): "Meeting transcripts from Fireflies.",
    ("connector", "gong"): "Call transcripts from Gong.",
    ("connector", "hubspot"): "Tickets, notes, companies, deals or contacts of HubSpot.",
    ("connector", "salesforce"): "Cases, Knowledge articles and other Salesforce records.",
    ("connector", "bitbucket"): "Files from a Bitbucket Cloud repository.",
    ("connector", "braintrust"): "Records of Braintrust datasets.",
    ("connector", "web"): "Pages reached by following links from a start page.",
    ("connector", "dropbox"): "Files in a Dropbox folder.",
    ("connector", "box"): "Files in a Box folder.",
    ("connector", "egnyte"): "Files in an Egnyte folder.",
    ("connector", "onedrive"): "Files in a OneDrive, keeping each file's permissions.",
    ("connector", "google-storage"): "Objects in a Google Cloud Storage bucket.",
    ("connector", "r2"): "Objects in a Cloudflare R2 bucket.",
    ("connector", "oracle-storage"): "Objects in an Oracle Cloud Storage bucket.",
    ("connector", "teams"): "Channel messages of a Microsoft Teams team, one document per day.",
    ("connector", "outlook"): "Messages of an Outlook mailbox folder.",
    ("connector", "gmail"): "Messages of a Gmail mailbox.",
    ("connector", "email"): "Messages of any IMAP mailbox.",
    ("connector", "zoom"): "Transcripts of Zoom cloud recordings.",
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
    ("store", "postgres"): "PostgreSQL with pgvector: content, grants, versions, keyword search and the vectors.",
    ("events", "nats"): "Ingest over NATS, and the audit stream out.",
    ("limits", "shared-rate-limits"): "Rate limits and quotas shared across replicas.",
    ("analyzer", "snowball"): "Stemming for keyword search in other languages.",
    ("telemetry", "otel"): "OpenTelemetry traces for every operation.",
    ("quality", "eval-and-train"): "`cx eval` and `cx train`.",
    ("conformance", "conformance-kit"): "`cx conformance` against any provider.",
}
# One import per extra that tells whether it is installed.
class GuardrailUpdate(rq.Request):
    guardrails: list[str]


class UploadBody(rq.Request):
    folder: documents.Folder = ""
    files: list[documents.FileData]


class FolderBody(rq.Request):
    folder: documents.Folder = ""
    name: str


class GuardrailTemplate(rq.Request):
    title: str = Field(min_length=1, max_length=60)
    description: str = Field("", max_length=300)
    best_for: str = Field("", max_length=120)
    guardrails: list[rq.Text] = Field(min_length=1, max_length=30)


class ModuleRef(rq.Request):
    extra: rq.Text  # the module's name


class Install(rq.Request):
    extra: rq.Text
    version: str | None = Field(None, pattern=r"^\d+\.\d+\.\d+$")  # a marketplace version; the newest that fits if none


NAME = r"^[A-Za-z0-9._@-]{1,128}$"  # a token's subject, user or group
DEFAULT_HOURS = 168  # a week: short enough that a leaked token ages out, with renewal for those that stay
INDEFINITE = 100 * 8760  # hours a token asked for with no expiry lasts, since every token carries one
Hours = Annotated[int, Field(ge=0, le=8760)]  # how long a new token lasts, up to a year; 0 for no expiry


class TokenRequest(rq.Request):
    subject: str = Field(pattern=NAME)  # who the token is for: an agent's name
    groups: list[Annotated[str, Field(pattern=NAME)]] = Field(default_factory=list, max_length=20)
    act: str | None = Field(None, pattern=NAME)  # the user the agent acts for, if any
    ttl_hours: Hours = DEFAULT_HOURS
    rate_per_minute: int | None = Field(None, ge=1, le=100_000)  # this token's own requests per minute
    scopes: list[Literal["cx:search", "cx:read", "cx:write", "cx:spaces", "cx:admin", "cx:*"]] = Field(
        default_factory=list, max_length=6)
    org: str | None = Field(None, pattern=ORG_ID)  # the organization the token belongs to; yours when not given


class TokenRef(rq.Request):
    id: str = Field(pattern=r"^[\w.\-]{1,128}$")  # a local token's jti, or an IdP client id


class Lifetime(rq.Request):
    ttl_hours: Hours = DEFAULT_HOURS


class TokenRenewal(TokenRef, Lifetime):
    pass


class SpaceRef(rq.Request):
    space_id: rq.Text


# What is available, installed and in use

def needs(kind: str, name: str) -> str | None:
    """The marketplace module a plugin needs installed, if any."""
    return plugins.MARKETPLACE.get((kind, name))


@functools.cache  # this package's own metadata cannot change while it runs
def packages() -> dict[str, list[str]]:
    """Each feature module's requirements, from this package's own metadata, for display."""
    found: dict[str, list[str]] = {}
    for requirement in importlib.metadata.metadata(market.PACKAGE).get_all("Requires-Dist") or []:
        marker = re.search(r"""extra\s*==\s*["']([\w-]+)["']""", requirement)
        if marker and marker.group(1) not in HIDDEN_EXTRAS:
            found.setdefault(marker.group(1), []).append(requirement.split(";")[0].strip())
    return found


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


in_use = market.in_use


def _guard(name: str, title: str, description: str, on: bool, setting: str, always: bool = False, **shown) -> dict:
    """A guardrail as the console shows it: on or off, where it is set, and its settings (never secrets)."""
    return {"name": name, "title": title, "description": description, "on": on, "always": always, "setting": setting,
            "settings": {key.replace("_", " "): str(value) for key, value in shown.items() if value not in (None, "")}}


def _layers(cfg) -> list[dict]:
    """The guardrails before content, one layer per stage in request order."""
    policy = cfg.policy if isinstance(cfg.policy, dict) else {"type": cfg.policy or "grants"}
    return [
        {"id": "authorization", "title": "Authorization", "description": "What the caller may read and change. "
         "Decided per space, then per document, before anything is ranked.", "guardrails": [
            _guard("space-policy", "Space Policy", "Allows or denies each space for the caller by its read and "
                   "write grants; the bundled Open Policy Agent can then only narrow them. A policy that cannot "
                   "answer denies.", True, "policy", always=True,
                   engine="Grants, then Open Policy Agent" if policy["type"] == "opa" and policy.get("url")
                   else "Grants",
                   policy_url=public_url(policy["url"]) if policy.get("url") else None),
            _guard("document-acls", "Document Access Lists", "Documents that carry their own readers are filtered "
                   "by the store, so a search never ranks what the caller cannot see.", True, "spaces", always=True)]},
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


# Ready-made content chains, redaction first and flags after, from the lightest to the strictest
TEMPLATES = [
    {"id": "essentials", "title": "Essentials", "best_for": "Getting started, or a small internal team",
     "description": "Keeps credentials and everyday personal data out of every answer, and nothing more.",
     "guardrails": ["secrets-redaction", "pii-redaction"]},
    {"id": "internal", "title": "Internal knowledge", "best_for": "Wikis, runbooks and documents your staff wrote",
     "description": "The gateway's default: removes credentials and hidden text, and flags instructions planted in "
                    "documents.",
     "guardrails": ["secrets-redaction", "invisible-text", "markup-sanitizer", "exfiltration-links",
                    "prompt-injection-scan"]},
    {"id": "privacy", "title": "Privacy first", "best_for": "HR, support tickets, customer records",
     "description": "Everything in Internal knowledge, plus personal data and IP addresses removed before an agent "
                    "sees them.",
     "guardrails": ["secrets-redaction", "pii-redaction", "network-pii", "invisible-text", "markup-sanitizer",
                    "exfiltration-links", "prompt-injection-scan"]},
    {"id": "untrusted", "title": "Outside content", "best_for": "Web pages, email, tickets from the public",
     "description": "Strips hidden text, markup and payload links, and checks for prompt injection with patterns and "
                    "a small model.",
     "guardrails": ["secrets-redaction", "pii-redaction", "invisible-text", "markup-sanitizer", "exfiltration-links",
                    "prompt-injection-scan", "injection-classifier"]},
    {"id": "regulated", "title": "Regulated", "best_for": "Finance, health and legal data",
     "description": "The strictest chain: model-based personal data detection on top of every pattern, and both "
                    "injection checks.",
     "guardrails": ["secrets-redaction", "presidio-pii", "pii-redaction", "network-pii", "invisible-text",
                    "markup-sanitizer", "exfiltration-links", "prompt-injection-scan", "injection-classifier"]},
]


def _templates(ctx: Context) -> list[dict]:
    """Each template, ready-made then your own, with the modules it still needs here."""
    found = []
    for template in [*TEMPLATES, *({**t, "custom": True} for t in spaces.setting(ctx, CUSTOM, []))]:
        missing = sorted({needs("guardrail", g) for g in template["guardrails"]
                          if needs("guardrail", g) and not market.listed(needs("guardrail", g))})
        found.append({**template, "missing": missing})
    return found


def _guardrails(ctx: Context) -> dict:
    available = [{"name": name, "description": PLUGIN_INFO.get(("guardrail", name), ""),
                  "extra": needs("guardrail", name), "installed": market.listed(needs("guardrail", name)),
                  "requires": plugins.required("guardrail", name)}
                 for name in plugins.BUILTIN["guardrail"]]
    return {"active": [_name(g) for g in ctx.cfg.guardrails], "available": available, "layers": _layers(ctx.cfg),
            "settings": security.current(ctx), "templates": _templates(ctx)}


# Operations

@operation(rq.Empty)
def console_modules(ctx: Context, p, req) -> dict:
    """Every plugin and every marketplace module."""
    ctx.require(p, "modules:manage")
    used = in_use(ctx.cfg)
    found = []
    for kind, names in plugins.BUILTIN.items():
        for name, target in names.items():
            module = "providers" if target.startswith(("modules.", "contextgw.connectors.")) else target.split(".")[1]
            found.append(("core" if module == "services" else module, kind, name))
    modules = [{"module": module, "kind": kind, "name": name, "description": PLUGIN_INFO.get((kind, name), ""),
                "extra": needs(kind, name), "installed": market.listed(needs(kind, name)),
                "active": (kind, name) in used} for module, kind, name in found + OTHER_MODULES]
    requirements = packages()
    bundles = [{**row, "packages": requirements.get(row["name"], []), "active": bool(row["uses"]),
                "enables": [f"{m['kind']}: {m['name']}" for m in modules if m["extra"] == row["name"]]}
               for row in market.overview(ctx.cfg, used)]
    allowed = ctx.cfg.console_allow_install and not managed_here(ctx, p)
    return {"modules": modules, "extras": bundles, "install_enabled": allowed,
            "marketplace": "built in" if market.available() else None}


def managed_here(ctx: Context, p) -> bool:
    """Whether a control plane owns the modules: it does while connected, and its own calls are the exception."""
    return ctx.tenancy.managed and not p.agent.startswith("control:")


def _allowed(ctx: Context, p, name: str) -> None:
    ctx.require(p, "modules:manage")
    if managed_here(ctx, p):
        raise ContextgwError("forbidden", "modules are managed by the control plane while one is connected")
    if not ctx.cfg.console_allow_install:
        raise ContextgwError("forbidden", "installing modules from the console is turned off on this gateway")
    if name not in plugins.MODULES and name not in market.published():
        raise ContextgwError("not_found", f"no module '{name}'")


@operation(Install)
def console_install(ctx: Context, p, req: Install) -> dict:
    """Install a module, or a chosen version of it, from the marketplace."""
    _allowed(ctx, p, req.extra)
    return market.install(ctx.cfg, req.extra, req.version)


@operation(ModuleRef)
def console_update(ctx: Context, p, req: ModuleRef) -> dict:
    """Update an installed module to the newest version that fits this gateway."""
    _allowed(ctx, p, req.extra)
    return market.update(ctx.cfg, req.extra)


@operation(ModuleRef)
def console_uninstall(ctx: Context, p, req: ModuleRef) -> dict:
    """Uninstall a module that nothing uses, with the packages only it needed."""
    _allowed(ctx, p, req.extra)
    return market.uninstall(ctx.cfg, req.extra)


@operation(rq.Empty)
def console_guardrails(ctx: Context, p, req) -> dict:
    ctx.require(p, "guardrails:view")
    return for_customer(_guardrails(ctx)) if members.tenant_caller(ctx, p) else _guardrails(ctx)


CUSTOMER_WORDS = {"presidio-pii": "Finds and removes personal data with a model."}  # never the library's name


def for_customer(found: dict) -> dict:
    """The guardrails as a customer sees them: what is available, on or off, never how it is set up."""
    ready = {g["name"] for g in found["available"] if g["installed"] and not g["requires"]}
    return {"active": found["active"], "settings": {},
            "available": [{"name": g["name"], "description": CUSTOMER_WORDS.get(g["name"], g["description"]),
                           "installed": True, "extra": None, "requires": []}
                          for g in found["available"] if g["name"] in ready],
            "layers": [{**layer, "guardrails": [{k: v for k, v in g.items() if k not in ("setting", "settings")}
                                                | {"settings": {}} for g in layer["guardrails"]]}
                       for layer in found["layers"]],
            "templates": [t for t in found["templates"] if not t["missing"]]}


@operation(GuardrailUpdate)
def console_set_guardrails(ctx: Context, p, req: GuardrailUpdate) -> dict:
    """Replace the guardrail chain, in order. It applies at once and is saved, so it outlasts a restart."""
    ctx.require(p, "guardrails:edit")
    try:
        chain = [plugins.load("guardrail", name) for name in req.guardrails]
    except plugins.MissingSettings as e:
        settings = " and ".join(", ".join(e.missing).rsplit(", ", 1))
        raise ContextgwError("invalid_request", f"The {e.name} guardrail needs {settings} before it can "
                             "run. Add it under guardrails in values.yaml, then turn it on here.") from None
    except (ImportError, ValueError) as e:
        raise ContextgwError("invalid_request", f"This guardrail can't be turned on: {e}") from None
    except Exception:  # never show a plugin's internals
        log.exception("guardrail chain %s not loaded", req.guardrails)
        raise ContextgwError("invalid_request", "This guardrail can't be turned on with the settings it has. "
                             "Check its settings in values.yaml.") from None
    if missing := sorted(LOCKED_GUARDRAILS - set(req.guardrails)):
        raise ContextgwError("invalid_request", f"{', '.join(missing)} always runs: it can move in the chain, "
                             "not leave it")
    ctx.guardrails = chain
    ctx.cfg.guardrails = list(req.guardrails)
    spaces.save_setting(ctx, "guardrails", list(req.guardrails))
    ctx.pipeline.changed()  # cached results went through the old chain
    if ctx.pipeline.rescan():  # with quarantine on, what is held back depends on the chain
        threading.Thread(target=ctx.pipeline.sync, daemon=True).start()
    return _guardrails(ctx)


def local_keys(cfg: Config) -> bool:
    """Whether this gateway signs its own tokens (a local identity.jwks file), so the console can issue them."""
    if cfg.jwks in (None, "auto") or "://" in cfg.jwks:
        return False
    keys = Path(cfg.jwks)  # a key set without its private key beside it belongs to someone else, who issues tokens
    return (keys.parent / "private.pem").exists() or not keys.exists()


@operation(rq.Empty)
def console_connect(ctx: Context, p, req) -> dict:
    """What the Connect page needs: whether tokens can be issued here, and what they must carry."""
    ctx.require(p, "tokens:issue")
    return {"mint": local_keys(ctx.cfg), "issuer": ctx.cfg.issuer, "audience": ctx.cfg.audience,
            "groups": _known_groups(ctx, p)}


def _known_groups(ctx: Context, p) -> list[str]:
    """Groups to suggest: your own, and for an admin every group a space grants or a person holds."""
    if org_groups.tenant(ctx, p):  # a customer picks only the groups its organization made
        return sorted(org_groups.of_org(ctx.cfg, ctx.tenancy.org_of(p)))
    found = {g.removeprefix("group:") for g in p.groups}
    if identity.has(p, "access:view"):
        for space in ctx.spaces_of(p).values():
            found |= {g.removeprefix("group:") for g in (*space.read, *space.write) if g.startswith("group:")}
        for person in table(ctx.cfg, "users").all().values():
            found |= {g.removeprefix("group:") for g in person.get("roles", [])}
    return sorted(g for g in found if g and re.fullmatch(NAME, g))


@operation(rq.Empty)
def console_grants(ctx: Context, p, req) -> dict:
    """Grants to suggest when editing access: those spaces and admins already use."""
    ctx.require(p, "access:view")
    found: dict[str, str] = {}
    for space in ctx.spaces_of(p).values():
        for grant in (*space.read, *space.write):
            found.setdefault(grant, "space")
    known = identity.people(ctx.cfg)
    for grant in [g for g in found if g.startswith("agent:") and g[6:] in known]:  # a person is a user, never an agent
        found.setdefault(f"user:{grant[6:]}", found.pop(grant))
    for record in [] if org_groups.tenant(ctx, p) else islice(audit_log.newest(ctx.cfg.audit), 2000):
        if record["op"].startswith(("admin_", "console_")) or record["agent"].startswith("control:"):
            continue  # the console's own calls and the control plane's are not agents at work
        person = not identity.is_agent(record, known)
        found.setdefault(f"{'user' if person else 'agent'}:{record['agent']}", "activity")
        if record.get("user"):
            found.setdefault(f"user:{record['user']}", "activity")
    found.pop("*", None)  # the console offers "everyone" itself
    return {"grants": [{"grant": grant, "from": source} for grant, source in sorted(found.items())]}


@operation(TokenRequest)
def console_create_token(ctx: Context, p, req: TokenRequest) -> dict:
    """An agent token, issued and signed by this gateway."""
    ctx.require(p, "tokens:issue")
    _issued(ctx)
    org_groups.check_token_groups(ctx, p, req.groups)
    if not identity.has(p, "tokens:manage"):  # anyone else issues tokens for agents, never wider than their own access
        _within_own_access(p, req.groups, req.scopes)
        if req.act:
            raise ContextgwError("forbidden", "a token cannot act for a user unless you are an admin")
        named = {f"agent:{req.subject}", f"user:{req.subject}"}
        if any(named & {*s.read, *s.write} and not ctx._allows(p, s.space_id, "read") for s in ctx.cfg.spaces.values()):
            raise ContextgwError("forbidden", "that name already has access you do not have: pick another name")
    org = _token_org(ctx, p, req.org)
    ctx.tenancy.within(p, "tokens", lambda: ctx.tokens_of(org or ctx.cfg.default_org))
    return _issue(ctx, req.subject, req.groups, req.act, req.ttl_hours, scopes=req.scopes,
                  rate=req.rate_per_minute, owner=runtime.who(p), org=org)


def _token_org(ctx: Context, p, requested: str | None) -> str | None:
    """The organization a new token belongs to: the one asked for if the caller reaches it, else the caller's own."""
    reach = ctx.tenancy.reach(p, identity.is_admin(p))
    org = requested or p.org
    if org is None:
        return None if reach is None else ctx.cfg.default_org  # a plain install's admin makes tokens with no org
    if org not in ctx.cfg.orgs:
        raise ContextgwError("invalid_request", f"organization '{org}' not found")
    if reach is not None and org not in reach:
        raise ContextgwError("forbidden", f"organization '{org}' is not one you manage")
    return org


def _within_own_access(p, groups: list[str], scopes: list[str], already: set[str] = frozenset()) -> None:
    """Refuse a token wider than its issuer: groups they lack (unless the agent has them already), the admin scope."""
    own = {g.removeprefix("group:") for g in p.groups} | set(already)
    if not set(groups) <= own:
        raise ContextgwError("forbidden", "a token cannot carry a group you do not have")
    if {"cx:admin", "cx:*"} & set(scopes):
        raise ContextgwError("forbidden", "a token cannot be given the admin or all-permissions scope")


def _issue(ctx: Context, subject: str, groups: list[str], act: str | None, ttl_hours: int, renews: str | None = None,
           scopes: list[str] = (), rate: int | None = None, owner: str | None = None, org: str | None = None):
    ttl = (ttl_hours or INDEFINITE) * 3600
    token, jti = identity.issue(Path(ctx.cfg.jwks).parent, subject, groups=groups, act=act, aud=ctx.cfg.audience,
                                iss=ctx.cfg.issuer, ttl=ttl, renews=renews, scopes=scopes, rate=rate,
                                reg=identity.registry(ctx.cfg), extra={"owner": owner} if owner else None, org=org)
    return {"token": token, "id": jti, "subject": subject, "groups": groups, "act": act, "expires_in": ttl}


def _issued(ctx: Context):
    if not local_keys(ctx.cfg):
        raise ContextgwError("invalid_request",
                             "this gateway verifies tokens from your identity provider; manage them there")
    return identity.registry(ctx.cfg)


@operation(rq.Empty)
def console_tokens(ctx: Context, p, req) -> dict:
    """Every token issued here, with this gateway's key set."""
    ctx.require(p, "tokens:manage")
    if not local_keys(ctx.cfg):
        return {"managed": False, "tokens": []}
    now = time.time()
    plane = lambda v: isinstance(v, str) and v.startswith("control:")  # noqa: E731
    listed = [{"id": jti, **{k: (None if plane(v) else v) for k, v in entry.items() if k not in ("hash", "org")},
               "status": "revoked" if entry["revoked_at"] else "expired" if entry["expires_at"] <= now else "active"}
              for jti, entry in identity.tokens(_issued(ctx)).items()
              if entry.get("kind") != "session" and ctx.reaches(p, entry.get("org"))]
    return {"managed": True, "tokens": sorted(listed, key=lambda t: t["issued_at"], reverse=True)}


@operation(TokenRef)
def console_revoke_token(ctx: Context, p, req: TokenRef) -> dict:
    """Revoke a token: it is refused from its next request on."""
    ctx.require(p, "tokens:manage")
    entry = identity.tokens(_issued(ctx)).get(req.id)
    if entry is None or not ctx.reaches(p, entry.get("org")) or identity.revoke(_issued(ctx), req.id) is None:
        raise ContextgwError("not_found", "no token with that id was issued here")
    return {"id": req.id, "status": "revoked"}


@operation(TokenRenewal)
def console_renew_token(ctx: Context, p, req: TokenRenewal) -> dict:
    """Issue a new token with the same subject, groups and user, and revoke the old one."""
    ctx.require(p, "tokens:manage")
    entry = identity.tokens(_issued(ctx)).get(req.id)
    if entry is None or not ctx.reaches(p, entry.get("org")):
        raise ContextgwError("not_found", "no token with that id was issued here")
    if entry["revoked_at"]:
        raise ContextgwError("invalid_request", "a revoked token cannot be renewed; issue a new one")
    made = _issue(ctx, entry["subject"], entry["groups"], entry["act"], req.ttl_hours, renews=req.id,
                  scopes=entry.get("scopes", []), rate=entry.get("rate"), org=entry.get("org"))  # never widens a token
    identity.revoke(_issued(ctx), req.id)
    return made


CUSTOM = "guardrail_templates"


@operation(GuardrailTemplate)
def console_save_template(ctx: Context, p, req: GuardrailTemplate) -> dict:
    """Save a chain as a template of your own, beside the ready-made ones. One with the same title is replaced."""
    ctx.require(p, "guardrails:edit")
    if unknown := [g for g in req.guardrails if g not in plugins.BUILTIN["guardrail"]]:
        raise ContextgwError("invalid_request", f"no guardrail named {', '.join(unknown)}")
    if "secrets-redaction" not in req.guardrails:
        raise ContextgwError("invalid_request", "secrets-redaction always runs; keep it in the template")
    slug = "custom-" + re.sub(r"[^a-z0-9]+", "-", req.title.lower()).strip("-")
    saved = [t for t in spaces.setting(ctx, CUSTOM, []) if t["id"] != slug]
    saved.append({"id": slug, "title": req.title, "description": req.description, "best_for": req.best_for,
                  "guardrails": list(req.guardrails)})
    spaces.save_setting(ctx, CUSTOM, saved[-20:])  # the newest twenty
    return {"id": slug, "saved": True}


class TemplateRef(rq.Request):
    id: rq.Text


@operation(TemplateRef)
def console_delete_template(ctx: Context, p, req: TemplateRef) -> dict:
    """Delete a template of your own; the ready-made ones stay."""
    ctx.require(p, "guardrails:edit")
    saved = spaces.setting(ctx, CUSTOM, [])
    if not any(t["id"] == req.id for t in saved):
        raise ContextgwError("not_found", f"no template '{req.id}' of your own")
    spaces.save_setting(ctx, CUSTOM, [t for t in saved if t["id"] != req.id])
    return {"id": req.id, "deleted": True}


_source = spaces.describe_source


@operation(SpaceRef)
def console_space(ctx: Context, p, req: SpaceRef) -> dict:
    """One space for admins: its access rules and sources, versions, last sync and every document."""
    ctx.require_space(p, "spaces:view", req.space_id)
    space = ctx.space(p, req.space_id)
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
            **ctx.store.versions(space.space_id), "last_sync": ctx.sync_shown(p, space.space_id),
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
    ctx.require(p, "access:view")
    who = Principal(req.subject, req.act, tuple(f"group:{g}" for g in req.groups))
    found = []
    for space_id in ctx.spaces_of(p):
        chunks = ctx.store.chunks([space_id], [], document_id=req.document_id)
        if not chunks:
            continue
        admin = identity.is_admin(who)
        space = admin or ctx.policy.allows(who, space_id, "read")
        listed = chunks[0].acl.get("read", [])
        document = admin or who.can(listed)
        reason = ("allowed as an admin" if admin else "allowed" if space and document else
                  "no read grant on the space" if not space else "not on the document's access list")
        found.append({"space_id": space_id, "allowed": space and document, "reason": reason,
                      "space_read": ctx.cfg.spaces[space_id].read, "document_read": listed})
    if not found:
        raise ContextgwError("not_found", f"document '{req.document_id}' not found")
    return {"document_id": req.document_id, "results": found}


class AgentAccess(rq.Request):
    agent: str = Field(pattern=NAME)
    groups: list[Annotated[str, Field(pattern=NAME)]] | None = Field(None, max_length=20)  # none: its tokens' groups


Scope = Literal["cx:search", "cx:read", "cx:write", "cx:spaces", "cx:admin", "cx:*"]


class AgentGrant(rq.Request):
    agent: str = Field(pattern=NAME)
    groups: list[Annotated[str, Field(pattern=NAME)]] = Field(default_factory=list, max_length=20)
    scopes: list[Scope] = Field(default_factory=list, max_length=6)  # none: search, read and write
    ttl_hours: Hours = DEFAULT_HOURS  # for a token issued here


DEFAULT_PERMISSIONS = ["cx:search", "cx:read", "cx:write"]  # what a token with no permissions set may do


def _working(ctx: Context, agent: str, p=None) -> list[dict]:
    """The agent's tokens that still work: their groups and scopes; with the caller, only those it reaches."""
    now, found = time.time(), []
    if local_keys(ctx.cfg):
        found += [e for e in identity.tokens(_issued(ctx)).values() if e["subject"] == agent
                  and not e["revoked_at"] and e["expires_at"] > now and (p is None or ctx.reaches(p, e.get("org")))]
    return found


PERSON_KINDS = identity.PERSON_KINDS  # tokens that are a person, never an agent


def _all_working(ctx: Context, p=None) -> list[dict]:
    """Every token that still works; with the caller, only those it reaches."""
    now, found = time.time(), []
    if local_keys(ctx.cfg):
        found += [e for e in identity.tokens(_issued(ctx)).values() if not e["revoked_at"] and e["expires_at"] > now
                  and (p is None or ctx.reaches(p, e.get("org")))]
    return found


def _agent_groups(ctx: Context, agent: str, p=None) -> list[str]:
    return list(dict.fromkeys(g for e in _working(ctx, agent, p) for g in e.get("groups", [])))


def permissions(ctx: Context, agent: str) -> list[str] | None:
    """What the agent's working tokens allow, as permissions; None when no token issued here is known for it."""
    tokens = _working(ctx, agent)
    if not tokens:
        return None
    found = []
    for e in tokens:
        found += e.get("scopes") or DEFAULT_PERMISSIONS
        grants = tuple(identity._grant(g) for g in e.get("groups", []))
        who = Principal(agent, None, grants, tuple(e.get("scopes") or ()), role=e.get("role"))
        if identity.is_admin(who):
            found.append("cx:admin")
    return ["cx:*"] if "cx:*" in found else list(dict.fromkeys(found))


@operation(AgentAccess)
def console_agent_access(ctx: Context, p, req: AgentAccess) -> dict:
    """What an agent may do: its permissions and groups, as its newest working token carries them."""
    runtime.require_agent(ctx, p, req.agent, "agents:view")
    tokens = sorted(_working(ctx, req.agent, p), key=lambda e: e.get("issued_at", 0), reverse=True)
    groups = _agent_groups(ctx, req.agent, p) if req.groups is None else req.groups
    scopes = tokens[0].get("scopes", []) if tokens else []
    who = Principal(req.agent, None, tuple(dict.fromkeys(identity._grant(g) for g in groups)), tuple(scopes),
                    role=tokens[0].get("role") if tokens else None)
    admin = identity.is_admin(who)  # an admin reads and writes every space
    own = f"agent:{req.agent}"
    listed, others = [], []
    for space_id, space in ctx.spaces_of(p).items():
        if not (admin or ctx.policy.allows(who, space_id, "read")):
            others.append({"space_id": space_id, "name": space.name})
            continue
        via = ("admin" if admin else "agent" if own in space.read else "everyone" if "*" in space.read else "group")
        listed.append({"space_id": space_id, "name": space.name, "via": via, "granted": own in space.read,
                       "write": admin or ctx.policy.allows(who, space_id, "write")})
    return {"agent": req.agent, "groups": groups, "scopes": scopes, "admin": admin,
            "permissions": permissions(ctx, req.agent), "tokens": len(tokens),
            "editable": bool(tokens) or local_keys(ctx.cfg), "spaces": listed, "other_spaces": others}


class SourceChanges(rq.Request):
    changes: dict = Field(min_length=1)


class AgentSpace(rq.Request):
    agent: str = Field(pattern=NAME)
    space_id: rq.Text
    access: Literal["none", "read", "write"]


@operation(AgentSpace)
def console_agent_space(ctx: Context, p, req: AgentSpace) -> dict:
    """Grant an agent one space by name, `agent:<name>` in its read and write lists, or take that grant away."""
    runtime.require_agent(ctx, p, req.agent, "agents:manage")
    ctx.require_space(p, "spaces:people", req.space_id)
    ctx.space(p, req.space_id)
    config = spaces._current(ctx, req.space_id)
    own = f"agent:{req.agent}"
    read = [g for g in config["read"] if g != own] + ([own] if req.access != "none" else [])
    write = [g for g in config.get("write", []) if g != own] + ([own] if req.access == "write" else [])
    if not read:
        raise ContextgwError("invalid_request", "a space needs someone who may read it; grant another first")
    spaces._update(ctx, spaces.SpaceConfig.model_validate({**config, "read": read, "write": write}))
    return {"agent": req.agent, "space_id": req.space_id, "access": req.access}


class AgentRef(rq.Request):
    agent: str = Field(pattern=NAME)


@operation(AgentRef)
def console_agent_discovery(ctx: Context, p, req: AgentRef) -> dict:
    """How an agent finds content: the mode, the spaces it may choose among, its fallback and its features."""
    runtime.require_agent(ctx, p, req.agent, "agents:view")
    engine = ctx.intelligence.engine
    return {"agent": req.agent, "enabled": engine.enabled, **engine.discovery(req.agent),
            "all_features": list(ctx.cfg.intelligence_discovery_features),
            "spaces_available": [{"space_id": s, "name": space.name} for s, space in ctx.spaces_of(p).items()]}


class DiscoverySet(rq.Request):
    agent: str = Field(pattern=NAME)
    mode: Literal["off", "auto"] | None = None
    spaces: list[str] | None = None
    fallback: Literal["all", "candidates", "none"] | None = None
    features: dict[str, bool] | None = None


@operation(DiscoverySet)
def console_agent_discovery_set(ctx: Context, p, req: DiscoverySet) -> dict:
    """Change how an agent finds content; only what is sent changes."""
    runtime.require_agent(ctx, p, req.agent, "agents:manage")
    engine = ctx.intelligence.engine
    saved = engine.set_discovery(req.agent, req.model_dump(exclude={"agent"}, exclude_none=True), p.agent)
    return {"agent": req.agent, "enabled": engine.enabled, **saved}


@operation(AgentRef)
def console_agent_history(ctx: Context, p, req: AgentRef) -> dict:
    """The agent's requests per day for the last 7 days, and how many were refused, from the audit log."""
    runtime.require_agent(ctx, p, req.agent, "agents:view")
    today = datetime.now(UTC).date()
    days = {(today - timedelta(days=n)).isoformat(): {"requests": 0, "refused": 0} for n in range(6, -1, -1)}
    first = min(days)
    for record in audit_log.newest(ctx.cfg.audit):
        day = record["ts"][:10]
        if day < first:
            break
        if record.get("agent") == req.agent and day in days and not record["op"].startswith(("admin_", "console_")):
            days[day]["requests"] += 1
            days[day]["refused"] += bool(record.get("error"))
    return {"agent": req.agent, "days": [{"day": d, **n} for d, n in days.items()]}


@operation(AgentGrant)
def console_agent_grant(ctx: Context, p, req: AgentGrant) -> dict:
    """Change what an agent may do: its tokens are replaced by one with the new groups and permissions."""
    runtime.require_agent(ctx, p, req.agent, "agents:manage")
    org_groups.check_token_groups(ctx, p, req.groups)
    if not identity.has(p, "tokens:manage"):
        _within_own_access(p, req.groups, req.scopes, set(_agent_groups(ctx, req.agent, p)))
    local = {jti: e for jti, e in identity.tokens(_issued(ctx)).items() if e["subject"] == req.agent
             and not e["revoked_at"] and e["expires_at"] > time.time()} if local_keys(ctx.cfg) else {}
    out = {"agent": req.agent, "token": None, "revoked": list(local), "updated": 0}
    _issued(ctx)
    newest = max(local.values(), key=lambda e: e["issued_at"], default={})
    made = _issue(ctx, req.agent, req.groups, newest.get("act"), req.ttl_hours, renews=next(iter(local), None),
                  scopes=req.scopes, owner=newest.get("owner"))
    for jti in local:
        identity.revoke(_issued(ctx), jti)
    return out | {"token": made["token"], "id": made["id"], "expires_in": made["expires_in"]}


# Console sign-in: the session token lives in an HttpOnly cookie, out of reach of page scripts

COOKIE = "contextgw_console"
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


CONSOLE_CSP = "; ".join((
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
    "frame-ancestors 'none'",
))
def console_csp(cfg: Config) -> str:
    """The console's policy; with single sign-on its pages may also call the identity provider's flow API."""
    issuer = (cfg.sso or {}).get("issuer") if (cfg.sso or {}).get("enabled", True) else None
    parts = urllib.parse.urlsplit(str(issuer)) if issuer else None
    if not parts or parts.scheme not in ("http", "https") or not parts.netloc:
        return CONSOLE_CSP
    return CONSOLE_CSP.replace("connect-src 'self'", f"connect-src 'self' {parts.scheme}://{parts.netloc}")


SAFE_HEADERS = {
    b"x-content-type-options": b"nosniff", b"referrer-policy": b"no-referrer", b"x-frame-options": b"DENY",
    b"permissions-policy": b"camera=(), microphone=(), geolocation=()",
}


class SecurityHeaders:
    """Safe default headers on every response, and a Content-Security-Policy on the console's pages."""

    def __init__(self, app, prefix: str = "/console", csp: str = CONSOLE_CSP):
        self.app, self.prefix, self.csp = app, prefix, csp.encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        console = (path == self.prefix or path.startswith((f"{self.prefix}/", "/gate/"))) if self.prefix \
            else not sso.reserved(path)
        forwarded = dict(scope["headers"]).get(b"x-forwarded-proto", b"")
        https = scope.get("scheme") == "https" or forwarded.split(b",")[0].strip() == b"https"

        async def add(message):
            if message["type"] == "http.response.start":
                have = {name.lower() for name, _ in message["headers"]}
                extra = dict(SAFE_HEADERS)
                if https:  # browsers ignore this over plain HTTP; behind a TLS proxy the forwarded protocol says so
                    extra[b"strict-transport-security"] = b"max-age=31536000; includeSubDomains"
                if console:
                    extra[b"content-security-policy"] = self.csp
                    extra[b"cross-origin-opener-policy"] = b"same-origin"
                    extra[b"cross-origin-resource-policy"] = b"same-origin"
                message["headers"] = [*message["headers"], *((k, v) for k, v in extra.items() if k not in have)]
            await send(message)

        await self.app(scope, receive, add)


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
    """Server-sent events: `changed` each time the store or sync state moves."""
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


class Immutable(StaticFiles):
    """The console's built assets: their names carry a content hash, so browsers may keep them for a year."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = IMMUTABLE
        return response


IMMUTABLE = "public, max-age=31536000, immutable"
PLACEHOLDER = "__CONSOLE_BASE__"  # in the built index.html: the console's base, filled in as the page is served


def page(dist: Path, prefix: str) -> HTMLResponse:
    """The console's index.html with its base filled in, so one build serves under any console.base."""
    html = (dist / "index.html").read_text(encoding="utf-8").replace(PLACEHOLDER, f"{prefix}/")
    return HTMLResponse(html, headers={"Cache-Control": "no-cache"})


class ConsoleRoot:
    """The console at the root of the host, behind every route: the API keeps its paths and answers a JSON 404."""

    def __init__(self, app, dist: Path):
        self.app, self.root = app, dist.resolve()

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if scope["type"] != "http" or path.rstrip("/") == "/mcp":
            return await self.app(scope, receive, send)
        if sso.reserved(path):
            return await problem(Request(scope), ContextgwError("not_found", f"nothing is served at {path}"))(
                scope, receive, send)
        if scope["method"] not in ("GET", "HEAD"):
            return await self.app(scope, receive, send)
        if path == "/console" or path.startswith("/console/"):  # the old address: a bookmark lands on the same page
            query = scope.get("query_string", b"").decode("latin-1")
            moved = (path.removeprefix("/console") or "/") + (f"?{query}" if query else "")
            return await RedirectResponse(moved, status_code=308)(scope, receive, send)
        name = path.lstrip("/")
        file = (self.root / name).resolve()
        if name and name != "index.html" and file.is_file() and file.is_relative_to(self.root):
            cached = {"Cache-Control": IMMUTABLE} if name.startswith("assets/") else None
            return await FileResponse(file, headers=cached)(scope, receive, send)
        if name.startswith("assets/"):
            return await problem(Request(scope), ContextgwError("not_found", f"no such file: {path}"))(
                scope, receive, send)
        return await page(self.root, "")(scope, receive, send)


def mount(app: FastAPI, ctx: Context, P) -> None:
    """Add the console's endpoints, and serve its build at console.base when there is one."""
    api = APIRouter(prefix="/cx/v1/admin/console")
    changes = Changes(ctx)
    app.add_middleware(CookieAuth)
    app.add_middleware(SecurityHeaders, prefix=console_prefix(ctx.cfg), csp=console_csp(ctx.cfg))

    sso.mount(app, ctx)
    people.mount(app, ctx, P)
    oauth.mount(app, ctx, P)
    org_groups.mount(app, ctx, P)
    org_usage.mount(app, ctx, P)

    @api.post("/explain")
    def explain(p: P, req: ExplainAccess):
        return console_explain(ctx, p, req)

    @api.get("/events")
    def events(p: P, request: Request):
        ctx.require(p, "events:view")
        return StreamingResponse(stream(changes, request), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @api.get("/modules")
    def modules(p: P):
        return console_modules(ctx, p)

    def in_background(p, op: str, req, prefer: str | None, key: str | None):
        """A module change now, or with Prefer: respond-async as a job the console polls (202)."""
        from contextgw.tenancy.control import accepted, asynchronous, busy, job_key
        from contextgw.tenancy.jobs import Busy

        run = {"install": console_install, "update": console_update, "uninstall": console_uninstall}[op]
        if not asynchronous(prefer):
            return run(ctx, p, req)
        _allowed(ctx, p, req.extra)  # refused now, not later in the job
        body = req.model_dump(exclude_none=True)

        def told(job: dict) -> None:
            ctx._audit(request_id(), p, f"console_{op}_job", [], error=(job.get("error") or {}).get("code"),
                       extra={"detail": f"{req.extra} job {job['job_id']} {job['state']}"})

        try:
            job = ctx.tenancy.jobs.start(op, req.extra, body.get("version"), job_key(key),
                                         lambda: run(ctx, p, body), told)
        except Busy as e:
            return busy(e)
        return accepted(job, f"/cx/v1/admin/console/modules/jobs/{job['job_id']}")

    Prefer = Annotated[str | None, Header()]
    Key = Annotated[str | None, Header(alias="Idempotency-Key")]

    @api.post("/modules/install")
    def install(p: P, req: Install, prefer: Prefer = None, key: Key = None):
        return in_background(p, "install", req, prefer, key)

    @api.post("/modules/update")
    def update(p: P, req: ModuleRef, prefer: Prefer = None, key: Key = None):
        return in_background(p, "update", req, prefer, key)

    @api.post("/modules/uninstall")
    def uninstall(p: P, req: ModuleRef, prefer: Prefer = None, key: Key = None):
        return in_background(p, "uninstall", req, prefer, key)

    @api.get("/modules/jobs/{job_id}")
    def module_job(p: P, job_id: str):
        ctx.require(p, "modules:manage")
        return ctx.tenancy.jobs.get(job_id)

    @api.get("/orgs")
    def get_orgs(p: P, request: Request):
        out = orgs.console_orgs(ctx, p, {})
        chosen = request.headers.get("x-cx-org")  # the one a platform admin works inside is the current one
        plain = out["platform"] and not out["managed"] and any(o["org_id"] == chosen for o in out["orgs"])
        if plain or (chosen and ctx.tenancy.switch(p, chosen)):  # or a tenant's admin, inside one of its own
            out["current"] = chosen
        return out

    @api.put("/orgs")
    def save_org(p: P, req: orgs.OrgSave):
        return orgs.console_save_org(ctx, p, req)

    @api.put("/orgs/default")
    def default_org(p: P, req: orgs.OrgRef):
        return orgs.console_default_org(ctx, p, req)

    @api.delete("/orgs/{org_id}")
    def delete_org(p: P, org_id: str):
        return orgs.console_delete_org(ctx, p, {"org_id": org_id})

    @api.get("/orgs/{org_id}")
    def get_org(p: P, org_id: str):
        return orgs.console_org(ctx, p, {"org_id": org_id})

    @api.get("/orgs/{org_id}/members")
    def org_members(p: P, org_id: str):
        return members.console_org_members(ctx, p, {"org_id": org_id})

    @api.put("/orgs/{org_id}/members/{uid}")
    def set_member(p: P, org_id: str, uid: str, req: members.RoleBody):
        return members.console_set_member(ctx, p, {"org_id": org_id, "uid": uid, "role": req.role})

    @api.delete("/orgs/{org_id}/members/{uid}")
    def remove_member(p: P, org_id: str, uid: str):
        if uid == members.uid_of(ctx, p):  # leaving: anyone may, without managing the organization
            out = members.remove_member(ctx, org_id, uid)
            ctx._audit(request_id(), p, "console_leave_org", [], extra={"org": org_id})
            return out
        return members.console_remove_member(ctx, p, {"org_id": org_id, "uid": uid})

    @api.get("/invites")
    def invites(p: P):
        return orgs.console_invites(ctx, p, {})

    @api.post("/invites", status_code=201)
    def invite(p: P, req: orgs.OrgInvite):
        return orgs.console_invite(ctx, p, req)

    @api.delete("/invites/{email}")
    def revoke_invite(p: P, email: str, org: str | None = None):
        return orgs.console_revoke_invite(ctx, p, {"email": email, "org_id": org})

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
        return console_renew_token(ctx, p, {"id": token_id, "ttl_hours": (req or Lifetime()).ttl_hours})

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
            raise ContextgwError("invalid_request", "the space id in the path and the body differ")
        return spaces.console_update_space(ctx, p, req)

    @api.delete("/spaces/{space_id}")
    def delete_space(p: P, space_id: str):
        return spaces.console_delete_space(ctx, p, {"space_id": space_id})

    @api.get("/connector-types")
    def connector_types(p: P):
        return spaces.console_connector_types(ctx, p, {})

    @api.get("/spaces/{space_id}/people")
    def space_people(p: P, space_id: str):
        return spaces.console_space_people(ctx, p, {"space_id": space_id})

    @api.put("/spaces/{space_id}/people")
    def space_person(p: P, space_id: str, req: spaces.SpacePerson):
        if req.space_id != space_id:
            raise ContextgwError("invalid_request", "the space id in the path and the body differ")
        return spaces.console_space_person(ctx, p, req)

    @api.get("/spaces-removed")
    def removed_spaces(p: P):
        ctx.require(p, "spaces:manage")
        return {"spaces": spaces.removed(ctx)}

    @api.post("/spaces/{space_id}/reset")
    def reset_space(p: P, space_id: str):
        return spaces.console_reset_space(ctx, p, {"space_id": space_id})

    @api.get("/dependencies")
    def dependencies(p: P):
        """Each service the gateway relies on: its state, latest and p95 round trip, and recent checks."""
        ctx.require(p, "settings:view")
        if not ctx.dependencies:
            return {"interval": 0, "checked_at": None, "dependencies": []}
        return ctx.dependencies.snapshot()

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

    @api.get("/spaces/{space_id}/files/download")
    def download_file(p: P, space_id: str, path: str):
        out = documents.console_download_file(ctx, p, {"space_id": space_id, "path": path})
        return FileResponse(documents.upload_file(ctx, space_id, path), filename=out["name"],
                            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})

    @api.get("/spaces/{space_id}/documents/{document_id:path}")
    def document(p: P, space_id: str, document_id: str):
        return documents.console_document(ctx, p, {"space_id": space_id, "document_id": document_id})

    @api.delete("/spaces/{space_id}/documents/{document_id:path}")
    def remove_document(p: P, space_id: str, document_id: str):
        return documents.console_remove_document(ctx, p, {"space_id": space_id, "document_id": document_id})

    @api.post("/sources/test")
    def test_source(p: P, req: spaces.SourceTest):
        return spaces.console_test_source(ctx, p, req)

    # The same for agents, at the API's own paths: admins, and tokens with the cx:spaces permission
    agents = APIRouter(prefix="/cx/v1", tags=["spaces"])

    @agents.post("/spaces", status_code=201)
    def agent_create_space(p: P, req: spaces.SpaceConfig):
        return spaces.console_create_space(ctx, p, req)

    @agents.post("/spaces/{space_id}/sources", status_code=201)
    def agent_connect_source(p: P, space_id: str, req: spaces.SourceTest):
        return spaces.console_connect_source(ctx, p, {"space_id": space_id, "source": req.source.model_dump()})

    @agents.delete("/spaces/{space_id}/sources/{name}")
    def agent_disconnect_source(p: P, space_id: str, name: str):
        return spaces.console_disconnect_source(ctx, p, {"space_id": space_id, "name": name})

    @agents.patch("/spaces/{space_id}/sources/{name}")
    def agent_update_source(p: P, space_id: str, name: str, req: SourceChanges):
        return spaces.console_update_source(ctx, p, {"space_id": space_id, "name": name, "changes": req.changes})

    @agents.get("/spaces/{space_id}/sources")
    def agent_list_sources(p: P, space_id: str):
        return spaces.console_list_sources(ctx, p, {"space_id": space_id})

    @agents.post("/spaces/{space_id}/sync", status_code=202)
    def agent_sync_space(p: P, space_id: str, force: bool = False):
        return spaces.console_sync_space(ctx, p, {"space_id": space_id, "force": force})

    @agents.post("/sources/test")
    def agent_test_source(p: P, req: spaces.SourceTest):
        return spaces.console_test_source(ctx, p, req)

    app.include_router(agents)

    @api.put("/guardrails/settings")
    def set_security(p: P, req: security.SecuritySettings):
        ctx.require(p, "guardrails:edit")
        return security.console_set_security(ctx, p, req)

    @api.post("/guardrails/templates", status_code=201)
    def save_template(p: P, req: GuardrailTemplate):
        return console_save_template(ctx, p, req)

    @api.delete("/guardrails/templates/{template_id}")
    def delete_template(p: P, template_id: str):
        return console_delete_template(ctx, p, {"id": template_id})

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
        out = runtime.console_agents(ctx, p, {})
        entries = [e for e in identity.tokens(identity.registry(ctx.cfg)).values() if ctx.reaches(p, e.get("org"))]
        agent_tokens = {e["subject"] for e in entries if e.get("kind") not in PERSON_KINDS}
        people = {e["subject"] for e in entries if e.get("kind") in PERSON_KINDS} - agent_tokens
        out["agents"] = [a for a in out["agents"] if a["agent"] not in people]
        seen = {a["agent"] for a in out["agents"]}
        working = [e for e in _all_working(ctx, p) if e.get("kind") not in PERSON_KINDS]
        issued = {e.get("subject") or e.get("agent") for e in working} - seen - {None}
        issued = {a for a in issued if not a.startswith("control:")}  # the control plane is not an agent here
        if not identity.has(p, "agents:view"):  # a person with only their own agents sees only those
            issued &= runtime.owned_agents(ctx, p)
        if org_groups.tenant(ctx, p):  # a customer sees the agents it registered, never ones only seen calling
            out["agents"] = [a for a in out["agents"] if a["agent"] in agent_tokens]
        out["agents"] += [{"agent": name, "usage": ctx.limiter.usage(name), "owners": [], "idle": True,
                           "token_limit": ctx.cfg.agent_tokens_per_day.get(name),
                           "rate_limit": ctx.cfg.agent_rate_per_minute.get(name)} for name in sorted(issued)]
        for agent in out["agents"]:
            agent["permissions"] = permissions(ctx, agent["agent"])
        return out

    @api.post("/agents/access")
    def agent_access(p: P, req: AgentAccess):
        return console_agent_access(ctx, p, req)

    @api.put("/agents/space")
    def agent_space(p: P, req: AgentSpace):
        return console_agent_space(ctx, p, req)

    @api.get("/agents/{agent}/discovery")
    def agent_discovery(p: P, agent: str):
        return console_agent_discovery(ctx, p, {"agent": agent})

    @api.put("/agents/discovery")
    def agent_discovery_set(p: P, req: DiscoverySet):
        return console_agent_discovery_set(ctx, p, req)

    @api.get("/agents/{agent}/history")
    def agent_history(p: P, agent: str):
        return console_agent_history(ctx, p, {"agent": agent})

    @api.put("/agents/grant")
    def agent_grant(p: P, req: AgentGrant):
        return console_agent_grant(ctx, p, req)

    @api.put("/agents/limit")
    def agent_limit(p: P, req: runtime.AgentLimit):
        return runtime.console_set_agent_limit(ctx, p, req)

    @api.get("/traces")
    def traces(p: P, limit: int = 200):
        return runtime.console_traces(ctx, p, {"limit": limit})

    @api.get("/traces/{trace_id}")
    def trace(p: P, trace_id: str):
        return runtime.console_trace(ctx, p, {"trace_id": trace_id})

    @api.get("/oauth/apps")
    def oauth_apps(p: P):
        return oauth.console_oauth_apps(ctx, p, {})

    @api.delete("/oauth/apps/{app_id}")
    def oauth_app_remove(p: P, app_id: str):
        return oauth.console_oauth_app_remove(ctx, p, {"id": app_id})

    @api.get("/users")
    def users(p: P):
        return people.console_users(ctx, p, {})

    @api.post("/users/action")
    def user_action(p: P, req: people.UserAction):
        return people.console_user_action(ctx, p, req)

    @api.get("/playground")
    def playground(p: P):
        return console_playground.console_playground(ctx, p, {})

    @api.post("/playground/search")
    def playground_search(p: P, req: console_playground.PlaygroundSearch):
        return console_playground.console_playground_search(ctx, p, req)

    @api.post("/playground/ask")
    def playground_ask(p: P, req: console_playground.PlaygroundAsk):
        return console_playground.console_playground_ask(ctx, p, req)

    @api.post("/memories/pin")
    def pin_memory(p: P, req: runtime.PinMemory):
        return runtime.console_pin_memory(ctx, p, req)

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
    if ctx.tenancy.tenants:
        members.backfill(ctx)  # people an invite placed before memberships existed keep theirs
    spaces.load(ctx)  # the spaces created in the console, kept apart from values.yaml
    if ctx.tenancy.tenants:
        for top in [o.org_id for o in ctx.cfg.orgs.values() if o.owner and o.parent is None]:
            try:
                sso.settle(ctx, top)  # a root holds nothing: what it held moves to an organization
            except ContextgwError as e:
                logging.getLogger("contextgw").warning("tenant %s not settled: %s", top, e.message)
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
    prefix = console_prefix(ctx.cfg)
    if (dist / "index.html").exists() and not prefix:
        app.state.console_root = lambda inner: ConsoleRoot(inner, dist)  # the gateway mounts it last, at /
    elif (dist / "index.html").exists():
        @app.get(prefix, include_in_schema=False)
        def console_without_slash():  # the UI is served under the base with a slash, so a typed base lands there too
            return RedirectResponse(f"{prefix}/", status_code=308)

        app.mount(f"{prefix}/assets", Immutable(directory=dist / "assets", check_dir=False), name="console-assets")
        root = dist.resolve()

        @app.get("/gate/{path:path}", include_in_schema=False)
        def gate_page(path: str):  # the sign-in pages the identity provider sends people to, served by the console
            return page(root, prefix)

        @app.get(f"{prefix}/{{path:path}}", include_in_schema=False)
        def console_page(path: str):  # real files as they are; every other path is a console route, so it gets the app
            file = (root / path).resolve()
            if path and path != "index.html" and file.is_file() and file.is_relative_to(root):
                return FileResponse(file)
            return page(root, prefix)
    else:
        log.warning("console.enabled is set, but %s has no build; run `make console`", dist)


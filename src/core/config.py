# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Configuration: one YAML file declares the spaces (who may read and write, where documents come from), the identity
provider and each plug point. ``env:NAME`` values come from the environment; relative paths resolve against the file."""

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

Spec = str | dict | None  # plugin name, or {"type": name, **options}


@dataclass
class Space:
    space_id: str
    name: str
    description: str = ""
    read: list[str] = field(default_factory=list)  # who may read
    write: list[str] = field(default_factory=list)  # who may ingest or delete
    path: str | None = None  # folder synced by the files connector
    connectors: list[dict] = field(default_factory=list)  # further sources
    chunker: Spec = "headings"


@dataclass
class Config:
    spaces: dict[str, Space]
    issuer: str
    audience: str
    jwks: str | None  # JWKS URL or local file; "auto" (or unset) discovers it from the issuer
    resource: str | None = None  # this provider's public URL (RFC 9728 `resource`); defaults to the request's
    db: str = ".cx/cx.db"  # sqlite file
    audit: str = ".cx/audit.jsonl"
    backend: str = "sqlite"  # sqlite | postgres | qdrant
    dsn: str | None = None  # postgres connection string
    url: str | None = None  # qdrant url, or ":memory:"
    collection: str = "cx"  # qdrant collection
    nats: str | None = None  # NATS server url; unset disables events
    max_top_k: int = 50
    default_top_k: int = 10
    rate_per_minute: int = 0  # per agent; 0 disables
    rate_store: str | None = None  # valkey:// or redis:// to share limits across replicas
    tokens_per_day: int = 0  # per agent, counting returned tokens; 0 disables
    cache_ttl: int = 0  # seconds to cache search results per caller; 0 disables
    embedder: Spec = None
    reranker: Spec = None
    tokenizer: Spec = "chars"
    policy: Spec = "grants"
    parsers: dict[str, Spec] = field(default_factory=dict)  # content type -> parser
    guardrails: list[Spec] = field(default_factory=lambda: ["secrets-redaction", "prompt-injection-scan"])
    sync_interval: int = 0  # seconds between background syncs; 0 disables
    golden: str | None = None  # evaluation set
    admin: list[str] = field(default_factory=list)  # grants allowed to call admin endpoints
    otlp_endpoint: str | None = None  # OpenTelemetry collector
    llm_upstream: str | None = None  # e.g. https://api.openai.com/v1; enables /v1/chat/completions
    llm_api_key: str | None = None
    llm_model: str = "gpt-4o-mini"  # used by LLM-backed plugins and text-to-SQL
    analyzer: str = "english"  # english | simple | snowball:<language>
    contextualizer: Spec = "lead"  # lead | none | llm
    extractor: Spec = "links"  # links | llm
    rewriter: Spec = "conversation"  # conversation | llm
    freshness_half_life_days: float = 365.0  # 0 disables the freshness boost
    freshness_weight: float = 0.1
    memory: Spec = "verbatim"  # verbatim | llm: how messages become memories
    memory_scope: str = "agent"  # agent: the agent and user pair | user: shared by every agent acting for the user
    memory_ttl_days: float = 0  # forget memories not updated for this long; 0 keeps them
    summarizer: Spec = None  # llm: index a summary chunk for long documents
    webhook_secret: str | None = None  # HMAC key for POST /cx/v1/hooks/{space_id}
    versions_keep: int = 5  # versions kept per space (labelled snapshots are extra); 0 turns versioning off


# YAML section -> Config fields it holds ("" is the top level); keys under `llm` and `versions` get it as a prefix.
SECTIONS = {"storage": "db audit backend dsn url collection", "events": "nats", "telemetry": "otlp_endpoint",
            "limits": "max_top_k default_top_k rate_per_minute rate_store tokens_per_day cache_ttl",
            "llm": "upstream api_key model",
            "pipeline": "embedder reranker tokenizer parsers guardrails sync_interval golden analyzer contextualizer "
                        "extractor rewriter freshness_half_life_days freshness_weight memory memory_scope "
                        "memory_ttl_days summarizer webhook_secret",
            "versions": "keep", "": "policy admin"}


def _env(value: Any) -> Any:
    if isinstance(value, str) and value.startswith("env:"):
        return os.environ.get(value[4:])
    if isinstance(value, dict):
        return {k: _env(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_env(v) for v in value]
    return value


def load(path: str | os.PathLike) -> Config:
    root = Path(path).resolve().parent
    raw = _env(yaml.safe_load(Path(path).read_text()))

    def file(v: str | None) -> str | None:
        return v if v is None or "://" in v or v == ":memory:" else str((root / v).resolve())

    def model(spec: Spec) -> Spec:
        """A bare model id or local folder means sentence-transformers; `auto` is resolved at startup."""
        if isinstance(spec, str) and spec != "auto":
            spec = {"type": "sentence-transformers", "model": spec}
        if isinstance(spec, dict) and str(spec.get("model", "")).startswith((".", "/")):
            spec = {**spec, "model": file(spec["model"])}
        return spec

    spaces = {}
    for sid, s in raw["spaces"].items():
        connectors = [{**c, "path": file(c["path"])} if c.get("type") == "files" else c
                      for c in s.get("connectors", [])]
        spaces[sid] = Space(sid, s.get("name", sid), s.get("description", ""), s.get("read", []), s.get("write", []),
                            file(s.get("path")), connectors, s.get("chunker", "headings"))

    given = {(f"{section}_" if section in ("llm", "versions") else "") + key: value
             for section, keys in SECTIONS.items() for key in keys.split()
             if (value := ((raw.get(section) or {}) if section else raw).get(key)) is not None}
    ident = raw["identity"]
    jwks = ident.get("jwks", "auto")
    cfg = Config(spaces, ident["issuer"], ident["audience"], jwks if jwks == "auto" else file(jwks),
                 ident.get("resource"), **given)
    cfg.db, cfg.audit, cfg.url, cfg.golden = file(cfg.db), file(cfg.audit), file(cfg.url), file(cfg.golden)
    cfg.embedder, cfg.sync_interval = model(cfg.embedder), int(cfg.sync_interval)
    return cfg

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Provider configuration.

One YAML file declares the knowledge spaces (who may read and write each, and where
their documents come from), the identity provider to trust, and which plugin fills each
plug point. Values of the form ``env:NAME`` come from the environment, at any depth.
Relative paths resolve against the YAML file's directory.
"""
from __future__ import annotations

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
    jwks: str  # JWKS URL or local file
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

    ident, storage = raw["identity"], raw.get("storage") or {}
    pipeline, limits, llm = raw.get("pipeline") or {}, raw.get("limits") or {}, raw.get("llm") or {}
    spaces = {}
    for sid, s in raw["spaces"].items():
        connectors = [{**c, "path": file(c["path"])} if c.get("type") == "files" else c
                      for c in s.get("connectors", [])]
        spaces[sid] = Space(sid, s.get("name", sid), s.get("description", ""), s.get("read", []), s.get("write", []),
                            file(s.get("path")), connectors, s.get("chunker", "headings"))

    defaults = Config(spaces, ident["issuer"], ident["audience"], file(ident["jwks"]))
    return Config(
        spaces, ident["issuer"], ident["audience"], file(ident["jwks"]),
        db=file(storage.get("db", defaults.db)), audit=file(storage.get("audit", defaults.audit)),
        backend=storage.get("backend", "sqlite"), dsn=storage.get("dsn"), url=file(storage.get("url")),
        collection=storage.get("collection", "cx"), nats=(raw.get("events") or {}).get("nats"),
        max_top_k=limits.get("max_top_k", 50), default_top_k=limits.get("default_top_k", 10),
        rate_per_minute=limits.get("rate_per_minute", 0), rate_store=limits.get("rate_store"),
        embedder=model(pipeline.get("embedder")), reranker=pipeline.get("reranker"),
        tokenizer=pipeline.get("tokenizer", "chars"), policy=raw.get("policy", "grants"),
        parsers=pipeline.get("parsers") or {}, guardrails=pipeline.get("guardrails", defaults.guardrails),
        sync_interval=int(pipeline.get("sync_interval", 0)), golden=file(pipeline.get("golden")),
        admin=raw.get("admin", []), otlp_endpoint=(raw.get("telemetry") or {}).get("otlp_endpoint"),
        llm_upstream=llm.get("upstream"), llm_api_key=llm.get("api_key"), llm_model=llm.get("model", "gpt-4o-mini"),
        analyzer=pipeline.get("analyzer", "english"), contextualizer=pipeline.get("contextualizer", "lead"),
        extractor=pipeline.get("extractor", "links"), rewriter=pipeline.get("rewriter", "conversation"),
        freshness_half_life_days=pipeline.get("freshness_half_life_days", 365.0),
        freshness_weight=pipeline.get("freshness_weight", 0.1))

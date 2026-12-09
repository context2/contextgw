# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Configuration: one YAML file declares the spaces (who may read and write, where documents come from), the identity
provider and each plug point. ``env:NAME`` values come from the environment; relative paths resolve against the file,
and paths under ``.cx/`` against the data directory (``DATA_DIR``)."""

import os
from dataclasses import dataclass, field, fields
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
    guardrails: list[Spec] = field(default_factory=list)  # turned on for this space, after the gateway's chain
    guardrails_off: list[str] = field(default_factory=list)  # gateway guardrails skipped here; not secrets-redaction
    trust: str = "internal"  # internal | external | public: other than internal is guarded harder


@dataclass
class Config:
    spaces: dict[str, Space]
    issuer: str
    audience: str
    jwks: str | None  # JWKS URL or local file; "auto" (or unset) discovers it from the issuer
    resource: str | None = None  # this provider's public URL (RFC 9728 `resource`); defaults to the request's
    audit: str = ".cx/audit.jsonl"
    dsn: str | None = None  # PostgreSQL: content, grants, versions and keyword search
    qdrant_url: str | None = None  # Qdrant: the vectors
    qdrant_api_key: str | None = None
    qdrant_collection: str = "contextgw"
    nats: str | None = None  # NATS server url; unset disables events
    max_top_k: int = 50
    default_top_k: int = 10
    rate_per_minute: int = 0  # per agent; 0 disables
    user_rate_per_minute: int = 0  # per user across agents; 0 disables
    rate_store: str | None = None  # valkey:// or redis:// to share limits across replicas
    tokens_per_day: int = 0  # per agent, counting returned tokens; 0 disables
    cache_ttl: int = 0  # seconds to cache search results per caller; 0 disables
    cache_store: str | None = None  # valkey:// to share the result cache across replicas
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
    memory_on_flag: str = "store"  # store | reject: a memory flagged as prompt injection
    ingest_on_flag: str = "index"  # index | quarantine: a chunk flagged as prompt injection
    llm_guard_output: bool = True  # guard chat passthrough replies; streams are held until complete
    llm_grounding: bool = False  # have the upstream model judge whether replies are grounded
    versions_keep: int = 5  # versions kept per space (labelled snapshots are extra); 0 turns versioning off
    console_enabled: bool = False  # serve the web console at /console
    console_allow_install: bool = True  # let admins install and uninstall modules from the console (runs pip)
    console_marketplace: str | None = None  # the marketplace modules install from; none: modules cannot be installed
    console_marketplace_key: str | None = None  # Ed25519 public key (PEM) the marketplace index is signed with
    console_marketplace_offline: bool = False  # take module dependencies from the marketplace's deps/, not PyPI
    console_path: str = "console/dist"  # the built console (make console)
    console_spaces_file: str = ".cx/console-spaces.yaml"  # spaces created in the console; cx.yaml is never rewritten
    console_files_root: str = "."  # folders the console may index as sources must be inside this one
    console_uploads_dir: str = ".cx/uploads"  # files uploaded in the console, a folder per space


# YAML section -> Config fields it holds ("" is the top level); keys under `llm`, `versions` and `console` get it as a
# prefix.
SECTIONS = {"storage": "audit dsn qdrant_url qdrant_api_key qdrant_collection", "events": "nats",
            "telemetry": "otlp_endpoint",
            "limits": "max_top_k default_top_k rate_per_minute user_rate_per_minute rate_store tokens_per_day "
                      "cache_ttl cache_store",
            "llm": "upstream api_key model guard_output grounding",
            "pipeline": "embedder reranker tokenizer parsers guardrails sync_interval golden analyzer contextualizer "
                        "extractor rewriter freshness_half_life_days freshness_weight memory memory_scope "
                        "memory_ttl_days summarizer webhook_secret memory_on_flag ingest_on_flag",
            "versions": "keep",
            "console": "enabled allow_install marketplace marketplace_key marketplace_offline path spaces_file "
                       "files_root uploads_dir",
            "": "policy admin"}


TRUST = ("internal", "external", "public")


def _one_of(value: str, allowed: tuple, name: str) -> str:
    if value not in allowed:
        raise ValueError(f"{name} must be one of {', '.join(allowed)}, not {value!r}")
    return value


def resolve_env(value: Any) -> Any:
    if isinstance(value, str) and value.startswith("env:"):
        return os.environ.get(value[4:])
    if isinstance(value, dict):
        return {k: resolve_env(v) for k, v in value.items()}
    if isinstance(value, list):
        return [resolve_env(v) for v in value]
    return value


# Environment variables that take precedence over the file.
ENV = {"dsn": "DB_DSN", "qdrant_url": "QDRANT_URL", "qdrant_api_key": "QDRANT_API_KEY",
       "qdrant_collection": "QDRANT_COLLECTION"}

# With no configuration file at all: local development sign-in (keys made on first run), no spaces yet (create them
# in the console), admins in group admins, and the console on.
DEFAULTS = {"identity": {"issuer": "https://dev.local", "audience": "cx", "jwks": ".cx/jwks.json"},
            "admin": ["group:admins"], "console": {"enabled": True}}


def load(path: str | os.PathLike | None = None) -> Config:
    """The configuration in `path`; with none, ./cx.yaml when it exists, else the built-in defaults."""
    if path is None and Path("cx.yaml").exists():
        path = "cx.yaml"
    root = Path(path).resolve().parent if path else Path.cwd()
    data = Path(os.environ.get("DATA_DIR") or root / ".cx").resolve()
    raw = resolve_env(yaml.safe_load(Path(path).read_text()) or {}) if path else DEFAULTS

    def file(value: str | None) -> str | None:
        """A path made absolute: `.cx/...` in the data directory, others beside the config file; URLs pass through."""
        if value is None or "://" in value:
            return value
        if Path(value).parts[:1] == (".cx",):
            return str(data.joinpath(*Path(value).parts[1:]))
        return str((root / value).resolve())

    def model(spec: Spec) -> Spec:
        """A bare model id or local folder means sentence-transformers; `auto` is resolved at startup."""
        if isinstance(spec, str) and spec != "auto":
            spec = {"type": "sentence-transformers", "model": spec}
        if isinstance(spec, dict) and str(spec.get("model", "")).startswith((".", "/")):
            spec = {**spec, "model": file(spec["model"])}
        return spec

    spaces = {}
    for sid, s in (raw.get("spaces") or {}).items():
        connectors = []
        for connector in s.get("connectors", []):
            if connector.get("type") == "files":
                connector = {**connector, "path": file(connector["path"])}
            connectors.append(connector)
        spaces[sid] = Space(sid, s.get("name", sid), s.get("description", ""), s.get("read", []), s.get("write", []),
                            file(s.get("path")), connectors, s.get("chunker", "headings"), s.get("guardrails", []),
                            s.get("guardrails_off", []), _one_of(s.get("trust", "internal"), TRUST, "trust"))

    given = {}  # Config field -> value, for every key the file sets
    for section, keys in SECTIONS.items():
        values = (raw.get(section) or {}) if section else raw
        prefix = f"{section}_" if section in ("llm", "versions", "console") else ""
        for key in keys.split():
            if values.get(key) is not None:
                given[prefix + key] = values[key]
    given |= {key: os.environ[name] for key, name in ENV.items() if os.environ.get(name)}

    identity = raw.get("identity") or DEFAULTS["identity"]  # a file's own identity is taken as it is
    jwks = identity.get("jwks", "auto")
    if jwks != "auto":
        jwks = file(jwks)
    cfg = Config(spaces, identity["issuer"], identity["audience"], jwks, identity.get("resource"), **given)
    for key in ("audit", "golden", "console_path", "console_spaces_file", "console_files_root",
                "console_uploads_dir"):
        setattr(cfg, key, file(getattr(cfg, key)))
    cfg.embedder = model(cfg.embedder)
    for f in fields(cfg):
        if f.type is bool and isinstance(getattr(cfg, f.name), str):  # from env:NAME
            setattr(cfg, f.name, getattr(cfg, f.name).lower() in ("1", "true", "yes", "on"))
    cfg.sync_interval = int(cfg.sync_interval)
    _one_of(cfg.memory_on_flag, ("store", "reject"), "memory_on_flag")
    _one_of(cfg.ingest_on_flag, ("index", "quarantine"), "ingest_on_flag")
    return cfg

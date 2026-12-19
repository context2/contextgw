# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Configuration: one YAML file declares the spaces (who may read and write, where documents come from)."""

import os
from contextlib import suppress
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

import yaml

Spec = str | dict | None  # plugin name, or {"type": name, **options}
UNTRUSTED = ("prompt-injection-scan", "invisible-text", "markup-sanitizer", "exfiltration-links")  # spaces not internal
GUARDRAILS = ("secrets-redaction", *UNTRUSTED)  # the gateway's chain when the file sets none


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
    audit_retention_days: float | None = None  # days to keep audit lines that touch this space; unset: the gateway's


@dataclass
class Config:
    spaces: dict[str, Space]
    issuer: str
    audience: str
    jwks: str | None  # JWKS URL or local file; "auto" (or unset) discovers it from the issuer
    resource: str | None = None  # this provider's public URL (RFC 9728 `resource`); defaults to the request's
    audit: str = ".contextgw/audit.jsonl"
    audit_retention_days: float = 7  # remove audit lines older than this; 0 keeps them
    retention_interval_hours: float = 24  # between sweeps of old audit lines and expired memories
    dsn: str | None = None  # PostgreSQL: content, grants, versions and keyword search
    qdrant_url: str | None = None  # Qdrant: the vectors
    qdrant_api_key: str | None = None
    qdrant_collection: str = "contextgw"
    nats: str | None = field(default_factory=lambda: os.getenv("NATS_URL") or None)  # unset disables events
    max_top_k: int = 50
    default_top_k: int = 10
    rate_per_minute: int = 0  # per agent; 0 disables
    user_rate_per_minute: int = 0  # per user across agents; 0 disables
    rate_store: str | None = field(default_factory=lambda: os.getenv("VALKEY_URL") or None)  # shared across replicas
    tokens_per_day: int = 0  # per agent, counting returned tokens; 0 disables
    agent_tokens_per_day: dict = field(default_factory=dict)  # agent -> its own tokens_per_day; 0 is no limit
    agent_rate_per_minute: dict = field(default_factory=dict)  # agent -> its own rate_per_minute; 0 is no limit
    cache_ttl: int = 0  # seconds to cache search results per caller; 0 disables
    metrics_enabled: bool = False  # Prometheus metrics, off by default
    metrics_port: int = 0  # 0: /metrics on the main port for an admin token; else a port of its own, with no token
    mcp_tool_timeout: int = 25  # seconds an MCP tool may run before the caller gets a timeout error; 0 disables
    token_rate_per_minute: int = 0  # requests per minute per token issued here; its own limit wins; 0 is none
    token_registry: str = "file"  # file: tokens.json beside the key set | postgres: a table every replica shares
    sso: dict = field(default_factory=dict)  # identity.sso: people sign in to the console with an OpenID Connect app
    cache_store: str | None = field(default_factory=lambda: os.getenv("VALKEY_URL") or None)  # shared across replicas
    embedder: Spec = "auto"  # the small ONNX model when the onnx module is installed, else keyword search
    reranker: Spec = "auto"
    tokenizer: Spec = "auto"  # tiktoken when installed, else chars
    policy: Spec = field(  # the bundled OPA when OPA_URL is set, else the space grants alone
        default_factory=lambda: {"type": "opa", "url": os.getenv("OPA_URL")} if os.getenv("OPA_URL") else "grants")
    parsers: dict[str, Spec] = field(default_factory=dict)  # content type -> parser
    guardrails: list[Spec] = field(default_factory=lambda: list(GUARDRAILS))
    sync_interval: int = 300  # seconds between background syncs; 0 disables
    startup_sync: str = "background"  # background: serve at once and index behind | wait: index before serving
    golden: str | None = "examples/eval/golden.yaml"  # evaluation set
    otlp_endpoint: str | None = field(default_factory=lambda: os.getenv("OTLP_ENDPOINT") or None)  # OpenTelemetry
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
    memory_capture: str = "explicit"  # explicit: only what remember receives | auto: augment keeps worthwhile turns
    memory_token_budget: int = 0  # tokens of memories augment adds, up to ten; 0 adds the five most relevant
    memory_min_importance: float = 0  # adds and updates rated below this (0 to 1) are not stored
    memory_half_life_days: float = 0  # unused memories fade by this half-life and are pruned; 0 is off
    summarizer: Spec = None  # llm: index a summary chunk for long documents
    webhook_secret: str | None = None  # HMAC key for POST /cx/v1/hooks/{space_id}
    memory_on_flag: str = "reject"  # store | reject: a memory flagged as prompt injection
    ingest_on_flag: str = "index"  # index | quarantine: a chunk flagged as prompt injection
    llm_guard_output: bool = True  # guard chat passthrough replies; streams are held until complete
    llm_grounding: bool = False  # have the upstream model judge whether replies are grounded
    versions_keep: int = 5  # versions kept per space (labelled snapshots are extra); 0 turns versioning off
    console_enabled: bool = True  # serve the web console at /console
    console_allow_install: bool = True  # let admins install and uninstall modules from the console (runs pip)
    console_path: str = "console/dist"  # the built console (make console)
    console_spaces_file: str = ".contextgw/spaces.yaml"  # spaces created in the console; values.yaml is never rewritten
    console_files_root: str = "."  # folders the console may index as sources must be inside this one
    console_uploads_dir: str = ".contextgw/uploads"  # files uploaded in the console, a folder per space


# YAML section -> its Config fields ("" is the top level); keys under llm, versions and console get it as a prefix.
SECTIONS = {"storage": "audit audit_retention_days retention_interval_hours dsn qdrant_url qdrant_api_key "
                       "qdrant_collection",
            "events": "nats", "telemetry": "otlp_endpoint",
            "limits": "max_top_k default_top_k rate_per_minute user_rate_per_minute rate_store tokens_per_day "
                      "agent_tokens_per_day agent_rate_per_minute cache_ttl cache_store token_rate_per_minute "
                      "mcp_tool_timeout",
            "llm": "upstream api_key model guard_output grounding",
            "pipeline": "embedder reranker tokenizer parsers guardrails sync_interval startup_sync golden analyzer "
                        "contextualizer extractor rewriter freshness_half_life_days freshness_weight memory "
                        "memory_scope memory_ttl_days memory_capture memory_min_importance memory_half_life_days "
                        "memory_token_budget summarizer webhook_secret memory_on_flag ingest_on_flag",
            "versions": "keep",
            "console": "enabled allow_install",
            "metrics": "enabled port", "": "policy"}


TRUST = ("internal", "external", "public")


def _days(value: Any, name: str) -> float | None:
    """A retention in days: unset stays unset, and a negative one would expire everything at once."""
    if value is None:
        return None
    if float(value) < 0:
        raise ValueError(f"{name} must not be negative, not {value!r}")
    return float(value)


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

# No configuration file: development sign-in (keys made on first run) and no spaces.
DEFAULTS = {}
ISSUER = "contextgw"  # the gateway's own issuer, unless identity.resource names its public URL
OLD_ISSUER = "https://dev.local"  # what it was called before 0.6.0: tokens issued under it are still accepted
LOCAL_KEYS = ".contextgw/jwks.json"  # created on first use, next to private.pem


class ConfigError(ValueError):
    """The configuration cannot be read; the message says where."""


def is_text(value: str | os.PathLike | None) -> bool:
    """Whether a configuration value is the YAML itself rather than a path: it spans lines or is a `{...}` mapping."""
    return isinstance(value, str) and ("\n" in value.strip() or value.lstrip().startswith("{"))


def load(path: str | os.PathLike | None = None) -> Config:
    """The configuration in `path`, which is a file or the YAML text itself (GATEWAY_VALUES may hold either)."""
    text = str(path) if is_text(path) else ""
    if text:
        path = None
    elif path is None and Path("values.yaml").exists():
        path = "values.yaml"
    root = Path(path).resolve().parent if path else Path.cwd()  # text has no folder: the working one stands in
    data = Path(os.environ.get("DATA_DIR") or root / ".contextgw").resolve()
    source = f"{path}" if path else "the configuration text"
    try:
        parsed = yaml.safe_load(Path(path).read_text() if path else text) if path or text else None
    except yaml.YAMLError as e:
        raise ConfigError(f"{source} is not valid YAML: {e}") from None
    except OSError as e:
        raise ConfigError(f"cannot read {source}: {e.strerror}") from None
    if parsed is not None and not isinstance(parsed, dict):
        raise ConfigError(f"{source} must be a mapping of settings, not a {type(parsed).__name__}")
    raw = resolve_env(parsed or {}) if path or text else DEFAULTS

    def file(value: str | None) -> str | None:
        """A path made absolute: `.contextgw/...` in the data directory, others beside the file, else the cwd."""
        if value is None or "://" in value:
            return value
        if Path(value).parts[:1] in ((".contextgw",), (".cx",)):  # .cx/ is the name before 0.1.5
            return str(data.joinpath(*Path(value).parts[1:]))
        return str(next((p for p in (root / value, Path.cwd() / value) if p.exists()), root / value).resolve())

    def model(spec: Spec) -> Spec:
        """A bare model id or local folder means sentence-transformers; `auto` is resolved at startup."""
        if isinstance(spec, str) and spec != "auto":
            spec = {"type": "sentence-transformers", "model": spec}
        if isinstance(spec, dict) and str(spec.get("model", "")).startswith((".", "/")):
            spec = {**spec, "model": file(spec["model"])}
        return spec

    spaces = {}
    for sid, s in (raw.get("spaces") or {}).items():
        connectors = [{**c, "path": file(c["path"])} if c.get("type") == "files" else c
                      for c in s.get("connectors", [])]
        spaces[sid] = Space(sid, s.get("name", sid), s.get("description", ""), s.get("read", []), s.get("write", []),
                            file(s.get("path")), connectors, s.get("chunker", "headings"), s.get("guardrails", []),
                            s.get("guardrails_off", []), _one_of(s.get("trust", "internal"), TRUST, "trust"),
                            _days(s.get("audit_retention_days"), f"spaces.{sid}.audit_retention_days"))

    given = {}  # Config field -> value, for every key the file sets
    for section, keys in SECTIONS.items():
        values = (raw.get(section) or {}) if section else raw
        prefix = f"{section}_" if section in ("llm", "versions", "console", "metrics") else ""
        for key in keys.split():
            if values.get(key) is not None:
                given[prefix + key] = values[key]
    given |= {key: os.environ[name] for key, name in ENV.items() if os.environ.get(name)}

    if gone := [k for k in ("orgs", "default_org") if k in raw]:
        raise ConfigError(f"{gone[0]} is no longer a setting: organizations were removed. Remove it")
    if any("org" in (s or {}) for s in (raw.get("spaces") or {}).values()):
        raise ConfigError("a space's org is no longer a setting: organizations were removed. Remove it")
    if "admin" in raw:
        raise ConfigError("admin is no longer a setting: a person is an admin by the provider role `admin` (or the "
                          "Users page), and a token by `cx token --role admin`. Remove it")
    identity = raw.get("identity") or {}  # the gateway's own issuer, audience and keys need no setting
    if "provider" in identity:
        raise ConfigError("identity.provider is no longer supported: the gateway accepts only its own tokens. Remove "
                          "it, issue agent tokens with `cx token` or the console, and sign people in with identity.sso")
    if gone := [k for k in ("issuer", "audience", "jwks") if k in identity]:
        raise ConfigError(f"identity.{gone[0]} is no longer a setting: the gateway uses its own issuer, audience and "
                          "keys. Remove it")
    cfg = Config(spaces, identity.get("resource") or ISSUER, "cx", file(LOCAL_KEYS), identity.get("resource"),
                 token_registry=identity.get("token_registry", "file"), sso=identity.get("sso") or {}, **given)
    for key in ("audit", "golden", "console_path", "console_spaces_file", "console_files_root",
                "console_uploads_dir"):
        setattr(cfg, key, file(getattr(cfg, key)))
    saved = Path(cfg.console_spaces_file)
    old = saved.with_name("console-spaces.yaml")  # the name before 0.1.0: moved, or dropped when the new one exists
    if saved.name == "spaces.yaml" and old.exists():
        with suppress(OSError):
            old.unlink() if saved.exists() else old.replace(saved)
    cfg.embedder = model(cfg.embedder)
    for f in fields(cfg):
        if f.type is bool and isinstance(getattr(cfg, f.name), str):  # from env:NAME
            setattr(cfg, f.name, getattr(cfg, f.name).lower() in ("1", "true", "yes", "on"))
    cfg.sync_interval = int(cfg.sync_interval)
    cfg.mcp_tool_timeout = int(cfg.mcp_tool_timeout)
    cfg.metrics_port = int(cfg.metrics_port)
    if not 0 <= cfg.metrics_port <= 65535:
        raise ConfigError(f"metrics.port must be from 0 to 65535, not {cfg.metrics_port}")
    cfg.audit_retention_days = _days(cfg.audit_retention_days, "audit_retention_days")
    if float(cfg.retention_interval_hours) <= 0:
        raise ValueError(f"retention_interval_hours must be above 0, not {cfg.retention_interval_hours!r}")
    cfg.retention_interval_hours = float(cfg.retention_interval_hours)
    _one_of(cfg.startup_sync, ("background", "wait"), "startup_sync")
    _one_of(cfg.memory_on_flag, ("store", "reject"), "memory_on_flag")
    _one_of(cfg.memory_capture, ("explicit", "auto"), "memory_capture")
    _one_of(cfg.token_registry, ("file", "postgres"), "token_registry")
    _one_of(cfg.ingest_on_flag, ("index", "quarantine"), "ingest_on_flag")
    return cfg

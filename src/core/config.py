# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Configuration: one YAML file declares the spaces (who may read and write, where documents come from)."""

import os
import re
from contextlib import suppress
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

import yaml

from contextgw.core.model import ROOT, Org, lineage

Spec = str | dict | None  # plugin name, or {"type": name, **options}
UNTRUSTED = ("prompt-injection-scan", "invisible-text", "markup-sanitizer", "exfiltration-links")  # spaces not internal
GUARDRAILS = ("secrets-redaction", *UNTRUSTED)  # the gateway's chain when the file sets none
INTELLIGENCE_FEATURES = ("context_discovery", "document_classification", "retrieval_scoring", "evidence_validation",
                         "agent_routing", "security_assessment", "lifecycle", "federation", "knowledge_gaps",
                         "contradictions", "query_expansion", "content_budget", "freshness", "source_trust",
                         "tool_gate", "guard_opinion", "judge", "consistency", "tuning", "skill_review",
                         "skill_recommendation", "skill_quality", "skill_describe", "playground_insights")
INTELLIGENCE_EXPLICIT = frozenset({"skill_review", "skill_recommendation", "skill_quality", "skill_describe"})
INTELLIGENCE_OPT_IN = ("rerank", "query_intent", "memory_curation", "personalization")  # a provider call per request
INTELLIGENCE_FALLBACKS = ("manual_selection", "human_review", "return_unfiltered_candidates", "all_sources", "abstain",
                          "require_approval", "deny_sensitive_operation", "none")
# Example starting values for each decision type, to be calibrated on labelled data before they are relied on.
INTELLIGENCE_POLICIES = {
    "context_routing": {"threshold": 0.85, "fallback": "manual_selection", "minimum_score": 0.25},
    "document_classification": {"threshold": 0.90, "fallback": "human_review"},
    "retrieval_relevance": {"threshold": 0.60, "fallback": "return_unfiltered_candidates", "minimum_score": 0.75},
    "evidence_validation": {"threshold": 0.70, "fallback": "abstain"},
    "agent_routing": {"threshold": 0.70, "fallback": "manual_selection", "minimum_score": 0.25},
    "source_selection": {"threshold": 0.60, "fallback": "all_sources", "minimum_score": 0.25},
    "security_assessment": {"threshold": 0.70, "fallback": "deny_sensitive_operation"},
    "lifecycle": {"threshold": 0.80, "fallback": "human_review"},
    "query_intent": {"threshold": 0.50, "fallback": "none"},
    "query_expansion": {"threshold": 0.50, "fallback": "none"},
    "freshness": {"threshold": 0.0, "fallback": "none"},
    "source_trust": {"threshold": 0.0, "fallback": "none"},
    "tool_gate": {"threshold": 0.80, "fallback": "require_approval"},
    "guard_opinion": {"threshold": 0.70, "fallback": "human_review"},
    "memory_curation": {"threshold": 0.60, "fallback": "none"},
    "contradiction": {"threshold": 0.50, "fallback": "human_review"},
    "judge": {"threshold": 0.50, "fallback": "none"},
    "consistency": {"threshold": 0.0, "fallback": "none"},
}
INTELLIGENCE_DISCOVERY_MODES = ("off", "auto")  # an agent's: how it finds content when a search names no space
INTELLIGENCE_DISCOVERY_FALLBACKS = ("all", "candidates", "none")  # when routing is unsure: search them all | list them
INTELLIGENCE_DISCOVERY_FEATURES = {  # what an auto-discovering agent gets, each also needing its feature on above
    "query_intent": False, "retrieval_scoring": True, "evidence_validation": True, "query_expansion": True,
    "security_assessment": False, "personalization": False, "next_steps": True}
INTELLIGENCE_INTENTS = {  # what a query is after, each with words that describe it
    "lookup": "find a specific fact name number or setting",
    "how-to": "steps to do install configure or fix something",
    "troubleshoot": "diagnose why something fails errors broken",
    "compare": "differences between options versus which is better",
    "overview": "a broad summary or explanation of a topic",
}
INTELLIGENCE_STEPS = {  # what an agent may do next, each with what it is for
    "ask": "answer a question from internal knowledge with citations",
    "search": "look for passages about a topic",
    "fetch_document": "read one document in full",
    "get_related": "widen a hit with related chunks and documents",
    "graph": "browse which spaces and documents exist",
    "list_tables": "see which tables can be queried",
    "query_table": "get exact numbers counts and totals",
    "recall": "remember what the user said before",
    "remember": "keep a fact or preference the user stated",
    "ingest": "add a document to a space",
}
INTELLIGENCE_CATEGORIES = {  # the kinds of document a suggestion may name, each with words that describe it
    "runbook": "step by step procedure deploy rollback restart incident on-call operate production",
    "policy": "policy must shall compliance requirement approval security standard rule",
    "design": "architecture design diagram component service interface decision rfc proposal",
    "how-to": "guide tutorial how install configure setup getting started example",
    "reference": "reference api endpoint parameter field schema option setting",
    "meeting-notes": "meeting notes attendees agenda action items minutes discussed",
    "report": "report summary quarterly results metrics analysis review findings",
}
ORG_ID = r"^[a-z0-9][a-z0-9-]{0,39}$"  # an organization's handle
ORG_STATUSES = ("active", "suspended")
TENANCY_LIMITS = {  # what a plan may limit, each optional: an absent limit is unlimited
    "spaces": "spaces the organization owns", "tokens": "access tokens issued and not revoked",
    "documents": "documents across its spaces",
    "requests_per_minute": "agent calls in a minute", "searches_per_day": "searches in a day",
    "context_tokens_per_day": "context tokens returned in a day",
    "intelligence_calls_per_day": "intelligence operations in a day",
    "orgs": "organizations a person creates; identity.sso.tenants.max_orgs sets it, never a plan",
    "skills": "skills the organization holds", "skill_bytes": "bytes of skills it stores"}
TENANCY_PLANS = {"free": "Basic", "basic": "Standard", "pro": "Ultimate"}  # an organization's plans: id -> name
TENANCY_PLANS_BEFORE = {"free": "Free", "basic": "Basic", "pro": "Pro"}  # their names until 0.13, saved ones read anew
TENANCY_STARTER = {  # a new organization's plan when identity.sso.tenants names none, until a control plane sets one
    "id": "free", "name": "Basic",
    "limits": {"spaces": 1, "tokens": 3, "documents": 200, "requests_per_minute": 30,
               "searches_per_day": 200, "context_tokens_per_day": 50000, "intelligence_calls_per_day": 0,
               "skills": 10, "skill_bytes": 50_000_000},
    "features": {"intelligence": False, "memory": True, "skills": True, "connectors": ["files"]}}
TENANCY_FEATURES = {"intelligence": ("intelligence_",), "memory": ("remember", "recall", "forget"),
                    "skills": ("skills_", "console_skills_")}  # -> operations
TENANCY_FEATURE_REFUSALS = {"skills": "Skills are not on this plan."}  # plain words per feature
TENANCY_FEATURE_DEFAULTS = {"skills": ("free", "basic", "pro")}  # plan ids with the feature on when a plan predates it
TENANCY_COUNTERS = {  # usage counter -> the operations that add one to it; every call also counts as a request
    "searches": ("search", "augment", "ask_table", "query_table"),
    "reads": ("fetch_document", "get_related", "graph", "list_tables", "list_spaces", "recall", "skills_"),
    "writes": ("ingest", "delete_document", "remember", "forget"),
    "intelligence_calls": ("intelligence_",)}
TENANCY_DAILY = {"searches_per_day": "searches", "intelligence_calls_per_day": "intelligence_calls",
                 "context_tokens_per_day": "context_tokens"}  # limit -> the counter it caps
TENANCY_COLLECTIONS = ("ORGS", "USAGE", "CONTROL")  # TENANCY_*: organizations, daily counters, the connection
TENANCY_PLATFORM_ONLY = frozenset({  # what spans every organization, so an organization-bound token lacks it
    "models:edit", "runtime:edit", "modules:manage", "settings:view", "guardrails:edit", "users:view", "users:manage",
    "quality:view", "events:view"})
TENANCY_CONTROL_SCOPE = "control"  # the claim a control plane's token must carry in `scope`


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
    topics: list[str] = field(default_factory=list)  # what the space is about, for intelligent discovery
    org: str = ROOT  # the organization that owns the space


@dataclass
class Config:
    spaces: dict[str, Space]
    issuer: str
    audience: str
    jwks: str | None  # JWKS URL or local file; "auto" (or unset) discovers it from the issuer
    resource: str | None = None  # this provider's public URL, used behind a proxy; defaults to the request's
    orgs: dict[str, Org] = field(default_factory=lambda: {ROOT: Org(ROOT, ROOT)})  # root always exists
    default_org: str = ROOT  # where a token without an org claim, and a new space, belong
    audit: str = ".contextgw/audit.jsonl"
    audit_retention_days: float = 7  # remove audit lines older than this; 0 keeps them
    retention_interval_hours: float = 24  # between sweeps of old audit lines and expired memories
    dsn: str | None = None  # PostgreSQL with pgvector: content, grants, versions, keyword search and the vectors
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
    metrics_enabled: bool = False  # metrics over OTLP to the telemetry endpoint, off by default
    mcp_tool_timeout: int = 25  # seconds an MCP tool may run before the caller gets a timeout error; 0 disables
    token_rate_per_minute: int = 0  # requests per minute per token issued here; its own limit wins; 0 is none
    token_registry: str = "file"  # file: tokens.json beside the key set | postgres: a table every replica shares
    sso: dict = field(default_factory=dict)  # identity.sso: people sign in to the console with an OpenID Connect app
    cache_store: str | None = field(default_factory=lambda: os.getenv("VALKEY_URL") or None)  # shared across replicas
    cache_enabled: bool = True  # console and API reads kept in cache_store (or memory) until a write changes them
    cache_ttls: dict = field(default_factory=dict)  # cached read name -> seconds, e.g. {agents: 5}; 0 turns one off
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
    expose_docs: bool = True  # serve the OpenAPI document and its page, /cx/v1/openapi.json and /cx/v1/docs
    expose_discovery: bool = True  # serve the discovery document and the agent card under /.well-known
    console_enabled: bool = True  # serve the web console at console.base
    console_base: str = "/console"  # the path the console is served under; / serves it at the root of the host
    console_allow_install: bool = True  # let admins install and uninstall modules from the console (runs pip)
    console_path: str = "console/dist"  # the built console (make console)
    console_spaces_file: str = ".contextgw/spaces.yaml"  # spaces created in the console; values.yaml is never rewritten
    console_files_root: str = "."  # folders the console may index as sources must be inside this one
    console_uploads_dir: str = ".contextgw/uploads"  # files uploaded in the console, a folder per space
    skills_enabled: bool = True  # the skills registry
    skills_max_file_bytes: int = 1 << 20  # largest file in a skill version
    skills_max_version_bytes: int = 8 << 20  # largest skill version, all files together
    skills_rescan_hours: int = 24  # hours between checks for skills last scanned with older rules
    intelligence_enabled: bool = False  # decisions (route, classify, score, evaluate) beside retrieval; off by default
    intelligence_provider: Spec = "rules"  # rules | typesafe | {type: typesafe, api_key, model, base_url, timeout}
    intelligence_features: dict = field(default_factory=lambda: dict.fromkeys(INTELLIGENCE_FEATURES, True))  # on or off
    intelligence_policies: dict = field(default_factory=dict)  # decision type[:space] -> threshold, fallback, minimum
    intelligence_agents: list = field(default_factory=list)  # agents that can be recommended: name, capabilities
    intelligence_cache_ttl: int = 300  # seconds a provider answer is reused for the same question; 0 disables
    intelligence_snippet_chars: int = 2000  # characters of any one passage or document sent to the provider
    intelligence_price_per_million: float = 0.042  # USD per million input tokens, to attribute cost
    intelligence_max_candidates: int = 20  # passages or documents sent to the provider in one request
    intelligence_risk_window: int = 600  # seconds over which an agent's spread across spaces is watched
    intelligence_risk_spread: int = 4  # spaces one agent may ask about inside that window before it is flagged
    intelligence_document_passages: int = 3  # chunks of a document sent when it stands for its candidate text
    intelligence_duplicate_threshold: float = 0.8  # fingerprint overlap (0 to 1) above which documents are near copies
    intelligence_superseded_similarity: float = 0.4  # overlap above which a newer document may replace an older one
    intelligence_rules_none_weight: float = 0.1  # rules: weight of "none of these" against a full match of one option
    intelligence_rules_sharpness: float = 2.0  # rules: exponent that widens the gap between a best match and the rest
    intelligence_affinity_hits: int = 20  # rules: top keyword hits across spaces that show where a query belongs
    intelligence_intents: dict = field(default_factory=lambda: dict(INTELLIGENCE_INTENTS))  # intent -> words
    intelligence_complexity_levels: list = field(default_factory=lambda: [
        "a single fact or lookup", "some synthesis across a few passages", "reasoning across many documents"])
    intelligence_complexity_bands: list = field(default_factory=lambda: [0.7, 1.5])  # score cutoffs: simple | moderate
    intelligence_plans: dict = field(default_factory=lambda: {
        "simple": {"top_k": 3, "evidence": False}, "moderate": {"top_k": 5, "evidence": True},
        "complex": {"top_k": 10, "evidence": True}})  # band -> how discover searches
    intelligence_words_per_level: int = 8  # rules: query words that add one level of complexity
    intelligence_rerank_weight: float = 0.7  # weight (0 to 1) of the provider's score against the search score
    intelligence_gap_terms: int = 6  # terms kept of a search that found nothing, never the whole query
    intelligence_gap_keep: int = 500  # gaps kept; the least asked are dropped
    intelligence_expand_terms: int = 20  # candidate terms considered for a query expansion
    intelligence_chars_per_token: int = 4  # estimate used to fit passages in a token budget
    intelligence_freshness_levels: list = field(default_factory=lambda: ["outdated", "somewhat dated", "current"])
    intelligence_trust_levels: dict = field(default_factory=lambda: {"internal": 1.0, "external": 0.6, "public": 0.3})
    intelligence_trust_criteria: list = field(default_factory=lambda: [
        "unclear origin and not reviewed", "some signs of review", "clearly maintained by its owners"])
    intelligence_sensitivity_levels: dict = field(default_factory=lambda: {
        "public": "safe to share anywhere", "internal": "for the organization only",
        "confidential": "restricted to named people"})  # least to most sensitive
    intelligence_sensitivity_trust: dict = field(default_factory=lambda: {
        "public": "public", "internal": "internal", "confidential": "internal"})  # level -> suggested space trust
    intelligence_teams: dict = field(default_factory=dict)  # owning team -> words that describe it; empty is off
    intelligence_gate_actions: dict = field(default_factory=lambda: {
        "pass": "low risk, go ahead", "review": "a person should look first", "block": "must not run",
        "escalate": "needs a security owner"})  # least to most severe
    intelligence_consistency_runs: int = 5  # most times one question is asked to measure how often its answer flips
    intelligence_steps: dict = field(default_factory=lambda: dict(INTELLIGENCE_STEPS))  # operation -> its purpose
    intelligence_tune_min_reviews: int = 10  # reviewed decisions needed before a threshold is suggested
    intelligence_tune_precision: float = 0.95  # share of accepted suggestions that people agreed with, to aim for
    intelligence_discovery_mode: str = "off"  # off | auto: what an agent starts with until one is set for it
    intelligence_discovery_fallback: str = "all"  # all | candidates | none: when routing is unsure
    intelligence_discovery_features: dict = field(default_factory=lambda: dict(INTELLIGENCE_DISCOVERY_FEATURES))
    intelligence_discovery_hints: dict = field(default_factory=lambda: {
        "empty": ["expand_query", "recommend"], "thin": ["check_evidence", "fetch_document"]})  # next tools to try
    intelligence_expand_retry_terms: int = 3  # related terms added to a search that found nothing, for one retry
    intelligence_cache_size: int = 2000  # provider answers kept for reuse
    intelligence_flag_threshold: float = 0.5  # a yes/no signal at or above this is reported as present
    intelligence_risk_memory: int = 200  # spaces remembered per agent for the spread check
    intelligence_risk_scores: list = field(default_factory=lambda: [0.9, 0.6, 0.05])  # rules: bypass, broad, none
    intelligence_lifecycle_weights: dict = field(default_factory=lambda: {"old": 0.3, "rarely_retrieved": 0.2,
                                                                          "superseded": 0.5})  # signal -> weight
    intelligence_rare_retrievals: int = 2  # a document retrieved this often or less counts as rarely used
    intelligence_compare_window: int = 5000  # recorded decisions replayed when two policy versions are compared
    intelligence_decisions_keep: int = 20000  # decisions kept; older ones are trimmed
    intelligence_confidence_buckets: int = 5  # bands in the confidence distribution
    intelligence_fingerprint_size: int = 64  # hashes in a document fingerprint, for near-duplicate detection
    intelligence_shingle_words: int = 3  # words in each shingle that is hashed
    intelligence_categories: dict = field(default_factory=lambda: dict(INTELLIGENCE_CATEGORIES))  # kind -> words
    intelligence_stale_after_days: float = 730  # documents dated or updated longer ago are flagged outdated; 0 is off
    intelligence_source_reliability: dict = field(default_factory=dict)  # space -> 0 to 1 weight when choosing sources
    control_issuer: str | None = None  # a control plane's token issuer; set it to let that service manage this gateway
    control_audience: str = "contextgw-control"  # what a control plane's token must name as its audience
    control_jwks: str | None = None  # JWKS URL or file that verifies the control plane's tokens
    control_secret: str | None = None  # or a shared secret (HS256), for a control plane that signs with one
    control_max_age: int = 600  # longest lifetime, in seconds, a control plane's token may have
    control_meter_flush: int = 5  # seconds between writes of buffered usage counters
    control_console_host: str | None = None  # a host that serves the console at its root, e.g. console.example.com


# YAML section -> its Config fields ("" is the top level); keys under llm, versions and console get it as a prefix.
SECTIONS = {"storage": "audit audit_retention_days retention_interval_hours dsn",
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
            "console": "enabled allow_install base",
            "skills": "enabled max_file_bytes max_version_bytes rescan_hours",
            "expose": "docs discovery",
            "metrics": "enabled",
            "intelligence": "enabled provider features policies agents cache_ttl snippet_chars price_per_million "
                            "stale_after_days source_reliability max_candidates risk_window risk_spread "
                            "rules_none_weight rules_sharpness affinity_hits document_passages "
                            "duplicate_threshold superseded_similarity categories cache_size flag_threshold "
                            "risk_memory risk_scores lifecycle_weights rare_retrievals compare_window "
                            "decisions_keep confidence_buckets fingerprint_size shingle_words intents "
                            "complexity_levels "
                            "complexity_bands plans words_per_level rerank_weight gap_terms gap_keep expand_terms "
                            "chars_per_token freshness_levels trust_levels trust_criteria sensitivity_levels "
                            "sensitivity_trust teams gate_actions consistency_runs steps tune_min_reviews "
                            "tune_precision discovery_mode discovery_fallback discovery_features discovery_hints "
                            "expand_retry_terms",
            "control": "issuer audience jwks secret max_age meter_flush console_host",
            "cache": "enabled ttls",
            "": "policy default_org"}


TRUST = ("internal", "external", "public")


def _days(value: Any, name: str) -> float | None:
    """A retention in days: unset stays unset, and a negative one would expire everything at once."""
    if value is None:
        return None
    if float(value) < 0:
        raise ValueError(f"{name} must not be negative, not {value!r}")
    return float(value)


CONSOLE_BASE = re.compile(r"/([\w-]+(/[\w-]+)*/?)?")


def console_prefix(cfg: Config) -> str:
    """The console's path without a trailing slash: "/console", or "" when it is served at the root."""
    inner = str(cfg.console_base or "/").strip("/")
    return f"/{inner}" if inner else ""


def console_url(cfg: Config, path: str = "") -> str:
    """A path inside the console: console_url(cfg, "login") is /console/login, or /login at the root."""
    return f"{console_prefix(cfg)}/{path.lstrip('/')}"


def _one_of(value: str, allowed: tuple, name: str) -> str:
    if value not in allowed:
        raise ValueError(f"{name} must be one of {', '.join(allowed)}, not {value!r}")
    return value


def organizations(raw: Any) -> dict[str, Org]:
    """The orgs mapping of values.yaml, with `root` always there; a bad handle, parent or status is refused."""
    if raw is not None and not isinstance(raw, dict):
        raise ConfigError(f"orgs must be a mapping of organization ids, not a {type(raw).__name__}")
    orgs = {ROOT: Org(ROOT, ROOT)}
    for org_id, o in (raw or {}).items():
        o = o or {}
        if not re.match(ORG_ID, str(org_id)):
            raise ConfigError(f"orgs.{org_id}: an organization id is lower case letters, digits and hyphens")
        status = o.get("status", "active")
        if status not in ORG_STATUSES:
            raise ConfigError(f"orgs.{org_id}.status must be one of {', '.join(ORG_STATUSES)}, not {status!r}")
        orgs[org_id] = Org(org_id, o.get("name") or org_id, o.get("description", ""), o.get("parent"),
                           o.get("logo_url", ""), status)
    for org in orgs.values():
        if lineage(orgs, org.org_id) is None:
            raise ConfigError(f"orgs.{org.org_id}: its parent is missing, or the parents loop")
    return orgs


def resolve_env(value: Any) -> Any:
    if isinstance(value, str) and value.startswith("env:"):
        return os.environ.get(value[4:])
    if isinstance(value, dict):
        return {k: resolve_env(v) for k, v in value.items()}
    if isinstance(value, list):
        return [resolve_env(v) for v in value]
    return value


# Environment variables that take precedence over the file.
ENV = {"dsn": "DSN", "control_issuer": "CONTROL_PLANE_ISSUER", "control_secret": "CONTROL_PLANE_SECRET"}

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
                            _days(s.get("audit_retention_days"), f"spaces.{sid}.audit_retention_days"),
                            list(s.get("topics") or []), s.get("org") or ROOT)
    orgs = organizations(raw.get("orgs"))

    given = {}  # Config field -> value, for every key the file sets
    for section, keys in SECTIONS.items():
        values = (raw.get(section) or {}) if section else raw
        prefixed = ("llm", "versions", "console", "metrics", "intelligence", "control", "expose", "skills", "cache")
        prefix = f"{section}_" if section in prefixed else ""
        for key in keys.split():
            if values.get(key) is not None:
                given[prefix + key] = values[key]
    given |= {key: os.environ[name] for key, name in ENV.items() if os.environ.get(name)}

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
    if gone := [k for k in ("qdrant_url", "qdrant_api_key", "qdrant_collection") if k in (raw.get("storage") or {})]:
        raise ConfigError(f"storage.{gone[0]} is no longer a setting: vectors live in PostgreSQL (pgvector). Remove it")
    cfg = Config(spaces, identity.get("resource") or ISSUER, "cx", file(LOCAL_KEYS), identity.get("resource"),
                 token_registry=identity.get("token_registry", "file"), sso=identity.get("sso") or {}, orgs=orgs,
                 **given)
    for key in ("audit", "golden", "console_path", "console_spaces_file", "console_files_root",
                "console_uploads_dir"):
        setattr(cfg, key, file(getattr(cfg, key)))
    saved = Path(cfg.console_spaces_file)
    old = saved.with_name("console-spaces.yaml")  # the name before 0.1.0: moved, or dropped when the new one exists
    if saved.name == "spaces.yaml" and old.exists():
        with suppress(OSError):
            old.unlink() if saved.exists() else old.replace(saved)
    cfg.embedder = model(cfg.embedder)
    taken = str(cfg.console_base).strip("/").split("/")[0] in ("cx", "mcp", "a2a", "v1")  # the API owns these
    if not CONSOLE_BASE.fullmatch(str(cfg.console_base)) or taken:
        raise ConfigError(f"console.base must be / or a path such as /console, not {cfg.console_base!r}")
    cfg.console_base = console_prefix(cfg) or "/"
    if cfg.default_org not in orgs:
        raise ConfigError(f"default_org '{cfg.default_org}' is not one of the organizations")
    for space in spaces.values():
        if space.org not in orgs:
            raise ConfigError(f"spaces.{space.space_id}.org '{space.org}' is not one of the organizations")
    for f in fields(cfg):
        if f.type is bool and isinstance(getattr(cfg, f.name), str):  # from env:NAME
            setattr(cfg, f.name, getattr(cfg, f.name).lower() in ("1", "true", "yes", "on"))
    cfg.sync_interval = int(cfg.sync_interval)
    cfg.mcp_tool_timeout = int(cfg.mcp_tool_timeout)
    cfg.control_max_age = int(cfg.control_max_age)
    cfg.control_meter_flush = int(cfg.control_meter_flush)
    if cfg.control_max_age <= 0 or cfg.control_meter_flush <= 0:
        raise ConfigError("control.max_age and control.meter_flush must be above 0")
    if cfg.control_issuer and not (cfg.control_secret or cfg.control_jwks):
        raise ConfigError("control.issuer needs control.secret or control.jwks, to verify the control plane's tokens")
    if cfg.control_secret and len(str(cfg.control_secret)) < 32:
        raise ConfigError("control.secret must be at least 32 characters")
    for key in ("cache_ttl", "snippet_chars", "max_candidates", "risk_window", "risk_spread", "document_passages",
                "cache_size", "affinity_hits", "risk_memory", "rare_retrievals", "compare_window", "decisions_keep",
                "confidence_buckets", "fingerprint_size", "shingle_words", "words_per_level", "gap_terms", "gap_keep",
                "expand_terms", "expand_retry_terms", "chars_per_token", "consistency_runs", "tune_min_reviews"):
        value = int(getattr(cfg, f"intelligence_{key}"))
        if value < 0 or (value == 0 and key not in ("cache_ttl", "rare_retrievals")):
            raise ValueError(f"intelligence.{key} must be above 0, not {value!r}")
        setattr(cfg, f"intelligence_{key}", value)
    cfg.audit_retention_days = _days(cfg.audit_retention_days, "audit_retention_days")
    if float(cfg.retention_interval_hours) <= 0:
        raise ValueError(f"retention_interval_hours must be above 0, not {cfg.retention_interval_hours!r}")
    cfg.retention_interval_hours = float(cfg.retention_interval_hours)
    _one_of(cfg.startup_sync, ("background", "wait"), "startup_sync")
    _one_of(cfg.memory_on_flag, ("store", "reject"), "memory_on_flag")
    _one_of(cfg.memory_capture, ("explicit", "auto"), "memory_capture")
    _one_of(cfg.token_registry, ("file", "postgres"), "token_registry")
    if cfg.intelligence_discovery_mode is False:  # YAML reads a bare off as false
        cfg.intelligence_discovery_mode = "off"
    _one_of(cfg.intelligence_discovery_mode, INTELLIGENCE_DISCOVERY_MODES, "intelligence.discovery_mode")
    _one_of(cfg.intelligence_discovery_fallback, INTELLIGENCE_DISCOVERY_FALLBACKS, "intelligence.discovery_fallback")
    _one_of(cfg.ingest_on_flag, ("index", "quarantine"), "ingest_on_flag")
    return cfg

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Plugin registry: a spec is a built-in name ("headings"), any importable "package.module:Class", or a mapping with
a `type` and constructor options ({"type": "github", "repo": "org/docs"}). Third-party plugins need no registration."""

import importlib
import inspect
from typing import Any

def _names(module: str, **classes: str) -> dict[str, str]:
    """Built-in plugin names (underscores read as hyphens) mapped to classes in one module."""
    return {name.replace("_", "-"): f"cxd.{module}:{cls}" for name, cls in classes.items()}


PARSERS, ENRICH, GUARD, MODELS = ("services.ingest.parsers", "services.ingest.enrich", "gateway.middleware",
                                  "services.retrieval.models")
BUILTIN: dict[str, dict[str, str]] = {
    "connector": _names("services.ingest.connectors", files="FilesConnector", github="GitHubConnector",
                        confluence="ConfluenceConnector", json="JsonConnector"),
    "parser": _names(PARSERS, markdown="MarkdownParser", text="TextParser", html="HtmlParser", csv="CsvParser",
                     docling="DoclingParser"),
    "contextualizer": _names(ENRICH, lead="LeadContextualizer", none="NoContextualizer", llm="LlmContextualizer"),
    "extractor": _names(ENRICH, links="LinkExtractor", llm="LlmExtractor"),
    "rewriter": _names(ENRICH, conversation="ConversationRewriter", llm="LlmRewriter"),
    "chunker": _names("services.ingest.chunkers", headings="HeadingChunker", whole="WholeChunker",
                      code="CodeChunker"),
    "guardrail": _names(GUARD, secrets_redaction="SecretsRedaction", prompt_injection_scan="PromptInjectionScan",
                        pii_redaction="PiiRedaction", presidio_pii="PresidioPii"),
    "embedder": _names(MODELS, sentence_transformers="SentenceEmbedder"),
    "reranker": _names(MODELS, cross_encoder="CrossEncoderReranker"),
    "tokenizer": _names(MODELS, chars="CharTokenizer", tiktoken="TiktokenTokenizer"),
    "policy": _names("core.security", grants="GrantsPolicy", opa="OpaPolicy"),
    "memory": _names("services.memory", verbatim="VerbatimMemory", llm="LlmMemory"),
    "summarizer": _names(ENRICH, llm="LlmSummarizer"),
}


def load(kind: str, spec: str | dict | None, **context: Any) -> Any:
    """Instantiate a plugin; `context` passes shared objects (e.g. config) the plugin may accept."""
    if spec is None:
        return None
    options = {"type": spec} if isinstance(spec, str) else dict(spec)
    name = options.pop("type")
    target = BUILTIN[kind].get(name, name)
    if ":" not in target:
        raise ValueError(f"unknown {kind} '{name}'; use one of {sorted(BUILTIN[kind])} or 'module:Class'")
    module, attr = target.split(":", 1)
    cls = getattr(importlib.import_module(module), attr)
    accepted = inspect.signature(cls).parameters  # pass shared objects only to plugins that take them
    return cls(**options, **{k: v for k, v in context.items() if k in accepted})

"""Plugin registry: a built-in name, or any importable "package.module:Class".

A spec is a name ("headings") or a mapping with a `type` and constructor options
({"type": "github", "repo": "org/docs"}). Third-party plugins need no registration.
"""
from __future__ import annotations

import importlib
from typing import Any

BUILTIN: dict[str, dict[str, str]] = {
    "connector": {"files": "cxd.ingest.connectors:FilesConnector", "github": "cxd.ingest.connectors:GitHubConnector",
                  "confluence": "cxd.ingest.connectors:ConfluenceConnector"},
    "parser": {"markdown": "cxd.ingest.parsers:MarkdownParser", "text": "cxd.ingest.parsers:TextParser",
               "html": "cxd.ingest.parsers:HtmlParser", "csv": "cxd.ingest.parsers:CsvParser",
               "docling": "cxd.ingest.parsers:DoclingParser"},
    "contextualizer": {"lead": "cxd.ingest.enrich:LeadContextualizer", "none": "cxd.ingest.enrich:NoContextualizer",
                       "llm": "cxd.ingest.enrich:LlmContextualizer"},
    "extractor": {"links": "cxd.ingest.enrich:LinkExtractor", "llm": "cxd.ingest.enrich:LlmExtractor"},
    "rewriter": {"conversation": "cxd.ingest.enrich:ConversationRewriter", "llm": "cxd.ingest.enrich:LlmRewriter"},
    "chunker": {"headings": "cxd.ingest.chunkers:HeadingChunker", "whole": "cxd.ingest.chunkers:WholeChunker",
                "code": "cxd.ingest.chunkers:CodeChunker"},
    "guardrail": {"secrets-redaction": "cxd.security.guard:SecretsRedaction",
                  "prompt-injection-scan": "cxd.security.guard:PromptInjectionScan",
                  "pii-redaction": "cxd.security.guard:PiiRedaction", "presidio-pii": "cxd.security.guard:PresidioPii"},
    "embedder": {"sentence-transformers": "cxd.retrieval.embed:SentenceEmbedder"},
    "reranker": {"cross-encoder": "cxd.retrieval.rerank:CrossEncoderReranker"},
    "tokenizer": {"chars": "cxd.retrieval.tokens:CharTokenizer", "tiktoken": "cxd.retrieval.tokens:TiktokenTokenizer"},
    "policy": {"grants": "cxd.security.policy:GrantsPolicy", "opa": "cxd.security.policy:OpaPolicy"},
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
    accepted = getattr(cls, "accepts_context", ())
    return cls(**options, **{k: v for k, v in context.items() if k in accepted})

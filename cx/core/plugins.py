"""Plugin registry: a built-in name, or any importable "package.module:Class".

A spec is a name ("headings") or a mapping with a `type` and constructor options
({"type": "github", "repo": "org/docs"}). Third-party plugins need no registration.
"""
from __future__ import annotations

import importlib
from typing import Any

BUILTIN: dict[str, dict[str, str]] = {
    "connector": {"files": "cx.ingest.connectors:FilesConnector", "github": "cx.ingest.connectors:GitHubConnector",
                  "confluence": "cx.ingest.connectors:ConfluenceConnector"},
    "parser": {"markdown": "cx.ingest.parsers:MarkdownParser", "text": "cx.ingest.parsers:TextParser",
               "html": "cx.ingest.parsers:HtmlParser", "csv": "cx.ingest.parsers:CsvParser",
               "docling": "cx.ingest.parsers:DoclingParser"},
    "contextualizer": {"lead": "cx.ingest.enrich:LeadContextualizer", "none": "cx.ingest.enrich:NoContextualizer",
                       "llm": "cx.ingest.enrich:LlmContextualizer"},
    "extractor": {"links": "cx.ingest.enrich:LinkExtractor", "llm": "cx.ingest.enrich:LlmExtractor"},
    "rewriter": {"conversation": "cx.ingest.enrich:ConversationRewriter", "llm": "cx.ingest.enrich:LlmRewriter"},
    "chunker": {"headings": "cx.ingest.chunkers:HeadingChunker", "whole": "cx.ingest.chunkers:WholeChunker",
                "code": "cx.ingest.chunkers:CodeChunker"},
    "guardrail": {"secrets-redaction": "cx.security.guard:SecretsRedaction",
                  "prompt-injection-scan": "cx.security.guard:PromptInjectionScan",
                  "pii-redaction": "cx.security.guard:PiiRedaction", "presidio-pii": "cx.security.guard:PresidioPii"},
    "embedder": {"sentence-transformers": "cx.retrieval.embed:SentenceEmbedder"},
    "reranker": {"cross-encoder": "cx.retrieval.rerank:CrossEncoderReranker"},
    "tokenizer": {"chars": "cx.retrieval.tokens:CharTokenizer", "tiktoken": "cx.retrieval.tokens:TiktokenTokenizer"},
    "policy": {"grants": "cx.security.policy:GrantsPolicy", "opa": "cx.security.policy:OpaPolicy"},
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

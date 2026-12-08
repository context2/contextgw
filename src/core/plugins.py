# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Plugin registry: a spec is a built-in name ("headings"), any importable "package.module:Class", or a mapping with
a `type` and constructor options ({"type": "github", "repo": "org/docs"}). Third-party plugins need no registration."""

import importlib
import inspect
from typing import Any


def _names(module: str, **classes: str) -> dict[str, str]:
    """Built-in plugin names (underscores read as hyphens) mapped to classes in one module."""
    return {name.replace("_", "-"): f"cx.{module}:{cls}" for name, cls in classes.items()}


PARSERS, ENRICH, LLM = "services.ingest.parsers", "services.ingest.enrich", "models.enrich"
BUILTIN: dict[str, dict[str, str]] = {
    "connector": {**_names("providers.files", files="FilesConnector", upload="UploadsConnector"),
                  **_names("providers.apis", json="JsonConnector"),
                  **_names("providers.saas", github="GitHubConnector", github_issues="GitHubIssuesConnector",
                           confluence="ConfluenceConnector"),
                  **_names("providers.work", gitlab="GitLabConnector", jira="JiraConnector", notion="NotionConnector",
                           slack="SlackConnector", sitemap="SitemapConnector"),
                  **_names("providers.drives", sharepoint="SharePointConnector", google_drive="GoogleDriveConnector"),
                  **_names("providers.storage", s3="S3Connector"),
                  **_names("providers.support", zendesk="ZendeskConnector", servicenow="ServiceNowConnector")},
    "parser": {**_names(PARSERS, markdown="MarkdownParser", text="TextParser", html="HtmlParser", csv="CsvParser"),
               **_names("models.docling", docling="DoclingParser"),
               **_names("models.documents", pdf="PdfParser", docx="DocxParser", docling_serve="DoclingServeParser")},
    "contextualizer": {**_names(ENRICH, lead="LeadContextualizer", none="NoContextualizer"),
                       **_names(LLM, llm="LlmContextualizer")},
    "extractor": {**_names(ENRICH, links="LinkExtractor"), **_names(LLM, llm="LlmExtractor")},
    "rewriter": {**_names(ENRICH, conversation="ConversationRewriter"), **_names(LLM, llm="LlmRewriter")},
    "chunker": _names("services.ingest.chunkers", headings="HeadingChunker", whole="WholeChunker",
                      code="CodeChunker"),
    "guardrail": {**_names("guardrails.content", secrets_redaction="SecretsRedaction", pii_redaction="PiiRedaction",
                        prompt_injection_scan="PromptInjectionScan", presidio_pii="PresidioPii",
                        network_pii="NetworkPii", invisible_text="InvisibleText", markup_sanitizer="MarkupSanitizer",
                        exfiltration_links="ExfiltrationLinks", denylist="Denylist"),
                  **_names("guardrails.classifiers", injection_classifier="InjectionClassifier",
                           safety_classifier="SafetyClassifier", remote="RemoteGuardrail")},
    "embedder": {**_names("models.embedders", sentence_transformers="SentenceEmbedder"),
                 **_names("models.onnx", onnx="OnnxEmbedder"),
                 **_names("models.openai", openai="OpenAIEmbedder")},
    "reranker": {**_names("models.embedders", cross_encoder="CrossEncoderReranker"),
                 **_names("models.onnx", onnx="OnnxReranker")},
    "tokenizer": {**_names("services.retrieval.models", chars="CharTokenizer"),
                  **_names("models.embedders", tiktoken="TiktokenTokenizer")},
    "policy": _names("guardrails.authorization", grants="GrantsPolicy", opa="OpaPolicy"),
    "memory": _names("providers.memory", verbatim="VerbatimMemory", llm="LlmMemory"),
    "summarizer": _names(LLM, llm="LlmSummarizer"),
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

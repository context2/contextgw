# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Plugin registry: a spec is a built-in name ("headings"), any importable "package.module:Class"."""

import importlib
import importlib.metadata
import inspect
import tomllib
from pathlib import Path
from typing import Any

import contextgw


class NotInstalled(ImportError):
    """A plugin whose marketplace module is not installed on this gateway, or may not be loaded by it."""


class MissingSettings(ValueError):
    """A plugin that cannot start without settings it was not given, such as a remote guardrail's url."""

    def __init__(self, kind: str, name: str, missing: list[str]):
        self.kind, self.name, self.missing = kind, name, missing
        super().__init__(f"the {kind} '{name}' needs {' and '.join(', '.join(missing).rsplit(', ', 1))} set first")


def _names(module: str, **classes: str) -> dict[str, str]:
    """Built-in plugin names (underscores read as hyphens) mapped to classes in one module."""
    return {name.replace("_", "-"): f"contextgw.{module}:{cls}" for name, cls in classes.items()}


def catalog() -> dict:
    """marketplace.toml: in the contextgw package once installed, in modules/ beside src/ in a checkout."""
    found = next(Path(p) / "marketplace.toml" for p in contextgw.__path__ if (Path(p) / "marketplace.toml").exists())
    return tomllib.loads(found.read_text())


MODULES: dict[str, dict] = catalog()["modules"]
# (kind, name) -> the marketplace module that provides it, for code and feature modules alike.
MARKETPLACE = {tuple(plugin.split(":")): name for name, m in MODULES.items() for plugin in m["provides"]}
BLOCKED: dict[str, str] = {}  # module -> why its code may not be loaded here (incompatible, or uninstalled)


def _code(kind: str) -> dict[str, str]:
    """A kind's plugins whose code is in a code module."""
    return {plugin.split(":")[1]: f"modules.{name.replace('-', '_')}:{cls}" for name, m in MODULES.items()
            if isinstance(m["provides"], dict)
            for plugin, cls in m["provides"].items() if plugin.startswith(kind + ":")}


# Connectors that read from a service: name -> (module in contextgw.connectors, class). All ship with the gateway.
CONNECTORS: dict[str, tuple[str, str]] = {
    "github": ("github", "GitHubConnector"), "github-issues": ("github", "GitHubIssuesConnector"),
    "confluence": ("confluence", "ConfluenceConnector"), "gitlab": ("gitlab", "GitLabConnector"),
    "jira": ("jira", "JiraConnector"), "notion": ("notion", "NotionConnector"), "slack": ("slack", "SlackConnector"),
    "sitemap": ("sitemap", "SitemapConnector"), "json": ("json_api", "JsonConnector"),
    "sharepoint": ("sharepoint", "SharePointConnector"), "google-drive": ("google_drive", "GoogleDriveConnector"),
    "s3": ("s3", "S3Connector"), "zendesk": ("zendesk", "ZendeskConnector"),
    "bookstack": ("bookstack", "BookStackConnector"), "outline": ("outline", "OutlineConnector"),
    "mediawiki": ("mediawiki", "MediaWikiConnector"), "wikipedia": ("mediawiki", "WikipediaConnector"),
    "discourse": ("discourse", "DiscourseConnector"), "canvas": ("canvas", "CanvasConnector"),
    "guru": ("guru", "GuruConnector"), "linear": ("linear", "LinearConnector"), "asana": ("asana", "AsanaConnector"),
    "clickup": ("clickup", "ClickUpConnector"), "freshdesk": ("freshdesk", "FreshdeskConnector"),
    "testrail": ("testrail", "TestRailConnector"), "youtrack": ("youtrack", "YouTrackConnector"),
    "productboard": ("productboard", "ProductboardConnector"), "airtable": ("airtable", "AirtableConnector"),
    "xenforo": ("xenforo", "XenForoConnector"), "zulip": ("zulip", "ZulipConnector"),
    "discord": ("discord", "DiscordConnector"), "fireflies": ("fireflies", "FirefliesConnector"),
    "gong": ("gong", "GongConnector"), "hubspot": ("hubspot", "HubSpotConnector"),
    "salesforce": ("salesforce", "SalesforceConnector"), "bitbucket": ("bitbucket", "BitbucketConnector"),
    "braintrust": ("braintrust", "BraintrustConnector"), "web": ("web", "WebConnector"),
    "dropbox": ("dropbox", "DropboxConnector"), "box": ("box", "BoxConnector"), "egnyte": ("egnyte", "EgnyteConnector"),
    "onedrive": ("onedrive", "OneDriveConnector"), "google-storage": ("object_stores", "GoogleStorageConnector"),
    "r2": ("object_stores", "R2Connector"), "oracle-storage": ("object_stores", "OracleStorageConnector"),
    "teams": ("msgraph", "TeamsConnector"), "outlook": ("msgraph", "OutlookConnector"),
    "gmail": ("gmail", "GmailConnector"), "email": ("email_imap", "ImapConnector"), "zoom": ("zoom", "ZoomConnector"),
}
PARSERS, ENRICH, LLM = "services.ingest.parsers", "services.ingest.enrich", "models.enrich"
BUILTIN: dict[str, dict[str, str]] = {
    "connector": {**_names("providers.files", files="FilesConnector", upload="UploadsConnector"),
                  **{name: f"contextgw.connectors.{module}:{cls}" for name, (module, cls) in CONNECTORS.items()},
                  **_code("connector")},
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
                           safety_classifier="SafetyClassifier", remote="RemoteGuardrail"),
                  **_names("guardrails.skill_scan", skill_scan="SkillScanGuardrail")},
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


def _required(cls: Any) -> list[str]:
    params = inspect.signature(cls).parameters.values()
    return [p.name for p in params if p.default is p.empty and p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)]


def required(kind: str, name: str) -> list[str]:
    """The settings a built-in plugin cannot start without; none when its code is not installed here."""
    try:
        module, attr = BUILTIN[kind][name].split(":", 1)
        return _required(getattr(importlib.import_module(module), attr))
    except (KeyError, ValueError, ImportError, AttributeError):
        return []


def entry_point(kind: str, name: str) -> str | None:
    """`module:Class` an installed distribution registers for a plugin; each call reads every distribution's list."""
    found = importlib.metadata.entry_points(group="contextgw.plugins", name=f"{kind}.{name}")
    return next((e.value for e in found), None)


def load(kind: str, spec: str | dict | None, **context: Any) -> Any:
    """Instantiate a plugin; `context` passes shared objects (e.g. config) the plugin may accept."""
    if spec is None:
        return None
    options = {"type": spec} if isinstance(spec, str) else dict(spec)
    name = options.pop("type")
    # A built-in name never scans the distributions: with modules on a networked data folder, a scan takes seconds
    target = BUILTIN[kind].get(name) or entry_point(kind, name) or name
    if ":" not in target:
        raise ValueError(f"unknown {kind} '{name}'; use one of {sorted(BUILTIN[kind])}, install a module that "
                         "provides it, or give 'module:Class'")
    module, attr = target.split(":", 1)
    needed = MARKETPLACE.get((kind, name))
    if needed in BLOCKED:
        raise NotInstalled(f"the {kind} '{name}' comes from the '{needed}' module, which {BLOCKED[needed]}")
    try:
        cls = getattr(importlib.import_module(module), attr)
    except ModuleNotFoundError as e:
        if needed and e.name and module.startswith(e.name):  # the module itself is missing, not one of its imports
            raise NotInstalled(f"the {kind} '{name}' comes from the '{needed}' module; install it from the "
                               "marketplace") from None
        raise
    accepted = inspect.signature(cls).parameters  # pass shared objects only to plugins that take them
    missing = [n for n in _required(cls) if n not in options and n not in context]
    if missing:
        raise MissingSettings(kind, name, missing)
    return cls(**options, **{k: v for k, v in context.items() if k in accepted})

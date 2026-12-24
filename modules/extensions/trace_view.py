# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Traces as an organization may see them: scoped to its own, and worded in product terms."""

import re

PLAIN = {
    "search": "Search", "augment": "Ask", "fetch_document": "Open document", "get_related": "Find related",
    "graph": "Explore connections", "list_tables": "List tables", "query_table": "Query table",
    "ask_table": "Ask a table", "ingest": "Add content", "delete_document": "Remove document", "sync": "Sync source",
    "remember": "Remember", "recall": "Recall", "forget": "Forget", "list_spaces": "List spaces",
    "capabilities": "Check capabilities", "skills_list": "List skills", "skills_search": "Find skills",
    "skills_get": "Load skill", "skills_read_file": "Load skill file", "skills_sync": "Sync skills",
    "skills_bundle": "Bundle skills", "guard": "Guardrail check", "guardrails": "Guardrail check",
    "store.keyword": "Retrieve passages", "store.vectors": "Retrieve passages", "store.upsert": "Save passages",
    "cache.get": "Check cache", "rerank": "Order results", "embed": "Understand query", "pipeline": "Prepare content",
}
FALLBACK = "Processing"
COUNTS = {"limit": "Limit", "chunks": "Passages", "count": "Count", "results": "Results", "hits": "Results"}
_SECRET = re.compile(r"control:\S*|\bu-[0-9a-f]{6,}\b|(?:[A-Za-z]:)?(?:/[\w.\-]+){2,}"
                     r"|(?-i:\b[A-Z][A-Z0-9]*_[A-Z0-9_]{2,}\b)|values\.ya?ml|\bhelm\b|\bsetup\b", re.IGNORECASE)
_MODEL = re.compile(r"\b(?:gpt|claude|gemini|llama|mistral|cohere|voyage|bge|e5|minilm|openai|anthropic|ollama|"
                    r"bedrock|vertex|sentence[-_ ]transformers?|cross[-_ ]encoder|faiss|pgvector|qdrant|"
                    r"opensearch|postgres(?:ql)?|sqlalchemy|opentelemetry)\b[\w.\-:/]*", re.IGNORECASE)


def plain_name(name: str) -> str:
    """An operation or span name in product words; a name this does not know reads as `Processing`."""
    return PLAIN.get(re.sub(r"^contextgw\.", "", name), FALLBACK)


def clean(value) -> str | None:
    """A text as it is, or none when it holds any internal identity, path, setting, or model or library name."""
    text = str(value).strip()
    return None if not text or _SECRET.search(text) or _MODEL.search(text) else text


def _attributes(attributes: dict) -> dict:
    out = {}
    if attributes.get("agent") is not None:
        out["agent"] = clean(attributes["agent"]) or "An agent"  # never a partly stripped name
    user = clean(attributes["user"]) if attributes.get("user") is not None else None
    if user:
        out["user"] = user
    for key, label in COUNTS.items():
        if isinstance(attributes.get(key), int) and not isinstance(attributes.get(key), bool):
            out[label] = attributes[key]
    return out


def summary(t: dict) -> dict:
    """A trace's list row for a customer."""
    return {"trace_id": t["trace_id"], "name": plain_name(t["name"]), "start": t["start"],
            "duration_ms": t["duration_ms"], "spans": t["spans"], "error": t["error"],
            "attributes": _attributes(t["attributes"])}


def spans(items: list[dict]) -> list[dict]:
    """A trace's spans for a customer: plain names, timings, status and counts; never the internals."""
    return [{"span_id": s["span_id"], "parent_id": s["parent_id"], "name": plain_name(s["name"]),
             "start": s["start"], "offset_ms": s["offset_ms"], "duration_ms": s["duration_ms"], "error": s["error"],
             "attributes": _attributes(s["attributes"])} for s in items]


def sees_all(p, admin: bool) -> bool:
    """The operator of the platform: an admin bound to no organization, or to the platform's own."""
    return admin and p.org in (None, "root")


def held(trace: dict, reach, default_org: str) -> bool:
    """Whether a trace ran in an organization the caller reaches; `reach` none is every one."""
    return reach is None or (trace["attributes"].get("org") or default_org) in reach

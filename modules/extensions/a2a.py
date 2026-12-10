# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""A2A binding: an agent card and JSON-RPC `message/send`, answering with cited search results."""

import json
from uuid import uuid4

from contextgw.core.model import VERSION, ContextgwError, Principal
from contextgw.services.context import Context, cite


def card(base_url: str) -> dict:
    return {
        "protocolVersion": "0.3.0", "name": "Context Gateway", "version": VERSION, "url": f"{base_url}/a2a",
        "description": "Finds permission-filtered, cited knowledge from the organisation's knowledge spaces.",
        "preferredTransport": "JSONRPC", "capabilities": {"streaming": False},
        "defaultInputModes": ["text/plain"], "defaultOutputModes": ["text/plain", "application/json"],
        "securitySchemes": {"bearer": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}},
        "security": [{"bearer": []}],
        "skills": [{"id": "search", "name": "Search knowledge", "tags": ["knowledge", "rag"],
                    "description": "Answers with the most relevant cited passages the caller may read.",
                    "examples": ["How do I roll back a deployment?"]}],
    }


def handle_raw(ctx: Context, p: Principal, body: bytes) -> dict | None:
    """JSON-RPC 2.0 over HTTP: parse errors are -32700, malformed requests -32600, and notifications (no `id`) get no
    reply. A2A defines no batches, so a batch is an invalid request."""
    try:
        rpc = json.loads(body)
    except ValueError:
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}}
    if not isinstance(rpc, dict) or rpc.get("jsonrpc") != "2.0" or not isinstance(rpc.get("method"), str) or \
            not isinstance(rpc.get("id", 0), str | int | None) or not isinstance(rpc.get("params", {}), dict):
        rid = rpc.get("id") if isinstance(rpc, dict) and isinstance(rpc.get("id"), str | int) else None
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32600, "message": "invalid request"}}
    if "id" not in rpc:
        return None
    return handle(ctx, p, rpc)


def handle(ctx: Context, p: Principal, rpc: dict) -> dict:
    """One JSON-RPC request in, one JSON-RPC response out."""
    reply = {"jsonrpc": "2.0", "id": rpc.get("id")}
    if rpc.get("method") != "message/send":
        return reply | {"error": {"code": -32601, "message": "method not found; supported: message/send"}}
    message = (rpc.get("params") or {}).get("message") or {}
    question = " ".join(part.get("text", "") for part in message.get("parts", []) if part.get("kind") == "text")
    options = (rpc.get("params") or {}).get("metadata") or {}
    try:
        found = ctx.search(p, {"query": question, "spaces": options.get("spaces"), "top_k": options.get("top_k", 5)})
    except ContextgwError as e:
        return reply | {"error": {"code": -32602 if e.code == "invalid_request" else -32000, "message": e.message,
                                  "data": e.body()}}
    text = cite(found["results"]) or "No accessible knowledge matched."
    return reply | {"result": {"kind": "message", "role": "agent", "messageId": uuid4().hex,
                               "contextId": message.get("contextId"),
                               "parts": [{"kind": "text", "text": text}, {"kind": "data", "data": found}]}}

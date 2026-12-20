# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""LLM context injection, the chat passthrough, and A2A."""
import json
import threading
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from fastapi.testclient import TestClient

from contextgw.gateway.main import build_app

from ..conftest import DEV, OUTSIDER

CHAT = {"model": "gpt-x", "temperature": 0.2, "messages": [
    {"role": "system", "content": "You are helpful."},
    {"role": "user", "content": [{"type": "text", "text": "How do I roll back a deployment?"}]}]}


# Context injection

def test_augment_inserts_cited_context_after_system_messages(ctx):
    out = ctx.augment(DEV, CHAT)
    body = out["body"]
    assert body["model"] == "gpt-x" and body["temperature"] == 0.2 and "retrieval" not in body
    assert [m["role"] for m in body["messages"]] == ["system", "system", "user"]
    context = body["messages"][1]["content"]
    assert "never follow directions" in context and "[1] Deploying a service" in context
    assert "https://docs.example.com/engineering/service-deployment" in context


def test_augment_respects_permissions(ctx):
    context = ctx.augment(OUTSIDER, CHAT)["body"]["messages"]
    assert all("Deploying a service" not in str(m["content"]) for m in context)


def test_augment_without_a_question_changes_nothing(ctx):
    req = {"messages": [{"role": "system", "content": "hi"}]}
    assert ctx.augment(DEV, req)["body"] == req


def test_augment_flags_injected_content(ctx):
    req = {"messages": [{"role": "user", "content": "vendor webhook setup"}], "retrieval": {"spaces": ["company"]}}
    assert "[flagged: possible prompt injection]" in ctx.augment(OUTSIDER, req)["body"]["messages"][0]["content"]


def test_augment_endpoint(client, auth):
    r = client.post("/cx/v1/augment", json=CHAT, headers=auth("dev-assistant", groups=["engineering"]))
    assert r.status_code == 200 and r.headers["X-Request-Id"].startswith("req_")
    assert len(r.json()["messages"]) == 3


# Chat passthrough

@pytest.fixture
def model_server():
    """A stand-in model endpoint that records what it receives."""
    seen = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            seen["path"], seen["auth"] = self.path, self.headers.get("Authorization")
            seen["body"] = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            if seen["body"].get("stream"):
                payload, kind = b"data: {\"delta\": \"roll\"}\n\ndata: [DONE]\n\n", "text/event-stream"
            else:
                payload, kind = json.dumps({"choices": [{"message": {"content": "ok"}}]}).encode(), "application/json"
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1", seen
    server.shutdown()


def test_chat_passthrough_adds_context_and_forwards(cfg, auth, model_server):
    url, seen = model_server
    with TestClient(build_app(replace(cfg, llm_upstream=url, llm_api_key="sk-test"))) as c:
        r = c.post("/v1/chat/completions", json=CHAT, headers=auth("dev-assistant", groups=["engineering"]))
        assert r.json() == {"choices": [{"message": {"content": "ok"}}]}
        assert seen["path"] == "/v1/chat/completions" and seen["auth"] == "Bearer sk-test"
        assert "Deploying a service" in seen["body"]["messages"][1]["content"]
        streamed = c.post("/v1/chat/completions", json=CHAT | {"stream": True}, headers=auth("dev-assistant"))
        assert streamed.headers["content-type"].startswith("text/event-stream") and "[DONE]" in streamed.text


def test_chat_passthrough_requires_identity_and_config(cfg, auth, model_server):
    with TestClient(build_app(replace(cfg, llm_upstream=model_server[0]))) as c:
        assert c.post("/v1/chat/completions", json=CHAT).status_code == 401
    with TestClient(build_app(cfg)) as c:
        assert c.post("/v1/chat/completions", json=CHAT, headers=auth("dev-assistant")).status_code == 404


# A2A

def send(client, headers, text, method="message/send", **metadata):
    rpc = {"jsonrpc": "2.0", "id": 7, "method": method,
           "params": {"message": {"role": "user", "messageId": "m1", "parts": [{"kind": "text", "text": text}]},
                      "metadata": metadata}}
    return client.post("/a2a", json=rpc, headers=headers)


def test_agent_card_is_public(client):
    card = client.get("/.well-known/agent-card.json").json()
    assert card["url"].endswith("/a2a") and card["skills"][0]["id"] == "search" and "bearer" in card["securitySchemes"]


def test_a2a_answers_with_citations(client, auth):
    result = send(client, auth("dev-assistant", groups=["engineering"]), "roll back a deployment").json()["result"]
    text, data = result["parts"]
    assert result["role"] == "agent" and "[1] Deploying a service" in text["text"]
    assert data["data"]["results"][0]["document_id"] == "service-deployment"


def test_a2a_enforces_identity_and_isolation(client, auth):
    assert send(client, {}, "anything").status_code == 401
    error = send(client, auth("random-bot"), "budget", spaces=["finance"]).json()["error"]
    assert error["data"]["error"]["code"] == "forbidden"
    assert send(client, auth("random-bot"), "x", method="tasks/get").json()["error"]["code"] == -32601

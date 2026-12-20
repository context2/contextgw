# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console playground: search and ask as any agent, on the language model provider, without charging the agent."""
import json
from dataclasses import replace
from pathlib import Path

from . import test_bindings, test_console
from .test_console import BASE, app_for

admin, dist, model_server = test_console.admin, test_console.dist, test_bindings.model_server  # the fixtures they use


def issue(c, admin, subject, groups, **more):
    made = c.post(f"{BASE}/tokens", json={"subject": subject, "groups": groups, "ttl_hours": 1, **more}, headers=admin)
    assert made.status_code in (200, 201), made.text
    return made.json()


def test_the_playground_lists_the_agents_and_the_model_provider(cfg, dist, admin, model_server):
    url, _ = model_server
    with app_for(replace(cfg, llm_upstream=url, llm_model="gpt-test"), dist) as c:
        issue(c, admin, "dev-assistant", ["engineering"])
        seen = c.get(f"{BASE}/playground", headers=admin).json()
        assert {"agent": "dev-assistant", "groups": ["engineering"]} in seen["agents"]
        assert seen["llm"]["configured"] and seen["llm"]["model"] == "gpt-test"
    with app_for(cfg, dist) as c:
        assert c.get(f"{BASE}/playground", headers=admin).json()["llm"]["configured"] is False


def test_search_runs_as_the_agent_with_its_groups_and_costs_it_nothing(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        issue(c, admin, "outsider-bot", [])
        body = {"query": "deploy canary rollback", "top_k": 20}
        mine = c.post(f"{BASE}/playground/search", json=body, headers=admin).json()
        as_agent = c.post(f"{BASE}/playground/search", json=body | {"agent": "outsider-bot"}, headers=admin).json()
        assert as_agent["as"] == {"agent": "outsider-bot", "user": None, "groups": [], "scopes": [],
                                  "admin": False, "self": False}
        assert "engineering" in {r["space_id"] for r in mine["results"]}  # an admin reads every space
        assert "engineering" not in {r["space_id"] for r in as_agent["results"]}  # the agent does not
        assert as_agent["ms"] >= 0 and mine["as"]["self"] is True
        records = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
        assert not [r for r in records if r["agent"] == "outsider-bot"]  # nothing is recorded as the agent
        assert any(r["op"] == "console_playground_search" for r in records)


def test_a_token_scope_that_forbids_search_forbids_it_in_the_playground(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        issue(c, admin, "writer-bot", ["engineering"], scopes=["cx:write"])
        r = c.post(f"{BASE}/playground/search", json={"query": "deploy", "agent": "writer-bot"}, headers=admin)
        assert r.status_code == 403


def test_ask_sends_the_model_what_the_agent_may_read(cfg, dist, admin, model_server):
    url, seen = model_server
    with app_for(replace(cfg, llm_upstream=url, llm_api_key="sk-test", llm_model="gpt-test"), dist) as c:
        issue(c, admin, "dev-assistant", ["engineering"])
        ask = {"agent": "dev-assistant", "messages": [{"role": "user", "content": "How do I deploy a service?"}],
               "model": "gpt-other", "temperature": 0.2, "system": "Answer in one line."}
        out = c.post(f"{BASE}/playground/ask", json=ask, headers=admin).json()
        assert out["answer"] == "ok" and out["model"] == "gpt-other" and out["as"]["agent"] == "dev-assistant"
        assert seen["auth"] == "Bearer sk-test"
        assert seen["body"]["model"] == "gpt-other" and seen["body"]["temperature"] == 0.2
        assert seen["body"]["messages"][0] == {"role": "system", "content": "Answer in one line."}
        assert any(r["space_id"] == "engineering" for r in out["sources"])
        assert any("Deploying a service" in str(m["content"]) for m in out["prompt"])
        plain = c.post(f"{BASE}/playground/ask", json=ask | {"knowledge": False, "memory": False}, headers=admin).json()
        assert plain["sources"] == [] and not any("Deploying a service" in str(m["content"]) for m in plain["prompt"])
        quiet = c.post(f"{BASE}/playground/ask", json=ask | {"knowledge": False}, headers=admin).json()
        assert not any(r["space_id"] != "_memory" for r in quiet["sources"])
        logged = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
        assert not [r for r in logged if r["agent"] == "dev-assistant" and r["op"] == "augment"]


def test_ask_needs_a_provider_and_an_admin(cfg, dist, admin, auth, model_server):
    url, _ = model_server
    ask = {"messages": [{"role": "user", "content": "hello there"}]}
    with app_for(cfg, dist) as c:
        r = c.post(f"{BASE}/playground/ask", json=ask, headers=admin)
        assert r.status_code == 503 and "language model provider" in r.text
    with app_for(replace(cfg, llm_upstream=url), dist) as c:
        agent = auth("dev-assistant", groups=["engineering"])
        for path, method in (("/playground", "get"), ("/playground/search", "post"), ("/playground/ask", "post")):
            assert getattr(c, method)(f"{BASE}{path}", headers=agent, **({} if method == "get" else {"json": ask | {
                "query": "x"}})).status_code == 403


def test_a_provider_error_reaches_the_admin(cfg, dist, admin):
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    class Refuses(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(401)
            self.end_headers()
            self.wfile.write(b"invalid api key")

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Refuses)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with app_for(replace(cfg, llm_upstream=f"http://127.0.0.1:{server.server_port}/v1"), dist) as c:
            r = c.post(f"{BASE}/playground/ask", json={"messages": [{"role": "user", "content": "hello there"}]},
                       headers=admin)
            assert r.status_code == 503 and "401" in r.text and "invalid api key" in r.text
    finally:
        server.shutdown()


def test_the_models_page_sets_how_the_playground_asks(cfg, dist, admin, model_server):
    url, seen = model_server
    ask = {"agent": "dev-assistant", "messages": [{"role": "user", "content": "How do I deploy a service?"}]}
    with app_for(replace(cfg, llm_upstream=url), dist) as c:
        issue(c, admin, "dev-assistant", ["engineering"])
        saved = c.put(f"{BASE}/models", json=test_console.MODELS | {
            "llm_upstream": url, "llm_model": "gpt-saved", "playground_system": "Answer in one line.",
            "playground_temperature": 0.3, "playground_max_tokens": 200, "playground_knowledge": False,
            "playground_top_k": 3}, headers=admin)
        assert saved.status_code == 200, saved.text
        view = c.get(f"{BASE}/models", headers=admin).json()
        assert view["playground_system"] == "Answer in one line." and view["playground_knowledge"] is False
        assert c.get(f"{BASE}/playground", headers=admin).json()["defaults"]["playground_temperature"] == 0.3
        out = c.post(f"{BASE}/playground/ask", json=ask, headers=admin).json()
        assert out["model"] == "gpt-saved" and seen["body"]["temperature"] == 0.3 and seen["body"]["max_tokens"] == 200
        assert seen["body"]["messages"][0] == {"role": "system", "content": "Answer in one line."}
        assert not any("Deploying a service" in str(m["content"]) for m in out["prompt"])
        override = c.post(f"{BASE}/playground/ask", json=ask | {"knowledge": True}, headers=admin).json()
        assert any("Deploying a service" in str(m["content"]) for m in override["prompt"])  # one question may differ

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Memory: owned by the exact agent and user pair, deduplicated, recalled into augment, and forgettable."""
import json
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError, Principal
from contextgw.db.crud import open_store
from contextgw.providers.memory import LlmMemory
from contextgw.services.context import Context

from ..conftest import DEV, HashEmbedder

ALICE = Principal("dev-assistant", "alice", ("group:engineering",))
BOB = Principal("dev-assistant", "bob", ("group:engineering",))
ALICE_ELSEWHERE = Principal("sec-assistant", "alice", ("group:engineering",))


def contents(result: dict) -> list[str]:
    return [r["content"] for r in result["results"]]


def test_memories_belong_to_the_agent_and_user_pair(ctx):
    ctx.remember(ALICE, {"messages": "I prefer canary deployments in eu-west-1"})
    assert contents(ctx.recall(ALICE, {"query": "canary"})) == ["I prefer canary deployments in eu-west-1"]
    for other in (BOB, ALICE_ELSEWHERE, DEV):  # another user, another agent, the agent acting alone
        assert ctx.recall(other, {"query": "canary"})["results"] == []
        assert ctx.recall(other, {})["results"] == []


def test_memories_stay_out_of_knowledge_operations(ctx):
    mid = ctx.remember(DEV, {"messages": "canary rollback notes for my team"})["memories"][0]["memory_id"]
    assert all(r["space_id"] != "_memory" for r in ctx.search(DEV, {"query": "canary rollback"})["results"])
    assert "_memory" not in [s["space_id"] for s in ctx.list_spaces(DEV)["spaces"]]
    for op in (ctx.fetch_document, ctx.delete_document):
        with pytest.raises(ContextgwError) as e:
            op(DEV, {"document_id": mid})
        assert e.value.code == "not_found"
    with pytest.raises(ContextgwError) as e:
        ctx.ingest(DEV, {"space_id": "_memory", "document_id": "x", "content": "planted"})
    assert e.value.code == "forbidden"


def test_repeating_a_statement_updates_it(ctx):
    first = ctx.remember(ALICE, {"messages": "My team owns the billing service"})["memories"][0]
    again = ctx.remember(ALICE, {"messages": "my team owns the billing service!"})["memories"][0]
    assert first["op"] == "add"
    assert again == {"op": "update", "memory_id": first["memory_id"], "content": "my team owns the billing service!",
                     "flags": []}
    assert contents(ctx.recall(ALICE, {})) == ["my team owns the billing service!"]


def test_only_user_turns_are_remembered(ctx):
    out = ctx.remember(ALICE, {"messages": [{"role": "system", "content": "be terse"},
                                            {"role": "user", "content": "I work in Berlin"},
                                            {"role": "assistant", "content": "Noted"}]})
    assert [m["content"] for m in out["memories"]] == ["I work in Berlin"]
    with pytest.raises(ContextgwError, match="nothing to remember"):
        ctx.remember(ALICE, {"messages": [{"role": "assistant", "content": "hello"}]})


def test_forget_one_or_all(ctx):
    tea = ctx.remember(ALICE, {"messages": "I like green tea"})["memories"][0]["memory_id"]
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    ctx.remember(BOB, {"messages": "I like coffee"})
    with pytest.raises(ContextgwError) as e:
        ctx.forget(BOB, {"memory_id": tea})  # someone else's memory looks like no memory at all
    assert e.value.code == "not_found"
    assert ctx.forget(ALICE, {"memory_id": tea})["forgotten"] == [tea]
    assert len(ctx.forget(ALICE, {})["forgotten"]) == 1
    assert ctx.recall(ALICE, {})["results"] == [] and contents(ctx.recall(BOB, {})) == ["I like coffee"]


def test_augment_recalls_memories_and_can_remember(ctx):
    ctx.remember(ALICE, {"messages": "I deploy with canary releases"})
    ask = [{"role": "user", "content": "how should I deploy with canary?"}]
    out = ctx.augment(ALICE, {"messages": ask, "retrieval": {"remember": True}})
    system = out["body"]["messages"][0]
    assert system["role"] == "system" and "remember about this user" in system["content"]
    assert "- I deploy with canary releases" in system["content"]
    assert "how should I deploy with canary?" in contents(ctx.recall(ALICE, {}))
    quiet = ctx.augment(ALICE, {"messages": ask, "retrieval": {"memory": False}})
    assert all("remember about this user" not in str(m["content"]) for m in quiet["body"]["messages"])


def test_memories_are_searched_by_vector_too(cfg):
    ctx = Context(cfg, open_store(cfg), HashEmbedder())
    ctx.remember(ALICE, {"messages": "staging cluster lives in frankfurt"})
    assert contents(ctx.recall(ALICE, {"query": "frankfurt staging"})) == ["staging cluster lives in frankfurt"]


def test_llm_memory_applies_only_operations_on_the_callers_memories(ctx, monkeypatch):
    mine = ctx.remember(ALICE, {"messages": "I use vim"})["memories"][0]["memory_id"]
    bobs = ctx.remember(BOB, {"messages": "I use emacs"})["memories"][0]["memory_id"]
    answer = json.dumps([{"op": "update", "id": mine, "text": "I use neovim"}, {"op": "delete", "id": bobs},
                         {"op": "add", "text": "I write Go"}])
    monkeypatch.setattr("contextgw.models.llm.chat", lambda *a, **k: f"```json\n{answer}\n```")
    ctx.memory = LlmMemory(ctx.cfg)
    out = ctx.remember(ALICE, {"messages": "I switched to neovim and I write Go"})["memories"]
    assert [(m["op"], m["content"]) for m in out] == [("update", "I use neovim"), ("add", "I write Go")]
    assert contents(ctx.recall(BOB, {})) == ["I use emacs"]  # an id outside the caller's memories is ignored


def test_user_scope_shares_memories_across_the_users_agents(cfg):
    ctx = Context(replace(cfg, memory_scope="user"), open_store(cfg))
    ctx.remember(ALICE, {"messages": "I am vegetarian"})
    assert contents(ctx.recall(ALICE_ELSEWHERE, {})) == ["I am vegetarian"]
    assert ctx.recall(BOB, {})["results"] == [] and ctx.recall(DEV, {})["results"] == []


def test_expired_memories_are_forgotten(cfg):
    ctx = Context(replace(cfg, memory_ttl_days=30), open_store(cfg))
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    [old] = ctx.store.chunks(["_memory"], [])
    old.metadata["last_updated"] = "2020-01-01T00:00:00Z"
    ctx.store.upsert([old])
    ctx.remember(ALICE, {"messages": "I moved to Porto"})
    assert contents(ctx.recall(ALICE, {})) == ["I moved to Porto"]
    assert len(ctx.store.chunks(["_memory"], [])) == 1


def test_importance_lifts_a_memory(ctx, monkeypatch):
    answer = json.dumps([{"op": "add", "text": "I like tea", "importance": 0.1},
                         {"op": "add", "text": "I like coffee", "importance": 1.0}])
    monkeypatch.setattr("contextgw.models.llm.chat", lambda *a, **k: answer)
    ctx.memory = LlmMemory(ctx.cfg)
    ctx.remember(ALICE, {"messages": "I like tea, but coffee matters more"})
    assert contents(ctx.recall(ALICE, {"query": "like"}))[0] == "I like coffee"

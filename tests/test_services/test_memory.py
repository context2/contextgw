# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Memory: owned by the exact agent and user pair, deduplicated, recalled into augment, and forgettable."""
import json
from dataclasses import replace
from datetime import UTC, datetime

import pytest

from contextgw.core.model import ISO, ContextgwError, Principal
from contextgw.db.crud import open_store
from contextgw.providers.cache import open_cache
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


def test_worth_keeping_gate():
    from contextgw.providers.memory import worth
    assert worth("I deploy with canary releases") and worth("My team owns the billing service")
    for text in ("hello", "thanks!", "what is my deploy strategy?", "write a poem about my cat",
                 "my password: hunter2hunter2", "ok", "the sky is blue today"):
        assert not worth(text)


def test_strength_decays_by_half_life_and_recalls_reinforce():
    from contextgw.providers.memory import faded, strength
    now = datetime(2026, 6, 1, tzinfo=UTC)
    fresh = {"importance": 0.8, "last_updated": "2026-06-01T00:00:00Z"}
    month = {"importance": 0.8, "last_updated": "2026-05-02T00:00:00Z"}
    assert strength(fresh, now, 30) == pytest.approx(0.8)
    assert strength(month, now, 30) == pytest.approx(0.4, rel=0.01)
    assert strength({**month, "hits": 5}, now, 30) > strength(month, now, 30)
    assert strength({**month, "accessed": "2026-06-01T00:00:00Z"}, now, 30) == pytest.approx(0.8)
    assert strength(month, now, 0) == 0.8 and not faded(month, now, 0)  # decay off
    ancient = {"importance": 0.5, "last_updated": "2020-01-01T00:00:00Z"}
    assert faded(ancient, now, 30) and not faded({**ancient, "importance": 0.95}, now, 30)


def test_auto_capture_keeps_only_what_is_worth_keeping(cfg):
    ctx = Context(replace(cfg, memory_capture="auto"), open_store(cfg))
    for said in ("hello there friend", "how do I deploy?", "I prefer canary deployments"):
        ctx.augment(ALICE, {"messages": [{"role": "user", "content": said}]})
    assert contents(ctx.recall(ALICE, {})) == ["I prefer canary deployments"]
    plain = Context(cfg, open_store(cfg))  # explicit mode captures nothing by itself
    plain.augment(BOB, {"messages": [{"role": "user", "content": "I prefer canary deployments"}]})
    assert plain.recall(BOB, {})["results"] == []


def test_min_importance_drops_minor_memories(cfg, monkeypatch):
    ctx = Context(replace(cfg, memory_min_importance=0.4), open_store(cfg))
    answer = json.dumps([{"op": "add", "text": "I like tea", "importance": 0.1},
                         {"op": "add", "text": "I run production", "importance": 0.8}])
    monkeypatch.setattr("contextgw.models.llm.chat", lambda *a, **k: answer)
    ctx.memory = LlmMemory(ctx.cfg)
    ctx.remember(ALICE, {"messages": "I like tea and I run production"})
    assert contents(ctx.recall(ALICE, {})) == ["I run production"]


def test_unused_memories_fade_and_recalled_ones_are_reinforced(cfg):
    ctx = Context(replace(cfg, memory_half_life_days=30), open_store(cfg))
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    ctx.remember(ALICE, {"messages": "I deploy with canary releases"})
    old = {c.text: c for c in ctx.store.chunks(["_memory"], [])}
    for chunk in old.values():
        chunk.metadata["last_updated"] = "2020-01-01T00:00:00Z"
    old["I deploy with canary releases"].metadata["accessed"] = datetime.now(UTC).strftime(ISO)
    ctx.store.upsert(list(old.values()))
    assert contents(ctx.recall(ALICE, {"query": "canary"})) == ["I deploy with canary releases"]
    [kept] = ctx.store.chunks(["_memory"], [])  # Lisbon faded away
    assert kept.text == "I deploy with canary releases" and kept.metadata["hits"] == 1


def test_important_memories_never_fade(cfg, monkeypatch):
    ctx = Context(replace(cfg, memory_half_life_days=30), open_store(cfg))
    monkeypatch.setattr("contextgw.models.llm.chat", lambda *a, **k: json.dumps(
        [{"op": "add", "text": "I am allergic to penicillin", "importance": 1}]))
    ctx.memory = LlmMemory(ctx.cfg)
    ctx.remember(ALICE, {"messages": "I am allergic to penicillin"})
    [chunk] = ctx.store.chunks(["_memory"], [])
    chunk.metadata["last_updated"] = "2000-01-01T00:00:00Z"
    ctx.store.upsert([chunk])
    assert contents(ctx.recall(ALICE, {})) == ["I am allergic to penicillin"]


def test_recall_is_cached_until_a_memory_changes(cfg):
    ctx = Context(cfg, open_store(cfg))
    ctx.cache = open_cache(None, 60)
    ctx.remember(ALICE, {"messages": "I use vim"})
    assert contents(ctx.recall(ALICE, {})) == ["I use vim"]
    ctx.store.delete_document("_memory", ctx.store.chunks(["_memory"], [])[0].document_id)  # behind the cache's back
    assert contents(ctx.recall(ALICE, {})) == ["I use vim"]  # served from the cache
    ctx.forget(ALICE, {})
    ctx.remember(ALICE, {"messages": "I use emacs"})
    assert contents(ctx.recall(ALICE, {})) == ["I use emacs"]

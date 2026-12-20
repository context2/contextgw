# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""A golden set for memory: what the gate keeps and drops, and whether recall finds the memory a question is about."""
import pytest

from contextgw.core.model import Principal
from contextgw.db.crud import open_store
from contextgw.providers.memory import worth
from contextgw.services.context import Context

KEEP = [
    "I deploy with canary releases", "My team owns the billing service", "I prefer dark mode in every editor",
    "I live in Lisbon and work remotely", "We use PostgreSQL for everything", "My manager is Priya",
    "I am allergic to penicillin", "Our on-call rotation changes every Monday", "I work at Acme as a platform engineer",
    "I always review pull requests before lunch", "My favourite editor is neovim", "We deploy to Frankfurt first",
]
DROP = [
    "hello", "thanks!", "ok", "what is the weather today?", "how do I deploy with canary releases?",
    "write a poem about my cat", "show me the billing dashboard", "explain how the cache works",
    "my password: hunter2hunter2", "the api_key = sk-abcdefghijklmnop123456", "the sky is blue today",
    "yes", "good morning", "can you summarise this document for me?", "run the nightly build",
]
MEMORIES = {
    "deploy": "I deploy with canary releases on Fridays", "billing": "My team owns the billing service",
    "editor": "My favourite editor is neovim", "home": "I live in Lisbon and work remotely",
    "database": "We use PostgreSQL for everything", "manager": "My manager is Priya",
    "health": "I am allergic to penicillin", "oncall": "Our on-call rotation changes every Monday",
}
QUESTIONS = [
    ("how do canary deployments go", "deploy"), ("who owns billing", "billing"),
    ("which editor does the user like", "editor"),
    ("where does the user live", "home"), ("what database do we use", "database"), ("who is my manager", "manager"),
    ("any allergies", "health"), ("when does on-call change", "oncall"),
]
ALICE = Principal("dev-assistant", "alice", ("group:engineering",))


def test_the_gate_keeps_what_is_about_the_user_and_drops_the_rest():
    kept = sum(worth(text) for text in KEEP) / len(KEEP)
    dropped = sum(not worth(text) for text in DROP) / len(DROP)
    assert kept >= 0.9, [t for t in KEEP if not worth(t)]
    assert dropped >= 0.95, [t for t in DROP if worth(t)]


@pytest.mark.parametrize("secret", ["my password: hunter2hunter2", "the api_key = sk-abcdefghijklmnop123456",
                                    "I use token=ghp_abcdefghijklmnopqrstu"])
def test_the_gate_never_keeps_a_secret(secret):
    assert not worth(secret)


def test_recall_finds_the_memory_a_question_is_about(cfg):
    ctx = Context(cfg, open_store(cfg))
    ids = {key: ctx.remember(ALICE, {"messages": text})["memories"][0]["memory_id"] for key, text in MEMORIES.items()}
    first = [ctx.recall(ALICE, {"query": q, "top_k": 3})["results"] for q, _ in QUESTIONS]
    top1 = sum(bool(r) and r[0]["chunk_id"] == ids[key] for r, (_, key) in zip(first, QUESTIONS, strict=True))
    top3 = sum(any(x["chunk_id"] == ids[key] for x in r) for r, (_, key) in zip(first, QUESTIONS, strict=True))
    assert top3 / len(QUESTIONS) >= 0.85 and top1 / len(QUESTIONS) >= 0.75, (top1, top3)

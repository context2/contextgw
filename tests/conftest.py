# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import hashlib
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cx.core import config
from cx.core.model import Principal
from cx.db.crud import SqliteStore, terms
from cx.gateway.main import build_app
from cx.guardrails import identity as security
from cx.services.context import Context
from cx.services.ingest.pipeline import sync

ROOT = Path(__file__).resolve().parents[1]

DEV = Principal("dev-assistant", None, ("group:engineering",))
SECURITY = Principal("sec-assistant", None, ("group:engineering", "group:security"))
OUTSIDER = Principal("random-bot")


@pytest.fixture
def cfg(tmp_path):
    keys = tmp_path / "keys"
    security.ensure_dev_keys(keys)
    base = config.load(ROOT / "cx.yaml")
    return replace(base, jwks=str(keys / "jwks.json"), db=str(tmp_path / "cx.db"),
                   audit=str(tmp_path / "audit.jsonl"), embedder=None)  # tests opt into models explicitly


@pytest.fixture
def token(cfg):
    def make(sub, **kw):
        kw.setdefault("aud", cfg.audience)
        kw.setdefault("iss", cfg.issuer)
        return security.mint(Path(cfg.jwks).parent, sub, **kw)
    return make


@pytest.fixture
def auth(token):
    return lambda sub, **kw: {"Authorization": f"Bearer {token(sub, **kw)}"}


@pytest.fixture
def ctx(cfg):
    store = SqliteStore(cfg.db)
    sync(store, cfg)
    return Context(cfg, store)


@pytest.fixture
def client(cfg):
    with TestClient(build_app(cfg)) as c:
        yield c


class HashEmbedder:
    """Deterministic bag-of-words embedder: fast, offline, good enough to test the plumbing."""

    model_id, dimensions = "hash-64", 64

    def embed(self, texts):
        out = []
        for text in texts:
            v = [0.0] * self.dimensions
            for t in terms(text):
                v[int(hashlib.md5(t.encode()).hexdigest(), 16) % self.dimensions] += 1.0
            out.append(v)
        return out

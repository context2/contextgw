# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Security fixtures: a `Context` with two tenant spaces next to the sample ones."""
import base64
import json
import time
from dataclasses import replace
from pathlib import Path

import pytest
from jwt.algorithms import RSAAlgorithm

from contextgw.core.config import Space
from contextgw.core.model import Principal
from contextgw.db.crud import open_store
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync

from ..conftest import HashEmbedder

ACME = Principal("acme-bot", None, ("group:tenant-acme",))
GLOBEX = Principal("globex-bot", None, ("group:tenant-globex",))
TENANTS = {"acme": Space("acme", "Acme", read=["group:tenant-acme"], write=["group:tenant-acme"]),
           "globex": Space("globex", "Globex", read=["group:tenant-globex"], write=["group:tenant-globex"])}


def make_context(cfg, **changes) -> Context:
    """A fresh store each call: the schema and collection of `cfg`, emptied first."""
    cfg = replace(cfg, spaces={**cfg.spaces, **TENANTS}, **changes)
    store = open_store(cfg, HashEmbedder.dimensions)
    if hasattr(store, "reset"):
        store.reset()
    else:
        with store.engine.begin() as conn:
            conn.exec_driver_sql("TRUNCATE contextgw_content, contextgw_members, contextgw_access")
        if store.index.ready:
            store.index.drop()
        store = open_store(cfg, HashEmbedder.dimensions)
    sync(store, cfg, HashEmbedder())
    return Context(cfg, store, HashEmbedder())


@pytest.fixture
def sctx(cfg):
    """A security-test context with vector and hybrid search switched on."""
    return make_context(cfg)


@pytest.fixture
def claims_token(cfg):
    """Sign any claims with the configured development key, so each claim can be tested on its own."""
    pem = (Path(cfg.jwks).parent / "private.pem").read_bytes()

    def make(drop: tuple[str, ...] = (), headers: dict | None = None, **claims) -> str:
        now = int(time.time())
        body = {"sub": "dev-assistant", "aud": cfg.audience, "iss": cfg.issuer, "iat": now, "exp": now + 600,
                **claims}
        for key in drop:
            body.pop(key, None)
        return sign(pem, body, {"alg": "RS256", "typ": "JWT", "kid": "dev", **(headers or {})})

    return make


def b64(data: dict | bytes) -> str:
    raw = data if isinstance(data, bytes) else json.dumps(data).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def sign(pem: bytes, claims: dict, header: dict) -> str:
    """RS256 over any claims, even ones PyJWT refuses to encode (a list `iss`), to test the verifier alone."""
    signing_input = f"{b64(header)}.{b64(claims)}"
    key = RSAAlgorithm(RSAAlgorithm.SHA256).prepare_key(pem)
    return f"{signing_input}.{b64(RSAAlgorithm(RSAAlgorithm.SHA256).sign(signing_input.encode(), key))}"


def audit_lines(ctx: Context) -> list[dict]:
    return [json.loads(line) for line in Path(ctx.cfg.audit).read_text().splitlines()]

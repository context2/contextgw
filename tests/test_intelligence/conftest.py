# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import Principal
from contextgw.db.crud import open_store
from contextgw.gateway.main import build_app
from contextgw.intelligence.provider import TypesafeProvider
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync

DEV = Principal("dev-assistant", None, ("group:engineering",))
OUTSIDER = Principal("random-bot")
ADMIN = Principal("ops-bot", None, role="admin")


@pytest.fixture
def icfg(cfg):
    return replace(cfg, intelligence_enabled=True, intelligence_cache_ttl=0)


@pytest.fixture
def ictx(icfg):
    store = open_store(icfg)
    sync(store, icfg)
    return Context(icfg, store)


def context(cfg) -> Context:
    """The sample gateway on `cfg`, synced from its folders."""
    store = open_store(cfg)
    sync(store, cfg)
    return Context(cfg, store)


@pytest.fixture
def iclient(icfg):
    with TestClient(build_app(icfg)) as c:
        yield c


def typesafe(handler, **options) -> TypesafeProvider:
    """A Typesafe provider whose HTTP calls go to `handler` instead of the network; sleeps are not slept."""
    return TypesafeProvider("test-key", transport=httpx.MockTransport(handler), sleep=lambda s: None, **options)


def reply(answers: dict, tokens: int = 10) -> httpx.Response:
    return httpx.Response(200, json={"model": "jev-1.16.0", "answers": answers,
                                     "usage": {"input_tokens": tokens, "output_tokens": 0}})


def asked(request: httpx.Request) -> dict:
    return json.loads(request.content)

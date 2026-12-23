# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import time
from dataclasses import replace

import jwt
import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import Org, Principal
from contextgw.db.crud import open_store
from contextgw.gateway.main import build_app
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync

SECRET = "a-shared-secret-of-at-least-32-characters"
ISSUER = "control.test"
AUDIENCE = "contextgw-control"


def person(name: str, org: str | None, role: str | None = None, groups: tuple = ()) -> Principal:
    return Principal(name, None, groups, role=role, org=org)


ACME = person("acme-bot", "acme")
ACME_ADMIN = person("acme-admin", "acme", "admin")
EU = person("eu-bot", "acme-eu")
GLOBEX = person("globex-bot", "globex")
GLOBEX_ADMIN = person("globex-admin", "globex", "admin")
PLAIN_ADMIN = person("ops-bot", None, "admin")


@pytest.fixture
def tcfg(cfg):
    return customers(cfg)


def customers(cfg):
    """The sample gateway with three customers: acme (and acme-eu inside it) and globex, a space each."""
    orgs = {**cfg.orgs, "acme": Org("acme", "Acme"), "acme-eu": Org("acme-eu", "Acme EU", parent="acme"),
            "globex": Org("globex", "Globex")}
    base = cfg.spaces["company"]
    spaces = {**cfg.spaces, **{f"{o}-wiki": replace(base, space_id=f"{o}-wiki", name=o, org=o, read=["*"])
                               for o in ("acme", "acme-eu", "globex")}}
    return replace(cfg, orgs=orgs, spaces=spaces, control_issuer=ISSUER, control_secret=SECRET,
                   control_meter_flush=1)


def context(cfg) -> Context:
    store = open_store(cfg)
    sync(store, cfg)
    return Context(cfg, store)


@pytest.fixture
def tctx(tcfg):
    return context(tcfg)


@pytest.fixture
def connected(tctx):
    """The sample gateway once a control plane has connected."""
    tctx.tenancy.connect("test plane", None)
    return tctx


def control_token(**claims) -> str:
    now = int(time.time())
    body = {"iss": ISSUER, "aud": AUDIENCE, "sub": "control-plane", "iat": now, "exp": now + 120,
            "scope": "control", **claims}
    return jwt.encode({k: v for k, v in body.items() if v is not None}, SECRET, "HS256")


def agent_headers(cfg, sub: str, org: str | None = None, **claims) -> dict:
    """An Authorization header for an agent token issued here, bound to an organization."""
    from pathlib import Path

    from contextgw.guardrails import identity
    token = identity.mint(Path(cfg.jwks).parent, sub, aud=cfg.audience, iss=cfg.issuer, org=org, **claims)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def plane(tcfg):
    """A client for the control API, with a valid token on every call."""
    with TestClient(build_app(tcfg)) as c:
        c.headers["Authorization"] = f"Bearer {control_token()}"
        yield c


@pytest.fixture
def tclient(tcfg):
    """A client for the sample gateway with its three customers."""
    with TestClient(build_app(tcfg)) as c:
        yield c

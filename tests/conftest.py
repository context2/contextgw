# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import hashlib
import json
import os
import socket
import threading
import time
from contextlib import nullcontext
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from contextgw.core import config
from contextgw.core.model import Principal
from contextgw.db.crud import open_store, terms
from contextgw.gateway.main import build_app
from contextgw.guardrails import identity as security
from contextgw.providers import resilience
from contextgw.providers.resilience import Breaker
from contextgw.providers.sql import ENGINES, engine, scratch
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync

ROOT = Path(__file__).resolve().parents[1]

DEV = Principal("dev-assistant", None, ("group:engineering",))
SECURITY = Principal("sec-assistant", None, ("group:engineering", "group:security"))
OUTSIDER = Principal("random-bot")


DSN = os.environ.get("DB_DSN", "postgresql://contextgw:contextgw@localhost:5432/contextgw")


def reachable(url: str, default_port: int) -> bool:
    parsed = urlsplit(url if "//" in url else f"//{url}")
    try:
        with socket.create_connection((parsed.hostname or "localhost", parsed.port or default_port), timeout=0.5):
            return True
    except OSError:
        return False


@pytest.fixture(scope="session")
def services_up():
    """PostgreSQL answers; in CI its absence fails the run, elsewhere the tests that need it skip."""
    up = reachable(DSN, 5432)
    if not up and os.environ.get("CI"):
        pytest.fail("PostgreSQL with pgvector must be running in CI")
    return up


@pytest.fixture
def pg_dsn():
    """A throwaway schema on the PostgreSQL the tests are pointed at, for what needs PostgreSQL but no vectors."""
    if not reachable(DSN, 5432):
        pytest.skip("needs PostgreSQL: set DB_DSN")
    name = f"contextgw_tokens_{uuid4().hex[:12]}"
    admin = engine(DSN)
    with admin.begin() as conn:
        conn.exec_driver_sql(f'CREATE SCHEMA "{name}"')
    dsn = f"{DSN}{'&' if '?' in DSN else '?'}options=-csearch_path%3D{name}"
    yield dsn
    if used := ENGINES.pop(dsn, None):
        used.dispose()
    with admin.begin() as conn:
        conn.exec_driver_sql(f'DROP SCHEMA "{name}" CASCADE')


@pytest.fixture(scope="session")
def in_memory(services_up):
    """Without PostgreSQL (or with CX_TEST_STORE=memory) the tests run on the in-process store."""
    return os.environ.get("CX_TEST_STORE") == "memory" or not services_up


@pytest.fixture
def needs_services(in_memory):
    """For tests about PostgreSQL itself: they skip on the in-process store."""
    if in_memory:
        pytest.skip("needs PostgreSQL with pgvector: run `make test-local`, or start it and set DB_DSN")


@pytest.fixture
def cfg(tmp_path, in_memory):
    """The sample configuration on a throwaway PostgreSQL schema, or the in-process store."""
    keys = tmp_path / "keys"
    security.ensure_dev_keys(keys)
    base = replace(config.load(ROOT / "tests" / "sample_values.yaml"), console_files_root=str(ROOT))
    with (nullcontext(replace(base, dsn=f"memory://{uuid4().hex}")) if in_memory
          else scratch(replace(base, dsn=DSN))) as isolated:
        yield replace(isolated, jwks=str(keys / "jwks.json"), audit=str(tmp_path / "audit.jsonl"),
                      embedder=None, reranker=None, tokenizer="chars",  # tests opt into models explicitly
                      startup_sync="wait",
                      rate_store=None, cache_store=None,  # in process unless a test opts into Valkey
                      cache_enabled=False,  # reads are computed each time unless a test opts into the read cache
                      memory_on_flag="store",  # tests opt into rejection
                      console_spaces_file=str(tmp_path / "console.yaml"),  # never the repository's .contextgw
                      console_uploads_dir=str(tmp_path / "uploads"))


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
    store = open_store(cfg)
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


# HTTP stand-ins for providers (identity providers, sources, OPA, LLM upstreams)

class Stub:
    """A local HTTP source: `routes[path]` returns (status, headers, body) or is a list consumed one reply per call."""

    def __init__(self):
        self.routes: dict = {}
        self.seen: list[tuple[str, dict]] = []
        self.delay = 0.0
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def _serve(self):
                stub.seen.append((self.path, {k.lower(): v for k, v in self.headers.items()}))
                if n := int(self.headers.get("Content-Length") or 0):
                    self.rfile.read(n)
                time.sleep(stub.delay)
                route = stub.routes.get(self.path.split("?")[0], (404, {}, b"{}"))
                status, headers, body = route.pop(0) if isinstance(route, list) else route
                self.send_response(status)
                for k, v in headers.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())

            do_GET = do_POST = _serve

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def hits(self, path: str) -> int:
        return sum(1 for p, _ in self.seen if p.split("?")[0] == path)


@pytest.fixture
def stub():
    s = Stub()
    yield s
    s.server.shutdown()


@pytest.fixture
def other():
    s = Stub()
    yield s
    s.server.shutdown()


@pytest.fixture(autouse=True)
def fresh_modules():
    """Each test looks up installed modules again, so one test's fakes never show in another's listing."""
    from contextgw.extensions import marketplace
    marketplace.forget()
    yield
    marketplace.forget()


@pytest.fixture(autouse=True)
def fresh_breaker(monkeypatch):
    """Each test gets its own breaker, and backoff sleeps are recorded instead of slept."""
    waits: list[float] = []
    monkeypatch.setattr(resilience, "BREAKER", Breaker())
    monkeypatch.setattr(resilience, "sleep", waits.append)
    return waits


@pytest.fixture
def provider():
    """An OpenID Connect provider the gateway can sign people in with."""
    from contextgw.guardrails import identity

    from .oidc_stub import Provider
    identity.metadata.cache_clear()  # another provider may have had this port, with other keys
    identity._jwks_client.cache_clear()
    p = Provider()
    yield p
    p.close()


@pytest.fixture
def spec(provider):
    """`identity.sso` for that provider."""
    return {"enabled": True, "issuer": provider.url, "client_id": "console", "client_secret": "s3cret",
            "redirect_uri": "http://testserver/console/callback"}

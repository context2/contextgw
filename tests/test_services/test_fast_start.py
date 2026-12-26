# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""A restart reaches ready fast: built-in plugins skip the distribution scan, growing collections load on first use."""
import logging
import socket
import threading
import time

import sqlalchemy as sa
from fastapi.testclient import TestClient

from contextgw.core import plugins
from contextgw.db.crud import open_store
from contextgw.gateway.main import build_app
from contextgw.intelligence.store import DEFERRED, DecisionStore
from contextgw.providers.sql import create_missing
from contextgw.services.context import Context
from contextgw.tenancy.meter import Meter


class Counting:
    """A backend or key store that counts each collection it reads, slowly, so concurrent first uses overlap."""

    def __init__(self, rows: dict | None = None, delay: float = 0.0):
        self.rows, self.delay, self.reads = rows or {}, delay, []
        self.lock = threading.Lock()

    def load(self, name: str) -> dict:
        with self.lock:
            self.reads.append(name)
        time.sleep(self.delay)
        return dict(self.rows.get(name, {}))

    def put(self, name: str, entries: dict) -> None:
        self.rows.setdefault(name, {}).update(entries)


def at_once(n: int, call) -> list:
    """`call()` from n threads released together; what each returned."""
    start, out = threading.Barrier(n), [None] * n

    def run(i: int) -> None:
        start.wait()
        out[i] = call()
    threads = [threading.Thread(target=run, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(10)
    return out


def test_a_built_in_plugin_never_scans_the_installed_distributions(monkeypatch):
    scans = []
    monkeypatch.setattr(plugins.importlib.metadata, "entry_points", lambda **kw: scans.append(kw) or [])
    assert type(plugins.load("guardrail", "secrets-redaction")).__name__ == "SecretsRedaction"
    assert type(plugins.load("chunker", {"type": "headings"})).__name__ == "HeadingChunker"
    assert scans == []
    plugins.load("connector", {"type": "contextgw.providers.files:FilesConnector", "path": "."})
    assert scans == [{"group": "contextgw.plugins", "name": "connector.contextgw.providers.files:FilesConnector"}]


def test_building_the_context_scans_no_distributions_and_times_each_step(cfg, monkeypatch, caplog):
    def scanned(**kw):
        raise AssertionError(f"scanned the distributions for {kw}")
    monkeypatch.setattr(plugins.importlib.metadata, "entry_points", scanned)
    caplog.set_level(logging.INFO, logger="contextgw")
    Context(cfg, open_store(cfg))
    steps = [r.getMessage() for r in caplog.records if r.getMessage().startswith("startup: context ")]
    names = [message.removeprefix("startup: context ").rsplit(" ", 1)[0] for message in steps]
    assert names == ["pipeline", "policy and guardrails", "tokenizer", "reranker, rewriter and memory", "tenancy",
                     "intelligence", "limits, caches and audit folder"]
    assert all(message.endswith("s") for message in steps)


def test_decision_collections_load_once_on_first_use():
    backend = Counting({"FINGERPRINTS": {"s/d": {"space_id": "s"}}})
    store = DecisionStore(backend)
    assert sorted(backend.reads) == ["FEATURES", "POLICIES"]  # what the engine needs to start
    assert store.fingerprints() == [{"space_id": "s"}]
    assert store.fingerprints("s") == [{"space_id": "s"}]
    assert backend.reads.count("FINGERPRINTS") == 1
    store.note_retrieved("s", {"d"})
    assert store.retrieved("s", "d")["count"] == 1 and backend.reads.count("RETRIEVALS") == 1


def test_concurrent_first_uses_load_a_collection_once():
    backend = Counting(delay=0.2)
    store = DecisionStore(backend)
    seen = at_once(8, lambda: store.gaps(5))
    assert seen == [[]] * 8 and backend.reads.count("GAPS") == 1


def test_preload_reads_every_deferred_collection_once():
    backend = Counting()
    store = DecisionStore(backend)
    store.preload()
    store.preload()
    assert sorted(backend.reads) == sorted(["FEATURES", "POLICIES", *DEFERRED.values()])


def test_usage_counters_are_restored_on_first_use_and_once():
    node = socket.gethostname()
    keys = Counting({"USAGE": {"k": {"org": "acme", "day": "2000-01-01", "node": node, "counts": {"requests": 4}}}},
                    delay=0.2)
    meter = Meter(keys, 60)
    assert keys.reads == []  # starting reads none of the saved rows
    at_once(6, lambda: meter.used("acme", "requests"))
    assert keys.reads == ["USAGE"]
    assert meter.own[("acme", "2000-01-01")]["requests"] == 4  # this replica carries on from its saved counts


def test_tables_are_created_only_when_one_is_missing():
    class Meta(sa.MetaData):
        created = 0

        def create_all(self, bind=None, **kw):
            Meta.created += 1

    class Engine:
        def __init__(self, found):
            self.found, self.sql = found, []

        def connect(self):
            engine = self

            class Conn:
                def __enter__(self):
                    return self

                def __exit__(self, *exc):
                    return False

                def exec_driver_sql(self, sql):
                    engine.sql.append(sql)
                    return type("Row", (), {"one": lambda _: engine.found})()
            return Conn()

    meta = Meta()
    sa.Table("A_ONE", meta, sa.Column("K", sa.Text, primary_key=True))
    sa.Table("B_TWO", meta, sa.Column("K", sa.Text, primary_key=True))
    every = Engine(("A_ONE", "B_TWO"))
    create_missing(meta, every)
    assert Meta.created == 0 and every.sql == ["SELECT to_regclass('\"A_ONE\"'), to_regclass('\"B_TWO\"')"]
    create_missing(meta, Engine(("A_ONE", None)))
    assert Meta.created == 1


def test_deferred_loads_run_in_the_background_once_serving(cfg, caplog):
    caplog.set_level(logging.INFO, logger="contextgw")
    with TestClient(build_app(cfg)) as c:
        assert c.get("/cx/v1/health/live").status_code == 200
        for _ in range(100):
            if "startup: deferred loads" in caplog.text:
                break
            time.sleep(0.05)
    assert "startup: deferred loads" in caplog.text

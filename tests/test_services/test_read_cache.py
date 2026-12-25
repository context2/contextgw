# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Cached reads: kept until a write to their topic, separate per caller, and never failing when Valkey is down."""
import os
import threading
import time
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import Principal
from contextgw.gateway.main import build_app
from contextgw.providers import read_cache
from contextgw.providers.read_cache import ReadCache, principal

from ..conftest import DEV, SECURITY


def counter():
    calls = []

    def make():
        calls.append(1)
        return {"n": len(calls)}
    return calls, make


def test_a_second_read_is_served_from_the_cache():
    reads, (calls, make) = ReadCache(enabled=True), counter()
    assert reads.cached(("spaces",), ("status",), make, 30) == {"n": 1}
    assert reads.cached(("spaces",), ("status",), make, 30) == {"n": 1}
    assert len(calls) == 1


def test_off_or_a_zero_ttl_computes_every_time():
    calls, make = counter()
    ReadCache(enabled=False).cached(("spaces",), ("status",), make, 30)
    ReadCache(enabled=False).cached(("spaces",), ("status",), make, 30)
    ReadCache(enabled=True, ttls={"status": 0}).cached(("spaces",), ("status",), make, 30)
    assert len(calls) == 3


def test_a_write_to_a_topic_drops_every_answer_under_it():
    reads, (_, make) = ReadCache(enabled=True), counter()
    reads.cached(("spaces", "documents"), ("status",), make, 30)
    reads.cached(("users",), ("users",), make, 30)
    reads.bump("documents")
    assert reads.cached(("spaces", "documents"), ("status",), make, 30) == {"n": 3}
    assert reads.cached(("users",), ("users",), make, 30) == {"n": 2}  # another topic is untouched


def test_an_answer_computed_across_a_write_is_not_kept():
    reads, calls = ReadCache(enabled=True), []

    def slow():
        calls.append(1)
        if len(calls) == 1:
            reads.bump("spaces")  # a write lands while the first read is still computing
        return {"n": len(calls)}

    reads.cached(("spaces",), ("status",), slow, 30)
    assert reads.cached(("spaces",), ("status",), slow, 30) == {"n": 2}


def test_each_caller_has_its_own_answer():
    reads = ReadCache(enabled=True)
    for p in (DEV, SECURITY):
        reads.cached(("spaces",), ("status", principal(p)), lambda p=p: {"who": p.agent}, 30)
    assert reads.cached(("spaces",), ("status", principal(DEV)), dict, 30) == {"who": "dev-assistant"}
    assert reads.cached(("spaces",), ("status", principal(SECURITY)), dict, 30) == {"who": "sec-assistant"}


def test_the_caller_key_covers_organization_role_groups_and_scopes():
    base = Principal("bot", None, ("group:a",))
    others = [replace(base, org="acme"), replace(base, role="admin"), replace(base, groups=("group:b",)),
              replace(base, scopes=("cx:search",)), replace(base, user="ada")]
    assert len({principal(p) for p in [base, *others]}) == 6
    assert principal(replace(base, groups=("group:b", "group:a"))) == principal(replace(base, groups=("group:a",
                                                                                                       "group:b")))


def test_a_changed_answer_is_never_shared_with_the_caller_that_changes_it():
    reads, (_, make) = ReadCache(enabled=True), counter()
    first = reads.cached(("spaces",), ("status",), make, 30)
    first["n"] = 99  # a caller adding to what it got (a request id) changes nothing kept
    assert reads.cached(("spaces",), ("status",), make, 30) == {"n": 1}


def test_identical_misses_at_once_compute_once():
    reads, calls, gate = ReadCache(enabled=True), [], threading.Event()

    def slow():
        calls.append(1)
        gate.wait(2)
        return {"n": len(calls)}

    found = []
    threads = [threading.Thread(target=lambda: found.append(reads.cached(("spaces",), ("status",), slow, 30)))
               for _ in range(5)]
    for t in threads:
        t.start()
    time.sleep(0.2)
    gate.set()
    for t in threads:
        t.join()
    assert len(calls) == 1 and found == [{"n": 1}] * 5


def test_an_error_is_never_kept():
    reads = ReadCache(enabled=True)

    def broken():
        raise ValueError("store down")

    with pytest.raises(ValueError):
        reads.cached(("spaces",), ("status",), broken, 30)
    assert reads.cached(("spaces",), ("status",), lambda: {"ok": True}, 30) == {"ok": True}


def test_a_valkey_outage_is_a_miss_and_never_an_error():
    reads, (_, make) = ReadCache("valkey://127.0.0.1:9", enabled=True), counter()
    assert reads.cached(("spaces",), ("status",), make, 30) == {"n": 1}
    reads.bump("spaces")  # refused too, without raising
    assert reads.cached(("spaces",), ("status",), make, 30)["n"] >= 1


def test_answers_in_valkey_are_shared_and_invalidated_across_replicas():
    url = os.environ.get("VALKEY_URL")
    if not url:
        pytest.skip("needs Valkey (VALKEY_URL)")
    scope = os.urandom(6).hex()
    one, two = ReadCache(url, enabled=True, scope=scope), ReadCache(url, enabled=True, scope=scope)
    calls, make = counter()
    one.cached(("orgs",), ("orgs",), make, 30)
    assert two.cached(("orgs",), ("orgs",), make, 30) == {"n": 1}  # the other replica reads it
    two.bump("orgs")
    assert one.cached(("orgs",), ("orgs",), make, 30) == {"n": 2}
    other = ReadCache(url, enabled=True, scope=os.urandom(6).hex())  # another gateway on the same Valkey
    assert other.cached(("orgs",), ("orgs",), make, 30) == {"n": 3}


def test_a_file_is_read_again_only_when_it_changes(tmp_path, monkeypatch):
    path = tmp_path / "users.json"
    path.write_text('{"a": {}}')
    reads = []
    real = type(path).read_text
    monkeypatch.setattr(type(path), "read_text", lambda self, *a, **k: reads.append(1) or real(self, *a, **k))
    assert read_cache.json_file(path) == {"a": {}}
    assert read_cache.json_file(path) == {"a": {}}
    assert len(reads) == 1
    path.write_text('{"a": {}, "b": {}}')
    assert read_cache.json_file(path) == {"a": {}, "b": {}}
    assert read_cache.json_file(path, fresh=True) == {"a": {}, "b": {}} and len(reads) == 3
    assert read_cache.json_file(tmp_path / "missing.json") == {}


def test_a_write_through_the_table_is_read_back_at_once(tmp_path):
    from contextgw.providers.users import FileTable

    table = FileTable(tmp_path / "users.json")
    table.put("u1", {"status": "pending"})
    assert table.all() == {"u1": {"status": "pending"}}
    table.update("u1", status="active")  # the same size, perhaps within the same clock tick
    assert table.all()["u1"]["status"] == "active"


def test_the_console_reads_again_after_a_change(cfg, tmp_path, auth):
    admin = auth("ops-bot", role="admin")
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html>")
    app = build_app(replace(cfg, console_enabled=True, console_path=str(dist), cache_enabled=True))
    with TestClient(app) as c:
        before = c.get("/cx/v1/admin/console/guardrails", headers=admin).json()["active"]
        chain = ["secrets-redaction"] if before != ["secrets-redaction"] else ["secrets-redaction", "pii-redaction"]
        assert c.put("/cx/v1/admin/console/guardrails", json={"guardrails": chain}, headers=admin).status_code == 200
        assert c.get("/cx/v1/admin/console/guardrails", headers=admin).json()["active"] == chain


def test_api_answers_carry_an_etag_and_a_repeat_costs_no_body(client, auth):
    headers = auth("dev-assistant", groups=["engineering"])
    first = client.get("/cx/v1/spaces", headers=headers)
    tag = first.headers["etag"]
    assert first.headers["cache-control"] == "private, no-cache" and "Authorization" in first.headers["vary"]
    again = client.get("/cx/v1/spaces", headers={**headers, "If-None-Match": tag})
    assert again.status_code == 304 and again.content == b"" and again.headers["etag"] == tag
    assert client.get("/cx/v1/spaces", headers={**headers, "If-None-Match": 'W/"other"'}).status_code == 200


def test_large_text_answers_are_compressed(client, auth):
    r = client.get("/cx/v1/spaces", headers={**auth("dev-assistant", groups=["engineering"]),
                                             "Accept-Encoding": "gzip"})
    assert r.status_code == 200
    assert r.headers.get("content-encoding") == "gzip" or len(r.content) < 1024

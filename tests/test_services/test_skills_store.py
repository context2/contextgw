# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The skill tables: numbered immutable versions, blobs apart per organization, counts and purges."""
from contextlib import suppress
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError
from contextgw.extensions.skills_store import SkillStore, digest

SCAN = {"verdict": "pass", "findings": [], "counts": {}, "rules_version": "1"}


def file(path: str, data: bytes) -> dict:
    return {"path": path, "data": data, "type": "text/plain"}


def add(store, org="acme", name="a", files=None, state="served"):
    return store.add_version(org, name, files or [file("SKILL.md", b"one")], {"name": name}, SCAN, state, {}, "user:x")


@pytest.fixture
def store(cfg):
    return SkillStore(cfg)


def test_versions_are_numbered_and_immutable(store):
    first, second = add(store), add(store, files=[file("SKILL.md", b"two")])
    assert (first["version"], second["version"]) == (1, 2)
    assert store.version("acme", "a", 1)["digest"] == first["digest"] != second["digest"]
    assert [v["version"] for v in store.versions("acme", "a")] == [1, 2]
    assert store.blob("acme", first["files"][0]["sha"]) == b"one"  # an earlier version's bytes are never changed
    assert store.skill("acme", "a")["next"] == 2


def test_the_digest_is_over_sorted_path_and_hash_lines(store):
    row = add(store, files=[file("b.txt", b"2"), file("a.txt", b"1")])
    assert row["digest"] == digest((f["path"], f["sha"]) for f in row["files"])
    assert [f["path"] for f in row["files"]] == ["a.txt", "b.txt"]


def test_blobs_are_org_scoped(store):
    row = add(store)
    sha = row["files"][0]["sha"]
    assert store.blob("acme", sha) == b"one"
    with pytest.raises(ContextgwError) as e:
        store.blob("globex", sha)
    assert e.value.code == "not_found"
    assert [s["name"] for s in store.skills("acme")] == ["a"] and store.skills("globex") == []


def test_bytes_and_count(store):
    add(store, files=[file("SKILL.md", b"12345"), file("same.txt", b"12345")])  # one distinct file, counted once
    add(store, name="b", files=[file("SKILL.md", b"1234567")])
    add(store, org="globex", name="z", files=[file("SKILL.md", b"x" * 100)])
    assert store.bytes_of("acme") == 12 and store.count_of("acme") == 2 and store.bytes_of("globex") == 100
    store.set_skill("acme", "b", state="deleted")
    assert store.count_of("acme") == 1  # a deleted skill keeps its bytes until purged, but no longer counts


def test_purge_frees_unshared_blobs(store):
    add(store, name="a", files=[file("SKILL.md", b"shared"), file("own.txt", b"mine")])
    add(store, name="b", files=[file("SKILL.md", b"shared")])
    store.purge("acme", "a")
    assert store.skill("acme", "a") is None and store.versions("acme", "a") == []
    assert store.bytes_of("acme") == 6 and store.blob("acme", store.version("acme", "b", 1)["files"][0]["sha"])
    assert store.purge_org("acme") == 1 and store.bytes_of("acme") == 0 and store.skills("acme") == []


def test_set_version_changes_a_state_only(store):
    add(store)
    store.set_version("acme", "a", 1, state="quarantined")
    assert store.version("acme", "a", 1)["state"] == "quarantined"
    with pytest.raises(ContextgwError):
        store.set_version("acme", "a", 9, state="served")


def test_file_and_postgres_tables(cfg, request):
    variants = [cfg]
    with suppress(pytest.skip.Exception):  # the PostgreSQL variant runs when DB_DSN points at a server
        variants.append(replace(cfg, token_registry="postgres", dsn=request.getfixturevalue("pg_dsn")))
    for where in variants:
        store = SkillStore(where)
        row = add(store, org="t")
        assert store.version("t", "a", 1)["digest"] == row["digest"] and store.bytes_of("t") == 3
        assert store.jobs.put_if_absent("rescan:1", {"at": 1}) and not store.jobs.put_if_absent("rescan:1", {})
        store.purge_org("t")

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Retention: old audit lines and memories go on a schedule, the chain survives, and the defaults remove nothing."""
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from typer.testing import CliRunner

from contextgw.core import config
from contextgw.db.crud import open_store
from contextgw.guardrails import audit
from contextgw.main import app
from contextgw.providers import retention
from contextgw.services.context import Context

from .test_memory import ALICE, BOB, contents

NOW = datetime(2026, 12, 19, tzinfo=UTC)


def line(days_ago: float, *spaces: str, **more) -> dict:
    return {"ts": (NOW - timedelta(days=days_ago)).isoformat(timespec="milliseconds"), "spaces": list(spaces), **more}


def write(path, records: list[dict]) -> None:
    for record in records:
        audit.append(str(path), record)


def logged(path) -> list[dict]:
    return [json.loads(text) for text in path.read_text().splitlines()]


def old_memories(ctx, *texts: str) -> None:
    """Make the memories holding `texts` look untouched since 2020."""
    chunks = [c for c in ctx.store.chunks(["_memory"], []) if c.text in texts]
    for chunk in chunks:
        chunk.metadata["last_updated"] = "2020-01-01T00:00:00Z"
    ctx.store.upsert(chunks)


def test_a_log_pruned_by_age_still_verifies(cfg):
    write(cfg.audit, [line(40, n=0), line(35, n=1), line(5, n=2), line(1, n=3)])
    assert audit.prune(cfg.audit, retention.audit_keep(replace(cfg, audit_retention_days=30), NOW)) == 2
    assert [r["n"] for r in logged(Path(cfg.audit))] == [2, 3]
    assert audit.verify(cfg.audit) == (2, None)
    audit.append(cfg.audit, {"n": 4})  # a later request chains from what is left
    assert audit.verify(cfg.audit) == (3, None)


def test_a_line_older_than_the_cutoff_in_the_middle_leaves_a_valid_chain(tmp_path):
    log = tmp_path / "audit.jsonl"
    write(log, [line(1, n=0), line(90, n=1), line(2, n=2)])
    assert audit.prune(str(log), lambda r: r["n"] != 1) == 1
    assert audit.verify(str(log)) == (2, None)


def test_lines_written_before_chaining_began_stay_first(tmp_path):
    log = tmp_path / "audit.jsonl"
    log.write_text(json.dumps({"n": 0}) + "\n" + json.dumps({"n": 1}) + "\n")
    write(log, [{"n": 2}])
    assert audit.prune(str(log), lambda r: r["n"] != 0) == 1
    assert "prev" not in logged(log)[0] and audit.verify(str(log)) == (1, None)


def test_a_dry_run_and_an_error_leave_the_log_untouched(tmp_path):
    log = tmp_path / "audit.jsonl"
    write(log, [line(90, n=0), line(1, n=1)])
    before = log.read_bytes()
    assert audit.prune(str(log), lambda r: r["n"] == 1, dry_run=True) == 1
    assert log.read_bytes() == before
    with log.open("a") as f:
        f.write("not json\n")
    before = log.read_bytes()
    with pytest.raises(ValueError, match="line 3 is not JSON"):
        audit.prune(str(log), lambda r: False)
    assert log.read_bytes() == before and not list(tmp_path.glob("*.retention"))


def test_a_log_that_grew_during_the_sweep_is_left_for_the_next_one(tmp_path):
    log = tmp_path / "audit.jsonl"
    write(log, [line(90, n=0), line(1, n=1)])

    def keep(record: dict) -> bool:
        if record["n"] == 1:  # another writer appends after the read
            write(log, [{"n": 2}])
        return record["n"] != 0

    before = log.read_bytes()
    with pytest.raises(ValueError, match="changed during the sweep"):
        audit.prune(str(log), keep)
    assert log.read_bytes().startswith(before) and not list(tmp_path.glob("*.retention"))
    assert [r["n"] for r in logged(log)] == [0, 1, 2] and audit.verify(str(log)) == (3, None)


def test_a_missing_log_has_nothing_to_prune(tmp_path):
    assert audit.prune(str(tmp_path / "none.jsonl"), lambda r: False) == 0


def test_the_longest_retention_of_the_spaces_a_line_touched_wins(cfg):
    spaces = {**cfg.spaces, "engineering": replace(cfg.spaces["engineering"], audit_retention_days=365)}
    keep = retention.audit_keep(replace(cfg, spaces=spaces, audit_retention_days=30), NOW)
    assert keep(line(100, "engineering")) and not keep(line(400, "engineering"))
    assert not keep(line(100, "handbook")) and keep(line(100, "handbook", "engineering"))  # engineering needs it
    assert not keep(line(100)) and keep(line(10))  # no space: the gateway's own days


def test_zero_keeps_a_line_for_ever_and_an_unreadable_age_is_kept(cfg):
    spaces = {**cfg.spaces, "engineering": replace(cfg.spaces["engineering"], audit_retention_days=0)}
    keep = retention.audit_keep(replace(cfg, spaces=spaces, audit_retention_days=30), NOW)
    assert keep(line(5000, "engineering")) and keep(line(5000, "handbook", "engineering"))
    assert keep({"spaces": []}) and keep({"ts": "yesterday"}) and keep({"ts": None})


def test_audit_lines_are_kept_for_seven_days_unless_set(tmp_path):
    (tmp_path / "values.yaml").write_text("")
    assert config.load(tmp_path / "values.yaml").audit_retention_days == 7
    (tmp_path / "values.yaml").write_text("storage: {audit_retention_days: 0}\n")
    assert config.load(tmp_path / "values.yaml").audit_retention_days == 0


def test_zero_removes_nothing(cfg):
    ctx = Context(replace(cfg, audit_retention_days=0), open_store(cfg))
    write(ctx.cfg.audit, [line(5000, n=0)])
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    old_memories(ctx, "I live in Lisbon")
    before = Path(ctx.cfg.audit).read_bytes()
    assert retention.sweep(ctx, now=NOW) == {"audit": 0, "memories": 0, "sessions": 0}
    assert Path(ctx.cfg.audit).read_bytes() == before
    assert contents(ctx.recall(ALICE, {})) == ["I live in Lisbon"]


def test_a_sweep_removes_old_audit_lines_and_says_so_in_the_log(cfg):
    ctx = Context(replace(cfg, audit_retention_days=30), open_store(cfg))
    write(cfg.audit, [line(40, n=0), line(1, n=1)])
    assert retention.sweep(ctx, now=NOW) == {"audit": 1, "memories": 0, "sessions": 0}
    records = logged(Path(cfg.audit))
    assert [r.get("n") for r in records[:-1]] == [1]
    assert records[-1]["op"] == "retention.sweep"
    assert records[-1]["removed"] == {"audit": 1, "memories": 0, "sessions": 0}
    assert audit.verify(cfg.audit) == (2, None)
    assert not any(retention.sweep(ctx, now=NOW).values())  # nothing removed, so nothing recorded
    assert len(logged(Path(cfg.audit))) == 2


def test_a_sweep_forgets_expired_memories_of_owners_who_never_read_again(cfg):
    ctx = Context(replace(cfg, memory_ttl_days=30), open_store(cfg))
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    ctx.remember(BOB, {"messages": "I use emacs"})
    ctx.remember(BOB, {"messages": "I deploy on fridays"})
    old_memories(ctx, "I live in Lisbon", "I use emacs")
    assert retention.sweep(ctx, dry_run=True, now=NOW)["memories"] == 2  # a dry run counts and removes nothing
    assert len(ctx.store.chunks(["_memory"], [])) == 3
    assert retention.sweep(ctx)["memories"] == 2
    assert [c.text for c in ctx.store.chunks(["_memory"], [])] == ["I deploy on fridays"]
    assert ctx.recall(ALICE, {})["results"] == []


def test_a_sweep_keeps_pinned_memories_and_fresh_ones(cfg):
    ctx = Context(replace(cfg, memory_ttl_days=30), open_store(cfg))
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    ctx.remember(ALICE, {"messages": "I deploy with canary releases"})
    old_memories(ctx, "I live in Lisbon", "I deploy with canary releases")
    ctx.memories.pin([c for c in ctx.store.chunks(["_memory"], []) if c.text == "I live in Lisbon"], True)
    assert retention.sweep(ctx)["memories"] == 1
    assert [c.text for c in ctx.store.chunks(["_memory"], [])] == ["I live in Lisbon"]


def test_a_sweep_clears_the_cached_recalls_of_the_owners_it_touched(cfg):
    ctx = Context(replace(cfg, memory_ttl_days=30, cache_ttl=60), open_store(cfg))
    ctx.remember(ALICE, {"messages": "I live in Lisbon"})
    assert contents(ctx.recall(ALICE, {})) == ["I live in Lisbon"]  # cached now
    old_memories(ctx, "I live in Lisbon")
    retention.sweep(ctx)
    assert ctx.recall(ALICE, {})["results"] == []


def test_the_sweep_does_nothing_without_a_log_or_memories(cfg):
    ctx = Context(replace(cfg, audit_retention_days=1, memory_ttl_days=1), open_store(cfg))
    assert retention.sweep(ctx, now=NOW) == {"audit": 0, "memories": 0, "sessions": 0}


YAML = "storage:\n  dsn: memory://cli\n  audit: audit.jsonl\n  audit_retention_days: 30\n"


def test_the_command_reports_and_removes(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("GATEWAY_VALUES", YAML)
    old = datetime.now(UTC) - timedelta(days=90)
    write(tmp_path / "audit.jsonl", [{"ts": old.isoformat(), "n": 0}, {"ts": datetime.now(UTC).isoformat(), "n": 1}])
    dry = CliRunner().invoke(app, ["retention", "run", "--dry-run"])
    assert dry.exit_code == 0 and json.loads(dry.output) == {"audit": 1, "memories": 0, "sessions": 0}
    assert len(logged(tmp_path / "audit.jsonl")) == 2
    done = CliRunner().invoke(app, ["retention", "run"])
    assert done.exit_code == 0 and json.loads(done.output) == {"audit": 1, "memories": 0, "sessions": 0}
    assert [r.get("n") for r in logged(tmp_path / "audit.jsonl")][:1] == [1]
    assert CliRunner().invoke(app, ["audit-verify"]).exit_code == 0


def test_the_command_exits_non_zero_on_a_log_it_cannot_read(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("GATEWAY_VALUES", YAML)
    (tmp_path / "audit.jsonl").write_text("garbage\n")
    bad = CliRunner().invoke(app, ["retention", "run"])
    assert bad.exit_code == 1 and "not JSON" in bad.output


@pytest.mark.parametrize("text, message", [
    ("storage: {audit_retention_days: -1}\n", "audit_retention_days must not be negative"),
    ("storage: {retention_interval_hours: 0}\n", "retention_interval_hours must be above 0"),
    ("spaces:\n  a: {name: A, read: ['*'], audit_retention_days: -5}\n", "spaces.a.audit_retention_days"),
])
def test_a_retention_that_would_remove_everything_is_refused(tmp_path, text, message):
    (tmp_path / "values.yaml").write_text(text)
    with pytest.raises(ValueError, match=message):
        config.load(tmp_path / "values.yaml")


def test_retention_settings_load_from_the_file(tmp_path):
    (tmp_path / "values.yaml").write_text(
        "storage: {audit_retention_days: 90, retention_interval_hours: 6}\n"
        "spaces:\n  a: {name: A, read: ['*'], audit_retention_days: 365}\n  b: {name: B, read: ['*']}\n")
    cfg = config.load(tmp_path / "values.yaml")
    assert (cfg.audit_retention_days, cfg.retention_interval_hours) == (90, 6)
    assert (cfg.spaces["a"].audit_retention_days, cfg.spaces["b"].audit_retention_days) == (365, None)

# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json

from contextgw.guardrails import audit


def write(path, n):
    for i in range(n):
        audit.append(str(path), {"n": i, "pad": "x" * (i % 37)})


def test_newest_reads_every_line_newest_first_across_blocks(tmp_path):
    log = tmp_path / "audit.jsonl"
    write(log, 500)
    found = [r["n"] for r in audit.newest(str(log), block=97)]  # many blocks, lines split across them
    assert found == list(range(499, -1, -1))


def test_newest_skips_a_line_still_being_written(tmp_path):
    log = tmp_path / "audit.jsonl"
    write(log, 3)
    with open(log, "a") as f:
        f.write('{"n": 3, "half')
    assert [r["n"] for r in audit.newest(str(log))] == [2, 1, 0]


def test_appends_keep_the_hash_chain_even_when_another_writer_appends_between(tmp_path):
    log = tmp_path / "audit.jsonl"
    write(log, 5)
    with open(log, "a") as f:  # another process: the remembered last line is stale now
        f.write(audit.seal(str(log), {"n": "other"}))
    write(log, 2)
    assert audit.verify(str(log)) == (8, None)


def test_newest_of_a_missing_or_empty_log_is_nothing(tmp_path):
    assert list(audit.newest(str(tmp_path / "none.jsonl"))) == []
    (tmp_path / "empty.jsonl").write_text("")
    assert list(audit.newest(str(tmp_path / "empty.jsonl"))) == []
    assert json.loads(audit.append(str(tmp_path / "new.jsonl"), {"a": 1}))["prev"] == audit.START

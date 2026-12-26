# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json

import pytest

from contextgw.extensions import skills_sync as sync


def entry(name, path, digest):
    return {"uri": f"skill://acme/{name}/{path}", "digest": digest, "size": 1}


def test_plan_fetches_new_and_changed_and_drops_gone():
    index = [entry("a", "SKILL.md", "sha256:1"), entry("a", "run.py", "sha256:2")]
    have = {index[0]["uri"]: "sha256:1", "skill://acme/old/SKILL.md": "sha256:9", index[1]["uri"]: "sha256:0"}
    fetch, gone = sync.plan(index, have)
    assert [f["uri"] for f in fetch] == [index[1]["uri"]]
    assert gone == ["skill://acme/old/SKILL.md"]


def test_apply_writes_updates_and_deletes_only_what_it_wrote(tmp_path):
    first = [entry("a", "SKILL.md", "sha256:1"), entry("b", "SKILL.md", "sha256:2")]
    sync.apply(tmp_path, {first[0]["uri"]: b"one", first[1]["uri"]: b"two"}, [], first)
    (tmp_path / "mine").mkdir()
    (tmp_path / "mine" / "SKILL.md").write_text("local")
    assert (tmp_path / "a" / "SKILL.md").read_bytes() == b"one"
    second = [entry("a", "SKILL.md", "sha256:3")]
    done = sync.apply(tmp_path, {second[0]["uri"]: b"uno"}, [first[1]["uri"]], second)
    assert done == {"written": 1, "removed": 1, "total": 1}
    assert (tmp_path / "a" / "SKILL.md").read_bytes() == b"uno"
    assert not (tmp_path / "b").exists()
    assert (tmp_path / "mine" / "SKILL.md").read_text() == "local"
    assert json.loads((tmp_path / sync.LOCK).read_text()) == {second[0]["uri"]: "sha256:3"}


@pytest.mark.parametrize("uri", ["skill://acme/a/../../x", "skill://acme/a", "skill://acme/../x/SKILL.md"])
def test_a_path_outside_the_skill_is_refused(tmp_path, uri):
    with pytest.raises(ValueError):
        sync.target(tmp_path, uri)

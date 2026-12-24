# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What a skill is made of: its header, and files from a browser, a zip or a Git repository."""
import json
from types import SimpleNamespace

import pytest

from contextgw.connectors.github import GitHubConnector
from contextgw.core.model import ContextgwError
from contextgw.extensions import skills_formats as fmt

from ..skills_support import b64, skill_md, zip_of

CFG = SimpleNamespace(skills_max_file_bytes=1 << 20, skills_max_version_bytes=8 << 20)


def refused(call, *args) -> str:
    with pytest.raises(ContextgwError) as e:
        call(*args)
    assert e.value.code == "invalid_request"
    return e.value.message


def test_header_requires_name_and_description():
    assert "needs a description" in refused(fmt.parse_header, "---\nname: a\n---\nbody")
    assert "needs a name" in refused(fmt.parse_header, "---\ndescription: x\n---\nbody")
    assert "needs a header" in refused(fmt.parse_header, "no header here")
    assert "not valid YAML" in refused(fmt.parse_header, "---\nname: [a\n---\nbody")
    header, body = fmt.parse_header(skill_md("a", "Does a thing."))
    assert header["name"] == "a" and header["description"] == "Does a thing." and body.startswith("# PDF forms")


def test_name_rule_matches_agent_skills():
    for good in ("a", "pdf-forms", "a1-b2", "x" * 64):
        assert fmt.NAME.match(good)
    for bad in ("", "-a", "a-", "a--b", "A", "a_b", "x" * 65, "a b"):
        assert not fmt.NAME.match(bad)
    assert "lower case" in refused(fmt.parse_header, skill_md("Bad_Name"))


def test_name_must_equal_folder(ctx):
    from contextgw.core.model import Principal
    from contextgw.extensions import skills

    admin = Principal("ops-bot", role="admin")
    with pytest.raises(ContextgwError) as e:
        skills.publish(ctx, admin, "root", "other", fmt.from_skill_md(skill_md("pdf-forms")), {}, None, {"read": ["*"],
                                                                                                       "write": []})
    assert e.value.message == "Name must match the folder name."


def test_metadata_version_and_top_level_version_alias():
    header, _ = fmt.parse_header(skill_md(extra="metadata:\n  version: 1.2.0\n  owner: ana\nlicense: MIT\n"
                                                "compatibility: Needs Python\nallowed-tools: Bash(python:*) Read\n"))
    assert header["metadata"] == {"version": "1.2.0", "owner": "ana"} and header["license"] == "MIT"
    assert header["compatibility"] == "Needs Python" and header["allowed_tools"] == "Bash(python:*) Read"
    alias, _ = fmt.parse_header(skill_md(extra="version: 3\n"))
    assert alias["metadata"] == {"version": "3"}


def test_unknown_keys_kept():
    header, _ = fmt.parse_header(skill_md(extra="run: go\n"))
    assert header["run"] == "go"


def test_zip_traversal_refused():
    for path in ("../evil.txt", "/etc/passwd", "a/../../b", "C:/x"):
        assert "not inside the skill folder" in refused(fmt.from_zip, zip_of({"SKILL.md": skill_md(), path: "x"}), CFG)


def test_zip_symlink_refused():
    data = zip_of({"SKILL.md": skill_md()}, {"link": "/home/user/.ssh"})
    assert "links" in refused(fmt.from_zip, data, CFG)


def test_zip_bomb_refused():
    zeros = zip_of({"SKILL.md": skill_md(), "zeros.txt": "0" * 900_000})
    assert "expands too much" in refused(fmt.from_zip, zeros, CFG)
    small = SimpleNamespace(skills_max_file_bytes=1000, skills_max_version_bytes=8 << 20)
    assert "larger than" in refused(fmt.from_zip, zip_of({"SKILL.md": skill_md(), "big.txt": "x" * 2000}), small)
    assert "too many" in refused(fmt.from_zip, zip_of({f"s/{i}.txt": "x" for i in range(10_100)}), CFG)


def test_zip_with_several_skills_and_one_at_the_top():
    many = fmt.from_zip(zip_of({"a/SKILL.md": skill_md("a"), "a/x.txt": "1", "b/SKILL.md": skill_md("b")}), CFG)
    assert set(many) == {"a", "b"} and {f.path for f in many["a"]} == {"SKILL.md", "x.txt"}
    top = fmt.from_zip(zip_of({"SKILL.md": skill_md(), "__MACOSX/x": "junk", ".DS_Store": "j", ".git/c": "k"}), CFG)
    assert {f.path for f in top[""]} == {"SKILL.md"}


def test_folder_paths_normalized():
    sent = [{"path": f"pdf-forms\\{p}", "data": b64(d)} for p, d in (("SKILL.md", skill_md()), ("a/./b.txt", "1"))]
    files = fmt.from_files(sent, CFG)
    assert [f.path for f in files] == ["SKILL.md", "a/b.txt"]  # the wrapping folder goes, separators are slashes
    assert "SKILL.md" in refused(fmt.from_files, [{"path": "x.txt", "data": b64("1")}], CFG)
    assert "not inside" in refused(fmt.from_files, [{"path": "../x", "data": b64("1")}], CFG)
    assert "base64" in refused(fmt.from_files, [{"path": "SKILL.md", "data": "***"}], CFG)
    deep = "/".join("d" * 3 for _ in range(10)) + "/f.txt"
    assert "too deep" in refused(fmt.from_files, [{"path": "SKILL.md", "data": b64(skill_md())},
                                                  {"path": deep, "data": b64("1")}], CFG)


def test_limits_on_files():
    big = SimpleNamespace(skills_max_file_bytes=1 << 20, skills_max_version_bytes=8 << 20)
    assert "64 KB" in refused(fmt.checked, [fmt.SkillFile("SKILL.md", b"x" * 70_000)], big)
    many = [fmt.SkillFile("SKILL.md", b"x"), *[fmt.SkillFile(f"f{i}", b"x") for i in range(200)]]
    assert "200 files" in refused(fmt.checked, many, big)


def test_digest_stable_across_order():
    a, b = fmt.SkillFile("a", b"1"), fmt.SkillFile("b", b"2")
    assert fmt.digest_of([a, b]) == fmt.digest_of([b, a]) and fmt.digest_of([a]) != fmt.digest_of([a, b])
    assert fmt.digest_of([a, b]).startswith("sha256:")


def test_git_import_uses_connector(monkeypatch):
    tree = {"tree": [{"path": "skills/pdf-forms/SKILL.md", "type": "blob", "mode": "100644", "size": 90},
                     {"path": "skills/pdf-forms/run.sh", "type": "blob", "mode": "100755", "size": 6},
                     {"path": "skills/pdf-forms/link", "type": "blob", "mode": "120000", "size": 3},
                     {"path": "skills/other/README.md", "type": "blob", "mode": "100644", "size": 3}]}
    bodies = {"skills/pdf-forms/SKILL.md": skill_md().encode(), "skills/pdf-forms/run.sh": b"echo 1"}
    calls = []

    def fetch(self, url):
        calls.append(url)
        if "/git/trees/" in url:
            return json.dumps(tree).encode()
        if "/commits/" in url:
            return json.dumps({"sha": "4be1"}).encode()
        return bodies[url.split("/main/", 1)[1]]

    monkeypatch.setattr(GitHubConnector, "fetch", fetch)
    found = fmt.from_git("github", "acme/skills", "main", "skills", None, CFG)
    assert set(found) == {"pdf-forms"} and {f.path for f in found["pdf-forms"]} == {"SKILL.md", "run.sh"}
    assert found.commit == "4be1" and [s["path"] for s in found.skipped] == ["skills/pdf-forms/link"]
    assert any("api.github.com/repos/acme/skills/git/trees/main" in c for c in calls)


def test_something_that_is_not_a_zip_is_refused():
    assert "not a zip" in refused(fmt.from_zip, b"plain text", CFG)

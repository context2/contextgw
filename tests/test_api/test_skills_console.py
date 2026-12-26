# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Skills in the console: publishing, versions, access, deletion, usage and the audit trail."""
import io
import zipfile
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import console_events as live
from contextgw.extensions import console_groups as groups
from contextgw.extensions import skills
from contextgw.gateway.main import build_app
from contextgw.guardrails import audit
from contextgw.providers.users import table

from ..skills_support import b64, files_of, skill_md, zip_of
from ..test_tenancy.conftest import ACME_ADMIN, GLOBEX_ADMIN, context, customers

BASE = "/cx/v1/admin/console"
ADMIN = Principal("ops-bot", role="admin")
DEV = Principal("dev-bot", role="developer")
MEMBER = Principal("mem-bot", role="member")
BOT = Principal("reader-bot")


def make(ctx, who=ADMIN, name="pdf-forms", **kw):
    return skills.console_skills_create(ctx, who, {"name": name, "skill_md": skill_md(name), **kw})


def refused(call, code, *args, **kw):
    with pytest.raises(ContextgwError) as e:
        call(*args, **kw)
    assert e.value.code == code
    return e.value


@pytest.fixture
def app(cfg, tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>console</title>")
    with TestClient(build_app(replace(cfg, console_enabled=True, console_allow_install=False,
                                      console_path=str(dist)))) as c:
        yield c


@pytest.fixture
def hosted(cfg):
    ctx = context(customers(cfg))
    ctx.tenancy.connect("test plane", None)
    for org in ("acme", "globex"):
        ctx.tenancy.put(Org(org, org.title(), managed=True, plan={"id": "basic", "name": "Standard",
                                                                    "features": {"skills": True}}))
    return ctx


def test_create_list_get_roundtrip(ctx):
    made = make(ctx)
    assert (made["name"], made["version"], made["state"], made["verdict"]) == ("pdf-forms", 1, "served", "pass")
    listed = skills.console_skills_list(ctx, ADMIN, {})
    [row] = listed["skills"]
    assert (row["name"], row["latest"], row["versions"], row["read"], row["state"]) == ("pdf-forms", 1, 1, ["*"],
                                                                                         "active")
    assert listed["limits"]["skills"] == {"used": 1, "cap": None} and listed["insights"]["review"] is False
    one = skills.console_skills_get(ctx, ADMIN, {"name": "pdf-forms"})
    assert one["latest"]["instructions"].startswith("# PDF forms") and one["versions"][0]["version"] == 1
    detail = skills.console_skills_version(ctx, ADMIN, {"name": "pdf-forms", "version": 1})
    assert detail["files"][0]["uri"].endswith("/pdf-forms/SKILL.md") and detail["findings"] == []
    text = skills.console_skills_file(ctx, ADMIN, {"name": "pdf-forms", "version": 1, "path": "SKILL.md"})
    assert text["encoding"] == "utf-8" and "Fill each field" in text["content"]
    refused(skills.console_skills_file, "not_found", ctx, ADMIN, {"name": "pdf-forms", "version": 1, "path": "no"})
    skills.console_skills_create(ctx, ADMIN, {"name": "second", "files": files_of("second")})
    packed = zip_of({"third/SKILL.md": skill_md("third"), "third/data.bin": b"\xff\xfe"})
    skills.console_skills_create(ctx, ADMIN, {"name": "third", "zip": b64(packed)})
    blob = skills.console_skills_file(ctx, ADMIN, {"name": "third", "version": 1, "path": "data.bin"})
    assert blob["encoding"] == "base64" and blob["size"] == 2
    assert [s["name"] for s in skills.console_skills_list(ctx, ADMIN, {"q": "THIR"})["skills"]] == ["third"]


def test_bad_input_is_refused_in_plain_words(ctx):
    for body, text in (({"name": "a", "skill_md": "no header"}, "needs a header"),
                       ({"name": "a"}, "Send the skill as"),
                       ({"name": "a", "skill_md": skill_md("b")}, "Name must match the folder name."),
                       ({"name": "usage", "skill_md": skill_md("usage")}, "already exists")):
        with pytest.raises(ContextgwError) as e:
            skills.console_skills_create(ctx, ADMIN, body)
        assert text in e.value.message
    refused(skills.console_skills_create, "invalid_request", ctx, ADMIN, {"name": "Bad_Name", "skill_md": "x"})
    make(ctx)
    assert refused(make, "conflict", ctx).message == "A skill named pdf-forms already exists."


def test_same_digest_is_unchanged(ctx):
    make(ctx)
    again = skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md()})
    assert again["unchanged"] is True and again["version"] == 1
    newer = skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md(body="# Two\n")})
    assert newer["version"] == 2 and "unchanged" not in newer


def test_idempotency_key_returns_first_result(app, auth):
    admin = auth("ops-bot", role="admin")
    body = {"name": "pdf-forms", "skill_md": skill_md()}
    first = app.post(f"{BASE}/skills", json=body, headers={**admin, "Idempotency-Key": "k-1"})
    second = app.post(f"{BASE}/skills", json={**body, "name": "other", "skill_md": skill_md("other")},
                      headers={**admin, "Idempotency-Key": "k-1"})
    assert first.status_code == 201 and second.json() == first.json()
    assert [s["name"] for s in app.get(f"{BASE}/skills", headers=admin).json()["skills"]] == ["pdf-forms"]
    bad = app.post(f"{BASE}/skills", json=body, headers={**admin, "Idempotency-Key": "no spaces"})
    assert bad.status_code == 400


def test_based_on_conflict_409(app, auth):
    admin = auth("ops-bot", role="admin")
    app.post(f"{BASE}/skills", json={"name": "pdf-forms", "skill_md": skill_md()}, headers=admin)
    mine = {"skill_md": skill_md(body="# Mine\n"), "based_on": 1}
    assert app.post(f"{BASE}/skills/pdf-forms/versions", json=mine, headers=admin).json()["version"] == 2
    late = app.post(f"{BASE}/skills/pdf-forms/versions", json={**mine, "skill_md": skill_md(body="# Late\n")},
                    headers=admin)
    assert late.status_code == 409 and late.json()["code"] == "conflict"


def test_rollback_pins_and_publish_unpins(ctx):
    make(ctx)
    skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md(body="# Two\n")})
    pinned = skills.console_skills_rollback(ctx, ADMIN, {"name": "pdf-forms", "version": 1})
    assert pinned["latest"] == 1 and pinned["pinned"] is True
    one = skills.console_skills_get(ctx, ADMIN, {"name": "pdf-forms"})
    assert one["latest"]["version"] == 1 and one["skill"]["pinned"] is True
    assert skills.skills_get(ctx, BOT, {"name": "pdf-forms"})["version"] == 1
    refused(skills.console_skills_rollback, "invalid_request", ctx, ADMIN, {"name": "pdf-forms", "version": 9})
    third = skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md(body="# Three\n")})
    assert third["version"] == 3 and skills.skills_get(ctx, BOT, {"name": "pdf-forms"})["version"] == 3
    skills.console_skills_rollback(ctx, ADMIN, {"name": "pdf-forms", "version": 2})
    resumed = skills.console_skills_resume(ctx, ADMIN, {"name": "pdf-forms"})
    assert (resumed["latest"], resumed["pinned"]) == (3, False)


def test_delete_restore_purge(ctx):
    make(ctx)
    assert skills.console_skills_delete(ctx, ADMIN, {"name": "pdf-forms"})["deleted"] is True
    assert skills.console_skills_list(ctx, ADMIN, {})["skills"] == []
    [gone] = skills.console_skills_list(ctx, ADMIN, {"state": "deleted"})["skills"]
    assert gone["state"] == "deleted"
    refused(skills.skills_get, "not_found", ctx, BOT, {"name": "pdf-forms"})
    refused(make, "conflict", ctx)  # the name stays reserved while it is deleted
    assert skills.console_skills_restore(ctx, ADMIN, {"name": "pdf-forms"})["restored"] is True
    assert skills.skills_get(ctx, BOT, {"name": "pdf-forms"})["version"] == 1
    skills.console_skills_delete(ctx, ADMIN, {"name": "pdf-forms", "purge": True})
    assert skills.gauges(ctx, ctx.cfg.default_org) == {"skills": 0, "skill_bytes": 0}
    assert make(ctx)["version"] == 1  # purged: the name is free and numbering starts again
    refused(skills.console_skills_delete, "forbidden", ctx, DEV, {"name": "pdf-forms"})


def test_the_access_check_says_who_may_load_a_skill_and_why(ctx):
    make(ctx, read=["agent:reader-bot"])
    found = skills.console_skills_check(ctx, ADMIN, {"name": "pdf-forms", "agent": "reader-bot"})
    assert found["allowed"] and found["version"] == 1 and found["matched"] == ["agent:reader-bot"]
    other = skills.console_skills_check(ctx, ADMIN, {"name": "pdf-forms", "agent": "stranger"})
    assert not other["allowed"] and other["reasons"][0]["ok"] is False
    refused(skills.console_skills_check, "not_found", ctx, ADMIN, {"name": "missing", "agent": "reader-bot"})
    refused(skills.console_skills_check, "forbidden", ctx, MEMBER, {"name": "pdf-forms", "agent": "reader-bot"})


def test_access_hosted_only_own_groups(hosted):
    table(hosted.cfg, "org_groups").put("acme|core", {"org": "acme", "name": "core", "users": ["ann"],
                                                       "agents": ["cal"]})
    groups._forget()
    assert make(hosted, ACME_ADMIN, read=["group:core"])["state"] == "served"
    ann, cal, other = Principal("ann", org="acme"), Principal("cal", org="acme"), Principal("zed", org="acme")
    assert skills.skills_get(hosted, ann, {"name": "pdf-forms"})["version"] == 1
    assert skills.skills_get(hosted, cal, {"name": "pdf-forms"})["version"] == 1
    refused(skills.skills_get, "not_found", hosted, other, {"name": "pdf-forms"})
    error = refused(make, "invalid_request", hosted, ACME_ADMIN, "second", read=["group:finance"])
    assert "not a group, person or agent of this organization" in error.message
    changed = skills.console_skills_access(hosted, ACME_ADMIN, {"name": "pdf-forms", "read": ["*"], "write": []})
    assert changed["read"] == ["*"] and skills.skills_get(hosted, other, {"name": "pdf-forms"})["version"] == 1
    assert skills.skills_search(hosted, other, {"query": "pdf forms"})["skills"][0]["name"] == "pdf-forms"


def test_role_grant_refused_for_hosted(hosted):
    error = refused(make, "invalid_request", hosted, ACME_ADMIN, "pdf-forms", read=["role:admin"])
    assert error.message.startswith("not a group, person or agent of this organization")
    assert make(hosted, ACME_ADMIN, read=["*"])["state"] == "served"
    refused(skills.console_skills_access, "invalid_request", hosted, ACME_ADMIN,
            {"name": "pdf-forms", "read": ["role:admin"]})


def test_developer_needs_write_grant(ctx):
    made = make(ctx, ADMIN)
    assert made["version"] == 1
    refused(skills.console_skills_publish, "forbidden", ctx, DEV, {"name": "pdf-forms", "skill_md": skill_md(
        body="# Dev\n")})
    skills.console_skills_access(ctx, ADMIN, {"name": "pdf-forms", "read": ["*"], "write": ["agent:dev-bot"]})
    assert skills.console_skills_publish(ctx, DEV, {"name": "pdf-forms", "skill_md": skill_md(
        body="# Dev\n")})["version"] == 2
    mine = make(ctx, DEV, "dev-own")  # a developer who makes a skill may change it
    assert mine["version"] == 1 and skills.console_skills_publish(ctx, DEV, {
        "name": "dev-own", "skill_md": skill_md("dev-own", body="# Two\n")})["version"] == 2
    refused(skills.console_skills_rollback, "forbidden", ctx, Principal("mem-bot", role="member"),
            {"name": "pdf-forms", "version": 1})


def test_member_cannot_publish(ctx):
    make(ctx, ADMIN)
    assert refused(make, "forbidden", ctx, MEMBER, "mine").message.endswith("skills:publish")
    assert [s["name"] for s in skills.console_skills_list(ctx, MEMBER, {})["skills"]] == ["pdf-forms"]
    skills.console_skills_access(ctx, ADMIN, {"name": "pdf-forms", "read": ["agent:someone-else"]})
    assert skills.console_skills_list(ctx, MEMBER, {})["skills"] == []
    refused(skills.console_skills_get, "not_found", ctx, MEMBER, {"name": "pdf-forms"})


def test_other_org_never_sees_skill(hosted):
    make(hosted, ACME_ADMIN)
    assert skills.console_skills_list(hosted, GLOBEX_ADMIN, {})["skills"] == []
    refused(skills.console_skills_get, "not_found", hosted, GLOBEX_ADMIN, {"name": "pdf-forms"})
    refused(skills.skills_get, "not_found", hosted, GLOBEX_ADMIN, {"name": "pdf-forms"})
    refused(skills.skills_read_file, "not_found", hosted, GLOBEX_ADMIN, {"name": "pdf-forms", "path": "SKILL.md"})
    assert skills.skills_search(hosted, GLOBEX_ADMIN, {"query": "pdf forms"})["skills"] == []
    assert make(hosted, GLOBEX_ADMIN)["version"] == 1  # the same name in another organization is its own skill
    assert skills.gauges(hosted, "acme")["skills"] == 1 == skills.gauges(hosted, "globex")["skills"]
    assert skills.purge_org(hosted, "acme") == 1 and skills.gauges(hosted, "globex")["skills"] == 1


def test_audit_records_every_change(ctx):
    make(ctx)
    skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md(body="# Two\n")})
    skills.console_skills_rollback(ctx, ADMIN, {"name": "pdf-forms", "version": 1})
    skills.console_skills_resume(ctx, ADMIN, {"name": "pdf-forms"})
    skills.console_skills_access(ctx, ADMIN, {"name": "pdf-forms", "read": ["*"], "write": []})
    skills.console_skills_delete(ctx, ADMIN, {"name": "pdf-forms"})
    skills.console_skills_restore(ctx, ADMIN, {"name": "pdf-forms"})
    refused(skills.console_skills_create, "forbidden", ctx, MEMBER, {"name": "x", "skill_md": skill_md("x")})
    seen = [line["op"] for line in audit.newest(ctx.cfg.audit)]
    for op in ("create", "publish", "rollback", "resume", "access", "delete", "restore"):
        assert f"console_skills_{op}" in seen
    denied = next(line for line in audit.newest(ctx.cfg.audit) if line["op"] == "console_skills_create")
    assert denied["error"] == "forbidden"


def test_sse_publishes_skills_topic(app, auth):
    admin = auth("ops-bot", role="admin")
    before = live.LOCAL.last or 0
    app.post(f"{BASE}/skills", json={"name": "pdf-forms", "skill_md": skill_md()}, headers=admin)
    assert any(e["topic"] == "skills" for e in live.LOCAL.ring if e["id"] > before)
    assert live.topics_of("console_skills_access") == ("skills",) and live.topics_of("console_skills_get") == ()


def test_usage_from_audit(ctx):
    make(ctx)
    make(ctx, ADMIN, "other")
    for _ in range(2):
        skills.skills_get(ctx, Principal("agent-a"), {"name": "pdf-forms"})
    skills.skills_get(ctx, Principal("agent-b"), {"name": "pdf-forms"})
    skills.skills_get(ctx, Principal("agent-a"), {"name": "other"})
    refused(skills.skills_get, "not_found", ctx, BOT, {"name": "missing"})
    out = skills.console_skills_usage(ctx, ADMIN, {"days": 30})
    by = {(r["name"], r["agent"]): r["loads"] for r in out["rows"]}
    assert by == {("pdf-forms", "agent-a"): 2, ("pdf-forms", "agent-b"): 1, ("other", "agent-a"): 1}
    assert out["by_skill"][0] == {"name": "pdf-forms", "loads": 3}
    refused(skills.console_skills_usage, "forbidden", ctx, DEV, {"days": 30})
    assert skills.console_skills_list(ctx, ADMIN, {})["skills"][0]["loads_7d"] >= 1


def test_download_zip_byte_exact(app, auth):
    admin = auth("ops-bot", role="admin")
    sent = files_of()
    app.post(f"{BASE}/skills", json={"name": "pdf-forms", "files": sent}, headers=admin)
    got = app.get(f"{BASE}/skills/pdf-forms/download", headers=admin)
    assert got.status_code == 200 and got.headers["content-type"] == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(got.content))
    assert sorted(z.namelist()) == ["pdf-forms/SKILL.md", "pdf-forms/scripts/fill.py"]
    assert z.read("pdf-forms/scripts/fill.py") == b"print(1)\n" and z.read("pdf-forms/SKILL.md") == skill_md().encode()
    assert app.get(f"{BASE}/skills/pdf-forms/download?version=9", headers=admin).status_code == 404
    assert app.get(f"{BASE}/skills/pdf-forms/versions/1/files/scripts/fill.py", headers=admin).json()["content"] \
        == "print(1)\n"
    assert app.get(f"{BASE}/skills/usage", headers=admin).status_code == 200

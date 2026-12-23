# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The web console module: off unless configured, admin-only, audited, and installing only when allowed."""
import base64
import json
import subprocess
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit

import pytest
import yaml
from fastapi.testclient import TestClient

from contextgw.core.model import ContextgwError, Principal
from contextgw.db.crud import open_store
from contextgw.extensions import console
from contextgw.extensions import console_spaces as spaces
from contextgw.extensions import marketplace as market
from contextgw.gateway.main import build_app
from contextgw.services.context import Context

from ..conftest import ROOT

BASE = "/cx/v1/admin/console"


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    folder.mkdir()
    (folder / "index.html").write_text("<!doctype html><title>Context Gateway console</title>")
    return folder


def app_for(cfg, dist, **console_options):
    options = {"console_enabled": True, "console_allow_install": False,  # whatever values.yaml says
               "console_path": str(dist), **console_options}
    return TestClient(build_app(replace(cfg, **options)))


@pytest.fixture
def admin(auth):
    return auth("ops-bot", role="admin")


def test_console_is_off_by_default(cfg, admin):
    with TestClient(build_app(replace(cfg, console_enabled=False))) as client:
        assert client.get(f"{BASE}/modules", headers=admin).status_code == 404
        assert "console" not in client.get("/console/").text.lower()


def test_console_serves_the_ui_and_needs_admin(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        assert "Context Gateway console" in c.get("/console/").text
        assert "Context Gateway console" in c.get("/console").text  # no trailing slash needed
        assert "Context Gateway console" in c.get("/console/guardrails/content").text  # deep links load the app
        # paths outside the build get the app
        assert "Context Gateway console" in c.get("/console/..%2Fvalues.yaml").text
        assert c.get(f"{BASE}/modules").status_code == 401
        assert c.get(f"{BASE}/modules", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        assert c.get(f"{BASE}/modules", headers=admin).status_code == 200


def test_admins_issue_agent_tokens_that_work(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        assert c.get(f"{BASE}/connect", headers=admin).json()["mint"] is True
        body = {"subject": "support-bot", "groups": ["engineering"], "ttl_hours": 1}
        agent_token = auth("dev-assistant", groups=["engineering"])
        assert c.post(f"{BASE}/tokens", json=body, headers=agent_token).status_code == 403
        made = c.post(f"{BASE}/tokens", json=body, headers=admin)
        assert made.status_code == 201 and made.json()["expires_in"] == 3600
        agent = {"Authorization": f"Bearer {made.json()['token']}"}
        assert c.get("/cx/v1/spaces", headers=agent).status_code == 200
        assert c.post(f"{BASE}/tokens", json={"subject": "bad name!"}, headers=admin).status_code == 400


def test_grants_suggest_what_spaces_and_callers_use(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        c.get("/cx/v1/spaces", headers=auth("helper-bot", act="alice"))  # an agent acting for a user calls
        grants = {g["grant"]: g["from"] for g in c.get(f"{BASE}/grants", headers=admin).json()["grants"]}
        assert c.get(f"{BASE}/grants", headers=auth("helper-bot")).status_code == 403
    assert grants["group:engineering"] == "space" and "group:admins" not in grants
    assert grants["agent:helper-bot"] == "activity" and grants["user:alice"] == "activity" and "*" not in grants


def test_modules_list_every_part_and_its_status(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        view = c.get(f"{BASE}/modules", headers=admin).json()
    parts = {(m["module"], m["kind"], m["name"]): m for m in view["modules"]}
    assert parts[("guardrails", "guardrail", "secrets-redaction")]["active"] is True
    assert parts[("guardrails", "guardrail", "pii-redaction")]["active"] is False
    part = parts[("providers", "store", "postgres")]
    assert (part["extra"], part["installed"], part["active"]) == (None, True, True) and part["description"]
    assert all(m["description"] for m in view["modules"])  # every part says what it does
    assert parts[("models", "embedder", "sentence-transformers")]["extra"] == "vector"
    assert {m["module"] for m in view["modules"]} == {"providers", "guardrails", "models", "extensions", "core"}
    extras = {x["name"] for x in view["extras"]}
    assert {"vector", "presidio"} <= extras and not {"all", "dev", "postgres"} & extras
    presidio = next(x for x in view["extras"] if x["name"] == "presidio")
    assert presidio["title"] == "Presidio PII Detection" and presidio["enables"] == ["guardrail: presidio-pii"]
    assert view["install_enabled"] is False


def test_installing_is_off_unless_allowed(cfg, dist, admin, monkeypatch):
    calls = []
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: calls.append(a) or None)
    with app_for(cfg, dist) as c:
        r = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
    assert r.status_code == 403 and "turned off" in r.json()["detail"] and calls == []


def test_modules_install_only_from_the_image(cfg, dist, admin, monkeypatch, tmp_path):
    monkeypatch.setattr(market, "BUNDLED", tmp_path / "no-image")
    calls = []
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: calls.append(a))
    with app_for(cfg, dist, console_allow_install=True) as c:
        view = c.get(f"{BASE}/modules", headers=admin).json()
        presidio = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
        onnx = c.post(f"{BASE}/modules/install", json={"extra": "onnx"}, headers=admin)
        unknown = c.post(f"{BASE}/modules/install", json={"extra": "evil; rm -rf /"}, headers=admin)
        bundle = c.post(f"{BASE}/modules/install", json={"extra": "all"}, headers=admin)
    assert presidio.status_code == 400 and "holds no modules" in presidio.json()["detail"]
    assert onnx.status_code == 400 and calls == []
    assert unknown.status_code == 404 and bundle.status_code == 404
    row = next(x for x in view["extras"] if x["name"] == "onnx")
    assert row["title"] == "Small Models" and row["enables"]
    parts = {(m["kind"], m["name"]): m for m in view["modules"]}
    assert parts[("connector", "sharepoint")]["extra"] is None  # every connector ships with the gateway
    assert parts[("connector", "files")]["extra"] is None  # local folders stay in contextgw


LOCK = ["presidio-x==1.2.0 --hash=sha256:" + "a" * 64]


def marketplace(monkeypatch, tmp_path, wheel: bytes, sha256: str, expires: str = "2999-01-01T00:00:00+00:00",
                lock: list[str] | None = LOCK):
    """An image holding presidio 0.1.0 and 0.2.0, and 9.0.0 for a future gateway."""
    entry = {"file": "files/contextgw_module_presidio-{}-py3-none-any.whl", "sha256": sha256,
             "requires": ["presidio-x"]}
    if lock is not None:
        entry |= {"lock": lock, "platforms": []}
    index = {"expires": expires, "updated": "2026-01-01T00:00:00Z", "modules": {"presidio": {"versions": {
        v: {**entry, "file": entry["file"].format(v), "requires_contextgw": need} for v, need in
        [("0.1.0", ">=0.0.1"), ("0.2.0", ">=0.0.1,<1"), ("9.0.0", ">=99")]}}}}
    image = tmp_path / "image"
    (image / "files").mkdir(parents=True)
    (image / "index.json").write_text(json.dumps(index))
    for v in ("0.1.0", "0.2.0", "9.0.0"):
        (image / "files" / f"contextgw_module_presidio-{v}-py3-none-any.whl").write_bytes(wheel)
    monkeypatch.setattr(market, "BUNDLED", image)
    monkeypatch.setattr(market, "_index", {})


def pip_recorder(monkeypatch, tmp_path, returncode: int = 0, stderr: str = ""):
    """Record pip's arguments and the requirements file it was given."""
    calls = []
    monkeypatch.setattr(market, "STATE", tmp_path / "modules.json")
    monkeypatch.setattr(market, "loadable", lambda name: True)  # pip is recorded, not run, so nothing is importable

    def run(args, **_):
        given = args[args.index("-r") + 1] if "-r" in args else None
        calls.append((args, Path(given).read_text() if given else None))
        return subprocess.CompletedProcess(args, returncode, "", stderr)

    monkeypatch.setattr(subprocess, "run", run)
    return calls


def test_marketplace_installs_the_newest_fitting_version_with_hashes(cfg, dist, admin, monkeypatch, tmp_path):
    import hashlib
    wheel = b"PK wheel bytes"
    marketplace(monkeypatch, tmp_path, wheel, hashlib.sha256(wheel).hexdigest())
    calls = pip_recorder(monkeypatch, tmp_path)
    with app_for(cfg, dist, console_allow_install=True) as c:
        view = next(x for x in c.get(f"{BASE}/modules", headers=admin).json()["extras"] if x["name"] == "presidio")
        done = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
        future = c.post(f"{BASE}/modules/install", json={"extra": "presidio", "version": "9.0.0"}, headers=admin)
    assert view["latest"] == "0.2.0" and view["versions"] == ["9.0.0", "0.2.0", "0.1.0"]  # 9.0.0 needs a newer gateway
    assert done.status_code == 200 and done.json()["version"] == "0.2.0" and done.json()["pinned"] is True
    (args, requirements), = calls
    assert args[3:7] == ["install", "--require-hashes", "--no-deps", "-r"]  # every package pinned and hashed
    assert requirements.splitlines()[0].endswith(f"contextgw_module_presidio-0.2.0-py3-none-any.whl --hash=sha256:"
                                                 f"{hashlib.sha256(wheel).hexdigest()}")
    assert requirements.splitlines()[1:] == LOCK
    assert json.loads((tmp_path / "modules.json").read_text())["presidio"] == {"version": "0.2.0", "lock": LOCK}
    assert future.status_code == 400


def test_failed_installs_report_redacted_pip_output(cfg, dist, admin, monkeypatch, tmp_path):
    import hashlib
    marketplace(monkeypatch, tmp_path, b"w", hashlib.sha256(b"w").hexdigest())
    pip_recorder(monkeypatch, tmp_path, 1, "ERROR: index https://u:hunter2secret@pypi.example failed")
    with app_for(cfg, dist, console_allow_install=True) as c:
        r = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
    assert r.status_code == 503 and "pip failed" in r.json()["detail"] and "hunter2secret" not in r.text


def test_marketplace_refuses_a_wheel_that_does_not_match_its_index(cfg, dist, admin, monkeypatch, tmp_path):
    marketplace(monkeypatch, tmp_path, b"tampered", "0" * 64)
    calls = pip_recorder(monkeypatch, tmp_path)
    with app_for(cfg, dist, console_allow_install=True) as c:
        r = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
    assert r.status_code == 503 and "does not match" in r.json()["detail"] and calls == []


def test_update_and_uninstall_from_the_console(cfg, dist, admin, monkeypatch, tmp_path):
    import hashlib
    marketplace(monkeypatch, tmp_path, b"w", hashlib.sha256(b"w").hexdigest())
    calls = pip_recorder(monkeypatch, tmp_path)
    monkeypatch.setattr(market, "installed_version", lambda name: "0.1.0" if name == "presidio" else None)
    with app_for(cfg, dist, console_allow_install=True) as c:
        updated = c.post(f"{BASE}/modules/update", json={"extra": "presidio"}, headers=admin)
        removed = c.post(f"{BASE}/modules/uninstall", json={"extra": "presidio"}, headers=admin)
        missing = c.post(f"{BASE}/modules/uninstall", json={"extra": "sharepoint"}, headers=admin)
    assert updated.json()["updated"] is True and updated.json()["version"] == "0.2.0"
    assert removed.status_code == 200 and calls[-1][0][3:6] == ["uninstall", "-y", "contextgw-module-presidio"]
    assert missing.status_code == 404


def test_listing_modules_looks_each_module_up_once_and_then_reuses_it(cfg, dist, admin, monkeypatch, tmp_path):
    import hashlib
    import importlib.metadata
    import importlib.util

    from contextgw.core import plugins
    marketplace(monkeypatch, tmp_path, b"w", hashlib.sha256(b"w").hexdigest())
    seen: list[str] = []  # each lookup walks every folder on sys.path, one of them the slow modules mount
    version, find_spec = importlib.metadata.version, importlib.util.find_spec
    monkeypatch.setattr(importlib.metadata, "version", lambda name: seen.append("metadata") or version(name))
    monkeypatch.setattr(importlib.util, "find_spec", lambda name, *a: seen.append("spec") or find_spec(name, *a))
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: pytest.fail("listing modules must not run pip"))
    with app_for(cfg, dist, console_allow_install=True) as c:
        seen.clear()
        first = c.get(f"{BASE}/modules", headers=admin).json()
        cold, seen[:] = list(seen), []
        again = c.get(f"{BASE}/modules", headers=admin).json()
        warm = list(seen)
    modules = len({*plugins.MODULES, *market.published()})
    assert first["modules"] == again["modules"] and first["extras"] == again["extras"]
    assert cold.count("metadata") <= modules + 1 and cold.count("spec") <= modules + 3  # once per module, not per row
    assert warm.count("metadata") == 0 and warm.count("spec") <= 3  # only what the configuration's `auto` checks


def test_console_cookie_works_only_with_the_marker_header(cfg, dist):
    from contextgw.extensions import sso

    with app_for(cfg, dist) as c:
        signed = c.get(sso.make_link(cfg).removeprefix("http://localhost:8080"), follow_redirects=False)
        assert signed.status_code == 303 and "httponly" in signed.headers["set-cookie"].lower()
        assert c.get(f"{BASE}/modules").status_code == 401  # the cookie alone is refused, so other sites cannot use it
        assert c.get(f"{BASE}/modules", headers={"X-CX-Console": "1"}).status_code == 200
        c.post("/cx/v1/console/logout", headers={"X-CX-Console": "1"})
        assert c.get(f"{BASE}/modules", headers={"X-CX-Console": "1"}).status_code == 401


def test_admins_can_ask_why_a_caller_cannot_read_a_document(cfg, dist, admin, auth):
    body = {"document_id": "security-incident-review", "subject": "dev-assistant", "groups": ["engineering"]}
    with app_for(cfg, dist) as c:
        c.post("/cx/v1/admin/sync", headers=admin)
        blocked = c.post(f"{BASE}/explain", json=body, headers=admin).json()["results"][0]
        allowed = c.post(f"{BASE}/explain", json={**body, "groups": ["engineering", "security"]},
                         headers=admin).json()["results"][0]
        refused = c.post(f"{BASE}/explain", json=body, headers=auth("dev-assistant", groups=["engineering"]))
    assert blocked["allowed"] is False and blocked["reason"] == "not on the document's access list"
    assert allowed["allowed"] is True and refused.status_code == 403


def test_guardrails_change_live_and_can_be_tried(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        view = c.get(f"{BASE}/guardrails", headers=admin).json()
        assert view["active"] == cfg.guardrails and "exfiltration-links" in view["active"]
        assert {"secrets-redaction", "pii-redaction", "presidio-pii"} <= {g["name"] for g in view["available"]}
        assert all(g["description"] for g in view["available"])  # every guardrail explains itself in the console
        chain = ["secrets-redaction", "pii-redaction"]
        assert c.put(f"{BASE}/guardrails", json={"guardrails": chain}, headers=admin).json()["active"] == chain
        bad = c.put(f"{BASE}/guardrails", json={"guardrails": ["no-such-guardrail"]}, headers=admin)
        assert bad.status_code == 400
        needs = c.put(f"{BASE}/guardrails", json={"guardrails": ["safety-classifier"]}, headers=admin)
        # a classifier without a url is a plain error, never a crash or Python's own words
        assert needs.status_code == 400 and "needs url and model before it can run" in needs.text
        assert "__init__" not in needs.text and "TypeError" not in needs.text
        engineer = auth("dev-assistant", groups=["engineering"])
        assert c.put(f"{BASE}/guardrails", json={"guardrails": []}, headers=engineer).status_code == 403
    with app_for(cfg, dist) as c:  # a restart keeps the chain saved in the console
        assert c.get(f"{BASE}/guardrails", headers=admin).json()["active"] == chain


def test_guardrails_show_every_layer_without_secrets(cfg, dist, admin):
    cfg = replace(cfg, rate_per_minute=60, webhook_secret="whsec_topsecret",
                  policy={"type": "opa", "url": "https://bot:pa55@opa:8181/v1/data/contextgw/allow"})
    with app_for(cfg, dist) as c:
        cfg.rate_store = "valkey://:hunter2@cache:6379/0"  # after start: the limiter would connect to it
        view = c.get(f"{BASE}/guardrails", headers=admin).json()
    layers = {layer["id"]: {g["name"]: g for g in layer["guardrails"]} for layer in view["layers"]}
    assert list(layers) == ["authorization", "request"]  # request order; content is the chain
    assert layers["authorization"]["space-policy"]["settings"]["engine"] == "Grants, then Open Policy Agent"
    assert layers["request"]["rate-limit"]["on"] and not layers["request"]["token-quota"]["on"]
    assert layers["request"]["webhook-signatures"]["on"]
    shown = json.dumps(view)
    assert "hunter2" not in shown and "pa55" not in shown and "whsec_topsecret" not in shown


def test_console_actions_are_audited_without_content(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        c.put(f"{BASE}/guardrails", json={"guardrails": ["secrets-redaction"]}, headers=admin)
        c.get(f"{BASE}/modules", headers={"Authorization": admin["Authorization"]})
    log = Path(cfg.audit).read_text()
    ops = [json.loads(line)["op"] for line in log.splitlines()]
    assert "console_set_guardrails" in ops and "console_modules" in ops
    assert "secrets-redaction" not in log


def test_a_missing_build_does_not_stop_the_server(cfg, tmp_path, admin):
    with app_for(cfg, tmp_path / "not-built") as c:
        assert c.get("/console/").status_code != 200
        assert c.get(f"{BASE}/modules", headers=admin).status_code == 200


def test_a_space_shows_its_documents_access_and_sources(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        view = c.get(f"{BASE}/spaces/engineering", headers=admin).json()
        missing = c.get(f"{BASE}/spaces/nope", headers=admin)
        engineer = c.get(f"{BASE}/spaces/engineering", headers=auth("dev-assistant", groups=["engineering"]))
    docs = {d["document_id"]: d for d in view["documents"]}
    assert view["name"] == "Engineering" and view["read"] == ["group:engineering", "agent:dev-assistant"]
    assert docs["security-incident-review"]["read"] == ["group:security"]  # admins see restricted documents too
    assert all("content" not in d and "text" not in d for d in view["documents"])
    assert view["sources"][0]["type"] == "files" and view["active"]
    assert missing.status_code == 404 and engineer.status_code == 403


def test_sources_never_show_credentials():
    token = "ghp_" + "S" * 36
    assert console._source({"type": "github", "repo": "acme/docs", "token": token}) == {"type": "github",
                                                                                         "target": "acme/docs"}
    feed = console._source({"type": "json", "url": "https://api.example.com/items?api_key=k3y&page=1"})
    assert feed == {"type": "json", "target": "https://api.example.com/items?page=1"}
    wiki = console._source({"type": "confluence", "base_url": "https://bot:pw@wiki.example.com", "space_key": "ENG"})
    assert "pw" not in json.dumps(wiki) and urlsplit(wiki["target"].split()[0]).hostname == "wiki.example.com"


# Spaces and data sources managed from the console

@pytest.fixture
def docs_root(tmp_path):
    root = tmp_path / "sources"
    (root / "handbook").mkdir(parents=True)
    (root / "handbook" / "leave.md").write_text("# Leave policy\n\nStaff get twenty days of zebraquokka leave.")
    return root


def console_app(cfg, dist, root, **more):
    return app_for(cfg, dist, console_files_root=str(root), console_spaces_file=str(root.parent / "spaces.yaml"),
                   **more)


def wait_for(check, seconds=5.0):
    import time
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if check():
            return True
        time.sleep(0.1)
    return False


HANDBOOK = {"space_id": "handbook", "name": "Handbook", "description": "People policies", "read": ["*"],
            "write": ["group:ops"], "chunker": "headings", "sources": [{"type": "files", "path": "handbook"}]}


def test_create_a_space_with_a_folder_source(cfg, dist, docs_root, admin, auth):
    with console_app(cfg, dist, docs_root) as c:
        assert c.post(f"{BASE}/spaces", json=HANDBOOK, headers=admin).status_code == 201

        def found():
            r = c.post("/cx/v1/search", json={"query": "zebraquokka", "mode": "keyword"}, headers=auth("random-bot"))
            return [x["document_id"] for x in r.json()["results"]] == ["leave"]

        assert wait_for(found)  # synced in the background, readable by everyone as configured
        view = c.get(f"{BASE}/spaces/handbook", headers=admin).json()
        assert view["managed"] == "console" and view["editable_sources"] == [{"type": "files", "path": "handbook"}]
        assert c.get(f"{BASE}/spaces/engineering", headers=admin).json()["managed"] == "config"
    saved = yaml.safe_load((docs_root.parent / "spaces.yaml").read_text())
    assert saved["spaces"]["handbook"]["name"] == "Handbook"
    assert "handbook" not in yaml.safe_load(Path(ROOT / "tests" / "sample_values.yaml").read_text())["spaces"]
    with console_app(cfg, dist, docs_root) as c:  # a restart brings it back
        assert wait_for(lambda: c.get(f"{BASE}/spaces/handbook", headers=admin).status_code == 200)


def test_spaces_are_validated(cfg, dist, docs_root, admin):
    bad = [
        {**HANDBOOK, "sources": [{"type": "files", "path": "../../.."}]},  # outside the folder root
        {**HANDBOOK, "sources": [{"type": "files", "path": "/etc"}]},
        {**HANDBOOK, "sources": [{"type": "github", "repo": "acme/docs", "token": "ghp_" + "x" * 36}]},  # a raw secret
        {**HANDBOOK, "sources": [{"type": "json", "name": "feed", "url": "https://x.example",
                                  "headers": {"Authorization": "Bearer abc"}}]},  # a raw header value
        {**HANDBOOK, "space_id": "Bad Id"}, {**HANDBOOK, "space_id": "_memory"},
        {**HANDBOOK, "space_id": "engineering"},
        {**HANDBOOK, "read": ["everyone"]}, {**HANDBOOK, "read": []},
        {**HANDBOOK, "sources": [{"type": "files", "path": "handbook"}, {"type": "files", "path": "handbook"}]},
        {**HANDBOOK, "guardrails": ["no-such-guardrail"]},  # unknown guardrails fail the save, not a later search
        {**HANDBOOK, "guardrails_off": ["secrets-redaction"]},  # secrets redaction runs for every space
    ]
    with console_app(cfg, dist, docs_root) as c:
        for body in bad:
            r = c.post(f"{BASE}/spaces", json=body, headers=admin)
            assert r.status_code == 400, (body, r.json())
    # An env reference is accepted (checked offline: creating the space would sync from GitHub).
    github = {"type": "github", "repo": "acme/docs", "token": "env:GITHUB_TOKEN"}
    assert spaces.SpaceConfig.model_validate({**HANDBOOK, "space_id": "code", "sources": [github]})


def test_console_spaces_change_and_deleting_removes_documents(cfg, dist, docs_root, admin, auth):
    with console_app(cfg, dist, docs_root) as c:
        missing = {**HANDBOOK, "space_id": "nope", "sources": []}
        assert c.put(f"{BASE}/spaces/nope", json=missing, headers=admin).status_code == 404
        c.post(f"{BASE}/spaces", json=HANDBOOK, headers=admin)
        assert wait_for(lambda: c.get(f"{BASE}/spaces/handbook", headers=admin).json()["documents"])
        narrowed = {**HANDBOOK, "read": ["group:hr"]}
        assert c.put(f"{BASE}/spaces/handbook", json=narrowed, headers=admin).status_code == 200
        r = c.post("/cx/v1/search", json={"query": "zebraquokka", "mode": "keyword"}, headers=auth("random-bot"))
        assert r.json()["results"] == []  # the narrower access applies at once
        assert c.post(f"{BASE}/spaces", json=HANDBOOK, headers=auth("dev-assistant")).status_code == 403
        assert c.delete(f"{BASE}/spaces/handbook", headers=admin).json()["deleted"] is True
        assert c.get(f"{BASE}/spaces/handbook", headers=admin).status_code == 404
        hr = auth("hr-bot", groups=["hr"])
        r = c.post("/cx/v1/search", json={"query": "zebraquokka", "mode": "keyword"}, headers=hr)
        assert r.json()["results"] == []
    ops = [json.loads(line)["op"] for line in Path(cfg.audit).read_text().splitlines()]
    assert {"console_create_space", "console_update_space", "console_delete_space"} <= set(ops)


def test_trying_a_source(cfg, dist, docs_root, admin):
    with console_app(cfg, dist, docs_root) as c:
        folder = {"source": {"type": "files", "path": "handbook"}}
        ok = c.post(f"{BASE}/sources/test", json=folder, headers=admin).json()
        assert ok["ok"] is True and ok["documents"] == [{"document_id": "leave", "title": "Leave"}]
        failing = {"type": "json", "name": "feed", "url": "http://127.0.0.1:9/items?api_key=s3cr3tkey"}
        bad = c.post(f"{BASE}/sources/test", json={"source": failing}, headers=admin).json()
        assert bad["ok"] is False and "s3cr3tkey" not in bad["error"]



def test_a_source_is_connected_and_disconnected_without_the_space_form(cfg, docs_root):
    boss = Principal("ops-bot", None, role="admin")
    live = Context(replace(cfg, console_files_root=str(docs_root), console_spaces_file=str(docs_root.parent / "s.yaml"),
                           console_uploads_dir=str(docs_root.parent / "uploads")), open_store(cfg))
    spaces.console_create_space(live, boss, {**HANDBOOK, "sources": []})
    done = spaces.console_connect_source(live, boss, {"space_id": "handbook",
                                                      "source": {"type": "files", "path": "handbook"}})
    assert done.items() >= {"space_id": "handbook", "source": "files", "connected": True}.items()
    assert spaces.stored_sources(live, "handbook") == [{"type": "files", "path": "handbook"}]
    listed = spaces.console_list_sources(live, boss, {"space_id": "handbook"})["sources"]
    assert [(s["name"], s["added_by"]) for s in listed] == [("files", "console")] and "path" not in listed[0]
    assert spaces.console_sync_space(live, boss, {"space_id": "handbook"})["accepted"] is True
    with pytest.raises(ContextgwError, match="no folder"):
        spaces.console_connect_source(live, boss, {"space_id": "handbook", "source": {"type": "files", "path": "gone"}})
    with pytest.raises(ContextgwError) as e:
        spaces.console_connect_source(live, Principal("dev-assistant"),
                                      {"space_id": "handbook", "source": {"type": "files", "path": "handbook"}})
    assert e.value.code == "forbidden"
    assert spaces.console_disconnect_source(live, boss, {"space_id": "handbook", "name": "files"})["connected"] is False
    assert spaces.stored_sources(live, "handbook") == []
    with pytest.raises(ContextgwError, match="no source"):
        spaces.console_disconnect_source(live, boss, {"space_id": "handbook", "name": "files"})


def test_the_agents_page_shows_access_and_sets_a_token_limit(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        c.post("/cx/v1/search", json={"query": "deploy"}, headers=auth("dev-assistant", groups=["engineering"]))
        access = c.post(f"{BASE}/agents/access", json={"agent": "dev-assistant", "groups": ["engineering"]},
                        headers=admin).json()
        by_space = {s["space_id"]: s for s in access["spaces"]}
        assert "engineering" in by_space and "finance" not in by_space  # only what it may use
        agents = c.get(f"{BASE}/agents", headers=admin).json()
        assert agents["tokens_per_day"] == 0
        assert {a["agent"]: a for a in agents["agents"]}["dev-assistant"]["token_limit"] is None
        set_to = c.put(f"{BASE}/agents/limit", json={"agent": "dev-assistant", "tokens_per_day": 5}, headers=admin)
        assert set_to.json()["usage"]["tokens_per_day"] == 5
        cleared = c.put(f"{BASE}/agents/limit", json={"agent": "dev-assistant"}, headers=admin).json()
        assert cleared["usage"]["tokens_per_day"] is None
        engineer = auth("dev-assistant", groups=["engineering"])
        assert c.post(f"{BASE}/agents/access", json={"agent": "x"}, headers=engineer).status_code == 403


def test_changing_an_agents_permissions_reissues_its_token(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        made = {"subject": "helper-bot", "groups": ["engineering"]}
        first = c.post(f"{BASE}/tokens", json=made, headers=admin).json()
        changed = c.put(f"{BASE}/agents/grant", json={"agent": "helper-bot", "groups": ["finance"],
                                                     "scopes": ["cx:search"]}, headers=admin).json()
        assert changed["revoked"] == [first["id"]] and changed["token"]
        old = c.post("/cx/v1/search", json={"query": "budget"}, headers={"Authorization": f"Bearer {first['token']}"})
        assert old.status_code == 401
        new = {"Authorization": f"Bearer {changed['token']}"}
        assert c.get("/cx/v1/documents/service-deployment", headers=new).status_code == 403  # search only now
        access = c.post(f"{BASE}/agents/access", json={"agent": "helper-bot"}, headers=admin).json()
        assert access["groups"] == ["finance"] and access["scopes"] == ["cx:search"]
        assert "finance" in {s["space_id"] for s in access["spaces"]}


def test_an_agent_is_managed_from_its_page(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        c.post(f"{BASE}/tokens", json={"subject": "quiet-bot", "groups": []}, headers=admin)
        listed = {a["agent"]: a for a in c.get(f"{BASE}/agents", headers=admin).json()["agents"]}
        assert listed["quiet-bot"]["idle"] is True  # a token, but no calls yet
        before = c.post(f"{BASE}/agents/access", json={"agent": "quiet-bot"}, headers=admin).json()
        assert "finance" in {s["space_id"] for s in before["other_spaces"]}
        grant = {"agent": "quiet-bot", "space_id": "finance", "access": "read"}
        c.put(f"{BASE}/agents/space", json=grant, headers=admin)
        after = c.post(f"{BASE}/agents/access", json={"agent": "quiet-bot"}, headers=admin).json()
        finance = next(s for s in after["spaces"] if s["space_id"] == "finance")
        assert finance["via"] == "agent" and finance["granted"] and not finance["write"]
        c.put(f"{BASE}/agents/space", json={**grant, "access": "none"}, headers=admin)
        gone = c.post(f"{BASE}/agents/access", json={"agent": "quiet-bot"}, headers=admin).json()
        assert "finance" not in {s["space_id"] for s in gone["spaces"]}
        c.post("/cx/v1/search", json={"query": "deploy"}, headers=auth("dev-assistant", groups=["engineering"]))
        days = c.get(f"{BASE}/agents/dev-assistant/history", headers=admin).json()["days"]
        assert len(days) == 7 and days[-1]["requests"] >= 1
        limits = {"agent": "dev-assistant", "tokens_per_day": None, "rate_per_minute": 30}
        assert c.put(f"{BASE}/agents/limit", json=limits, headers=admin).json()["usage"]["rate_per_minute"] == 30


def test_a_source_changes_without_sending_it_whole(cfg, docs_root):
    boss = Principal("ops-bot", None, role="admin")
    (docs_root / "other").mkdir()
    live = Context(replace(cfg, console_files_root=str(docs_root), console_spaces_file=str(docs_root.parent / "s.yaml"),
                           console_uploads_dir=str(docs_root.parent / "uploads")), open_store(cfg))
    spaces.console_create_space(live, boss, HANDBOOK)
    spaces.console_update_source(live, boss, {"space_id": "handbook", "name": "files", "changes": {"path": "other"}})
    assert spaces.stored_sources(live, "handbook") == [{"type": "files", "path": "other"}]
    with pytest.raises(ContextgwError, match="type cannot change"):
        spaces.console_update_source(live, boss, {"space_id": "handbook", "name": "files",
                                                  "changes": {"type": "upload"}})
    assert "syncing" in spaces.console_list_sources(live, boss, {"space_id": "handbook"})


def test_own_guardrail_templates_are_saved_tried_and_deleted(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        mine = {"title": "Support chain", "guardrails": ["secrets-redaction", "pii-redaction"]}
        made = c.post(f"{BASE}/guardrails/templates", json=mine, headers=admin).json()
        templates = {t["id"]: t for t in c.get(f"{BASE}/guardrails", headers=admin).json()["templates"]}
        assert templates[made["id"]]["custom"] is True
        bad = {"title": "No secrets", "guardrails": ["pii-redaction"]}
        assert c.post(f"{BASE}/guardrails/templates", json=bad, headers=admin).status_code == 400
        assert c.delete(f"{BASE}/guardrails/templates/{made['id']}", headers=admin).json()["deleted"] is True


def test_guardrail_templates_name_real_guardrails_and_the_modules_they_need(cfg, dist, admin):
    from contextgw.core import plugins
    with app_for(cfg, dist) as c:
        templates = c.get(f"{BASE}/guardrails", headers=admin).json()["templates"]
    assert {t["id"] for t in templates} >= {"essentials", "internal", "privacy", "untrusted", "regulated"}
    for t in templates:
        assert t["guardrails"][0] == "secrets-redaction"  # redaction first, and it always runs
        assert set(t["guardrails"]) <= set(plugins.BUILTIN["guardrail"])
    assert "presidio" in {t["id"]: t for t in templates}["regulated"]["missing"] or market.installed("presidio")


def test_the_event_stream_is_admin_only(cfg, dist, auth):
    with app_for(cfg, dist) as c:
        engineer = c.get(f"{BASE}/events", headers=auth("dev-assistant", groups=["engineering"]))
    assert engineer.status_code == 403


def test_the_event_stream_announces_writes_and_syncs():
    import asyncio
    from types import SimpleNamespace

    pipeline = SimpleNamespace(changed=lambda: None, status={})
    changes = console.Changes(SimpleNamespace(pipeline=pipeline))
    ticks = iter([False, False, False, True])

    class Browser:
        async def is_disconnected(self):
            disconnected = next(ticks)
            if not disconnected:
                pipeline.changed() if pipeline.status else pipeline.status.update(a={"synced_at": "now"})
            return disconnected

    async def collect():
        return [event async for event in console.stream(changes, Browser(), every=0, keepalive=99)]

    events = asyncio.run(collect())
    assert events[0].startswith("retry:") and "event: ready" in events[0]
    assert [e.split("\n")[0] for e in events[1:]] == ["event: changed"] * 3
    assert json.loads(events[-1].split("data: ")[1]) == {"version": 2}


def test_values_yaml_spaces_are_edited_as_overrides_and_can_be_reset(cfg, dist, docs_root, admin, auth):
    from copy import deepcopy
    original = yaml.safe_load(Path(ROOT / "tests" / "sample_values.yaml").read_text())
    fresh = lambda: deepcopy(cfg.spaces)  # noqa: E731 -- each start reads values.yaml afresh
    with console_app(cfg, dist, docs_root, spaces=fresh()) as c:
        view = c.get(f"{BASE}/spaces/engineering", headers=admin).json()
        assert view["managed"] == "config" and view["overridden"] is False
        assert view["inherited_sources"][0] == {"index": 0, "type": "files", "target": view["sources"][0]["target"],
                                                "kept": True}
        assert view["documents"]
        engineer = auth("dev-assistant", groups=["engineering"])

        # Narrow access, keep its own folder, and connect a JSON API from the console.
        changed = {"space_id": "engineering", "name": "Engineering", "read": ["group:engineering"],
                   "write": [], "chunker": "headings", "inherited": [0], "sources": [{"type": "json", "name": "feed",
                   "url": "http://127.0.0.1:9/items"}]}
        assert c.put(f"{BASE}/spaces/engineering", json=changed, headers=admin).status_code == 200
        view = c.get(f"{BASE}/spaces/engineering", headers=admin).json()
        assert view["overridden"] is True and view["read"] == ["group:engineering"]
        assert [s["type"] for s in view["sources"]] == ["files", "json"]
        assert view["editable_sources"][0]["name"] == "feed"
        assert c.get(f"{BASE}/spaces/engineering", headers=engineer).status_code == 403  # still admin-only view

        # Disconnecting its values.yaml folder removes the documents that came from it.
        assert c.put(f"{BASE}/spaces/engineering", json={**changed, "inherited": [], "sources": []},
                     headers=admin).status_code == 200
        view = c.get(f"{BASE}/spaces/engineering", headers=admin).json()
        assert view["documents"] == [] and view["inherited_sources"][0]["kept"] is False

        # Reset brings back exactly what values.yaml says.
        assert c.post(f"{BASE}/spaces/engineering/reset", headers=admin).json()["reset"] is True
        assert wait_for(lambda: c.get(f"{BASE}/spaces/engineering", headers=admin).json()["documents"])
        view = c.get(f"{BASE}/spaces/engineering", headers=admin).json()
        assert view["overridden"] is False and view["read"] == original["spaces"]["engineering"]["read"]
        assert c.post(f"{BASE}/spaces/handbook/reset", headers=admin).status_code == 400  # not in values.yaml

        # Deleting a values.yaml space sticks across restarts, though values.yaml still lists it.
        assert c.delete(f"{BASE}/spaces/engineering", headers=admin).json()["deleted"] is True
    with console_app(cfg, dist, docs_root, spaces=fresh()) as c:
        assert c.get(f"{BASE}/spaces/engineering", headers=admin).status_code == 404
        assert c.get(f"{BASE}/spaces-removed", headers=admin).json()["spaces"] == ["engineering"]
        assert c.post(f"{BASE}/spaces/engineering/reset", headers=admin).json()["reset"] is True
        assert c.get(f"{BASE}/spaces/engineering", headers=admin).status_code == 200
        assert c.get(f"{BASE}/spaces-removed", headers=admin).json()["spaces"] == []


def test_inherited_sources_must_exist():
    from types import SimpleNamespace

    from contextgw.core.config import Space
    ctx = SimpleNamespace(_yaml_spaces={"eng": Space("eng", "Eng", path="/docs")})
    config = spaces.SpaceConfig.model_validate({**HANDBOOK, "space_id": "eng", "inherited": [3], "sources": []})
    with pytest.raises(Exception, match="inherited"):
        spaces._check(ctx, config)
    clash = spaces.SpaceConfig.model_validate({**HANDBOOK, "space_id": "eng", "inherited": [0]})
    with pytest.raises(Exception, match="own name"):
        spaces._check(ctx, clash)  # its values.yaml folder and a console folder would both be "files"


EDITABLE = ("issuer", "audience", "jwks", "policy")


def security_of(c, headers) -> dict:
    return c.get(f"{BASE}/guardrails", headers=headers).json()["settings"]


def test_identity_authorization_and_limits_change_live_and_persist(cfg, dist, admin, auth, monkeypatch):
    monkeypatch.setenv("TEST_HOOK", "whsec_live_value")
    engineer = auth("dev-assistant", groups=["engineering"])
    with app_for(cfg, dist) as c:
        start = security_of(c, admin)
        assert "admin" not in start and start["webhook_secret"] is None
        change = {**{k: start[k] for k in EDITABLE}, "rate_per_minute": 2, "webhook_secret": "env:TEST_HOOK"}
        out = c.put(f"{BASE}/guardrails/settings", json=change, headers=admin)
        assert out.status_code == 200, out.text
        assert out.json()["rate_per_minute"] == 2 and out.json()["webhook_secret"] == "env:TEST_HOOK"
        codes = [c.post("/cx/v1/search", json={"query": "deploy"}, headers=engineer).status_code for _ in range(3)]
        assert codes == [200, 200, 429]  # the new limit applies at once
        assert c.put(f"{BASE}/guardrails/settings", json=change, headers=engineer).status_code == 403
    saved = Path(replace(cfg).console_spaces_file).read_text()
    assert "env:TEST_HOOK" in saved and "whsec_live_value" not in saved  # a reference, never the secret
    with app_for(cfg, dist) as c:  # a restart keeps them
        after = security_of(c, admin)
        assert after["rate_per_minute"] == 2 and after["webhook_secret_set"]
        layers = {g["name"]: g for layer in c.get(f"{BASE}/guardrails", headers=admin).json()["layers"]
                  for g in layer["guardrails"]}
        assert layers["rate-limit"]["on"] and layers["webhook-signatures"]["on"]


def test_settings_that_would_leak_are_refused(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        start = security_of(c, admin)
        base = {k: start[k] for k in EDITABLE}
        for change in ({"rate_store": "valkey://:pw@cache:6379/0"}, {"webhook_secret": "whsec_raw"}):
            refused = c.put(f"{BASE}/guardrails/settings", json={**base, **change}, headers=admin)
            assert refused.status_code in (400, 422), change
        assert security_of(c, admin) == start  # nothing changed


def test_identity_is_set_in_values_yaml_never_from_the_console(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        start = security_of(c, admin)
        elsewhere = {**{k: start[k] for k in EDITABLE}, "issuer": "https://elsewhere.example", "audience": "other"}
        assert c.put(f"{BASE}/guardrails/settings", json=elsewhere, headers=admin).status_code == 200
        after = security_of(c, admin)
        assert (after["issuer"], after["audience"]) == (start["issuer"], start["audience"])
        assert c.get("/cx/v1/spaces", headers=admin).status_code == 200  # still signed in with the same token


def test_key_sets_are_named_briefly(tmp_path, monkeypatch):
    from contextgw.extensions.console_security import key_set
    monkeypatch.chdir(tmp_path)
    assert key_set(str(tmp_path / ".contextgw" / "jwks.json")) == ("Key file", ".contextgw/jwks.json")  # relative path
    assert key_set("/etc/contextgw/jwks.json") == ("Key file", "/etc/contextgw/jwks.json")
    assert key_set("https://bot:pw@idp.example/jwks.json") == ("JWKS URL", "https://idp.example/jwks.json")
    assert key_set("auto") == ("Discovered from the issuer", None)


def b64(text: str) -> str:
    return base64.b64encode(text.encode()).decode()


def uploads_app(cfg, dist, tmp_path):
    return app_for(cfg, dist, console_uploads_dir=str(tmp_path / "uploads"))


def with_uploads(c, admin, space_id="handbook"):
    space = {"space_id": space_id, "name": "Handbook", "read": ["group:engineering"], "sources": [{"type": "upload"}]}
    assert c.post(f"{BASE}/spaces", json=space, headers=admin).status_code == 201


def test_folders_and_uploads_through_an_upload_source(cfg, dist, admin, auth, tmp_path):
    engineer = auth("dev-assistant", groups=["engineering"])
    with uploads_app(cfg, dist, tmp_path) as c:
        assert c.get(f"{BASE}/spaces/engineering/files", headers=admin).json()["connected"] is False
        refused = c.post(f"{BASE}/spaces/engineering/folders", json={"name": "x"}, headers=admin)
        assert refused.status_code == 400  # uploading needs an Upload source
        with_uploads(c, admin)
        empty = c.get(f"{BASE}/spaces/handbook/files", headers=admin).json()
        assert (empty["connected"], empty["folders"], empty["files"]) == (True, [], [])
        assert c.post(f"{BASE}/spaces/handbook/folders", json={"name": "Runbooks"}, headers=admin).status_code == 201
        assert c.post(f"{BASE}/spaces/handbook/folders", json={"name": "Runbooks"}, headers=admin).status_code == 400
        files = [{"name": "release.md", "data": b64("# Release checklist\n\nTag, build, then canary for an hour.")},
                 {"name": "notes.exe", "data": b64("nope")}]
        out = c.post(f"{BASE}/spaces/handbook/files", json={"folder": "Runbooks", "files": files}, headers=admin)
        assert out.status_code == 201, out.text
        assert [r["ok"] for r in out.json()["files"]] == [True, False]

        def found():
            hits = c.post("/cx/v1/search", json={"query": "canary for an hour"}, headers=engineer).json()["results"]
            return any(h["document_id"] == "Runbooks/release" for h in hits)
        assert wait_for(found)  # indexed by the resync that follows an upload
        root = c.get(f"{BASE}/spaces/handbook/files", headers=admin).json()
        assert root["folders"] == [{**root["folders"][0], "name": "Runbooks", "path": "Runbooks", "files": 1}]
        inside = c.get(f"{BASE}/spaces/handbook/files", params={"folder": "Runbooks"}, headers=admin).json()
        assert inside["files"][0]["name"] == "release.md" and inside["files"][0]["indexed"]

        doc = c.get(f"{BASE}/spaces/handbook/documents/Runbooks/release", headers=admin).json()
        assert doc["source"] == "upload" and doc["path"] == "Runbooks/release.md" and doc["removable"]
        assert doc["source_url"] == "cx://handbook/Runbooks/release.md"  # never a path on the server
        assert "canary for an hour" in doc["content"]
        assert any("canary for an hour" in chunk["text"] for chunk in doc["chunks"])  # each chunk's own text

        got = c.get(f"{BASE}/spaces/handbook/files/download", params={"path": "Runbooks/release.md"}, headers=admin)
        assert got.status_code == 200 and got.content == b"# Release checklist\n\nTag, build, then canary for an hour."
        assert 'filename="release.md"' in got.headers["content-disposition"]  # saved under its own name
        assert c.get(f"{BASE}/spaces/handbook/files/download", params={"path": "Runbooks/release.md"},
                     headers=engineer).status_code == 403
        assert c.get(f"{BASE}/spaces/handbook/files/download", params={"path": "Runbooks"},
                     headers=admin).status_code == 404  # a folder is not a file

        assert c.delete(f"{BASE}/spaces/handbook/files", params={"path": "Runbooks"}, headers=admin).status_code == 200
        assert wait_for(lambda: not found())  # deleting the folder removes its documents on the resync
        assert c.get(f"{BASE}/spaces/handbook/files", headers=engineer).status_code == 403


@pytest.mark.parametrize("path", ["../outside", "Runbooks/../../x", ".hidden", "a/.git", "/etc"])
def test_upload_paths_stay_inside_the_space(cfg, dist, admin, tmp_path, path):
    with uploads_app(cfg, dist, tmp_path) as c:
        with_uploads(c, admin)
        inside = c.post(f"{BASE}/spaces/handbook/folders", json={"folder": path, "name": "x"}, headers=admin)
        assert inside.status_code in (400, 404)  # an absolute path is read inside the uploads, where it does not exist
        assert c.post(f"{BASE}/spaces/handbook/folders", json={"name": path}, headers=admin).status_code == 400
        sent = c.post(f"{BASE}/spaces/handbook/files", headers=admin,
                      json={"files": [{"name": f"{path}.md", "data": b64("hi")}]}).json()
        assert not sent["files"][0]["ok"]
        assert c.delete(f"{BASE}/spaces/handbook/files", params={"path": path}, headers=admin).status_code in (400, 404)
        fetched = c.get(f"{BASE}/spaces/handbook/files/download", params={"path": path}, headers=admin)
        assert fetched.status_code in (400, 404)
    assert not (tmp_path / "outside.md").exists() and not (tmp_path / "x").exists()


def test_viewing_a_document_redacts_secrets(cfg, dist, admin, tmp_path):
    secret = "AKIAIOSFODNN7EXAMPLE"
    with uploads_app(cfg, dist, tmp_path) as c:
        with_uploads(c, admin)
        c.post(f"{BASE}/spaces/handbook/files", headers=admin,
               json={"files": [{"name": "keys.md", "data": b64(f"# Keys\n\nThe deploy key is {secret}.")}]})
        url = f"{BASE}/spaces/handbook/documents/keys"
        assert wait_for(lambda: c.get(url, headers=admin).status_code == 200)
        doc = c.get(url, headers=admin).json()
    assert secret not in doc["content"] and "secret_redacted" in doc["flags"]
    assert all(secret not in chunk["text"] for chunk in doc["chunks"])  # chunks are redacted too


MODELS = {"llm_model": "gpt-4o-mini", "embedder": "off", "reranker": "off", "tokenizer": "chars",
          "contextualizer": "lead", "extractor": "links", "summarizer": "off", "rewriter": "conversation",
          "memory": "verbatim"}


def test_models_apply_at_once_and_are_saved_for_the_next_start(cfg, dist, admin, auth):
    from contextgw.extensions import console_models

    llm = {"llm_upstream": "https://llm.example/v1", "llm_api_key": "env:TEST_LLM_KEY"}
    with app_for(cfg, dist) as c:
        view = c.get(f"{BASE}/models", headers=admin).json()
        assert view["contextualizer"] == "lead" and view["restart_needed"] is False
        assert c.get(f"{BASE}/models", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        assert c.post(f"{BASE}/restart", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        # an LLM-backed step needs a provider first
        assert c.put(f"{BASE}/models", json=MODELS | {"contextualizer": "llm"}, headers=admin).status_code == 400
        changed = c.put(f"{BASE}/models", json=MODELS | llm | {"contextualizer": "llm"}, headers=admin).json()
        assert changed["reindexing"] is True and changed["contextualizer"] == "llm"
        assert changed["llm_api_key"] == "env:TEST_LLM_KEY"  # the reference, never a value
        kept = c.put(f"{BASE}/models", json=MODELS | {"llm_upstream": llm["llm_upstream"]}, headers=admin).json()
        assert kept["llm_api_key"] == "env:TEST_LLM_KEY" and kept["reindexing"] is True  # key kept; back to lead
        secret = MODELS | {"llm_api_key": "sk-real-secret"}  # a value, not a reference
        assert c.put(f"{BASE}/models", json=secret, headers=admin).status_code == 400
    starting = replace(cfg, console_enabled=True)
    console_models.preload(starting)  # the next start uses what was saved
    assert starting.llm_upstream == llm["llm_upstream"] and starting.contextualizer == "lead"


def test_models_that_need_a_module_say_so(cfg, dist, admin):
    import importlib.util

    with app_for(cfg, dist) as c:
        needs = (({"tokenizer": "tiktoken"}, "tiktoken"), ({"embedder": "default"}, "sentence_transformers"))
        for choice, module in needs:
            status = c.put(f"{BASE}/models", json=MODELS | choice, headers=admin).status_code
            assert status == (200 if importlib.util.find_spec(module) else 400)
        if not importlib.util.find_spec("onnxruntime"):  # a marketplace model needs the Small Models module
            assert c.put(f"{BASE}/models", json=MODELS | {"reranker": "jina-tiny"}, headers=admin).status_code == 400
        assert c.put(f"{BASE}/models", json=MODELS | {"embedder": "no-such-model"}, headers=admin).status_code == 400


def test_the_marketplace_lists_pinned_embedding_and_reranking_models(cfg, dist, admin):
    from contextgw.extensions.console_models import _choice, _embedder_spec, _reranker_spec
    from contextgw.services.retrieval.models import DEFAULT_EMBEDDER, EMBEDDERS, RERANKERS

    with app_for(cfg, dist) as c:
        listed = c.get(f"{BASE}/models", headers=admin).json()["catalogue"]
    assert [e["key"] for e in listed["embedders"]] == list(EMBEDDERS)
    assert [r["key"] for r in listed["rerankers"]] == list(RERANKERS)
    for catalogue in (EMBEDDERS, RERANKERS):
        for key, entry in catalogue.items():
            spec = entry["spec"]
            assert spec["type"] == "onnx" and spec["file"].endswith(".onnx")
            assert key in ("bge-small", "minilm-l6") or len(spec["revision"]) == 40  # pinned to a commit
    assert _embedder_spec({"embedder": "bge-m3"})["model"] == "Xenova/bge-m3"
    assert _reranker_spec({"reranker": "jina-tiny"})["model"] == "jinaai/jina-reranker-v1-tiny-en"
    assert _choice(DEFAULT_EMBEDDER, EMBEDDERS) == ("bge-small", None)  # the default reads back as its key
    assert _choice({"model": "me/my-model"}, EMBEDDERS) == ("custom", "me/my-model")


def test_the_overview_shows_each_service_the_gateway_relies_on(cfg, dist, admin, auth, needs_services):
    with app_for(cfg, dist) as c:
        assert wait_for(lambda: all(d["status"] != "checking" for d in
                                    c.get(f"{BASE}/dependencies", headers=admin).json()["dependencies"]))
        view = c.get(f"{BASE}/dependencies", headers=admin).json()
        assert view["interval"] == 15 and view["checked_at"]
        found = {d["id"]: d for d in view["dependencies"]}
        assert found["postgres"]["status"] in ("ok", "slow") and found["postgres"]["ms"] is not None
        assert "@" not in (found["postgres"]["target"] or "")  # never the DSN's credentials
        assert "postgres" in found
        assert c.get(f"{BASE}/dependencies", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403


def test_a_space_can_set_its_chunk_size_and_overlap(cfg, dist, docs_root, admin):
    with console_app(cfg, dist, docs_root) as c:
        sized = HANDBOOK | {"chunk_size": 600, "chunk_overlap": 60}
        assert c.post(f"{BASE}/spaces", json=sized, headers=admin).status_code == 201
        view = c.get(f"{BASE}/spaces/handbook", headers=admin).json()
        assert (view["chunk_size"], view["chunk_overlap"]) == (600, 60)
        assert view["chunk_effective"] == {"size": 600, "overlap": 60}
        assert c.post(f"{BASE}/spaces", json=HANDBOOK | {"space_id": "tiny", "chunk_size": 10},
                      headers=admin).status_code == 400
        engineering = c.get(f"{BASE}/spaces/engineering", headers=admin).json()
        assert engineering["chunk_size"] is None and engineering["chunk_effective"] == {"size": 1600, "overlap": 200}


def test_a_collection_from_another_embedder_is_refused_clearly(cfg, needs_services):
    from contextgw.core.model import Chunk
    from contextgw.db.crud import open_store

    open_store(cfg).upsert([Chunk("s:a:0", "a", "s", "four dimensions", {"title": "a"})], [[1.0, 0.0, 0.0, 0.0]])
    with pytest.raises(ValueError, match="4-dimension vectors but the embedder makes 3"):
        open_store(cfg, 3)


def test_issued_tokens_are_listed_revoked_and_renewed(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        body = {"subject": "support-bot", "groups": ["engineering"], "act": "alice", "ttl_hours": 1}
        made = c.post(f"{BASE}/tokens", json=body, headers=admin).json()
        agent = {"Authorization": f"Bearer {made['token']}"}

        assert c.get(f"{BASE}/tokens", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        listed = c.get(f"{BASE}/tokens", headers=admin).json()["tokens"]
        mine = next(t for t in listed if t["id"] == made["id"])
        assert mine["subject"] == "support-bot" and mine["groups"] == ["engineering"] and mine["act"] == "alice"
        assert mine["status"] == "active"
        assert made["token"] not in json.dumps(listed)  # the token itself is never stored or shown again
        assert made["token"] not in (Path(cfg.jwks).parent / "tokens.json").read_text()

        renewed = c.post(f"{BASE}/tokens/{made['id']}/renew", json={"ttl_hours": 2}, headers=admin)
        assert renewed.status_code == 201 and renewed.json()["expires_in"] == 7200
        assert renewed.json()["subject"] == "support-bot" and renewed.json()["act"] == "alice"
        assert c.get("/cx/v1/spaces", headers=agent).status_code == 401  # renewing retires the old token
        fresh = {"Authorization": f"Bearer {renewed.json()['token']}"}
        assert c.get("/cx/v1/spaces", headers=fresh).status_code == 200

        assert c.post(f"{BASE}/tokens/{renewed.json()['id']}/revoke", headers=admin).status_code == 200
        assert c.get("/cx/v1/spaces", headers=fresh).status_code == 401
        statuses = {t["id"]: t["status"] for t in c.get(f"{BASE}/tokens", headers=admin).json()["tokens"]}
        assert statuses[made["id"]] == "revoked" and statuses[renewed.json()["id"]] == "revoked"

        assert c.post(f"{BASE}/tokens/{'0' * 32}/revoke", headers=admin).status_code == 404
        assert c.post(f"{BASE}/tokens/not-an-id/revoke", headers=admin).status_code in (400, 404)
        renew_revoked = c.post(f"{BASE}/tokens/{made['id']}/renew", json={"ttl_hours": 1}, headers=admin)
        assert renew_revoked.status_code == 400  # revoked stays revoked


def test_tokens_last_up_to_a_year_or_never_expire(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        year = c.post(f"{BASE}/tokens", json={"subject": "support-bot", "ttl_hours": 8760}, headers=admin).json()
        assert year["expires_in"] == 8760 * 3600
        too_long = c.post(f"{BASE}/tokens", json={"subject": "support-bot", "ttl_hours": 8761}, headers=admin)
        assert too_long.status_code == 400
        never = c.post(f"{BASE}/tokens/{year['id']}/renew", json={"ttl_hours": 0}, headers=admin)
        assert never.status_code == 201 and never.json()["expires_in"] >= 99 * 8760 * 3600
        fresh = {"Authorization": f"Bearer {never.json()['token']}"}
        assert c.get("/cx/v1/spaces", headers=fresh).status_code == 200
        default = c.post(f"{BASE}/tokens/{never.json()['id']}/renew", headers=admin).json()
        assert default["expires_in"] == 168 * 3600


def test_traces_show_each_request_span_by_span(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        found = c.post("/cx/v1/search", json={"query": "roll back a deployment", "mode": "keyword"},
                       headers=auth("dev-assistant", groups=["engineering"])).json()
        c.get(f"{BASE}/modules", headers=admin)
        assert c.get(f"{BASE}/traces", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        listed = c.get(f"{BASE}/traces", headers=admin).json()["traces"]
        search = next(t for t in listed if t["attributes"].get("request_id") == found["request_id"])
        assert search["name"] == "contextgw.search" and search["attributes"]["agent"] == "dev-assistant"
        assert search["spans"] >= 2 and not search["error"]
        assert not any(t["name"].startswith("contextgw.console_") for t in listed)  # the console's own calls stay out
        spans = c.get(f"{BASE}/traces/{search['trace_id']}", headers=admin).json()["spans"]
        root, *children = spans
        assert root["parent_id"] is None or root["parent_id"] not in {s["span_id"] for s in spans}
        assert "contextgw.store.keyword" in {s["name"] for s in children}
        assert all(s["offset_ms"] >= 0 and s["duration_ms"] >= 0 for s in spans)
        assert c.get(f"{BASE}/traces/{'0' * 32}", headers=admin).status_code == 404
        assert c.get(f"{BASE}/traces/not-a-trace", headers=admin).status_code == 400


def managed_app(cfg, dist):
    """The console on a gateway a control plane manages, with two tenants it made: ada (and a child) and bob."""
    from ..test_tenancy.conftest import ISSUER, SECRET, control_token
    c = app_for(replace(cfg, control_issuer=ISSUER, control_secret=SECRET), dist)
    c.__enter__()
    plane = {"Authorization": f"Bearer {control_token()}"}
    c.post("/cx/v1/control/connect", json={"name": "plane"}, headers=plane)
    for org, parent in (("ada", None), ("ada-team", "ada"), ("bob", None)):
        made = c.put(f"/cx/v1/control/orgs/{org}", json={"name": org, "parent": parent, "plan": {"id": "basic"}},
                     headers=plane)
        assert made.status_code == 200, made.text
    return c


SPACE = {"name": "Notes", "read": ["*"]}


def test_a_tenant_admin_switches_into_its_own_child_and_never_into_another_tenant(cfg, dist, auth):
    c = managed_app(cfg, dist)
    try:
        ada = auth("ada-admin", role="admin", org="ada")
        made = c.post(f"{BASE}/spaces", headers={**ada, "X-CX-Org": "ada-team"}, json={**SPACE, "space_id": "inner"})
        assert made.status_code == 201, made.text
        moved = c.post(f"{BASE}/spaces", headers={**ada, "X-CX-Org": "bob"}, json={**SPACE, "space_id": "outer"})
        assert moved.status_code == 201
        tree = {o["org_id"]: o["spaces"] for o in c.get(f"{BASE}/orgs", headers=ada).json()["tree"]}
        assert tree == {"ada": 1, "ada-team": 1}  # the space went to ada's own, not bob's
        bob = auth("bob-admin", role="admin", org="bob")
        assert [(o["org_id"], o["spaces"]) for o in c.get(f"{BASE}/orgs", headers=bob).json()["tree"]] == [("bob", 0)]
        inner = auth("team-admin", role="admin", org="ada-team")  # a child's admin cannot climb to its parent
        upward = c.post(f"{BASE}/spaces", headers={**inner, "X-CX-Org": "ada"}, json={**SPACE, "space_id": "up"})
        assert upward.status_code == 201
        assert {o["org_id"]: o["spaces"] for o in c.get(f"{BASE}/orgs", headers=inner).json()["tree"]} == {
            "ada-team": 2}
        for path in ("users", "modules", "traces", "models"):
            assert c.get(f"{BASE}/{path}", headers={**ada, "X-CX-Org": "root"}).status_code == 403, path
        member = auth("ada-member", role="member", org="ada")  # only an admin switches
        assert c.get(f"{BASE}/orgs", headers={**member, "X-CX-Org": "ada-team"}).status_code == 403
    finally:
        c.__exit__(None, None, None)


def test_a_tenant_admin_makes_children_up_to_the_plan_while_managed(cfg, dist, auth):
    c = managed_app(cfg, dist)
    try:
        from ..test_tenancy.conftest import control_token
        c.put("/cx/v1/control/orgs/ada", json={"plan": {"id": "basic", "limits": {"orgs": 3}}},
              headers={"Authorization": f"Bearer {control_token()}"})
        ada = auth("ada-admin", role="admin", org="ada")
        listed = c.get(f"{BASE}/orgs", headers=ada).json()
        assert listed["limit"] == {"orgs": 3, "used": 2, "plan": "Standard"} and listed["editable"] is True
        assert c.put(f"{BASE}/orgs", headers=ada, json={"org_id": "ada-two", "name": "Two"}).status_code == 200
        over = c.put(f"{BASE}/orgs", headers=ada, json={"org_id": "ada-three", "name": "Three"})
        assert over.status_code == 429 and over.json()["code"] == "quota_exceeded"
        assert "the Standard plan allows 3 organizations, the main one included" in over.json()["detail"]
        assert c.put(f"{BASE}/orgs", headers=ada, json={"org_id": "ada", "name": "Ada Labs"}).status_code == 200
        suspend = c.put(f"{BASE}/orgs", headers=ada, json={"org_id": "ada-two", "name": "Two", "status": "suspended"})
        assert suspend.status_code == 400
        assert c.delete(f"{BASE}/orgs/bob", headers=ada).status_code == 404
        assert c.delete(f"{BASE}/orgs/ada-two", headers=ada).status_code == 200
    finally:
        c.__exit__(None, None, None)


def test_on_a_plain_install_an_organization_admins_header_is_ignored_as_before(cfg, dist, auth):
    from contextgw.core.model import Org
    orgs = {**cfg.orgs, "acme": Org("acme", "Acme"), "acme-eu": Org("acme-eu", "EU", parent="acme")}
    with app_for(replace(cfg, orgs=orgs), dist) as c:
        acme = auth("acme-admin", role="admin", org="acme")
        made = c.post(f"{BASE}/spaces", headers={**acme, "X-CX-Org": "acme-eu"}, json={**SPACE, "space_id": "s1"})
        assert made.status_code == 201
        tree = {o["org_id"]: o["spaces"] for o in c.get(f"{BASE}/orgs", headers=acme).json()["tree"]}
        assert tree == {"acme": 1, "acme-eu": 0}
        plain = auth("ops-bot", role="admin")  # a plain install's admin still works inside any one
        assert c.post(f"{BASE}/spaces", headers={**plain, "X-CX-Org": "acme-eu"},
                      json={**SPACE, "space_id": "s2"}).status_code == 201
        assert {o["org_id"]: o["spaces"] for o in c.get(f"{BASE}/orgs", headers=acme).json()["tree"]}["acme-eu"] == 1


def test_the_console_installs_a_module_in_the_background_and_polls_the_job(cfg, dist, admin, auth, monkeypatch,
                                                                           tmp_path):
    import time

    from contextgw.core import plugins
    from contextgw.tenancy import jobs
    monkeypatch.setattr(jobs, "lock_file", lambda: tmp_path / ".module-job.lock")
    monkeypatch.setattr(market, "install", lambda cfg, name, version=None: {"extra": name, "installed": True,
                                                                             "restart_required": False})
    name = next(iter(plugins.MODULES))
    with app_for(cfg, dist, console_allow_install=True) as c:
        reply = c.post(f"{BASE}/modules/install", json={"extra": name}, headers={**admin, "Prefer": "respond-async"})
        assert reply.status_code == 202 and reply.headers["location"].startswith(f"{BASE}/modules/jobs/")
        job_id = reply.json()["job_id"]
        for _ in range(100):
            job = c.get(f"{BASE}/modules/jobs/{job_id}", headers=admin).json()
            if job["state"] == "succeeded":
                break
            time.sleep(0.02)
        assert job["state"] == "succeeded" and job["result"]["installed"] is True
        assert c.get(f"{BASE}/modules/jobs/{job_id}", headers=auth("dev", role="developer")).status_code == 403
        assert c.post(f"{BASE}/modules/install", json={"extra": "no-such-module"},
                      headers={**admin, "Prefer": "respond-async"}).status_code == 404
        assert c.post(f"{BASE}/modules/install", json={"extra": name}, headers=admin).json()["installed"] is True

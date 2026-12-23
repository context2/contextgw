# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""console.base: one console build served under /console (the default) or at the root of the host."""
import re
import urllib.parse
from dataclasses import replace
from pathlib import Path

import pytest
import yaml

from contextgw.core import config
from contextgw.extensions import sso

from ..conftest import ROOT
from .test_console import app_for
from .test_oauth import authorize_query, register, start_device
from .test_sso import ALICE, MARK

PAGE = ('<!doctype html><meta name="console-base" content="__CONSOLE_BASE__">'
        '<script type="module" src="__CONSOLE_BASE__assets/app.js"></script><title>Context Gateway console</title>')
BUILT = Path(ROOT) / "console" / "dist"


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text(PAGE)
    (folder / "assets" / "app.js").write_text("export {};")
    (folder / "favicon.svg").write_text("<svg/>")
    return folder


def at_root(cfg, dist, **more):
    return app_for(replace(cfg, console_base="/", **more), dist)


def test_the_default_base_fills_in_console(cfg, dist):
    with app_for(cfg, dist) as c:
        page = c.get("/console/spaces/new")
        assert 'content="/console/"' in page.text and 'src="/console/assets/app.js"' in page.text
        assert c.get("/console/assets/app.js").text == "export {};"
        assert c.get("/console/index.html").text == page.text  # the page is always served filled in
        assert c.get("/login", follow_redirects=False).status_code == 404


def test_at_the_root_the_console_is_served_at_slash(cfg, dist):
    with at_root(cfg, dist) as c:
        page = c.get("/")
        assert page.status_code == 200 and page.headers["cache-control"] == "no-cache"
        assert 'content="/"' in page.text and 'src="/assets/app.js"' in page.text
        assert "default-src 'self'" in page.headers["content-security-policy"]
        assert "Context Gateway console" in c.get("/spaces/company").text  # deep links load the app
        asset = c.get("/assets/app.js")
        assert asset.text == "export {};" and "immutable" in asset.headers["cache-control"]
        assert c.get("/favicon.svg").text == "<svg/>"
        missing = c.get("/assets/gone.js")
        assert missing.status_code == 404 and missing.headers["content-type"] == "application/problem+json"
        assert "Context Gateway console" in c.get("/..%2Fvalues.yaml").text  # never a file outside the build


def test_at_the_root_the_api_keeps_its_paths_and_its_json_404(cfg, dist):
    with at_root(cfg, dist) as c:
        assert c.get("/cx/v1/health/ready").status_code == 200
        assert c.get("/.well-known/jwks.json").json()["keys"]
        for path in ("/cx/v1/nope", "/cx/v1/console/nope", "/.well-known/nope", "/mcp/nope", "/a2a/nope",
                     "/oauth/nope", "/v1/nope"):
            r = c.get(path)
            assert r.status_code == 404 and r.headers["content-type"] == "application/problem+json", path
            assert "content-security-policy" not in r.headers, path
        assert c.post("/cx/v1/nope", json={}).status_code == 404
        assert c.post("/mcp", json={}).status_code == 401  # MCP still answers, and asks for a token
        assert c.get("/cx/v1/admin/console/modules").status_code == 401


def test_at_the_root_old_console_addresses_move_to_the_same_page(cfg, dist):
    with at_root(cfg, dist) as c:
        moved = c.get("/console/foo?x=1", follow_redirects=False)
        assert moved.status_code == 308 and moved.headers["location"] == "/foo?x=1"
        assert c.get("/console", follow_redirects=False).headers["location"] == "/"
        assert c.get("/console/", follow_redirects=False).headers["location"] == "/"


def test_at_the_root_sign_in_returns_to_callback_with_a_root_cookie(cfg, dist, spec, provider):
    plain = {k: v for k, v in spec.items() if k != "redirect_uri"}  # the default redirect URI follows the base
    with at_root(replace(cfg, sso=plain), dist) as c:
        r = c.get("/login", params={"next": "/audit"}, follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"].startswith(f"{provider.url}/authorize?")
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(r.headers["location"]).query)
        assert query["redirect_uri"] == ["http://testserver/callback"]
        login = r.headers["set-cookie"]
        assert "contextgw_login" in login and re.search(r"[Pp]ath=/(;|$)", login)
        code, state = provider.authorize(r.headers["location"], **ALICE)
        back = c.get("/callback", params={"code": code, "state": state}, follow_redirects=False)
        assert back.status_code == 303 and back.headers["location"] == "/audit"
        assert c.get("/cx/v1/console/me").json()["email"] == "alice@example.com"
        assert c.get("/console/login", follow_redirects=False).headers["location"] == "/login"
        out = c.post("/cx/v1/console/logout", headers=MARK).json()["redirect"]
        assert out.endswith("post_logout_redirect_uri=http%3A%2F%2Ftestserver%2F")


def test_at_the_root_the_sign_in_link_and_its_failure_use_root_paths(cfg, dist):
    with at_root(cfg, dist) as c:
        link = sso.make_link(replace(cfg, console_base="/"))
        assert link.startswith("http://localhost:8080/link?token=")
        signed = c.get(link.removeprefix("http://localhost:8080"), follow_redirects=False)
        assert signed.status_code == 303 and signed.headers["location"] == "/"
        assert c.get("/link?token=nope", follow_redirects=False).headers["location"] == "/login?retry=1"


def test_next_at_the_root_is_a_console_page_and_never_another_site():
    assert sso.safe_next("/page", "") == "/page"
    assert sso.safe_next("/spaces/new?x=1", "") == "/spaces/new?x=1"
    assert sso.safe_next("/cx/v1/oauth/authorize?client_id=a", "") == "/cx/v1/oauth/authorize?client_id=a"
    assert sso.safe_next(None, "") == "/"
    for bad in ("//evil.example", "/a/../b", "https://evil.example/", "evil", "/\\evil", "/cx/v1/admin/status",
                "/.well-known/jwks.json", "/mcp"):
        assert sso.safe_next(bad, "") == "/", bad
    assert sso.safe_next("/page") == "/console/"  # under /console only its own pages
    assert sso.safe_next("/console/page") == "/console/page"


def test_at_the_root_oauth_consent_and_the_device_flow_use_root_pages(cfg, dist, spec):
    with at_root(replace(cfg, sso=spec), dist) as c:
        app = register(c).json()["client_id"]
        r = c.get(f"/cx/v1/oauth/authorize?{authorize_query(app)}", follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"].startswith("/login?next=%2Fcx%2Fv1%2Foauth%2Fauthorize")
        stopped = c.get(f"/cx/v1/oauth/authorize?{authorize_query('nobody')}", follow_redirects=False)
        assert stopped.headers["location"] == "/denied?reason=oauth-client"
        began = start_device(c).json()
        assert began["verification_uri"] == "http://testserver/device"
        assert began["verification_uri_complete"] == f"http://testserver/device?user_code={began['user_code']}"


def test_at_the_root_a_console_host_needs_no_redirect(cfg, dist):
    with at_root(cfg, dist, control_console_host="console.example.com") as c:
        there = c.get("/", headers={"host": "console.example.com"}, follow_redirects=False)
        assert there.status_code == 200 and 'content="/"' in there.text


def test_console_base_is_read_from_values_and_checked(tmp_path):
    (tmp_path / "values.yaml").write_text(yaml.safe_dump({"console": {"base": "/"}}))
    assert config.load(tmp_path / "values.yaml").console_base == "/"
    (tmp_path / "values.yaml").write_text(yaml.safe_dump({"console": {"base": "/admin/"}}))
    loaded = config.load(tmp_path / "values.yaml")
    assert loaded.console_base == "/admin" and config.console_url(loaded, "login") == "/admin/login"
    (tmp_path / "values.yaml").write_text(yaml.safe_dump({"limits": {"rate_per_minute": 5}}))
    assert config.load(tmp_path / "values.yaml").console_base == "/console"
    for bad in ("console", "//evil", "/a/../b", "/x?y", "/cx", "/mcp/console"):
        (tmp_path / "values.yaml").write_text(yaml.safe_dump({"console": {"base": bad}}))
        with pytest.raises(config.ConfigError):
            config.load(tmp_path / "values.yaml")


@pytest.mark.parametrize("base", ["/console", "/"])
def test_the_real_build_resolves_its_script_and_assets_under_either_base(cfg, base):
    if not (BUILT / "index.html").exists():
        pytest.skip("the console is not built (make console)")
    prefix = "" if base == "/" else base
    with app_for(replace(cfg, console_base=base), BUILT) as c:
        html = c.get(f"{prefix}/overview").text
        assert f'content="{prefix}/"' in html and "__CONSOLE_BASE__" not in html
        refs = re.findall(r'(?:src|href)="([^"]+)"', html)
        assert any(r.endswith(".js") for r in refs)
        for ref in refs:
            assert ref.startswith(f"{prefix}/"), ref
            got = c.get(ref)
            assert got.status_code == 200 and "<!doctype" not in got.text[:20].lower(), ref


@pytest.mark.parametrize("base", ["/console", "/"])
def test_the_sign_in_pages_under_gate_are_the_console_with_its_policy(cfg, dist, base):
    with app_for(replace(cfg, console_base=base), dist) as c:
        page = c.get("/gate/signin", params={"authId": "a", "executionId": "e"})
        assert page.status_code == 200 and "Context Gateway console" in page.text
        assert "frame-ancestors 'none'" in page.headers["content-security-policy"]

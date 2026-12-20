# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""`cx login`, `cx logout` and `cx whoami`: sign in to a gateway from the command line with a device code (RFC 8628)."""
import json
import os
import sys
import time
from pathlib import Path
from typing import Annotated

import httpx
import typer

CLIENT = "cx-cli"
DEVICE = "urn:ietf:params:oauth:grant-type:device_code"


def credentials() -> Path:
    base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    return base / "contextgw" / "credentials.json"


def saved() -> dict:
    path = credentials()
    return json.loads(path.read_text()) if path.exists() else {}


def keep(server: str, tokens: dict) -> None:
    path = credentials()
    path.parent.mkdir(parents=True, exist_ok=True)
    everything = {**saved(), server: {**tokens, "expires_at": int(time.time()) + int(tokens.get("expires_in", 0))}}
    path.write_text(json.dumps(everything, indent=2))
    path.chmod(0o600)


def sign_in(http: httpx.Client, server: str, say=print, sleep=time.sleep, scope: str = "") -> dict:
    """Ask for a code, show it, and wait for the person to approve it in the browser."""
    started = http.post(f"{server}/oauth/device_authorization", data={"client_id": CLIENT, "scope": scope})
    started.raise_for_status()
    flow = started.json()
    say(f"Open {flow['verification_uri']} and enter {flow['user_code']}")
    say(f"or open {flow['verification_uri_complete']}")
    interval, deadline = int(flow.get("interval", 5)), time.time() + int(flow.get("expires_in", 600))
    while time.time() < deadline:
        sleep(interval)
        answer = http.post(f"{server}/oauth/token", data={"grant_type": DEVICE, "client_id": CLIENT,
                                                          "device_code": flow["device_code"]})
        body = answer.json()
        if answer.status_code == 200:
            return body
        problem = body.get("error")
        if problem == "slow_down":
            interval += 5
        elif problem != "authorization_pending":
            raise SystemExit(f"sign in failed: {body.get('error_description') or problem}")
    raise SystemExit("the code expired before it was approved; run the command again")


def fresh(http: httpx.Client, server: str) -> str:
    """The stored access token, renewed with the refresh token when it has run out."""
    held = saved().get(server)
    if not held:
        raise SystemExit(f"not signed in to {server}: run `cx login`")
    if held["expires_at"] > time.time() + 30:
        return held["access_token"]
    answer = http.post(f"{server}/oauth/token", data={"grant_type": "refresh_token", "client_id": CLIENT,
                                                      "refresh_token": held["refresh_token"]})
    if answer.status_code != 200:
        raise SystemExit("the sign-in expired: run `cx login` again")
    keep(server, answer.json())
    return answer.json()["access_token"]


def register(app: typer.Typer, state: dict) -> None:
    def where(server: str | None) -> str:
        return (server or os.environ.get("CX_SERVER") or state["cfg"].resource or "http://localhost:8080").rstrip("/")

    Server = Annotated[str | None, typer.Option(help="the gateway's URL; default $CX_SERVER, else identity.resource")]

    @app.command("login")
    def login(server: Server = None):
        """Sign in to a gateway: it shows a code to approve in the browser, and the token is kept for `cx`."""
        target = where(server)
        with httpx.Client(timeout=30) as http:
            keep(target, sign_in(http, target))
        print(f"signed in to {target}")

    @app.command("logout")
    def logout(server: Server = None):
        """Forget the sign-in, and revoke it at the gateway."""
        target, held = where(server), saved()
        if target not in held:
            sys.exit(f"not signed in to {target}")
        with httpx.Client(timeout=30) as http:
            for kind in ("refresh_token", "access_token"):
                http.post(f"{target}/oauth/revoke", data={"token": held[target][kind], "client_id": CLIENT})
        del held[target]
        credentials().write_text(json.dumps(held, indent=2))
        print(f"signed out of {target}")

    @app.command("whoami")
    def whoami(server: Server = None):
        """Who the gateway says you are, and what you may read."""
        target = where(server)
        with httpx.Client(timeout=30) as http:
            token = fresh(http, target)
            me = http.get(f"{target}/cx/v1/me", headers={"Authorization": f"Bearer {token}", "X-CX-Console": "1"})
        if me.status_code != 200:
            sys.exit(f"the gateway answered {me.status_code}")
        body = me.json()
        print(f"{body.get('email') or body['sub']} ({body.get('role') or 'user'})")
        print("groups: " + (", ".join(body["groups"]) or "none"))
        print("spaces: " + (", ".join(s["space_id"] for s in body["spaces"]) or "none"))

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Your identity provider, beside the gateway's own issuer. With `identity.provider` naming its issuer, tokens from
that IdP are trusted as well as the gateway's own. With its admin client too, the console registers one OAuth client
per agent at the IdP (RFC 7591 Dynamic Client Registration) using an admin client of its own, then gets that agent's
token with the client credentials grant. The gateway records which client is which agent, with the groups and scopes
given in the console, so a token from that client is that agent: grants, the audit log and revocation work per
agent. Revoking deletes the client at the IdP and refuses its tokens from the next request on.

Only the admin client's secret is configured (as an env: reference); an agent's secret is shown once, to give the
agent, and never stored, so the agent renews its own token with it."""

import json
import logging
import os
import threading
import time
from functools import lru_cache
from pathlib import Path

import httpx
import jwt

from contextgw.core.config import Config, resolve_env
from contextgw.core.model import ContextgwError, Principal
from contextgw.providers.resilience import CircuitOpen, request

log = logging.getLogger("contextgw")
REGISTRY = "idp-agents.json"  # client id -> agent, beside the audit log in the data directory
NAME_PREFIX = "contextgw-"  # what the registered clients are called at the IdP, so they are easy to find there
_writing = threading.Lock()
_admin: dict = {}  # the admin client's current token and when it expires


def trusted(cfg: Config) -> dict | None:
    """The identity provider the gateway trusts beside its own issuer, if one is configured."""
    spec = cfg.identity_provider
    return spec if spec and spec.get("issuer") else None


def enabled(cfg: Config) -> bool:
    """Whether the console issues agent tokens through the IdP: it is trusted and its admin client is set."""
    spec = trusted(cfg)
    return bool(spec and spec.get("client_id") and spec.get("client_secret"))


def _registry(cfg: Config) -> Path:
    return Path(cfg.audit).parent / REGISTRY


def agents(cfg: Config) -> dict[str, dict]:
    """Every agent registered through the IdP, by client id, revoked ones included."""
    path = _registry(cfg)
    try:
        return dict(_read(str(path), path.stat().st_mtime_ns))
    except FileNotFoundError:
        return {}


@lru_cache(maxsize=4)
def _read(path: str, _mtime_ns: int) -> dict[str, dict]:
    """Cached per file and modification time: read on every request, so a revocation applies at the very next."""
    return json.loads(Path(path).read_text())


def _save(cfg: Config, entries: dict[str, dict]) -> None:
    path = _registry(cfg)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(entries, indent=2))
    os.replace(temporary, path)  # readers see the old file or the new one, never half of one


def client_of(claims: dict) -> str | None:
    """The OAuth client a token was issued to: `azp`, else `client_id` (RFC 9068), else the subject."""
    for claim in ("azp", "client_id", "sub"):
        if isinstance(claims.get(claim), str):
            return claims[claim]
    return None


def audiences(cfg: Config) -> list[str]:
    """What `aud` may be in the IdP's tokens: the audience, or a client registered here (an IdP that sets `aud` to the
    client id)."""
    spec = trusted(cfg) or {}
    return [spec.get("audience") or cfg.audience,
            *(cid for cid, entry in agents(cfg).items() if not entry.get("revoked_at"))]


def _settings(cfg: Config) -> dict:
    """The admin client and the IdP's endpoints: configured, else from the issuer's discovery metadata."""
    from contextgw.guardrails.identity import metadata

    spec = resolve_env(trusted(cfg) or {})
    if not (spec.get("client_id") and spec.get("client_secret")):
        raise ContextgwError("invalid_request", "identity.provider needs issuer, client_id and client_secret")
    token_url, registration_url = spec.get("token_url"), spec.get("registration_url")
    if not (token_url and registration_url):
        try:
            meta = metadata(spec["issuer"])
        except Exception:
            meta = {}
        token_url = token_url or meta.get("token_endpoint")
        registration_url = registration_url or meta.get("registration_endpoint")
    if not token_url or not registration_url:
        raise ContextgwError("invalid_request", "set identity.provider.token_url and registration_url; the issuer's "
                             "discovery metadata does not name them")
    return {**spec, "token_url": token_url, "registration_url": registration_url}


def _call(method: str, url: str, **kwargs) -> httpx.Response:
    """One call to the IdP, its 4xx answers returned rather than raised so its reason can be shown."""
    try:
        return request(method, url, timeout=15, **kwargs)
    except httpx.HTTPStatusError as e:
        return e.response
    except (httpx.TransportError, CircuitOpen):
        raise ContextgwError("unavailable", "the identity provider did not answer") from None


def _token(token_url: str, client_id: str, client_secret: str, scope: str | None) -> dict:
    form = {"grant_type": "client_credentials"} | ({"scope": scope} if scope else {})
    answer = _call("POST", token_url, data=form, auth=(client_id, client_secret), attempts=2)
    if answer.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused the client: {_why(answer)}")
    return answer.json()


def _why(answer: httpx.Response) -> str:
    """The IdP's own reason, from an OAuth error body; never anything else it sent."""
    try:
        body = answer.json()
    except ValueError:
        return f"HTTP {answer.status_code}"
    return str(body.get("error_description") or body.get("error") or f"HTTP {answer.status_code}")[:200]


def _admin_token(s: dict) -> str:
    """The admin client's token, reused until a minute before it expires."""
    with _writing:
        if _admin.get("for") == s["client_id"] and _admin.get("until", 0) > time.time():
            return _admin["token"]
    got = _token(s["token_url"], s["client_id"], s["client_secret"], s.get("scope"))
    with _writing:
        _admin.update({"for": s["client_id"], "token": got["access_token"],
                       "until": time.time() + int(got.get("expires_in", 300)) - 60})
    return got["access_token"]


def issue(cfg: Config, agent: str, groups: list[str], scopes: list[str]) -> dict:
    """Register an OAuth client for the agent at the IdP and get its first token. The answer carries the agent's
    client id and secret, shown once; the gateway keeps only which client is which agent."""
    s = _settings(cfg)
    body = {"client_name": f"{NAME_PREFIX}{agent}", "grant_types": ["client_credentials"],
            "token_endpoint_auth_method": "client_secret_basic"}
    made = _call("POST", s["registration_url"], json=body, attempts=1,
                 headers={"Authorization": f"Bearer {_admin_token(s)}"})
    if made.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused to register {agent}: {_why(made)}")
    client = made.json()
    client_id, secret = client["client_id"], client.get("client_secret")
    if not secret:
        raise ContextgwError("unavailable", "the identity provider registered the client without a secret")
    location = client.get("registration_client_uri") or f"{s['registration_url'].rstrip('/')}/{client_id}"
    with _writing:
        entries = agents(cfg)
        entries[client_id] = {"agent": agent, "groups": groups, "scopes": scopes, "issued_at": int(time.time()),
                              "revoked_at": None, "location": location}
        _save(cfg, entries)
    try:
        got = _token(s["token_url"], client_id, secret, s.get("agent_scope"))  # cx: scopes are enforced here
    except ContextgwError:
        revoke(cfg, client_id)  # a client that cannot get a token is no use to anyone
        raise
    return {"token": got["access_token"], "expires_in": int(got.get("expires_in", 0)) or None,
            "client_id": client_id, "client_secret": secret, "token_url": s["token_url"]}


def revoke(cfg: Config, client_id: str) -> dict | None:
    """Refuse the agent's tokens from the next request on, and delete its client at the IdP. None when no such agent
    was registered here. The IdP may be unreachable: the refusal here does not wait for it."""
    with _writing:
        entries = agents(cfg)
        entry = entries.get(client_id)
        if entry is None:
            return None
        if not entry["revoked_at"]:
            entry["revoked_at"] = int(time.time())
            _save(cfg, entries)
    try:
        s = _settings(cfg)
        gone = _call("DELETE", entry["location"], attempts=2, headers={"Authorization": f"Bearer {_admin_token(s)}"})
        if gone.status_code >= 400 and gone.status_code != 404:
            raise ContextgwError("invalid_request", _why(gone))
    except Exception as e:  # still refused here; the client can be removed at the IdP by hand
        log.warning("agent %s revoked here, but its client %s was not deleted at the IdP: %s", entry["agent"],
                    client_id, e.message if isinstance(e, ContextgwError) else type(e).__name__)
    return entry


def principal(cfg: Config, claims: dict):
    """The agent a token's client was registered as, or None when the client is not one registered here."""
    from contextgw.guardrails.identity import _grant

    client = client_of(claims)
    entry = agents(cfg).get(client) if client else None
    if entry is None:
        return None
    if entry.get("revoked_at"):
        raise jwt.InvalidTokenError("token revoked")
    grants = tuple(dict.fromkeys(_grant(name) for name in entry.get("groups", [])))
    return Principal(entry["agent"], None, grants, tuple(entry.get("scopes", [])))

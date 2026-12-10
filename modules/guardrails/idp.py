# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Your identity provider, beside the gateway's own issuer. With `identity.provider` naming its issuer, tokens from
that IdP are trusted as well as the gateway's own. With the client of a standard OpenID Connect application set too,
the console provisions each agent as a user at the IdP (SCIM 2.0, RFC 7644) and gets that user's token from the IdP
with the password grant, so the agent gets one bearer token, as it would from the gateway's own issuer.

The gateway records which IdP user is which agent, with the groups and scopes given in the console, so a token for
that user is that agent: grants, the audit log, renewal and revocation work per agent. The user's password is
random, used once to get the token and never stored; renewing sets a new one. Only the application's secret is
configured, as an env: reference."""

import json
import logging
import os
import secrets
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
REGISTRY = "idp-agents.json"  # IdP user id -> agent, beside the audit log in the data directory
SCIM_USER = "urn:ietf:params:scim:schemas:core:2.0:User"
SCIM_PATCH = "urn:ietf:params:scim:api:messages:2.0:PatchOp"
_writing = threading.Lock()
_admin: dict = {}  # the application's own token, for SCIM calls, and when it expires


def trusted(cfg: Config) -> dict | None:
    """The identity provider the gateway trusts beside its own issuer, if one is configured."""
    spec = cfg.identity_provider
    return spec if spec and spec.get("issuer") else None


def enabled(cfg: Config) -> bool:
    """Whether the console provisions agents at the IdP: it is trusted and its application's client is set."""
    spec = trusted(cfg)
    return bool(spec and spec.get("client_id") and spec.get("client_secret"))


def _registry(cfg: Config) -> Path:
    return Path(cfg.audit).parent / REGISTRY


def agents(cfg: Config) -> dict[str, dict]:
    """Every agent provisioned at the IdP, by its user id there, revoked ones included."""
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


def audiences(cfg: Config) -> list[str]:
    """What `aud` may be in the IdP's tokens: the audience, or the application's client id, which most IdPs put in a
    password grant token."""
    spec = trusted(cfg) or {}
    client_id = resolve_env(spec.get("client_id")) if enabled(cfg) else None
    return [spec.get("audience") or cfg.audience, *([client_id] if client_id else [])]


def _scim_default(issuer: str) -> str | None:
    """SCIM's base on WSO2 Identity Server and Asgardeo, whose issuer is `<tenant>/oauth2/token`; unknown elsewhere."""
    base, found, _ = issuer.rstrip("/").rpartition("/oauth2/token")
    return f"{base}/scim2" if found else None


def _settings(cfg: Config) -> dict:
    """The application's client and the IdP's endpoints: configured, else the token endpoint from the issuer's
    discovery metadata and SCIM's base from the issuer's form."""
    from contextgw.guardrails.identity import metadata

    spec = resolve_env(trusted(cfg) or {})
    if not (spec.get("client_id") and spec.get("client_secret")):
        raise ContextgwError("invalid_request", "identity.provider needs issuer, client_id and client_secret")
    token_url = spec.get("token_url")
    if not token_url:
        try:
            token_url = metadata(spec["issuer"]).get("token_endpoint")
        except Exception:
            token_url = None
    scim_url = spec.get("scim_url") or _scim_default(spec["issuer"])
    if not token_url or not scim_url:
        raise ContextgwError("invalid_request", "set identity.provider.token_url and scim_url; they cannot be found "
                             "from the issuer")
    return {**spec, "token_url": token_url, "scim_url": scim_url.rstrip("/")}


def _call(method: str, url: str, **kwargs) -> httpx.Response:
    """One call to the IdP, its 4xx answers returned rather than raised so its reason can be shown."""
    try:
        return request(method, url, timeout=15, **kwargs)
    except httpx.HTTPStatusError as e:
        return e.response
    except (httpx.TransportError, CircuitOpen):
        raise ContextgwError("unavailable", "the identity provider did not answer") from None


def _why(answer: httpx.Response) -> str:
    """The IdP's own reason, from an OAuth or SCIM error body; never anything else it sent."""
    try:
        body = answer.json()
    except ValueError:
        return f"HTTP {answer.status_code}"
    if not isinstance(body, dict):
        return f"HTTP {answer.status_code}"
    return str(body.get("error_description") or body.get("error") or body.get("detail") or
               f"HTTP {answer.status_code}")[:200]


def _token(s: dict, form: dict, scope: str | None) -> dict:
    """A token from the IdP's token endpoint, the application authenticating with its own client."""
    answer = _call("POST", s["token_url"], data=form | ({"scope": scope} if scope else {}),
                   auth=(s["client_id"], s["client_secret"]), attempts=2)
    if answer.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused the token request: {_why(answer)}")
    return answer.json()


def _admin_token(s: dict) -> str:
    """The application's own token, for SCIM, reused until a minute before it expires."""
    with _writing:
        if _admin.get("for") == s["client_id"] and _admin.get("until", 0) > time.time():
            return _admin["token"]
    got = _token(s, {"grant_type": "client_credentials"}, s.get("scope"))
    with _writing:
        _admin.update({"for": s["client_id"], "token": got["access_token"],
                       "until": time.time() + int(got.get("expires_in", 300)) - 60})
    return got["access_token"]


def _scim(s: dict, method: str, url: str, body: dict | None = None) -> httpx.Response:
    return _call(method, url, json=body, attempts=1 if method == "POST" else 2,
                 headers={"Authorization": f"Bearer {_admin_token(s)}", "Accept": "application/scim+json"})


def _password() -> str:
    """Random, and with every character class a password policy may ask for."""
    return f"{secrets.token_urlsafe(24)}Aa1!"


def _user_token(s: dict, username: str, password: str) -> dict:
    got = _token(s, {"grant_type": "password", "username": username, "password": password}, s.get("user_scope"))
    return {"token": got["access_token"], "expires_in": int(got.get("expires_in", 0)) or None}


def issue(cfg: Config, agent: str, groups: list[str], scopes: list[str]) -> dict:
    """Create the agent as a user at the IdP and get its first token. The gateway keeps only which user is which
    agent; the password is used once and dropped."""
    s = _settings(cfg)
    password = _password()
    made = _scim(s, "POST", f"{s['scim_url']}/Users",
                 {"schemas": [SCIM_USER], "userName": agent, "password": password,
                  "name": {"givenName": agent, "familyName": "Context Gateway agent"}})
    if made.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused to create {agent}: {_why(made)}")
    user = made.json()
    user_id = user["id"]
    with _writing:
        entries = agents(cfg)
        entries[user_id] = {"agent": agent, "username": user.get("userName") or agent, "groups": groups,
                            "scopes": scopes, "issued_at": int(time.time()), "renewed_at": None, "revoked_at": None,
                            "location": user.get("meta", {}).get("location") or f"{s['scim_url']}/Users/{user_id}"}
        _save(cfg, entries)
    try:
        got = _user_token(s, entries[user_id]["username"], password)
    except ContextgwError:
        revoke(cfg, user_id)  # a user that cannot get a token is no use to anyone
        raise
    return {**got, "user_id": user_id}


def renew(cfg: Config, user_id: str) -> dict:
    """A new token for the agent: a new password at the IdP, its token, and the agent's earlier tokens refused."""
    s = _settings(cfg)
    entry = agents(cfg).get(user_id)
    if entry is None:
        raise ContextgwError("not_found", "no agent with that id was provisioned here")
    if not entry.get("username"):  # registered as an OAuth client, so it has no user to renew
        raise ContextgwError("invalid_request", "this agent predates user provisioning; revoke it and issue a new one")
    if entry["revoked_at"]:
        raise ContextgwError("invalid_request", "a revoked token cannot be renewed; issue a new one")
    password = _password()
    changed = _scim(s, "PATCH", entry["location"], {"schemas": [SCIM_PATCH], "Operations": [
        {"op": "replace", "value": {"password": password}}]})
    if changed.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused the new password: {_why(changed)}")
    with _writing:
        entries = agents(cfg)
        entries[user_id]["renewed_at"] = int(time.time())  # tokens issued before this second are refused
        _save(cfg, entries)
    return {**_user_token(s, entry["username"], password), "user_id": user_id}


def revoke(cfg: Config, user_id: str) -> dict | None:
    """Refuse the agent's tokens from the next request on, and delete its user at the IdP. None when no such agent
    was provisioned here. The IdP may be unreachable: the refusal here does not wait for it."""
    with _writing:
        entries = agents(cfg)
        entry = entries.get(user_id)
        if entry is None:
            return None
        if not entry["revoked_at"]:
            entry["revoked_at"] = int(time.time())
            _save(cfg, entries)
    try:
        gone = _scim(_settings(cfg), "DELETE", entry["location"])
        if gone.status_code >= 400 and gone.status_code != 404:
            raise ContextgwError("invalid_request", _why(gone))
    except Exception as e:  # still refused here; the user can be removed at the IdP by hand
        log.warning("agent %s revoked here, but its user %s was not deleted at the IdP: %s", entry["agent"],
                    user_id, e.message if isinstance(e, ContextgwError) else type(e).__name__)
    return entry


def principal(cfg: Config, claims: dict):
    """The agent a token's subject was provisioned as, or None when it is not a user provisioned here. The IdP names
    the user by id or, in some, by user name."""
    from contextgw.guardrails.identity import _grant

    sub, entries = claims.get("sub"), agents(cfg)
    if not isinstance(sub, str) or not sub:
        return None
    entry = entries.get(sub) or next((e for e in entries.values() if e.get("username") == sub), None)
    if entry is None:
        return None
    if entry.get("revoked_at"):
        raise jwt.InvalidTokenError("token revoked")
    if entry.get("renewed_at") and int(claims.get("iat", 0)) < entry["renewed_at"]:
        raise jwt.InvalidTokenError("token replaced by a renewal")
    grants = tuple(dict.fromkeys(_grant(name) for name in entry.get("groups", [])))
    return Principal(entry["agent"], None, grants, tuple(entry.get("scopes", [])))

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Your identity provider, beside the gateway's own issuer. With `identity.provider` naming its issuer, tokens from
that IdP are trusted as well as the gateway's own. With the client of a standard OpenID Connect application set too,
the console creates each agent as an agent identity at the IdP (the SCIM 2.0 Agents API of WSO2 Identity Platform
and Asgardeo) and signs it in through that application with its agent ID and secret (app-native authentication, then
the authorization code grant with PKCE), so the agent gets one bearer token, as it would from the gateway's issuer.

The gateway records which IdP agent is which agent here, with the groups and scopes given in the console, so a token
for that agent is that agent: grants, the audit log, renewal and revocation work per agent. The agent secret is used
once to get the token and never stored; renewing sets a new one. Only the application's secret is configured, as an
env: reference."""

import base64
import hashlib
import json
import logging
import os
import secrets
import threading
import time
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

import httpx
import jwt

from contextgw.core.config import Config, resolve_env
from contextgw.core.model import ContextgwError, Principal
from contextgw.providers.resilience import CircuitOpen, request

log = logging.getLogger("contextgw")
REGISTRY = "idp-agents.json"  # IdP agent id -> agent, beside the audit log in the data directory
AGENT_SCHEMA = "urn:scim:wso2:agent:schema"
SCIM_PATCH = "urn:ietf:params:scim:api:messages:2.0:PatchOp"
_writing = threading.Lock()
_admin: dict = {}  # the application's own token, for the Agents API, and when it expires


def trusted(cfg: Config) -> dict | None:
    """The identity provider the gateway trusts beside its own issuer, if one is configured."""
    spec = cfg.identity_provider
    return spec if spec and spec.get("issuer") else None


def name(cfg: Config) -> str | None:
    """What the console calls the identity provider: `identity.provider.name`, Asgardeo or WSO2 Identity Server from
    its issuer, else Identity Provider."""
    spec = trusted(cfg)
    if not spec:
        return None
    if spec.get("name"):
        return str(spec["name"])
    host = urlparse(spec["issuer"]).hostname or ""
    if host.endswith("asgardeo.io"):
        return "Asgardeo"
    if _oauth2_base(spec["issuer"]):
        return "WSO2 Identity Server"
    return "Identity Provider"


def enabled(cfg: Config) -> bool:
    """Whether the console creates agents at the IdP: it is trusted and its application's client is set."""
    spec = trusted(cfg)
    return bool(spec and spec.get("client_id") and spec.get("client_secret"))


def _registry(cfg: Config) -> Path:
    return Path(cfg.audit).parent / REGISTRY


def agents(cfg: Config) -> dict[str, dict]:
    """Every agent created at the IdP, by its agent id there, revoked ones included."""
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
    """What `aud` may be in the IdP's tokens: the audience, or the application's client id, which the IdP puts in
    tokens it issues through that application."""
    spec = trusted(cfg) or {}
    client_id = resolve_env(spec.get("client_id")) if enabled(cfg) else None
    return [spec.get("audience") or cfg.audience, *([client_id] if client_id else [])]


def _oauth2_base(issuer: str) -> str | None:
    """`<tenant>/oauth2` on WSO2 Identity Platform and Asgardeo, whose issuer is `<tenant>/oauth2/token`."""
    base, found, _ = issuer.rstrip("/").rpartition("/oauth2/token")
    return f"{base}/oauth2" if found else None


def _settings(cfg: Config) -> dict:
    """The application's client and the IdP's endpoints: configured, else from the issuer's discovery metadata and
    the issuer's form."""
    from contextgw.guardrails.identity import metadata

    spec = resolve_env(trusted(cfg) or {})
    if not (spec.get("client_id") and spec.get("client_secret") and spec.get("redirect_uri")):
        raise ContextgwError("invalid_request", "identity.provider needs issuer, client_id, client_secret and "
                             "redirect_uri to create agents")
    try:
        meta = metadata(spec["issuer"])
    except Exception:
        meta = {}
    oauth2 = _oauth2_base(spec["issuer"])
    tenant = oauth2.removesuffix("/oauth2") if oauth2 else None
    found = {"token_url": spec.get("token_url") or meta.get("token_endpoint") or (oauth2 and f"{oauth2}/token"),
             "authorize_url": spec.get("authorize_url") or meta.get("authorization_endpoint")
             or (oauth2 and f"{oauth2}/authorize"),
             "authn_url": spec.get("authn_url") or (oauth2 and f"{oauth2}/authn"),
             "scim_url": spec.get("scim_url") or (tenant and f"{tenant}/scim2")}
    if missing := [key for key, value in found.items() if not value]:
        raise ContextgwError("invalid_request", f"set identity.provider.{' and '.join(missing)}; they cannot be "
                             "found from the issuer")
    return {**spec, **found, "scim_url": found["scim_url"].rstrip("/")}


def _call(method: str, url: str, **kwargs) -> httpx.Response:
    """One call to the IdP, its 4xx answers returned rather than raised so its reason can be shown."""
    try:
        return request(method, url, timeout=15, **kwargs)
    except httpx.HTTPStatusError as e:
        return e.response
    except (httpx.TransportError, CircuitOpen):
        raise ContextgwError("unavailable", "the identity provider did not answer") from None


def _why(answer: httpx.Response) -> str:
    """The IdP's own reason, from an OAuth, SCIM or authentication API error body; never anything else it sent."""
    try:
        body = answer.json()
    except ValueError:
        return f"HTTP {answer.status_code}"
    if not isinstance(body, dict):
        return f"HTTP {answer.status_code}"
    messages = (body.get("nextStep") or {}).get("messages") or [{}]
    return str(body.get("error_description") or body.get("error") or body.get("detail") or body.get("description")
               or messages[0].get("message") or f"HTTP {answer.status_code}")[:200]


def _token(s: dict, form: dict) -> dict:
    """A token from the IdP's token endpoint, the application authenticating with its own client."""
    answer = _call("POST", s["token_url"], data=form, auth=(s["client_id"], s["client_secret"]), attempts=1)
    if answer.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused the token request: {_why(answer)}")
    return answer.json()


def _admin_token(s: dict) -> str:
    """The application's own token, for the Agents API, reused until a minute before it expires."""
    with _writing:
        if _admin.get("for") == s["client_id"] and _admin.get("until", 0) > time.time():
            return _admin["token"]
    got = _token(s, {"grant_type": "client_credentials"} | ({"scope": s["scope"]} if s.get("scope") else {}))
    with _writing:
        _admin.update({"for": s["client_id"], "token": got["access_token"],
                       "until": time.time() + int(got.get("expires_in", 300)) - 60})
    return got["access_token"]


def _scim(s: dict, method: str, url: str, body: dict | None = None) -> httpx.Response:
    return _call(method, url, json=body, attempts=1 if method == "POST" else 2,
                 headers={"Authorization": f"Bearer {_admin_token(s)}", "Accept": "application/scim+json"})


def _secret() -> str:
    """Random, and with every character class a password policy may ask for."""
    return f"{secrets.token_urlsafe(24)}Aa1!"


def _agent_token(s: dict, agent_id: str, secret: str) -> dict:
    """Sign the agent in with its agent ID and secret through the application, without a browser: start the flow at
    the authorize endpoint, answer it with the credentials, and exchange the code for the agent's token."""
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    started = _call("POST", s["authorize_url"], attempts=1, headers={"Accept": "application/json"},
                    auth=(s["client_id"], s["client_secret"]), data={  # a confidential client authenticates here too
        "client_id": s["client_id"], "response_type": "code", "redirect_uri": s["redirect_uri"],
        "scope": s.get("agent_scope") or "openid", "response_mode": "direct", "code_challenge": challenge,
        "code_challenge_method": "S256"})
    if started.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused to sign the agent in: {_why(started)}")
    flow = started.json()
    offered = (flow.get("nextStep") or {}).get("authenticators", [])
    basic = next((a for a in offered if {"username", "password"} <= set(a.get("requiredParams", []))), None)
    if not flow.get("flowId") or basic is None:
        raise ContextgwError("invalid_request", "the application offers no agent ID and secret sign-in; turn on "
                             "app-native authentication and the username and password login for it")
    answered = _call("POST", s["authn_url"], attempts=1, json={"flowId": flow["flowId"], "selectedAuthenticator": {
        "authenticatorId": basic["authenticatorId"], "params": {"username": agent_id, "password": secret}}})
    done = answered.json() if answered.status_code < 400 else {}
    code = done.get("code") or (done.get("authData") or {}).get("code")
    if not code:
        raise ContextgwError("invalid_request", f"the identity provider refused the agent's sign-in: {_why(answered)}")
    got = _token(s, {"grant_type": "authorization_code", "code": code, "redirect_uri": s["redirect_uri"],
                     "code_verifier": verifier})
    return {"token": got["access_token"], "expires_in": int(got.get("expires_in", 0)) or None}


def issue(cfg: Config, agent: str, groups: list[str], scopes: list[str]) -> dict:
    """Create the agent at the IdP and get its first token. The gateway keeps only which IdP agent is which agent;
    the agent secret is used once and dropped."""
    s = _settings(cfg)
    profile = {"DisplayName": agent, "Description": "Context Gateway agent"} | (
        {"Owner": s["owner"]} if s.get("owner") else {})
    made = _scim(s, "POST", f"{s['scim_url']}/Agents", {AGENT_SCHEMA: profile})
    if made.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused to create {agent}: {_why(made)}")
    created = made.json()
    agent_id, secret = created["id"], created.get("password")
    with _writing:
        entries = agents(cfg)
        entries[agent_id] = {"agent": agent, "groups": groups, "scopes": scopes, "issued_at": int(time.time()),
                             "renewed_at": None, "revoked_at": None,
                             "location": (created.get("meta") or {}).get("location")
                             or f"{s['scim_url']}/Agents/{agent_id}"}
        _save(cfg, entries)
    try:
        if not secret:  # an IdP that keeps the secret to itself: set one the gateway knows
            secret = _set_secret(s, entries[agent_id]["location"])
        got = _agent_token(s, agent_id, secret)
    except ContextgwError:
        revoke(cfg, agent_id)  # an agent that cannot get a token is no use to anyone
        raise
    return {**got, "agent_id": agent_id}


def _set_secret(s: dict, location: str) -> str:
    secret = _secret()
    changed = _scim(s, "PATCH", location, {"schemas": [SCIM_PATCH], "Operations": [
        {"op": "replace", "path": "password", "value": secret}]})
    if changed.status_code >= 400:
        raise ContextgwError("invalid_request", f"the identity provider refused the new agent secret: {_why(changed)}")
    return secret


def renew(cfg: Config, agent_id: str) -> dict:
    """A new token for the agent: a new agent secret at the IdP, its token, and the agent's earlier tokens refused."""
    entry = agents(cfg).get(agent_id)
    if entry is None:
        raise ContextgwError("not_found", "no agent with that id was created here")
    if entry["revoked_at"]:
        raise ContextgwError("invalid_request", "a revoked token cannot be renewed; issue a new one")
    if "/Agents/" not in entry["location"]:  # registered as an OAuth client by 0.2.1, so it has no agent secret
        raise ContextgwError("invalid_request", "this agent was registered as an OAuth client; revoke it and issue a "
                             "new one")
    s = _settings(cfg)
    secret = _set_secret(s, entry["location"])
    with _writing:
        entries = agents(cfg)
        entries[agent_id]["renewed_at"] = int(time.time())  # tokens issued before this second are refused
        _save(cfg, entries)
    return {**_agent_token(s, agent_id, secret), "agent_id": agent_id}


def revoke(cfg: Config, agent_id: str) -> dict | None:
    """Refuse the agent's tokens from the next request on, and delete it at the IdP. None when no such agent was
    created here. The IdP may be unreachable: the refusal here does not wait for it."""
    with _writing:
        entries = agents(cfg)
        entry = entries.get(agent_id)
        if entry is None:
            return None
        if not entry["revoked_at"]:
            entry["revoked_at"] = int(time.time())
            _save(cfg, entries)
    try:
        gone = _scim(_settings(cfg), "DELETE", entry["location"])
        if gone.status_code >= 400 and gone.status_code != 404:
            raise ContextgwError("invalid_request", _why(gone))
    except Exception as e:  # still refused here; the agent can be removed at the IdP by hand
        log.warning("agent %s revoked here, but %s was not deleted at the IdP: %s", entry["agent"], agent_id,
                    e.message if isinstance(e, ContextgwError) else type(e).__name__)
    return entry


def regrant(cfg: Config, agent: str, groups: list[str], scopes: list[str]) -> int:
    """Give the agent's working IdP identities these groups and permissions, from their next request on. Returns how
    many changed."""
    with _writing:
        entries = agents(cfg)
        live = [e for e in entries.values() if e["agent"] == agent and not e["revoked_at"]]
        for entry in live:
            entry.update(groups=list(groups), scopes=list(scopes))
        if live:
            _save(cfg, entries)
    return len(live)


def principal(cfg: Config, claims: dict):
    """The agent a token was issued to, or None when it is not one created here. The IdP names an agent by its id in
    `sub`; an OAuth client registered by 0.2.1 is named by `azp` or `client_id`."""
    from contextgw.guardrails.identity import _grant

    entries = agents(cfg)
    entry = next((entries[name] for name in (claims.get("sub"), claims.get("azp"), claims.get("client_id"))
                  if isinstance(name, str) and name in entries), None)
    if entry is None:
        return None
    if entry.get("revoked_at"):
        raise jwt.InvalidTokenError("token revoked")
    if entry.get("renewed_at") and int(claims.get("iat", 0)) < entry["renewed_at"]:
        raise jwt.InvalidTokenError("token replaced by a renewal")
    grants = tuple(dict.fromkeys(_grant(name) for name in entry.get("groups", [])))
    return Principal(entry["agent"], None, grants, tuple(entry.get("scopes", [])))

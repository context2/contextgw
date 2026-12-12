# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Identity guardrails: every request is authenticated here, even behind a gateway."""

import json
import os
import re
import threading
import time
import urllib.parse
import uuid
from dataclasses import replace
from functools import lru_cache
from pathlib import Path

import httpx
import jwt
from joserfc.jwk import RSAKey

from contextgw.core.config import Config
from contextgw.core.model import ContextgwError, Principal
from contextgw.guardrails import idp
from contextgw.providers.resilience import CircuitOpen, request

ALGORITHMS = ["RS256", "RS384", "RS512", "ES256", "ES384", "PS256"]  # asymmetric only: no `none`, no HMAC confusion
GRANT_PREFIXES = ("group:", "role:")  # token claims may only name groups and roles, never agents, users or owners


@lru_cache
def _jwks_client(url: str) -> jwt.PyJWKClient:
    # The key set is cached for 5 minutes and refetched on an unknown kid, so a removed key stops working within that.
    return jwt.PyJWKClient(url, cache_keys=False, lifespan=300, timeout=5)


@lru_cache
def _jwks_file(path: str, _mtime: float) -> jwt.PyJWKSet:
    """Cached per file and modification time, so a rotated key file is picked up."""
    return jwt.PyJWKSet.from_json(Path(path).read_text())


@lru_cache
def metadata(issuer: str) -> dict:
    """The issuer's metadata: OpenID Connect Discovery, then RFC 8414 authorization server metadata."""
    parts = urllib.parse.urlsplit(issuer.rstrip("/"))
    for url in (f"{issuer.rstrip('/')}/.well-known/openid-configuration",
                f"{parts.scheme}://{parts.netloc}/.well-known/oauth-authorization-server{parts.path}"):
        try:
            meta = request("GET", url, timeout=5, attempts=2).json()
        except (httpx.HTTPError, CircuitOpen, ValueError):
            continue
        if isinstance(meta, dict) and meta.get("issuer") == issuer:
            return meta
    raise jwt.PyJWKClientConnectionError(f"no discovery metadata for issuer {issuer}")


def discover(issuer: str) -> str:
    """The issuer's JWKS URL, from its metadata."""
    found = metadata(issuer).get("jwks_uri")
    if not isinstance(found, str):
        raise jwt.PyJWKClientConnectionError(f"no jwks_uri in the discovery metadata of issuer {issuer}")
    return found


def metadata_url(base_url: str, path: str = "") -> str:
    """Where RFC 9728 protected resource metadata lives for the resource at `path` (e.g. /mcp)."""
    suffix = path.strip("/").split("/")[0]
    return f"{base_url.rstrip('/')}/.well-known/oauth-protected-resource" + (f"/{suffix}" if suffix == "mcp" else "")


def challenge(base_url: str, path: str, token_sent: bool) -> str:
    """An RFC 6750 Bearer challenge, with the RFC 9728 `resource_metadata` parameter MCP clients discover auth from."""
    error = ', error="invalid_token"' if token_sent else ""
    return f'Bearer resource_metadata="{metadata_url(base_url, path)}"{error}'


def _keys(jwks: str | None, kid: str | None, issuer: str = "") -> list:
    jwks = discover(issuer) if jwks in (None, "auto") else jwks
    if "://" in jwks:
        return [_jwks_client(jwks).get_signing_key(kid).key]
    found = [k.key for k in _jwks_file(jwks, Path(jwks).stat().st_mtime).keys if kid is None or k.key_id == kid]
    if not found:
        raise jwt.InvalidKeyError(f"no key for kid {kid!r}")
    return found


def _decode(token: str, cfg: Config) -> tuple[dict, bool]:
    """The verified claims, and whether the identity provider issued them."""
    provider = idp.trusted(cfg)
    claimed = jwt.decode(token, options={"verify_signature": False}).get("iss")
    if provider and claimed == provider["issuer"]:
        issuer, jwks, audience, via = provider["issuer"], provider.get("jwks", "auto"), idp.audiences(cfg), True
    else:
        issuer, jwks, audience, via = cfg.issuer, cfg.jwks, cfg.audience, False
    error: Exception = jwt.InvalidTokenError("no key")
    kid = jwt.get_unverified_header(token).get("kid")
    for key in _keys(jwks, kid, issuer):  # without a kid, any configured key
        try:
            return jwt.decode(token, key, algorithms=ALGORITHMS, audience=audience, issuer=issuer,
                              options={"require": ["exp", "sub", "aud", "iss"]}), via
        except jwt.InvalidSignatureError as e:
            error = e
    raise error


def _grant(name: str) -> str:
    return name if name.startswith(GRANT_PREFIXES) else f"group:{name}"


def _nonempty(value) -> bool:
    return isinstance(value, str) and bool(value)


def _agent(claims: dict) -> str:
    """`sub`: the calling agent. Required, a non-empty string."""
    if not _nonempty(claims["sub"]):
        raise jwt.InvalidTokenError("malformed sub claim")
    return claims["sub"]


def _user(claims: dict) -> str | None:
    """The user the agent acts for: `act.sub` (RFC 8693), else `on_behalf_of`, else nobody. Present means valid."""
    act = claims.get("act")
    if act is None:
        user = claims.get("on_behalf_of")
    elif isinstance(act, dict):
        user = act.get("sub")  # a nested act inside it names earlier actors; only the current one matters
    else:
        raise jwt.InvalidTokenError("malformed act claim")
    if act is not None and not _nonempty(user):
        raise jwt.InvalidTokenError("malformed act claim")
    if user is not None and not _nonempty(user):
        raise jwt.InvalidTokenError("malformed on_behalf_of claim")
    return user


def _grants(claims: dict) -> tuple[str, ...]:
    """`groups` and `roles`: lists of non-empty strings, each namespaced as a grant, duplicates dropped."""
    grants = []
    for claim in ("groups", "roles"):
        names = claims.get(claim, [])
        if not isinstance(names, list) or not all(_nonempty(name) for name in names):
            raise jwt.InvalidTokenError(f"malformed {claim} claim")
        grants += [_grant(name) for name in names]
    return tuple(dict.fromkeys(grants))


SEARCH = {"capabilities", "list_spaces", "search", "augment"}
SPACE_OPERATIONS = {"console_create_space", "console_connect_source", "console_disconnect_source",
                    "console_test_source", "console_list_sources", "console_sync_space", "console_update_source"}
SCOPES = {
    "cx:search": SEARCH,
    "cx:read": SEARCH | {"fetch_document", "get_related", "graph", "list_tables", "query_table", "ask_table", "recall"},
    "cx:write": {"capabilities", "ingest", "delete_document", "remember", "forget"},
    "cx:spaces": {"capabilities", "list_spaces", *SPACE_OPERATIONS},
}
ALL = "cx:*"  # every permission, creating spaces included


def permits(p: Principal, operation: str) -> bool:
    """Whether the token's scopes allow an operation. cx:admin, cx:* and unscoped tokens are not limited."""
    if not p.scopes or "cx:admin" in p.scopes or ALL in p.scopes:
        return True
    return any(operation in SCOPES.get(scope, ()) for scope in p.scopes)


def is_admin(p: Principal, admin: list[str]) -> bool:
    """Whether the caller is an admin: a grant listed in `admin`, on a token not limited away from it."""
    return bool(admin) and p.can(admin) and permits(p, "admin")


def manages_spaces(p: Principal, admin: list[str]) -> bool:
    """Whether the caller may create spaces and connect sources: an admin, or a token with cx:spaces or cx:*."""
    return ALL in p.scopes or "cx:spaces" in p.scopes or is_admin(p, admin)


ORG = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")


def _org(claims: dict) -> str | None:
    """`org`: the one organization the token belongs to. Optional; absent means the root organization."""
    value = claims.get("org")
    if value is None:
        return None
    if not isinstance(value, str) or not ORG.match(value):
        raise jwt.InvalidTokenError("malformed org claim")
    return value


def select_org(p: Principal, cfg: Config, wanted: str | None) -> Principal:
    """An admin may name the organization a request is for; everyone else stays in the one their token names."""
    if wanted and is_admin(p, cfg.admin):
        if not ORG.match(wanted) or wanted not in cfg.orgs:
            raise ContextgwError("not_found", f"organization '{wanted}' not found")
        return replace(p, org=wanted)
    return p


def _scopes(claims: dict) -> tuple[str, ...]:
    """The cx:* entries of the `scope` string (RFC 9068) or `scp` list; other scopes are ignored."""
    value = claims.get("scope", claims.get("scp", []))
    value = value.split() if isinstance(value, str) else value
    if not isinstance(value, list) or not all(isinstance(s, str) for s in value):
        raise jwt.InvalidTokenError("malformed scope claim")
    return tuple(s for s in value if s.startswith("cx:"))


def authenticate(authorization: str | None, cfg: Config) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ContextgwError("unauthenticated", "missing bearer token")
    token = authorization[7:].strip()
    try:
        claims, via_provider = _decode(token, cfg)
        if not via_provider and is_revoked(cfg, claims.get("jti")):
            raise jwt.InvalidTokenError("token revoked")
        if via_provider and (registered := idp.principal(cfg, claims)):  # an agent registered at the IdP here
            return registered
        return Principal(_agent(claims), _user(claims), _grants(claims), _scopes(claims), _org(claims))
    except (jwt.PyJWTError, OSError, ValueError) as e:
        raise ContextgwError("unauthenticated", f"invalid token: {e}") from None


# Development identity provider: a local RSA key and JWKS for offline use.

def ensure_dev_keys(directory: str | Path) -> Path:
    d = Path(directory)
    pem, jwks = d / "private.pem", d / "jwks.json"
    if not pem.exists():
        if jwks.exists():  # someone else's verification keys: never replace them with a key pair of our own
            raise ValueError(f"{jwks} has no private.pem beside it, so this gateway cannot sign tokens with it")
        d.mkdir(parents=True, exist_ok=True)
        key = RSAKey.generate_key(2048, {"kid": "dev", "use": "sig", "alg": "RS256"})
        pem.write_bytes(key.as_pem(private=True))
        jwks.write_text(json.dumps({"keys": [key.as_dict(private=False)]}, indent=2))
    return jwks


def mint(directory: str | Path, sub: str, *, groups: list[str] = (), act: str | None = None,
         aud: str = "cx", iss: str = "https://dev.local", ttl: int = 3600, renews: str | None = None,
         scopes: list[str] = (), org: str | None = None) -> str:
    ensure_dev_keys(directory)
    now = int(time.time())
    claims = {"sub": sub, "aud": aud, "iss": iss, "iat": now, "exp": now + ttl, "groups": list(groups),
              "jti": uuid.uuid4().hex}
    if act:
        claims["act"] = {"sub": act}
    if scopes:
        claims["scope"] = " ".join(scopes)
    if org:
        claims["org"] = org
    token = jwt.encode(claims, (Path(directory) / "private.pem").read_bytes(), "RS256", headers={"kid": "dev"})
    record(directory, claims, renews=renews)
    return token


# Locally minted tokens are recorded by `jti` (never the token) so they can be listed, renewed and revoked.

REGISTRY = "tokens.json"
_writing = threading.Lock()


def _registry(directory: str | Path) -> Path:
    return Path(directory) / REGISTRY


def tokens(directory: str | Path) -> dict[str, dict]:
    path = _registry(directory)
    return json.loads(path.read_text()) if path.exists() else {}


def _save(directory: str | Path, entries: dict[str, dict]) -> None:
    path = _registry(directory)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(entries, indent=2))
    os.replace(temporary, path)  # readers see the old file or the new one, never half of one


def record(directory: str | Path, claims: dict, renews: str | None = None) -> None:
    act = claims.get("act")
    with _writing:
        entries = tokens(directory)
        entries[claims["jti"]] = {"subject": claims["sub"], "groups": claims.get("groups", []),
                                  "scopes": claims.get("scope", "").split(),
                                  "act": act.get("sub") if isinstance(act, dict) else None, "issued_at": claims["iat"],
                                  "expires_at": claims["exp"], "revoked_at": None, "renews": renews,
                                  "org": claims.get("org")}
        _save(directory, entries)


def revoke(directory: str | Path, jti: str) -> dict | None:
    """Mark a token revoked; returns its entry, or None when no such token was issued here."""
    with _writing:
        entries = tokens(directory)
        entry = entries.get(jti)
        if entry is None:
            return None
        if not entry["revoked_at"]:
            entry["revoked_at"] = int(time.time())
            _save(directory, entries)
        return entry


@lru_cache(maxsize=4)
def _revoked(path: str, _mtime_ns: int) -> frozenset[str]:
    """Cached per file and modification time, so a revocation applies on the very next request."""
    return frozenset(jti for jti, entry in json.loads(Path(path).read_text()).items() if entry.get("revoked_at"))


def is_revoked(cfg: Config, jti) -> bool:
    if not isinstance(jti, str) or cfg.jwks in (None, "auto") or "://" in cfg.jwks:
        return False
    path = _registry(Path(cfg.jwks).parent)
    try:
        return jti in _revoked(str(path), path.stat().st_mtime_ns)
    except FileNotFoundError:
        return False

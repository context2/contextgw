# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Identity guardrails: every request is authenticated here, even behind a gateway."""

import hashlib
import json
import secrets
import time
import urllib.parse
import uuid
from contextlib import suppress
from functools import lru_cache
from pathlib import Path

import httpx
import jwt
from joserfc.jwk import RSAKey

from contextgw.core.config import OLD_ISSUER, TENANCY_PLATFORM_ONLY, Config
from contextgw.core.model import ROOT, ContextgwError, Principal
from contextgw.guardrails import roles
from contextgw.providers import keys
from contextgw.providers.resilience import CircuitOpen, request
from contextgw.providers.tokens import FileRegistry, sql_registry
from contextgw.providers.tokens import revoke as revoke_token

ALGORITHMS = ["RS256", "RS384", "RS512", "ES256", "ES384", "PS256"]  # asymmetric only: no `none`, no HMAC confusion
PREFIX = "cx_"  # tokens issued here; anything else is a JWT from an identity provider
PERSON_KINDS = ("session", "personal", "oauth")  # tokens issued to a person, never to an agent
USED_EVERY = 60  # seconds between writes of a token's last use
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


def _decode(token: str, cfg: Config) -> dict:
    """The verified claims of a token this gateway signed."""
    error: Exception = jwt.InvalidTokenError("no key")
    kid = jwt.get_unverified_header(token).get("kid")
    for key in _keys(cfg.jwks, kid, cfg.issuer):  # without a kid, any configured key
        try:
            return jwt.decode(token, key, algorithms=ALGORITHMS, audience=cfg.audience, issuer=[cfg.issuer, OLD_ISSUER],
                              options={"require": ["exp", "sub", "aud", "iss"]})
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


SEARCH = {"capabilities", "list_spaces", "search", "augment", "my_access", "my_playground", "my_ask",
          "my_tokens", "my_token_create", "my_token_revoke", "my_sessions", "my_session_end"}
INTELLIGENCE = {"intelligence_classify", "intelligence_route", "intelligence_score", "intelligence_evaluate",
                "intelligence_risk", "intelligence_discover", "intelligence_decisions", "intelligence_usage",
                "intelligence_policies", "intelligence_intent", "intelligence_expand", "intelligence_budget",
                "intelligence_freshness", "intelligence_gate", "intelligence_guard", "intelligence_discovery"}
SKILL_READS = {"skills_list", "skills_search", "skills_get", "skills_read_file", "skills_sync", "skills_bundle",
               "skills_recommend"}
SPACE_OPERATIONS = {"console_create_space", "console_connect_source", "console_disconnect_source",
                    "console_test_source", "console_list_sources", "console_sync_space", "console_update_source"}
SCOPES = {
    "cx:search": SEARCH | {"skills_list", "skills_search"},
    "cx:read": SEARCH | {"fetch_document", "get_related", "graph", "list_tables", "query_table", "ask_table", "recall",
                         *INTELLIGENCE, *SKILL_READS},
    "cx:write": {"capabilities", "ingest", "delete_document", "remember", "forget"},
    "cx:spaces": {"capabilities", "list_spaces", *SPACE_OPERATIONS},
}
ALL = "cx:*"  # every permission, creating spaces included


def permits(p: Principal, operation: str) -> bool:
    """Whether the token's scopes allow an operation. cx:admin, cx:* and unscoped tokens are not limited."""
    if not p.scopes or "cx:admin" in p.scopes or ALL in p.scopes:
        return True
    return any(operation in SCOPES.get(scope, ()) for scope in p.scopes)


def has(p: Principal, permission: str) -> bool:
    """Whether the caller's role holds a permission, on a token not limited away from admin operations."""
    if permission in TENANCY_PLATFORM_ONLY and p.org not in (None, ROOT):
        return False  # a token bound to an organization never edits what spans them all
    return permission in roles.permissions(p.role) and (permission in roles.MEMBER_CAN or permits(p, "admin"))


def is_admin(p: Principal) -> bool:
    """Whether the caller is an admin, on a token not limited away from it."""
    return roles.normal(p.role) == roles.ADMIN and permits(p, "admin")


def manages_spaces(p: Principal) -> bool:
    """Whether the caller may create spaces and connect sources: a developer or above, or a token with cx:spaces."""
    return ALL in p.scopes or "cx:spaces" in p.scopes or has(p, "spaces:create")


def _role(claims: dict) -> str | None:
    """`role`: the gateway role, admin or user. Optional; absent means neither."""
    value = claims.get("role")
    if value is None:
        return None
    if roles.normal(value) is None:
        raise jwt.InvalidTokenError("malformed role claim")
    return roles.normal(value)


def _org(claims: dict) -> str | None:
    """`org`: the organization the token belongs to. Optional; absent means the default one."""
    value = claims.get("org")
    if value is not None and not _nonempty(value):
        raise jwt.InvalidTokenError("malformed org claim")
    return value


def _scopes(claims: dict) -> tuple[str, ...]:
    """The cx:* entries of the `scope` string (RFC 9068) or `scp` list; other scopes are ignored."""
    value = claims.get("scope", claims.get("scp", []))
    value = value.split() if isinstance(value, str) else value
    if not isinstance(value, list) or not all(isinstance(s, str) for s in value):
        raise jwt.InvalidTokenError("malformed scope claim")
    return tuple(s for s in value if s.startswith("cx:"))


def authenticate(authorization: str | None, cfg: Config, client: str | None = None) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ContextgwError("unauthenticated", "missing bearer token")
    token = authorization[7:].strip()
    if token.startswith(PREFIX):
        return _opaque(token, cfg, client)
    try:
        claims = _decode(token, cfg)
        if is_revoked(cfg, claims.get("jti")):
            raise jwt.InvalidTokenError("token revoked")
        return Principal(_agent(claims), _user(claims), _grants(claims), _scopes(claims),
                         role=_role(claims), org=_org(claims))
    except (jwt.PyJWTError, OSError, ValueError) as e:
        raise ContextgwError("unauthenticated", f"invalid token: {e}") from None


def _opaque(token: str, cfg: Config, client: str | None = None) -> Principal:
    """A token issued here (`cx_...`): known by its hash in the registry, which holds who it is for and until when."""
    reg = registry(cfg)
    found = reg.by_hash(hashlib.sha256(token.encode()).hexdigest()) if reg else None
    if found is None:
        raise ContextgwError("unauthenticated", "invalid token: unknown token")
    jti, entry = found
    if entry["revoked_at"]:
        raise ContextgwError("unauthenticated", "invalid token: token revoked")
    if entry["expires_at"] <= time.time():
        raise ContextgwError("unauthenticated", "invalid token: token expired")
    if entry.get("aud") != cfg.audience or entry.get("iss") not in (cfg.issuer, OLD_ISSUER):
        raise ContextgwError("unauthenticated", "invalid token: wrong audience or issuer")
    try:
        role = _role(entry)
    except jwt.InvalidTokenError as e:
        raise ContextgwError("unauthenticated", f"invalid token: {e}") from None
    _used(reg, jti, entry, client)
    return Principal(entry["subject"], entry["act"], _grants({"groups": entry["groups"]}),
                     tuple(scope for scope in entry["scopes"] if scope.startswith("cx:")), jti, entry.get("rate"), role,
                     entry.get("org"), entry.get("kind") if entry.get("kind") in PERSON_KINDS else None)


def _used(reg, jti: str, entry: dict, client: str | None) -> None:
    """Note when and from where a token was last used, at most once a minute so reads stay reads."""
    now = int(time.time())
    if now - (entry.get("last_used_at") or 0) >= USED_EVERY or (client and client != entry.get("last_used_from")):
        with suppress(Exception):  # a registry that cannot be written must not refuse a valid token
            reg.update(jti, last_used_at=now, last_used_from=client or entry.get("last_used_from"))


# Development identity provider: a local RSA key and JWKS for offline use.

def ensure_dev_keys(directory: str | Path) -> Path:
    d = Path(directory)
    pem, jwks = d / "private.pem", d / "jwks.json"
    if (d / keys.META).exists():  # rotated: the first key may be retired, and `cx keys` manages the set
        return jwks
    if not pem.exists():
        if jwks.exists():  # someone else's verification keys: never replace them with a key pair of our own
            raise ValueError(f"{jwks} has no private.pem beside it, so this gateway cannot sign tokens with it")
        d.mkdir(parents=True, exist_ok=True)
        key = RSAKey.generate_key(2048, {"kid": "dev", "use": "sig", "alg": "RS256"})
        pem.write_bytes(key.as_pem(private=True))
        jwks.write_text(json.dumps({"keys": [key.as_dict(private=False)]}, indent=2))
    return jwks


def registry(cfg: Config):
    """Where tokens are recorded: PostgreSQL when `identity.token_registry` says so, else beside the local keys."""
    if cfg.token_registry == "postgres" and cfg.dsn:
        local = cfg.jwks not in (None, "auto") and "://" not in cfg.jwks
        return sql_registry(cfg.dsn, str(Path(cfg.jwks).parent) if local else None)
    if cfg.jwks in (None, "auto") or "://" in cfg.jwks:
        return None
    return FileRegistry(Path(cfg.jwks).parent)


def _source(where):
    """A registry from a registry or from the directory of a local key set."""
    return where if hasattr(where, "by_hash") else FileRegistry(where)


def issue(directory: str | Path, sub: str, *, groups: list[str] = (), act: str | None = None,
          aud: str = "cx", iss: str = "contextgw", ttl: int = 3600, renews: str | None = None,
          scopes: list[str] = (), signed: bool = False, rate: int | None = None,
          role: str | None = None, reg=None, extra: dict | None = None, org: str | None = None) -> tuple[str, str]:
    """A new token and its id: `cx_` and 32 random characters, of which only the hash is kept; `signed` makes a JWT."""
    ensure_dev_keys(directory)
    now = int(time.time())
    token = PREFIX + secrets.token_urlsafe(24)
    claims = {"sub": sub, "aud": aud, "iss": iss, "iat": now, "exp": now + ttl, "groups": list(groups),
              "jti": uuid.uuid4().hex}
    if act:
        claims["act"] = {"sub": act}
    if scopes:
        claims["scope"] = " ".join(scopes)
    if role:
        claims["role"] = role
    if org:
        claims["org"] = org
    if signed:
        kid, pem = keys.signer(directory)
        token = jwt.encode(claims, pem, "RS256", headers={"kid": kid})
        extra = {**(extra or {}), "kid": kid}  # recorded, so retiring a key says how many live tokens it still signs
    record(reg or directory, claims, renews=renews, secret=None if signed else token, rate=rate, extra=extra)
    return token, claims["jti"]


def mint(directory: str | Path, sub: str, **options) -> str:
    return issue(directory, sub, **options)[0]


# Locally issued tokens are recorded by `jti` (never the token) so they can be listed, renewed and revoked.

def tokens(where) -> dict[str, dict]:
    return _source(where).all()


def people(cfg: Config) -> set[str]:
    """Names people go by: signed-in users and the subjects of person tokens, less any agent token's subject."""
    from contextgw.providers.users import table  # imported late: the users table is a provider module

    known = {v for u in table(cfg, "users").all().values() for v in (u.get("subject"), u.get("email")) if v}
    reg = registry(cfg)
    entries = list(tokens(reg).values()) if reg is not None else []
    known |= {e["subject"] for e in entries if e.get("kind") in PERSON_KINDS}
    return known - {e["subject"] for e in entries if e.get("kind") not in PERSON_KINDS}


def is_agent(record: dict, known: set[str]) -> bool:
    """Whether an audit record's caller is an agent: not the control plane, a person's token or a known person."""
    agent = record.get("agent")
    return bool(agent) and not agent.startswith("control:") and record.get("kind") not in PERSON_KINDS \
        and agent not in known


def record(where, claims: dict, renews: str | None = None, secret: str | None = None, rate: int | None = None,
           extra: dict | None = None) -> None:
    act = claims.get("act")
    _source(where).put(claims["jti"], {
        "subject": claims["sub"], "groups": claims.get("groups", []), "scopes": claims.get("scope", "").split(),
        "act": act.get("sub") if isinstance(act, dict) else None, "issued_at": claims["iat"],
        "expires_at": claims["exp"], "revoked_at": None, "renews": renews,
        "role": claims.get("role"), "org": claims.get("org"),
        "aud": claims.get("aud"), "iss": claims.get("iss"), "rate": rate, "last_used_at": None,
        "last_used_from": None, **({"hash": hashlib.sha256(secret.encode()).hexdigest()} if secret else {}),
        **(extra or {})})


def revoke(where, jti: str) -> dict | None:
    """Mark a token revoked; returns its entry, or None when no such token was issued here."""
    return revoke_token(_source(where), jti)


def is_revoked(cfg: Config, jti) -> bool:
    reg = registry(cfg)
    return bool(reg and isinstance(jti, str) and reg.revoked(jti))

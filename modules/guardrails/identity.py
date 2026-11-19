# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Identity guardrails: every request is authenticated here, even behind a gateway. Signature, issuer, audience and
expiry are checked against our own key set; identity comes only from the signed token, never from headers."""

import json
import time
import urllib.parse
from functools import lru_cache
from pathlib import Path

import httpx
import jwt
from joserfc.jwk import RSAKey

from cx.core.config import Config
from cx.core.model import CXError, Principal
from cx.providers.resilience import CircuitOpen, request

ALGORITHMS = ["RS256", "RS384", "RS512", "ES256", "ES384", "PS256"]  # asymmetric only: no `none`, no HMAC confusion
GRANT_PREFIXES = ("group:", "role:")  # token claims may only name groups and roles, never agents, users or owners


@lru_cache
def _jwks_client(url: str) -> jwt.PyJWKClient:
    # The key set is cached for 5 minutes and refetched on an unknown kid. Keys are not cached one by one, so a key
    # the identity provider removes stops verifying tokens within that window.
    return jwt.PyJWKClient(url, cache_keys=False, lifespan=300, timeout=5)


@lru_cache
def _jwks_file(path: str, _mtime: float) -> jwt.PyJWKSet:
    """Cached per file and modification time, so a rotated key file is picked up."""
    return jwt.PyJWKSet.from_json(Path(path).read_text())


@lru_cache
def discover(issuer: str) -> str:
    """The issuer's JWKS URL: OpenID Connect Discovery, then RFC 8414 authorization server metadata. Successes are
    cached; failures are not, so a later request tries again."""
    parts = urllib.parse.urlsplit(issuer.rstrip("/"))
    for url in (f"{issuer.rstrip('/')}/.well-known/openid-configuration",
                f"{parts.scheme}://{parts.netloc}/.well-known/oauth-authorization-server{parts.path}"):
        try:
            meta = request("GET", url, timeout=5, attempts=2).json()
        except (httpx.HTTPError, CircuitOpen, ValueError):
            continue
        if isinstance(meta, dict) and meta.get("issuer") == issuer and isinstance(meta.get("jwks_uri"), str):
            return meta["jwks_uri"]
    raise jwt.PyJWKClientConnectionError(f"no discovery metadata with a jwks_uri for issuer {issuer}")


def metadata_url(base_url: str, path: str = "") -> str:
    """Where RFC 9728 protected resource metadata lives for the resource at `path` (e.g. /mcp)."""
    suffix = path.strip("/").split("/")[0]
    return f"{base_url.rstrip('/')}/.well-known/oauth-protected-resource" + (f"/{suffix}" if suffix == "mcp" else "")


def challenge(base_url: str, path: str, token_sent: bool) -> str:
    """An RFC 6750 Bearer challenge, with the RFC 9728 `resource_metadata` parameter MCP clients discover auth from.
    `error="invalid_token"` only when a token was sent, as RFC 6750 section 3.1 asks."""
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
    error: Exception = jwt.InvalidTokenError("no key")
    kid = jwt.get_unverified_header(token).get("kid")
    for key in _keys(cfg.jwks, kid, cfg.issuer):  # without a kid, any configured key
        try:
            return jwt.decode(token, key, algorithms=ALGORITHMS, audience=cfg.audience, issuer=cfg.issuer,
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


def authenticate(authorization: str | None, cfg: Config) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise CXError("unauthenticated", "missing bearer token")
    token = authorization[7:].strip()
    try:
        claims = _decode(token, cfg)
        return Principal(_agent(claims), _user(claims), _grants(claims))
    except (jwt.PyJWTError, OSError, ValueError) as e:
        raise CXError("unauthenticated", f"invalid token: {e}") from None


# Development identity provider: a local RSA key and JWKS for offline use.

def ensure_dev_keys(directory: str | Path) -> Path:
    d = Path(directory)
    pem, jwks = d / "private.pem", d / "jwks.json"
    if not pem.exists():
        d.mkdir(parents=True, exist_ok=True)
        key = RSAKey.generate_key(2048, {"kid": "dev", "use": "sig", "alg": "RS256"})
        pem.write_bytes(key.as_pem(private=True))
        jwks.write_text(json.dumps({"keys": [key.as_dict(private=False)]}, indent=2))
    return jwks


def mint(directory: str | Path, sub: str, *, groups: list[str] = (), act: str | None = None,
         aud: str = "cx", iss: str = "https://dev.local", ttl: int = 3600) -> str:
    ensure_dev_keys(directory)
    now = int(time.time())
    claims = {"sub": sub, "aud": aud, "iss": iss, "iat": now, "exp": now + ttl, "groups": list(groups)}
    if act:
        claims["act"] = {"sub": act}
    return jwt.encode(claims, (Path(directory) / "private.pem").read_bytes(), "RS256", headers={"kid": "dev"})

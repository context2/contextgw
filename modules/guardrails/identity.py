# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Identity guardrails: every request is authenticated here, even behind a gateway. Signature, issuer, audience and
expiry are checked against our own key set; identity comes only from the signed token, never from headers."""

import json
import time
from functools import lru_cache
from pathlib import Path

import jwt
from joserfc.jwk import RSAKey

from cx.core.config import Config
from cx.core.model import CXError, Principal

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


def _keys(jwks: str, kid: str | None) -> list:
    if "://" in jwks:
        return [_jwks_client(jwks).get_signing_key(kid).key]
    found = [k.key for k in _jwks_file(jwks, Path(jwks).stat().st_mtime).keys if kid is None or k.key_id == kid]
    if not found:
        raise jwt.InvalidKeyError(f"no key for kid {kid!r}")
    return found


def _decode(token: str, cfg: Config) -> dict:
    error: Exception = jwt.InvalidTokenError("no key")
    for key in _keys(cfg.jwks, jwt.get_unverified_header(token).get("kid")):  # without a kid, any configured key
        try:
            return jwt.decode(token, key, algorithms=ALGORITHMS, audience=cfg.audience, issuer=cfg.issuer,
                              options={"require": ["exp", "sub", "aud", "iss"]})
        except jwt.InvalidSignatureError as e:
            error = e
    raise error


def _grant(name: str) -> str:
    return name if name.startswith(GRANT_PREFIXES) else f"group:{name}"


def authenticate(authorization: str | None, cfg: Config) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise CXError("unauthenticated", "missing bearer token")
    token = authorization[7:].strip()
    try:
        c = _decode(token, cfg)
        act = c.get("act")  # RFC 8693: the agent (sub) acts for the user named in act.sub
        user = act.get("sub") if isinstance(act, dict) else c.get("on_behalf_of") if act is None else None
        listed = [c.get("groups", []), c.get("roles", [])]
        grants = [g for names in listed if isinstance(names, list) for g in names]
        if not isinstance(c["sub"], str) or not c["sub"] or (act is not None or user is not None) and (
                not isinstance(user, str) or not user) or not all(isinstance(names, list) for names in listed) or \
                not all(isinstance(g, str) and g for g in grants):
            raise jwt.InvalidTokenError("malformed sub, act, groups or roles claim")
    except (jwt.PyJWTError, OSError, ValueError) as e:
        raise CXError("unauthenticated", f"invalid token: {e}") from None
    return Principal(c["sub"], user, tuple(dict.fromkeys(_grant(g) for g in grants)))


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

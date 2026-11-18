# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Caller identity and space-level access policy.

Every request is authenticated here, even when a gateway already checked it: the provider
verifies signature, issuer, audience and expiry against its own key set and never trusts
unsigned identity headers. Document ACLs are always enforced by the store on top of the policy.
"""
from __future__ import annotations

import json
import time
import urllib.request
from functools import lru_cache
from pathlib import Path

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

from cxd.core.config import Config
from cxd.core.model import CXError, Principal

ALGORITHMS = ["RS256", "RS384", "RS512", "ES256", "ES384", "PS256"]


@lru_cache
def _jwks_client(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, cache_keys=True)


@lru_cache
def _jwks_file(path: str, _mtime: float) -> jwt.PyJWKSet:
    """Cached per file and modification time, so a rotated key file is picked up."""
    return jwt.PyJWKSet.from_json(Path(path).read_text())


def _key(jwks: str, kid: str | None):
    if "://" in jwks:
        return _jwks_client(jwks).get_signing_key(kid).key
    keys = _jwks_file(jwks, Path(jwks).stat().st_mtime).keys
    for k in keys:
        if kid is None or k.key_id == kid:
            return k.key
    raise jwt.InvalidKeyError(f"no key for kid {kid!r}")


def authenticate(authorization: str | None, cfg: Config) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise CXError("unauthenticated", "missing bearer token")
    token = authorization[7:].strip()
    try:
        key = _key(cfg.jwks, jwt.get_unverified_header(token).get("kid"))
        c = jwt.decode(token, key, algorithms=ALGORITHMS, audience=cfg.audience, issuer=cfg.issuer,
                       options={"require": ["exp", "sub", "aud", "iss"]})
    except (jwt.PyJWTError, OSError) as e:
        raise CXError("unauthenticated", f"invalid token: {e}") from None
    grants = [*c.get("groups", []), *c.get("roles", [])]
    act = c.get("act")
    user = act.get("sub") if isinstance(act, dict) else c.get("on_behalf_of")
    return Principal(c["sub"], user, tuple(dict.fromkeys(g if ":" in g else f"group:{g}" for g in grants)))


# Development identity provider: a local RSA key and JWKS for offline use.

def ensure_dev_keys(directory: str | Path) -> Path:
    d = Path(directory)
    pem, jwks = d / "private.pem", d / "jwks.json"
    if not pem.exists():
        d.mkdir(parents=True, exist_ok=True)
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                          serialization.NoEncryption()))
        jwk = RSAAlgorithm.to_jwk(key.public_key(), as_dict=True) | {"kid": "dev", "use": "sig", "alg": "RS256"}
        jwks.write_text(json.dumps({"keys": [jwk]}, indent=2))
    return jwks


def mint(directory: str | Path, sub: str, *, groups: list[str] = (), act: str | None = None,
         aud: str = "cx", iss: str = "https://dev.local", ttl: int = 3600) -> str:
    ensure_dev_keys(directory)
    now = int(time.time())
    claims = {"sub": sub, "aud": aud, "iss": iss, "iat": now, "exp": now + ttl, "groups": list(groups)}
    if act:
        claims["act"] = {"sub": act}
    return jwt.encode(claims, (Path(directory) / "private.pem").read_bytes(), "RS256", headers={"kid": "dev"})


# Space-level access policy

class GrantsPolicy:
    """Read and write grant lists from the spaces in cx.yaml."""

    accepts_context = ("cfg",)

    def __init__(self, cfg: Config):
        self.cfg = cfg

    def allows(self, p: Principal, space_id: str, action: str) -> bool:
        space = self.cfg.spaces.get(space_id)
        if not space or not p.can(space.read):
            return False
        return action == "read" or p.can(space.write)


class OpaPolicy:
    """Asks an Open Policy Agent decision endpoint; answers are cached briefly per principal and space."""

    def __init__(self, url: str, ttl: float = 30.0, timeout: float = 2.0):
        self.url, self.ttl, self.timeout = url, ttl, timeout
        self._cache: dict[tuple, tuple[float, bool]] = {}

    def allows(self, p: Principal, space_id: str, action: str) -> bool:
        key = (p, space_id, action)
        hit = self._cache.get(key)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        body = {"input": {"agent": p.agent, "user": p.user, "groups": list(p.groups), "space": space_id,
                          "action": action}}
        req = urllib.request.Request(self.url, json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                allowed = json.loads(r.read()).get("result") is True
        except OSError:
            allowed = False  # fail closed
        self._cache[key] = (time.monotonic() + self.ttl, allowed)
        return allowed

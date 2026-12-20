# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The gateway's signing keys: several at once, so one can be rotated in and an old one retired without a restart."""
import json
import os
import time
from pathlib import Path

from joserfc.jwk import RSAKey

FIRST = "dev"  # the first key's id, kept so tokens signed since the first release still verify
META = "keys.json"
MAX_AGE_DAYS = 180  # past this, the gateway's health says the signing key is old


def _write(path: Path, data: str | bytes, mode: int = 0o600) -> None:
    """Replace a file whole: readers see the old one or the new one, never half of one."""
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data if isinstance(data, bytes) else data.encode())
    os.chmod(temporary, mode)
    os.replace(temporary, path)


def _meta(directory: Path) -> dict:
    """Which key signs, and when each was made. A key set made before rotation existed is one key, `dev`."""
    path = directory / META
    if path.exists():
        return json.loads(path.read_text())
    first = directory / "private.pem"
    made = int(first.stat().st_mtime) if first.exists() else int(time.time())
    return {"signing": FIRST, "keys": {FIRST: {"created_at": made, "file": "private.pem"}}}


def _jwks(directory: Path) -> list[dict]:
    path = directory / "jwks.json"
    return json.loads(path.read_text())["keys"] if path.exists() else []


def listed(directory: str | Path) -> list[dict]:
    """Every key in the set, newest first: its id, age, and whether it signs."""
    directory, meta, now = Path(directory), _meta(Path(directory)), time.time()
    return sorted(({"kid": kid, "created_at": k["created_at"], "age_days": int((now - k["created_at"]) / 86400),
                    "signing": kid == meta["signing"]} for kid, k in meta["keys"].items()),
                  key=lambda k: (-k["created_at"], not k["signing"]))


def signer(directory: str | Path) -> tuple[str, bytes]:
    """The id and private key new tokens are signed with."""
    directory, meta = Path(directory), _meta(Path(directory))
    kid = meta["signing"]
    return kid, (directory / meta["keys"][kid]["file"]).read_bytes()


def rotate(directory: str | Path) -> str:
    """Add a new key and make it the signer. Tokens signed with earlier keys keep verifying until those are retired."""
    directory = Path(directory)
    meta = _meta(directory)
    kid = f"k{int(time.time())}"
    while kid in meta["keys"]:
        kid += "x"
    key = RSAKey.generate_key(2048, {"kid": kid, "use": "sig", "alg": "RS256"})
    name = f"private-{kid}.pem"
    _write(directory / name, key.as_pem(private=True))
    _write(directory / "jwks.json", json.dumps({"keys": [*_jwks(directory), key.as_dict(private=False)]}, indent=2),
           0o644)
    meta["keys"][kid] = {"created_at": int(time.time()), "file": name}
    meta["signing"] = kid
    _write(directory / META, json.dumps(meta, indent=2))
    return kid


def retire(directory: str | Path, kid: str) -> None:
    """Drop a key from the set, and delete its private half. The signer cannot be retired."""
    directory = Path(directory)
    meta = _meta(directory)
    if kid not in meta["keys"]:
        raise ValueError(f"there is no key {kid}")
    if kid == meta["signing"]:
        raise ValueError("that key signs new tokens: rotate first, then retire it")
    kept = [k for k in _jwks(directory) if k.get("kid") != kid]
    _write(directory / "jwks.json", json.dumps({"keys": kept}, indent=2), 0o644)
    (directory / meta["keys"][kid]["file"]).unlink(missing_ok=True)
    del meta["keys"][kid]
    _write(directory / META, json.dumps(meta, indent=2))


def state(directory: str | Path, max_age_days: int = MAX_AGE_DAYS) -> str:
    """The signing key's health: ok, or how old it is when it is past the age the operator allows."""
    signing = next(k for k in listed(directory) if k["signing"])
    return "ok" if signing["age_days"] <= max_age_days else f"old ({signing['age_days']} days): run cx keys rotate"


def public(directory: str | Path) -> dict:
    """The public keys, as a JWKS document: what the AI gateway stacks fetch to verify tokens."""
    return {"keys": _jwks(Path(directory))}

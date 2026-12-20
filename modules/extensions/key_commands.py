# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""`cx keys`: list, rotate and retire the gateway's signing keys."""
import os
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

import typer

from contextgw.core.model import request_id
from contextgw.guardrails import audit, identity
from contextgw.providers import keys


def build(state: dict) -> typer.Typer:
    group = typer.Typer(help="The gateway's signing keys: list, rotate and retire them.", no_args_is_help=True)

    def folder() -> Path:
        if "://" in state["cfg"].jwks:
            sys.exit("the signing keys are a local file set (identity.jwks)")
        return Path(state["cfg"].jwks).parent

    def record(op: str, kid: str) -> None:
        """A key change goes in the audit log, beside the requests the gateway serves."""
        audit.append(state["cfg"].audit, {
            "ts": datetime.now(UTC).isoformat(timespec="milliseconds"), "request_id": request_id(), "agent": "cx",
            "user": os.environ.get("USER"), "op": op, "spaces": [], "document_ids": [], "kid": kid})

    @group.command("list")
    def show():
        """The keys, newest first, with their age and which one signs."""
        for k in keys.listed(folder()):
            print(f"{k['kid']:<14} {k['age_days']:>4} days  {'signs new tokens' if k['signing'] else ''}")

    @group.command("rotate")
    def rotate():
        """Add a new key and sign with it from now on. Earlier tokens verify until their key is retired."""
        kid = keys.rotate(folder())
        record("key_rotate", kid)
        print(f"{kid} signs new tokens; the earlier keys still verify. Retire them with `cx keys retire <kid>` "
              "once their tokens expire.")

    @group.command("retire")
    def retire(kid: str, force: Annotated[bool, typer.Option(help="even if live tokens were signed with it")] = False):
        """Remove an old key. Tokens signed with it stop verifying, so it says how many are still live."""
        reg = identity.registry(state["cfg"])
        live = [e for e in (reg.all().values() if reg else ()) if e.get("kid") == kid and not e["revoked_at"]
                and e["expires_at"] > time.time()]
        if live and not force:
            sys.exit(f"{len(live)} live tokens were signed with {kid}; wait for them to expire, or pass --force")
        try:
            keys.retire(folder(), kid)
        except ValueError as e:
            sys.exit(str(e))
        record("key_retire", kid)
        print(f"retired {kid}" + (f"; {len(live)} live tokens stopped verifying" if live else ""))

    return group

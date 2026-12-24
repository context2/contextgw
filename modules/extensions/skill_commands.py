# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""`cx skills sync`: mirror the skills an organization publishes into a local skills folder."""
import io
import json
import os
import shutil
import sys
import zipfile
from pathlib import Path, PurePosixPath
from typing import Annotated

import httpx
import typer

from contextgw.extensions import login_commands

LOCK = "skills-lock.json"


def build(state: dict) -> typer.Typer:
    group = typer.Typer(help="Skills your organization publishes: copy them into a local skills folder.",
                        no_args_is_help=True)

    @group.command("sync")
    def sync(folder: Annotated[Path, typer.Argument(help="the local skills folder, such as ~/.claude/skills")],
             server: Annotated[str | None, typer.Option(help="the gateway's URL; default $CX_SERVER")] = None,
             names: Annotated[str, typer.Option(help="comma-separated skill names; default every skill you may load")]
             = "",
             token: Annotated[str | None, typer.Option(help="an access token; default $CX_TOKEN, else cx login")]
             = None):
        """Download your skills and write only the folders that changed since the last sync."""
        base = (server or os.environ.get("CX_SERVER") or state["cfg"].resource or "http://localhost:8080").rstrip("/")
        with httpx.Client(timeout=60) as http:
            bearer = token or os.environ.get("CX_TOKEN") or login_commands.fresh(http, base)
            got = http.get(f"{base}/cx/v1/skills/bundle", params={"names": names} if names else None,
                           headers={"Authorization": f"Bearer {bearer}"})
        if got.status_code != 200:
            sys.exit(f"could not download the skills: {got.json().get('detail', got.status_code)}")
        archive = zipfile.ZipFile(io.BytesIO(got.content))
        lock = json.loads(archive.read(LOCK))
        folder.mkdir(parents=True, exist_ok=True)
        local = folder / LOCK
        held = json.loads(local.read_text())["skills"] if local.exists() else {}
        changed = [n for n, v in lock["skills"].items() if held.get(n, {}).get("digest") != v["digest"]]
        for name in changed:
            target = folder / name
            shutil.rmtree(target, ignore_errors=True)
            for entry in archive.namelist():
                parts = PurePosixPath(entry).parts
                if len(parts) > 1 and parts[0] == name and ".." not in parts:
                    out = folder.joinpath(*parts)
                    out.parent.mkdir(parents=True, exist_ok=True)
                    out.write_bytes(archive.read(entry))
        for gone in set(held) - set(lock["skills"]):
            if not names:
                shutil.rmtree(folder / gone, ignore_errors=True)
        kept = {**held, **lock["skills"]} if names else lock["skills"]
        local.write_text(json.dumps({"version": 1, "skills": kept}, indent=2))
        print(f"{len(changed)} changed, {len(lock['skills']) - len(changed)} already current")

    return group

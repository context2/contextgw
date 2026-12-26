# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""`cx skills sync`: a local skills folder kept equal to the skills a token may load over MCP, also while connected."""
import asyncio
import base64
import json
from pathlib import Path
from typing import Annotated
from urllib.parse import unquote, urlparse

import typer

LOCK = ".contextgw-skills.json"
POLL = 30


def plan(index: list[dict], have: dict[str, str]) -> tuple[list[dict], list[str]]:
    """The files to fetch (new or changed) and the local ones to delete (the gateway dropped them)."""
    wanted = {f["uri"]: f["digest"] for f in index}
    fetch = [f for f in index if have.get(f["uri"]) != f["digest"]]
    return fetch, sorted(uri for uri in have if uri not in wanted)


def target(root: Path, uri: str) -> Path:
    """Where one skill file lives: <root>/<skill>/<path>. A path that leaves the skill's folder is refused."""
    parts = [unquote(p) for p in urlparse(uri).path.lstrip("/").split("/")]
    name, rest = parts[0], parts[1:]
    base = (root / name).resolve()
    path = base.joinpath(*rest).resolve()
    if not name or not rest or not path.is_relative_to(base) or name in {".", ".."}:
        raise ValueError(f"refused path in {uri}")
    return path


def prune(root: Path, path: Path) -> None:
    for folder in path.parents:
        if folder == root or not folder.is_relative_to(root):
            break
        try:
            folder.rmdir()
        except OSError:
            break


def apply(root: Path, fetched: dict[str, bytes], gone: list[str], index: list[dict]) -> dict:
    """Writes what changed and removes what the gateway dropped; only files this command wrote are ever deleted."""
    lock = root / LOCK
    have = json.loads(lock.read_text()) if lock.exists() else {}
    for uri, data in fetched.items():
        path = target(root, uri)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for uri in gone:
        path = target(root, uri)
        path.unlink(missing_ok=True)
        prune(root, path)
    state = {f["uri"]: f["digest"] for f in index}
    root.mkdir(parents=True, exist_ok=True)
    lock.write_text(json.dumps(state, indent=1, sort_keys=True))
    return {"written": len(fetched), "removed": len(gone), "total": len(index)}


async def run_once(client, root: Path) -> dict:
    index = json.loads((await client.read_resource("skill://index"))[0].text)
    lock = root / LOCK
    have = json.loads(lock.read_text()) if lock.exists() else {}
    have = {uri: d for uri, d in have.items() if target(root, uri).exists()}
    fetch, gone = plan(index, have)
    fetched: dict[str, bytes] = {}
    for f in fetch:
        part = (await client.read_resource(f["uri"]))[0]
        fetched[f["uri"]] = base64.b64decode(part.blob) if hasattr(part, "blob") else part.text.encode()
    return apply(root, fetched, gone, index)


def build() -> typer.Typer:
    group = typer.Typer(help="Skills: mirror the ones you may load into a local folder.", no_args_is_help=True)

    @group.command("sync")
    def sync(url: Annotated[str, typer.Option(envvar="CONTEXTGW_URL", help="The gateway, ending in /mcp")],
             token: Annotated[str, typer.Option(envvar="CONTEXTGW_TOKEN", help="The agent's key")],
             folder: Annotated[Path, typer.Option(help="Where the skills go")] = Path.home() / ".claude" / "skills",
             watch: Annotated[bool, typer.Option(help="Stay connected and keep the folder current")] = False,
             every: Annotated[int, typer.Option(help="Seconds between checks with --watch")] = POLL):
        """Download the skills this key may load; with --watch, follow updates and deletions until stopped."""
        from fastmcp import Client
        from fastmcp.client.auth import BearerAuth

        async def main() -> None:
            async with Client(url, auth=BearerAuth(token)) as client:
                while True:
                    done = await run_once(client, folder.expanduser())
                    if done["written"] or done["removed"] or not watch:
                        typer.echo(f"skills: {done['written']} written, {done['removed']} removed, "
                                   f"{done['total']} files in {folder}")
                    if not watch:
                        return
                    await asyncio.sleep(every)

        try:
            asyncio.run(main())
        except KeyboardInterrupt:
            raise typer.Exit(0) from None

    return group

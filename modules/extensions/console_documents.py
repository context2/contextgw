# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Documents and uploaded files in a space, from the console.

- Uploading is a data source: a space connects an Upload source, and gets its own folder (`console.uploads_dir`)
  where admins create folders and upload files. The source indexes that folder like any other, so Markdown, text,
  CSV, HTML, and PDF or Word with the docling module all work, and deleting a file removes its document on the
  next sync. Every change resyncs the space in the background.
- Reading a document is for admins and is audited; its content and each chunk pass through the guardrail chain
  first, as they would for an agent, so secrets stay redacted here too.
- An uploaded file can be downloaded as it was uploaded, by admins only, and each download is audited. It is the
  admin's own file, so it is not redacted: the guardrails apply to what agents and the console read, not to it.
- A document can be removed here when it was uploaded (its file is deleted) or pushed. One from another connector
  would come back on the next sync, so the console says where to remove it instead."""

import base64
import binascii
import re
import shutil
import threading
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Annotated

from pydantic import Field, StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError
from contextgw.extensions.console_spaces import uploads
from contextgw.guardrails.content import guard
from contextgw.providers.base import TYPES
from contextgw.services.context import Context, operation

MAX_BYTES = 10 * 1024 * 1024
SUPPORTED = {".md", ".markdown", ".txt", ".csv", ".html", ".htm", ".pdf", ".docx"}
NAME = re.compile(r"^[\w][\w .()+,'&-]{0,99}$")  # one file or folder name: no slashes, no leading dot
Folder = Annotated[str, StringConstraints(max_length=500)]


class FileData(rq.Request):
    name: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    data: str  # base64


class Upload(rq.Request):
    space_id: rq.Text
    folder: Folder = ""
    files: list[FileData] = Field(min_length=1, max_length=20)


class NewFolder(rq.Request):
    space_id: rq.Text
    folder: Folder = ""  # the parent
    name: Annotated[str, StringConstraints(min_length=1, max_length=100)]


class Listing(rq.Request):
    space_id: rq.Text
    folder: Folder = ""


class Removal(rq.Request):
    space_id: rq.Text
    path: Annotated[str, StringConstraints(min_length=1, max_length=600)]


class DocumentAt(rq.Request):
    space_id: rq.Text
    document_id: rq.Text


# The space's uploads folder

def _has_uploads(ctx: Context, space_id: str) -> bool:
    space = ctx.cfg.spaces.get(space_id)
    if space is None:
        raise ContextgwError("not_found", f"space '{space_id}' not found")
    return any(isinstance(c, dict) and c.get("type") == "upload" for c in space.connectors)


def _root(ctx: Context, space_id: str) -> Path:
    if not _has_uploads(ctx, space_id):
        raise ContextgwError("invalid_request", "connect an Upload source to this space first, from its Data Sources")
    root = uploads(ctx, space_id).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def _within(root: Path, relative: str) -> Path:
    """A path inside the uploads folder. Every part must be a plain name, so nothing can reach outside it."""
    parts = [p for p in PurePosixPath(relative).parts if p not in ("", "/")]
    if any(not NAME.match(p) for p in parts):
        raise ContextgwError("invalid_request",
                             f"'{relative}' is not a valid path: use letters, numbers, spaces, - _ . ( )")
    target = root.joinpath(*parts).resolve()
    if not target.is_relative_to(root):
        raise ContextgwError("invalid_request", "that path is outside this space's uploads")
    return target


def _resync(ctx: Context, space_id: str) -> None:
    """Index the change in the background; the console's event stream shows it land."""
    threading.Thread(target=ctx.pipeline.sync, kwargs={"spaces": [space_id]}, daemon=True).start()


def _stamp(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


# Operations

@operation(Listing)
def console_files(ctx: Context, p, req: Listing) -> dict:
    """One folder of a space's uploads: its folders and files, and which files are indexed."""
    ctx.require_admin(p)
    if not _has_uploads(ctx, req.space_id):
        return {"space_id": req.space_id, "connected": False, "folder": "", "folders": [], "files": []}
    root = _root(ctx, req.space_id)
    here = _within(root, req.folder)
    if not here.is_dir():
        raise ContextgwError("not_found", f"no folder '{req.folder}'")
    indexed = ctx.store.documents(req.space_id, "upload")
    folders, files = [], []
    for entry in sorted(here.iterdir(), key=lambda e: e.name.lower()):
        if entry.name.startswith("."):
            continue
        relative = entry.relative_to(root).as_posix()
        if entry.is_dir():
            items = sum(1 for e in entry.rglob("*") if e.is_file() and not e.name.startswith("."))
            folders.append({"name": entry.name, "path": relative, "files": items, "modified": _stamp(entry)})
        elif entry.is_file():
            document_id = PurePosixPath(relative).with_suffix("").as_posix()
            supported = entry.suffix.lower() in SUPPORTED and entry.suffix.lower() in TYPES
            files.append({"name": entry.name, "path": relative, "size": entry.stat().st_size, "modified": _stamp(entry),
                          "document_id": document_id, "indexed": document_id in indexed, "supported": supported})
    return {"space_id": req.space_id, "connected": True, "folder": here.relative_to(root).as_posix().strip("."),
            "folders": folders, "files": files}


@operation(NewFolder)
def console_new_folder(ctx: Context, p, req: NewFolder) -> dict:
    ctx.require_admin(p)
    root = _root(ctx, req.space_id)
    parent = _within(root, req.folder)
    if not parent.is_dir():
        raise ContextgwError("not_found", f"no folder '{req.folder}'")
    folder = _within(root, f"{req.folder}/{req.name}")
    if folder.exists():
        raise ContextgwError("invalid_request", f"'{req.name}' already exists here")
    folder.mkdir()
    return {"space_id": req.space_id, "path": folder.relative_to(root).as_posix(), "created": True}


@operation(Upload)
def console_upload(ctx: Context, p, req: Upload) -> dict:
    """Save files into a folder of the space's uploads, then index them. Each file is reported on its own, so one bad
    file does not stop the rest. A file with the same name is replaced."""
    ctx.require_admin(p)
    root = _root(ctx, req.space_id)
    folder = _within(root, req.folder)
    if not folder.is_dir():
        raise ContextgwError("not_found", f"no folder '{req.folder}'")
    results = []
    for file in req.files:
        try:
            target = _within(root, f"{req.folder}/{file.name}")
            if target.suffix.lower() not in SUPPORTED:
                raise ContextgwError("invalid_request", "upload Markdown, text, CSV, HTML, PDF or Word files")
            try:
                raw = base64.b64decode(file.data, validate=True)
            except (binascii.Error, ValueError):
                raise ContextgwError("invalid_request", "the file did not arrive intact") from None
            if not raw:
                raise ContextgwError("invalid_request", "the file is empty")
            if len(raw) > MAX_BYTES:
                raise ContextgwError("invalid_request", f"larger than {MAX_BYTES // (1024 * 1024)} MB")
            target.write_bytes(raw)
            results.append({"name": file.name, "path": target.relative_to(root).as_posix(), "ok": True})
        except ContextgwError as e:
            results.append({"name": file.name, "ok": False, "error": e.message})
    if any(r["ok"] for r in results):
        _resync(ctx, req.space_id)
    return {"space_id": req.space_id, "files": results}


@operation(Removal)
def console_delete_file(ctx: Context, p, req: Removal) -> dict:
    """Delete an uploaded file, or a folder with everything in it. Its documents go on the resync that follows."""
    ctx.require_admin(p)
    root = _root(ctx, req.space_id)
    target = _within(root, req.path)
    if target == root or not target.exists():
        raise ContextgwError("not_found", f"nothing at '{req.path}'")
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()
    _resync(ctx, req.space_id)
    return {"space_id": req.space_id, "path": req.path, "deleted": True}


def upload_file(ctx: Context, space_id: str, path: str) -> Path:
    """An uploaded file on disk, inside the space's uploads; a folder or a missing file is not found."""
    target = _within(_root(ctx, space_id), path)
    if not target.is_file():
        raise ContextgwError("not_found", f"no file at '{path}'")
    return target


@operation(Removal)
def console_download_file(ctx: Context, p, req: Removal) -> dict:
    """Check an admin may download an uploaded file, and audit it; the route then sends the file itself."""
    ctx.require_admin(p)
    file = upload_file(ctx, req.space_id, req.path)
    return {"space_id": req.space_id, "path": req.path, "name": file.name, "size": file.stat().st_size}


@operation(DocumentAt)
def console_document(ctx: Context, p, req: DocumentAt) -> dict:
    """One document for admins: its content (through the guardrails), metadata, access list and chunks."""
    ctx.require_admin(p)
    if req.space_id not in ctx.cfg.spaces:
        raise ContextgwError("not_found", f"space '{req.space_id}' not found")
    chunks = ctx.store.chunks([req.space_id], [], document_id=req.document_id)  # admins see every document
    if not chunks:
        raise ContextgwError("not_found", f"document '{req.document_id}' not found in '{req.space_id}'")
    content, flags = guard("\n\n".join(c.text for c in chunks), ctx.guardrails)
    meta = chunks[0].metadata
    parts = [{"chunk_id": c.chunk_id, "heading_path": c.metadata.get("heading_path", []),
              "characters": len(c.text), "text": guard(c.text, ctx.guardrails)[0]} for c in chunks]
    source = meta.get("source")
    return {"space_id": req.space_id, "space_name": ctx.cfg.spaces[req.space_id].name,
            "document_id": req.document_id, "title": meta.get("title") or req.document_id,
            "source": source, "source_url": meta.get("source_url"), "last_updated": meta.get("last_updated"),
            "path": meta.get("path") if source == "upload" else None, "read": chunks[0].acl.get("read", []),
            "content": content, "flags": flags, "chunks": parts, "removable": source in ("upload", "push")}


@operation(DocumentAt)
def console_remove_document(ctx: Context, p, req: DocumentAt) -> dict:
    """Remove an uploaded document (its file too) or a pushed one."""
    ctx.require_admin(p)
    if req.space_id not in ctx.cfg.spaces:
        raise ContextgwError("not_found", f"space '{req.space_id}' not found")
    chunks = ctx.store.chunks([req.space_id], [], document_id=req.document_id)
    if not chunks:
        raise ContextgwError("not_found", f"document '{req.document_id}' not found in '{req.space_id}'")
    meta = chunks[0].metadata
    source = meta.get("source")
    if source not in ("upload", "push"):
        raise ContextgwError("invalid_request", f"this document comes from the {source} source; a sync would bring it "
                      "back, so remove it there or disconnect the source")
    if source == "upload" and meta.get("path") and _has_uploads(ctx, req.space_id):
        file = _within(_root(ctx, req.space_id), meta["path"])
        if file.is_file():
            file.unlink()
    with ctx.pipeline.lock:
        ctx.store.delete_document(req.space_id, req.document_id)
    ctx.pipeline.changed()
    return {"space_id": req.space_id, "document_id": req.document_id, "deleted": True}

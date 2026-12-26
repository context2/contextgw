# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""A hash chain over the audit log, so an edited, removed or reordered line is detected."""

import hashlib
import hmac
import json
import os
import shutil
from collections.abc import Callable
from contextlib import suppress

START = "0" * 64


def _digest(line: str) -> str:
    key = os.environ.get("AUDIT_KEY")  # with a key, the chain cannot be recomputed by whoever can write the file
    data = line.encode()
    return hmac.new(key.encode(), data, hashlib.sha256).hexdigest() if key else hashlib.sha256(data).hexdigest()


def _last(path: str) -> str | None:
    try:
        with open(path, "rb") as f:
            size, block = f.seek(0, os.SEEK_END), 4096
            while True:
                f.seek(max(0, size - block))
                lines = f.read().splitlines()
                if len(lines) > 1 or block >= size:
                    return lines[-1].decode() if lines else None
                block *= 2
    except FileNotFoundError:
        return None


def seal(path: str, record: dict) -> str:
    """The record as the next line of the log, carrying the digest of the line before it."""
    last = _last(path)
    record["prev"] = _digest(last) if last else START
    return json.dumps(record) + "\n"


_written: dict[str, tuple[int, str]] = {}  # path -> (size after our last append, that line), to skip re-reading it


def append(path: str, record: dict) -> str:
    """Seal and append one record; the caller holds the log's write lock."""
    remembered = _written.get(path)
    try:
        size = os.path.getsize(path)
    except FileNotFoundError:
        size = -1
    last = remembered[1] if remembered and remembered[0] == size else _last(path)
    record["prev"] = _digest(last) if last else START
    line = json.dumps(record)
    with open(path, "a") as f:
        f.write(line + "\n")
        _written[path] = (f.tell(), line)
    return line


def newest(path: str, block: int = 65536):
    """The log's lines, newest first, read from the end of the file in blocks and parsed one at a time."""
    if not os.path.exists(path):
        return
    with open(path, "rb") as f:
        end = f.seek(0, os.SEEK_END)
        rest, first = b"", True
        while end > 0:
            start = max(0, end - block)
            f.seek(start)
            chunk = f.read(end - start) + rest
            end = start
            lines = chunk.split(b"\n")
            rest = lines.pop(0) if start > 0 else b""  # may be the tail of a line that begins in the next block
            for raw in reversed(lines):
                if not raw.strip():
                    continue
                try:
                    record = json.loads(raw)
                except ValueError:
                    if first:  # the newest line, half written by a request finishing right now
                        first = False
                        continue
                    raise
                first = False
                yield record
        if rest.strip():
            yield json.loads(rest)


def verify(path: str) -> tuple[int, int | None]:
    """How many lines chain correctly, and the first line number that does not (None when all do)."""
    previous, checked = None, 0
    if not os.path.exists(path):  # nothing audited yet: the log is made by its first line
        return 0, None
    with open(path) as f:
        for number, text in enumerate(f, 1):
            line = text.rstrip("\n")
            try:
                link = json.loads(line).get("prev")
            except (ValueError, AttributeError):
                return checked, number
            if link is None and not checked:  # lines written before chaining began
                previous = line
                continue
            if link != (_digest(previous) if previous else START):
                return checked, number
            previous, checked = line, checked + 1
    return checked, None


def prune(path: str, keep: Callable[[dict], bool], dry_run: bool = False) -> int:
    """Drop the records `keep` refuses and chain the rest again; how many went. A log it cannot read is left alone."""
    try:
        with open(path, "rb") as f:
            raw = f.read()
    except FileNotFoundError:
        return 0
    kept, removed = [], 0
    for number, text in enumerate(raw.decode().splitlines(), 1):
        if not text.strip():
            continue
        try:
            record = json.loads(text)
        except ValueError:
            raise ValueError(f"{path} line {number} is not JSON, so the log was left as it is") from None
        if keep(record):
            kept.append(record)
        else:
            removed += 1
    if not removed or dry_run:
        return removed
    lines, previous = [], None
    for record in kept:
        if previous is not None or "prev" in record:  # a first line without `prev` was written before chaining began
            record["prev"] = _digest(previous) if previous else START
        previous = json.dumps(record)
        lines.append(previous)
    tmp = path + ".retention"
    try:
        with open(tmp, "w") as f:
            f.write("".join(line + "\n" for line in lines))
            f.flush()
            os.fsync(f.fileno())
        shutil.copymode(path, tmp)
        if os.path.getsize(path) != len(raw):  # another writer appended since the read; the next sweep tries again
            raise ValueError(f"{path} changed during the sweep, so the log was left as it is")
        os.replace(tmp, path)
    finally:
        with suppress(FileNotFoundError):
            os.unlink(tmp)
    _written.pop(path, None)
    return removed

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""A hash chain over the audit log, so an edited, removed or reordered line is detected."""

import hashlib
import hmac
import json
import os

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


def verify(path: str) -> tuple[int, int | None]:
    """How many lines chain correctly, and the first line number that does not (None when all do)."""
    previous, checked = None, 0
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

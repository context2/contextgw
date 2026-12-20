# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The data directory in a bucket: request signing, and copying in at start and changes back."""
import os
from datetime import UTC, datetime

import pytest

from contextgw.providers import blob


class FakeBucket:
    def __init__(self, objects=None):
        self.objects = dict(objects or {})
        self.bucket = "test"

    def list(self, prefix):
        return {k: len(v) for k, v in self.objects.items() if k.startswith(prefix)}

    def get(self, key):
        return self.objects[key]

    def put(self, key, body):
        self.objects[key] = body

    def delete(self, key):
        self.objects.pop(key)


def test_requests_are_signed_as_aws_documents():
    headers = blob.sign("GET", "examplebucket.s3.amazonaws.com", "/test.txt", "", b"", "AKIAIOSFODNN7EXAMPLE",
                        "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1", datetime(2013, 5, 24, tzinfo=UTC),
                        {"Range": "bytes=0-9"})
    assert headers["Authorization"].endswith(
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41")


def test_the_bucket_url_names_endpoint_bucket_and_region():
    r2 = blob.Bucket("https://acct.r2.cloudflarestorage.com/contextgw-data", "k", "s")
    assert (r2.endpoint, r2.bucket, r2.region) == ("https://acct.r2.cloudflarestorage.com", "contextgw-data", "auto")
    assert blob.Bucket("https://s3.ap-southeast-1.amazonaws.com/b", "k", "s").region == "ap-southeast-1"
    with pytest.raises(ValueError, match="BLOB_URL"):
        blob.Bucket("https://acct.r2.cloudflarestorage.com", "k", "s")


def test_pull_fills_data_and_modules_from_the_bucket(tmp_path):
    bucket = FakeBucket({"contextgw/data/audit.jsonl": b"line\n", "contextgw/data/uploads/a/doc.md": b"# Doc",
                         "contextgw/modules/bin/tool": b"#!/bin/sh", "contextgw/modules/modules.json": b"{}"})
    mirror = blob.Mirror(bucket, tmp_path)
    assert mirror.pull() == 4
    assert (tmp_path / "uploads" / "a" / "doc.md").read_bytes() == b"# Doc"
    assert (tmp_path / "python" / "modules.json").read_bytes() == b"{}"
    assert os.access(tmp_path / "python" / "bin" / "tool", os.X_OK)
    assert mirror.push() == 0  # nothing changed since it was copied in


def test_push_copies_changes_and_deletions_but_never_caches(tmp_path):
    bucket = FakeBucket({"contextgw/data/old.txt": b"old"})
    mirror = blob.Mirror(bucket, tmp_path)
    mirror.pull()
    (tmp_path / "old.txt").unlink()
    (tmp_path / "console.yaml").write_text("spaces: {}")
    (tmp_path / "cache" / "huggingface").mkdir(parents=True)
    (tmp_path / "cache" / "huggingface" / "model.onnx").write_bytes(b"weights")
    (tmp_path / "python").mkdir()
    (tmp_path / "python" / "modules.json").write_text("{}")
    assert mirror.push() == 3
    assert set(bucket.objects) == {"contextgw/data/console.yaml", "contextgw/modules/modules.json"}
    (tmp_path / "console.yaml").write_text("spaces: {a: {}}")
    assert mirror.push() == 1 and bucket.objects["contextgw/data/console.yaml"] == b"spaces: {a: {}}"


def test_a_stalled_or_failing_request_is_retried_not_fatal(monkeypatch):
    monkeypatch.setattr(blob.time, "sleep", lambda _: None)
    calls = []

    def handler(request):
        calls.append(request)
        if len(calls) == 1:
            raise blob.httpx.ReadTimeout("stalled", request=request)
        if len(calls) == 2:
            return blob.httpx.Response(503)
        return blob.httpx.Response(200, content=b"data")

    bucket = blob.Bucket("https://acct.r2.cloudflarestorage.com/b", "k", "s")
    bucket.http = blob.httpx.Client(transport=blob.httpx.MockTransport(handler))
    assert bucket.get("contextgw/data/a.txt") == b"data" and len(calls) == 3


def test_a_missing_object_is_not_retried(monkeypatch):
    monkeypatch.setattr(blob.time, "sleep", lambda _: None)
    calls = []

    def handler(request):
        calls.append(request)
        return blob.httpx.Response(404)

    bucket = blob.Bucket("https://acct.r2.cloudflarestorage.com/b", "k", "s")
    bucket.http = blob.httpx.Client(transport=blob.httpx.MockTransport(handler))
    with pytest.raises(blob.httpx.HTTPStatusError):
        bucket.get("contextgw/data/a.txt")
    assert len(calls) == 1

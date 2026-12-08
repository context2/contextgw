# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Build marketplace modules into dist/modules and publish them to Cloudflare R2: build | upload.

A module is an optional extra's requirements, its own code from marketplace/cxmodules/<name>.py, or both. Code ships
only in its module's wheel, never in the cx wheel, so a gateway runs it only after installing that module."""

import base64
import hashlib
import io
import json
import os
import re
import sys
import tomllib
import zipfile
from datetime import UTC, datetime, timedelta
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "modules"
CODE = ROOT / "marketplace" / "cxmodules"
VERSION = re.compile(r"^\d+\.\d+\.\d+$")
INDEX_DAYS = 30  # how long a published index stays installable before it must be signed again
EPOCH = (1980, 1, 1, 0, 0, 0)  # fixed timestamps keep wheels byte-for-byte reproducible


def project(name: str) -> str:
    return f"cx-module-{name}"


def wheel_name(name: str, version: str) -> str:
    return f"cx_module_{name.replace('-', '_')}-{version}-py3-none-any.whl"


def requirements(extra: str, extras: dict[str, list[str]], seen: frozenset = frozenset()) -> list[str]:
    """An extra's requirements, with cx[other] references expanded into that extra's own."""
    found: list[str] = []
    for requirement in extras[extra]:
        nested = re.fullmatch(r"cx\[([\w,-]+)\]", requirement.replace(" ", ""))
        if not nested:
            found.append(requirement)
            continue
        for other in nested.group(1).split(","):
            if other in seen:
                raise SystemExit(f"extra '{extra}' includes itself through '{other}'")
            found += requirements(other, extras, seen | {extra})
    return sorted(set(found), key=found.index)


def code(name: str) -> dict[str, str]:
    """The module's own code, as wheel paths to source: marketplace/cxmodules/<name with underscores>.py."""
    source = CODE / f"{name.replace('-', '_')}.py"
    return {f"cxmodules/{source.name}": source.read_text()} if source.exists() else {}


def wheel(name: str, version: str, requires: list[str], requires_cx: str,
          sources: dict[str, str] | None = None) -> bytes:
    """A wheel with the module's code, if it has any, whose dependencies are the module's requirements. cx itself is
    not a dependency: the console checks `requires_cx` before installing, and naming `cx` here would let pip fetch an
    unrelated package of that name from PyPI."""
    info = f"cx_module_{name.replace('-', '_')}-{version}.dist-info"
    sources = sources or {}
    manifest = {"name": name, "version": version, "requires": requires, "requires_cx": requires_cx,
                "code": sorted(sources)}
    files = {
        **sources,
        f"{info}/METADATA": "\n".join([
            "Metadata-Version: 2.1", f"Name: {project(name)}", f"Version: {version}",
            f"Summary: Context Gateway marketplace module: {name}", "License: Apache-2.0", "Requires-Python: >=3.11",
            *[f"Requires-Dist: {r}" for r in requires]]) + "\n",
        f"{info}/WHEEL": "Wheel-Version: 1.0\nGenerator: cx-modules\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
        f"{info}/cx-module.json": json.dumps(manifest, indent=2) + "\n",
    }
    record = []
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for path, text in files.items():
            data = text.encode()
            digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
            record.append(f"{path},sha256={digest},{len(data)}")
            _write(zf, path, data)
        record.append(f"{info}/RECORD,,")
        _write(zf, f"{info}/RECORD", ("\n".join(record) + "\n").encode())
    return buffer.getvalue()


def _write(zf: zipfile.ZipFile, path: str, data: bytes) -> None:
    entry = zipfile.ZipInfo(path, date_time=EPOCH)
    entry.external_attr = 0o644 << 16
    entry.compress_type = zipfile.ZIP_DEFLATED
    zf.writestr(entry, data)


def build() -> list[dict]:
    """Build every module listed in modules/marketplace.toml into dist/modules."""
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    extras = pyproject["project"]["optional-dependencies"]
    market = tomllib.loads((ROOT / "modules" / "marketplace.toml").read_text())
    requires_cx = market["defaults"]["requires_cx"]
    (OUT / "files").mkdir(parents=True, exist_ok=True)
    built = []
    for name, version in market["modules"].items():
        sources = code(name)
        if name not in extras and not sources:
            raise SystemExit(f"module '{name}' is neither an optional extra in pyproject.toml nor code in {CODE}")
        if not VERSION.match(version):
            raise SystemExit(f"module '{name}' has version '{version}'; use MAJOR.MINOR.PATCH")
        requires = requirements(name, extras) if name in extras else []
        data = wheel(name, version, requires, requires_cx, sources)
        (OUT / "files" / wheel_name(name, version)).write_bytes(data)
        built.append({"name": name, "version": version, "file": f"files/{wheel_name(name, version)}",
                      "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "requires": requires,
                      "requires_cx": requires_cx, "code": sorted(sources)})
    (OUT / "built.json").write_text(json.dumps(built, indent=2) + "\n")
    unlisted = sorted(set(extras) - set(market["modules"]) - {"all", "dev", "otel", "valkey", "publish"})
    print(f"Built {len(built)} modules into {OUT}:")
    for m in built:
        print(f"  {project(m['name']):28} {m['version']:8} sha256:{m['sha256'][:12]}")
    if unlisted:
        print(f"Not in modules/marketplace.toml, so not built: {', '.join(unlisted)}")
    return built


# Publishing

def _client():
    try:
        import boto3
    except ImportError:
        raise SystemExit("uploading needs boto3: pip install -e '.[publish]'") from None
    missing = [v for v in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")
               if not os.environ.get(v)]
    if missing:
        raise SystemExit(f"set {', '.join(missing)} to upload to R2")
    return boto3.client("s3", endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
                        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
                        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"], region_name="auto")


def _key(path: str) -> str:
    prefix = os.environ.get("R2_PREFIX", "").strip("/")
    return f"{prefix}/{path}" if prefix else path


def _remote_index(s3, bucket: str) -> dict:
    try:
        body = s3.get_object(Bucket=bucket, Key=_key("index.json"))["Body"].read()
    except s3.exceptions.NoSuchKey:
        return {"modules": {}}
    return json.loads(body)


def _simple(index: dict) -> dict[str, str]:
    """PEP 503 pages for every module, linking each wheel with its sha256 so pip checks it."""
    page = "<!DOCTYPE html>\n<html><body>\n{}</body></html>\n"
    pages = {"simple/index.html": page.format("".join(
        f'<a href="{project(n)}/">{project(n)}</a>\n' for n in sorted(index["modules"])))}
    for name, module in index["modules"].items():
        links = "".join(f'<a href="../../{escape(v["file"])}#sha256={v["sha256"]}" data-requires-python="&gt;=3.11">'
                        f'{escape(v["file"].rsplit("/", 1)[-1])}</a>\n' for v in module["versions"].values())
        pages[f"simple/{project(name)}/index.html"] = page.format(links)
    return pages


def sign(index: dict) -> tuple[bytes, bytes]:
    """The index as published, with an expiry, and its Ed25519 signature."""
    from cryptography.hazmat.primitives.serialization import load_pem_private_key
    pem = os.environ.get("MARKETPLACE_SIGNING_KEY")
    if not pem:
        raise SystemExit("set MARKETPLACE_SIGNING_KEY to an Ed25519 private key (PEM) to sign the index")
    index["expires"] = (datetime.now(UTC) + timedelta(days=INDEX_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    body = (json.dumps(index, indent=2) + "\n").encode()
    return body, base64.b64encode(load_pem_private_key(pem.encode(), None).sign(body))


def upload() -> None:
    """Publish dist/modules to R2: new versions only, then the index and the PEP 503 pages."""
    built_file = OUT / "built.json"
    if not built_file.exists():
        raise SystemExit("nothing built: run `python scripts/modules.py build` first")
    built = json.loads(built_file.read_text())
    s3, bucket = _client(), os.environ["R2_BUCKET"]
    index = _remote_index(s3, bucket)
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    added, conflicts = [], []
    for m in built:
        module = index["modules"].setdefault(m["name"], {"latest": None, "versions": {}})
        known = module["versions"].get(m["version"])
        if known and known["sha256"] != m["sha256"]:
            conflicts.append(f"{m['name']} {m['version']}")
        elif not known:
            added.append(m)
    if conflicts:
        raise SystemExit(f"already published with other content: {', '.join(conflicts)}. "
                         "Bump these versions in modules/marketplace.toml.")
    for m in added:
        s3.put_object(Bucket=bucket, Key=_key(m["file"]), Body=(OUT / m["file"]).read_bytes(),
                      ContentType="application/zip", CacheControl="public, max-age=31536000, immutable")
        entry = {k: m[k] for k in ("file", "sha256", "size", "requires", "requires_cx")} | {"published": now}
        module = index["modules"][m["name"]]
        module["versions"][m["version"]] = entry
        module["latest"] = max(module["versions"], key=lambda v: tuple(map(int, v.split("."))))
        print(f"  uploaded {project(m['name'])} {m['version']}")
    index["updated"] = now
    body, signature = sign(index)  # signed even with nothing new, which renews the expiry
    for path, html in _simple(index).items():
        s3.put_object(Bucket=bucket, Key=_key(path), Body=html.encode(), ContentType="text/html",
                      CacheControl="public, max-age=60")
    s3.put_object(Bucket=bucket, Key=_key("index.json.sig"), Body=signature, ContentType="text/plain",
                  CacheControl="public, max-age=60")
    s3.put_object(Bucket=bucket, Key=_key("index.json"), Body=body,
                  ContentType="application/json", CacheControl="public, max-age=60")  # last: it points at the rest
    print(f"Published {len(added)} module versions to r2://{bucket}/{_key('')}")


if __name__ == "__main__":
    commands = {"build": build, "upload": upload}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        raise SystemExit(f"usage: {sys.argv[0]} build|upload")
    commands[sys.argv[1]]()

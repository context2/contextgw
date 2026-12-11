# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Build marketplace modules into dist/modules, bundle them into an image, publish them to Cloudflare R2, and mirror
a marketplace for sites without internet access: build | check | bundle <folder> | upload | mirror <url> <folder>.

modules/marketplace.toml describes every module. A module is an optional extra's requirements, its own code from
modules/connectors/<name>.py, or both. Code ships only in its module's wheel, never in the contextgw wheel, so a gateway
runs it only after installing that module.

Every build is recorded in modules/marketplace-builds.json (module -> version -> sha256), and a build whose content
changed under a recorded version fails: published versions are immutable, so a change needs a new version. Uploading
also locks each new version's dependencies: exact versions with the sha256 of every file PyPI has for them, resolved
for each platform in marketplace.toml, without the packages contextgw itself needs. Gateways install modules from
that lock with `pip --require-hashes --no-deps`."""

import base64
import functools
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
CODE = ROOT / "modules" / "connectors"
CATALOG = ROOT / "modules" / "marketplace.toml"
BUILDS = ROOT / "modules" / "marketplace-builds.json"
PYPI = "https://pypi.org/pypi"
VERSION = re.compile(r"^\d+\.\d+\.\d+$")
INDEX_DAYS = 30  # how long a published index stays installable before it must be signed again
EPOCH = (1980, 1, 1, 0, 0, 0)  # fixed timestamps keep wheels byte-for-byte reproducible


def project(name: str) -> str:
    return f"contextgw-module-{name}"


def wheel_name(name: str, version: str) -> str:
    return f"contextgw_module_{name.replace('-', '_')}-{version}-py3-none-any.whl"


def requirements(extra: str, extras: dict[str, list[str]], seen: frozenset = frozenset()) -> list[str]:
    """An extra's requirements, with contextgw[other] references expanded into that extra's own."""
    found: list[str] = []
    for requirement in extras[extra]:
        nested = re.fullmatch(r"contextgw\[([\w,-]+)\]", requirement.replace(" ", ""))
        if not nested:
            found.append(requirement)
            continue
        for other in nested.group(1).split(","):
            if other in seen:
                raise SystemExit(f"extra '{extra}' includes itself through '{other}'")
            found += requirements(other, extras, seen | {extra})
    return sorted(set(found), key=found.index)


def code(name: str) -> dict[str, str]:
    """The module's own code, as wheel paths to source: modules/connectors/<name with underscores>.py."""
    source = CODE / f"{name.replace('-', '_')}.py"
    return {f"modules/{source.name}": source.read_text()} if source.exists() else {}


def wheel(name: str, version: str, requires: list[str], requires_contextgw: str,
          sources: dict[str, str] | None = None, about: dict | None = None) -> bytes:
    """A wheel with the module's code, if it has any, whose dependencies are the module's requirements, and a manifest
    that describes it. A code module's plugins are also `contextgw.plugins` entry points, so a gateway can load them
    even when its own marketplace.toml predates the module. contextgw itself is not a dependency: gateways check
    `requires_contextgw` before installing, and naming `contextgw` here would let pip fetch an unrelated package of that
    name from PyPI."""
    info = f"contextgw_module_{name.replace('-', '_')}-{version}.dist-info"
    sources, about = sources or {}, about or {}
    provides = about.get("provides", [])
    manifest = {"name": name, "version": version, "title": about.get("title", name),
                "description": about.get("description", ""), "provides": provides, "requires": requires,
                "requires_contextgw": requires_contextgw, "code": sorted(sources)}
    entry_points = {}
    if sources and isinstance(provides, dict):
        module = f"modules.{name.replace('-', '_')}"
        lines = [f"{plugin.replace(':', '.')} = {module}:{cls}" for plugin, cls in sorted(provides.items())]
        entry_points = {f"{info}/entry_points.txt": "[contextgw.plugins]\n" + "\n".join(lines) + "\n"}
    files = {
        **sources,
        **entry_points,
        f"{info}/METADATA": "\n".join([
            "Metadata-Version: 2.1", f"Name: {project(name)}", f"Version: {version}",
            f"Summary: Context Gateway marketplace module: {name}", "License: Apache-2.0", "Requires-Python: >=3.11",
            *[f"Requires-Dist: {r}" for r in requires]]) + "\n",
        f"{info}/WHEEL": "Wheel-Version: 1.0\nGenerator: contextgw-modules\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
        f"{info}/contextgw-module.json": json.dumps(manifest, indent=2) + "\n",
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


def catalog() -> dict:
    return tomllib.loads(CATALOG.read_text())


def recorded() -> dict:
    return json.loads(BUILDS.read_text()) if BUILDS.exists() else {}


def build(record: bool = False) -> list[dict]:
    """Build every module in marketplace.toml into dist/modules. Fails when a module's content changed under a
    version already recorded; with `record`, adds the versions not yet recorded to marketplace-builds.json."""
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    extras = pyproject["project"]["optional-dependencies"]
    market = catalog()
    requires_contextgw = market["defaults"]["requires_contextgw"]
    (OUT / "files").mkdir(parents=True, exist_ok=True)
    built = []
    for name, about in market["modules"].items():
        version = about["version"]
        sources = code(name)
        if isinstance(about["provides"], dict) != bool(sources):
            raise SystemExit(f"module '{name}': a table of provides needs code in {CODE}, and code needs one")
        if name not in extras and not sources:
            raise SystemExit(f"module '{name}' is neither an optional extra in pyproject.toml nor code in {CODE}")
        if not VERSION.match(version):
            raise SystemExit(f"module '{name}' has version '{version}'; use MAJOR.MINOR.PATCH")
        requires = requirements(name, extras) if name in extras else []
        data = wheel(name, version, requires, requires_contextgw, sources, about)
        (OUT / "files" / wheel_name(name, version)).write_bytes(data)
        built.append({"name": name, "version": version, "file": f"files/{wheel_name(name, version)}",
                      "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "requires": requires,
                      "requires_contextgw": requires_contextgw, "code": sorted(sources), "title": about["title"],
                      "description": about["description"], "provides": about["provides"]})
    changed = check(built)
    if changed:
        raise SystemExit("content changed under a version already built; bump these in modules/marketplace.toml: "
                         + ", ".join(changed))
    (OUT / "built.json").write_text(json.dumps(built, indent=2) + "\n")
    if record:
        builds = recorded()
        for m in built:
            builds.setdefault(m["name"], {}).setdefault(m["version"], m["sha256"])
        BUILDS.write_text(json.dumps(builds, indent=2, sort_keys=True) + "\n")
    unlisted = sorted(set(extras) - set(market["modules"]) - {"all", "dev", "otel", "valkey", "publish"})
    print(f"Built {len(built)} modules into {OUT}:")
    for m in built:
        print(f"  {project(m['name']):28} {m['version']:8} sha256:{m['sha256'][:12]}")
    if unlisted:
        print(f"Not in modules/marketplace.toml, so not built: {', '.join(unlisted)}")
    return built


def check(built: list[dict]) -> list[str]:
    """The modules whose build differs from the one recorded for the same version, as "name version"."""
    builds = recorded()
    return [f"{m['name']} {m['version']}" for m in built
            if builds.get(m["name"], {}).get(m["version"], m["sha256"]) != m["sha256"]]


# Dependency locks

@functools.cache
def _resolve(requirements: tuple[str, ...], platform: str, python: str,
             prefer: tuple[tuple[str, str], ...] = ()) -> dict[str, str]:
    if prefer:  # the versions other modules already pin, so modules agree on what they share; else whatever resolves
        try:
            return resolve(list(requirements), platform, python, dict(prefer))
        except SystemExit:
            pass
    return resolve(list(requirements), platform, python)


def pinned(lock_lines: list[str]) -> dict[str, str]:
    """package -> version from lock lines, whatever their platform markers."""
    found = {}
    for line in lock_lines:
        name, _, rest = line.partition("==")
        version = re.split(r"[\s;]", rest, maxsplit=1)[0]
        if name and version:
            found[name] = version
    return found


def core() -> list[str]:
    """contextgw's own requirements, from pyproject.toml."""
    return tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["dependencies"]


def tags(platform: str) -> list[str]:
    """Every wheel tag a platform accepts: pip takes --platform literally, so manylinux_2_28 alone would miss the many
    wheels built for older glibc, and macOS 14 would miss wheels for older macOS and universal2."""
    if linux := re.fullmatch(r"manylinux_2_(\d+)_(\w+)", platform):
        glibc, arch = int(linux.group(1)), linux.group(2)
        return [f"manylinux_2_{v}_{arch}" for v in range(glibc, 16, -1)] + [f"manylinux2014_{arch}"]
    if mac := re.fullmatch(r"macosx_(\d+)_0_(arm64|x86_64)", platform):
        major, arch = int(mac.group(1)), mac.group(2)
        newer = [f"macosx_{v}_0_{a}" for v in range(major, 10, -1) for a in (arch, "universal2")]
        older = [f"macosx_10_{v}_{a}" for v in range(15, 8, -1) for a in ("universal2", "x86_64") if a != "x86_64"
                 or arch == "x86_64"]
        return newer + older
    return [platform]


def resolve(requirements: list[str], platform: str, python: str,
            prefer: dict[str, str] | None = None) -> dict[str, str]:
    """package -> version pip resolves for `requirements` on one platform, from PyPI, binary wheels only; `prefer`
    constrains packages to the versions given."""
    import subprocess
    import tempfile
    if not requirements:
        return {}
    with tempfile.TemporaryDirectory() as folder:
        report = Path(folder) / "report.json"
        constraints = []
        if prefer:
            (Path(folder) / "constraints.txt").write_text("".join(f"{p}=={v}\n" for p, v in sorted(prefer.items())))
            constraints = ["-c", str(Path(folder) / "constraints.txt")]
        command = [sys.executable, "-m", "pip", "install", "--dry-run", "--quiet", "--ignore-installed", *constraints,
                   "--only-binary=:all:", *[f"--platform={tag}" for tag in tags(platform)],
                   "--python-version", python,
                   "--target", str(Path(folder) / "target"), "--report", str(report), *requirements]
        done = subprocess.run(command, capture_output=True, text=True)
        if done.returncode:
            raise SystemExit(f"cannot resolve {' '.join(requirements)} for {platform}: {done.stderr.strip()[-400:]}")
        found = json.loads(report.read_text())["install"]
    return {re.sub(r"[-_.]+", "-", i["metadata"]["name"]).lower(): i["metadata"]["version"] for i in found}


@functools.cache
def hashes(package: str, version: str, attempts: int = 5) -> list[str]:
    """The sha256 of every file PyPI has for one version of a package, retried since one slow request fails a build."""
    import time

    import httpx
    for attempt in range(attempts):
        try:
            files = httpx.get(f"{PYPI}/{package}/{version}/json", timeout=30).raise_for_status().json()["urls"]
            return sorted(f["digests"]["sha256"] for f in files)
        except (httpx.TransportError, httpx.HTTPStatusError) as e:
            retry = isinstance(e, httpx.TransportError) or e.response.status_code >= 500
            if not retry or attempt == attempts - 1:
                raise
            print(f"PyPI: {package} {version}: {type(e).__name__}, retrying", file=sys.stderr)
            time.sleep(2 ** attempt)
    raise AssertionError("unreachable")


def lock(requires: list[str], platforms: list[dict], resolver=None, hasher=hashes, prefer: dict | None = None) -> dict:
    """A module's dependency lock: one requirement line per package and version, with every file's hash and, unless
    every platform needs it, the markers of the platforms that do. Packages contextgw itself resolves to are left out: a
    module never changes the gateway's own dependencies, and one that needs another version of them is refused."""
    if not requires:
        return {"lock": [], "platforms": [p["marker"] for p in platforms]}
    preferred = tuple(sorted((prefer or {}).items()))
    resolver = resolver or (lambda reqs, platform, python: _resolve(tuple(reqs), platform, python, preferred))
    needed: dict[tuple[str, str], list[str]] = {}
    for target in platforms:
        gateway = resolver(core(), target["platform"], target["python"])
        both = resolver([*core(), *requires], target["platform"], target["python"])
        for package, version in both.items():
            if package not in gateway:
                needed.setdefault((package, version), []).append(target["marker"])
            elif gateway[package] != version:  # left out of the lock, the module would run on a version it rejects
                raise SystemExit(f"the module needs {package} {version}, but the gateway resolves {gateway[package]} "
                                 f"on {target['platform']}; bound {package} in pyproject.toml so both agree")
    lines = []
    for (package, version), markers in sorted(needed.items()):
        where = "" if len(markers) == len(platforms) else " ; " + " or ".join(f"({m})" for m in markers)
        lines.append(f"{package}=={version}{where} " + " ".join(f"--hash=sha256:{h}" for h in hasher(package, version)))
    return {"lock": lines, "platforms": [p["marker"] for p in platforms]}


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


def publish(index: dict, built: list[dict], locker=lock) -> tuple[dict, list[dict]]:
    """The index with the built versions it lacks, each with its dependency lock, and the versions to upload. Versions
    published before locks existed get theirs now: the lock is in the signed index, so the wheel is unchanged."""
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    platforms = catalog()["defaults"].get("platforms", [])
    added, conflicts = [], []
    for m in built:
        module = index["modules"].setdefault(m["name"], {"latest": None, "versions": {}})
        module.update({k: m[k] for k in ("title", "description", "provides") if k in m})
        known = module["versions"].get(m["version"])
        if known and known["sha256"] != m["sha256"]:
            conflicts.append(f"{m['name']} {m['version']}")
        elif not known:
            added.append(m)
            entry = {k: m[k] for k in ("file", "sha256", "size", "requires", "requires_contextgw")}
            module["versions"][m["version"]] = entry | {"published": now}
            module["latest"] = max(module["versions"], key=lambda v: tuple(map(int, v.split("."))))
    if conflicts:
        raise SystemExit(f"already published with other content: {', '.join(conflicts)}. "
                         "Bump these versions in modules/marketplace.toml.")
    prefer = {}  # what the newest locked version of each module pins, so new locks agree with them
    for module in index["modules"].values():
        newest = [v for _, v in sorted(module["versions"].items(), key=lambda kv: tuple(map(int, kv[0].split("."))))
                  if "lock" in v]
        if newest:
            prefer |= pinned(newest[-1]["lock"])
    for module in index["modules"].values():
        for entry in module["versions"].values():
            if "lock" not in entry:
                entry.update(locker(entry.get("requires", []), platforms, **({"prefer": prefer} if prefer else {})))
                prefer |= pinned(entry["lock"])
    index["updated"] = now
    return index, added


def upload() -> None:
    """Publish dist/modules to R2: new versions only, then the index and the PEP 503 pages."""
    built_file = OUT / "built.json"
    if not built_file.exists():
        raise SystemExit("nothing built: run `python scripts/modules.py build` first")
    built = json.loads(built_file.read_text())
    s3, bucket = _client(), os.environ["R2_BUCKET"]
    index, added = publish(_remote_index(s3, bucket), built)
    for m in added:
        s3.put_object(Bucket=bucket, Key=_key(m["file"]), Body=(OUT / m["file"]).read_bytes(),
                      ContentType="application/zip", CacheControl="public, max-age=31536000, immutable")
        print(f"  uploaded {project(m['name'])} {m['version']}")
    body, signature = sign(index)  # signed even with nothing new, which renews the expiry
    for path, html in _simple(index).items():
        s3.put_object(Bucket=bucket, Key=_key(path), Body=html.encode(), ContentType="text/html",
                      CacheControl="public, max-age=60")
    s3.put_object(Bucket=bucket, Key=_key("index.json.sig"), Body=signature, ContentType="text/plain",
                  CacheControl="public, max-age=60")
    s3.put_object(Bucket=bucket, Key=_key("index.json"), Body=body,
                  ContentType="application/json", CacheControl="public, max-age=60")  # last: it points at the rest
    print(f"Published {len(added)} module versions to r2://{bucket}/{_key('')}")


# The image's own marketplace

def bundle(folder: str, locker=lock) -> dict:
    """Every module, built and locked for Linux on this Python, as a marketplace in `folder`: the image ships it, so
    gateways install modules with no marketplace to set up. Its index is unsigned; it is trusted as the image is."""
    out = Path(folder)
    built = build()
    python = f"{sys.version_info.major}.{sys.version_info.minor}"
    linux = [{**p, "python": python} for p in catalog()["defaults"].get("platforms", []) if "linux" in p["marker"]]
    index, prefer = {"modules": {}}, {}
    for m in built:
        (out / m["file"]).parent.mkdir(parents=True, exist_ok=True)
        (out / m["file"]).write_bytes((OUT / m["file"]).read_bytes())
        try:
            locked = locker(m["requires"], linux, **({"prefer": prefer} if prefer else {}))
        except SystemExit as e:  # a module this Python cannot install is left out, not the whole image
            print(f"  left out {m['name']}: {e}")
            continue
        entry = {k: m[k] for k in ("file", "sha256", "size", "requires", "requires_contextgw")}
        module = index["modules"].setdefault(m["name"], {"latest": m["version"], "versions": {}})
        module.update({k: m[k] for k in ("title", "description", "provides")})
        module["versions"][m["version"]] = entry | locked
        prefer |= pinned(locked.get("lock", []))
    index |= {"updated": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "expires": "9999-12-31T00:00:00+00:00"}
    (out / "index.json").write_text(json.dumps(index, indent=2) + "\n")
    print(f"Bundled {len(index['modules'])} modules into {out}")
    return index


# Mirrors

def mirror(url: str, folder: str, fetch=None) -> int:
    """Copy a marketplace into `folder` for a site without internet access: the signed index unchanged, every module
    wheel, the PEP 503 pages, and in deps/ every file the dependency locks allow, with a page that links them. Serve
    the folder over HTTP and set console.marketplace to it with console.marketplace_offline. Returns the number of
    files copied."""
    import httpx
    fetch = fetch or (lambda u: httpx.get(u, timeout=120, follow_redirects=True).raise_for_status().content)
    url, out = url.rstrip("/"), Path(folder)
    body = fetch(f"{url}/index.json")
    index = json.loads(body)
    files = {"index.json": body, "index.json.sig": fetch(f"{url}/index.json.sig")}
    allowed: dict[str, set[str]] = {}  # package==version -> the hashes the locks allow
    for module in index["modules"].values():
        for entry in module["versions"].values():
            files[entry["file"]] = fetch(f"{url}/{entry['file']}")
            for line in entry.get("lock", []):
                pinned = line.split(" ", 1)[0]
                allowed.setdefault(pinned, set()).update(re.findall(r"--hash=sha256:([0-9a-f]{64})", line))
    files.update({path: html.encode() for path, html in _simple(index).items()})
    links = []
    for pinned, wanted in sorted(allowed.items()):
        package, version = pinned.split("==")
        for f in json.loads(fetch(f"{PYPI}/{package}/{version}/json"))["urls"]:
            if f["digests"]["sha256"] in wanted:
                files[f"deps/{f['filename']}"] = fetch(f["url"])
                links.append(f'<a href="{escape(f["filename"])}#sha256={f["digests"]["sha256"]}">'
                             f'{escape(f["filename"])}</a>')
    page = "<!DOCTYPE html>\n<html><body>\n" + "\n".join(links) + "\n</body></html>\n"
    files["deps/index.html"] = page.encode()
    for path, data in files.items():
        (out / path).parent.mkdir(parents=True, exist_ok=True)
        (out / path).write_bytes(data)
    print(f"Mirrored {len(files)} files from {url} into {out}")
    return len(files)


if __name__ == "__main__":
    commands = {"build": lambda: build(record=True), "check": lambda: build(), "upload": upload}
    if len(sys.argv) == 4 and sys.argv[1] == "mirror":
        mirror(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 3 and sys.argv[1] == "bundle":
        bundle(sys.argv[2])
    elif len(sys.argv) == 2 and sys.argv[1] in commands:
        commands[sys.argv[1]]()
    else:
        raise SystemExit(f"usage: {sys.argv[0]} build|check|upload, bundle <folder>, or mirror <url> <folder>")

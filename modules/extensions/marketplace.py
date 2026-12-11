# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Marketplace modules on this gateway: what is published, installed and in use, and installing, updating and
uninstalling them. The console and `cx module` both use it.

Modules come only from the configured marketplace or, with none configured, from the one built into the image. A
configured marketplace's index must be signed by the configured key and unexpired; the image's is trusted as the image
itself is. A module's wheel must match the sha256 the index gives; and its dependencies install from the index's lock,
exact versions with their hashes (`pip --require-hashes --no-deps`), so a changed package on PyPI cannot ride in on a
listed module. At startup, an installed module whose `requires_contextgw` this gateway does not meet is blocked."""

import base64
import hashlib
import importlib
import importlib.metadata
import importlib.util
import json
import logging
import os
import re
import site
import subprocess
import sys
import tempfile
import time
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

from cryptography.hazmat.primitives.serialization import load_pem_public_key
from packaging.markers import Marker
from packaging.requirements import InvalidRequirement, Requirement
from packaging.specifiers import InvalidSpecifier, SpecifierSet
from packaging.version import InvalidVersion, Version

from contextgw.core import plugins
from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.guardrails.content import SecretsRedaction
from contextgw.providers import resilience
from contextgw.services.ingest.pipeline import DEFAULT_PARSERS
from contextgw.services.retrieval.models import auto, auto_embedder

log = logging.getLogger("contextgw")

PACKAGE = "contextgw"  # this gateway's distribution
PREFIX = "contextgw-module-"  # marketplace modules are distributions named contextgw-module-<name>
TTL = 60.0  # seconds the marketplace index is cached
STATE = Path(os.environ.get("PYTHONUSERBASE") or sys.prefix) / "modules.json"  # installed modules, with locks
BUNDLED = Path(sys.prefix) / "share" / "contextgw" / "marketplace"  # the image's own modules
_index: dict = {}


def ensure_path() -> None:
    """Make the folder modules install into exist and be searched by this process. Python searches the user site
    only when it existed at startup, so on a fresh data volume the first install would land where nothing looks."""
    if not (site.ENABLE_USER_SITE and os.environ.get("PYTHONUSERBASE")):  # the image installs modules for its user
        return
    folder = site.getusersitepackages()
    try:
        Path(folder).mkdir(parents=True, exist_ok=True)
    except OSError as e:
        log.warning("cannot create %s for modules: %s", folder, type(e).__name__)
        return
    if folder not in sys.path:
        site.addsitedir(folder)
    importlib.invalidate_caches()

def migrate_state() -> None:
    """Before 0.1.0 the record was cx-modules.json: keep it under its new name, and drop it once the new one exists."""
    old = STATE.with_name("cx-modules.json")
    try:
        if old.exists():
            old.unlink() if STATE.exists() else old.replace(STATE)
    except OSError as e:
        log.warning("cannot move %s to %s: %s", old, STATE, type(e).__name__)


ensure_path()
migrate_state()


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _name(spec) -> str | None:
    if spec is None:
        return None
    return spec if isinstance(spec, str) else spec.get("type")


# What exists, and what is installed

def is_code(name: str) -> bool:
    """Whether the module carries its own code (modules), rather than packages for code in contextgw."""
    return isinstance(plugins.MODULES.get(name, {}).get("provides"), dict)


def probe(name: str) -> str | None:
    if is_code(name):
        return f"modules.{name.replace('-', '_')}"
    return plugins.MODULES.get(name, {}).get("probe")


def installed(name: str | None) -> bool:
    if name is None:
        return True
    try:
        found = probe(name)
        return found is not None and importlib.util.find_spec(found) is not None
    except ModuleNotFoundError:  # a missing parent package, for a dotted probe
        return False


def loadable(name: str) -> bool:
    """Whether the gateway can load the module it just installed; tests that only record pip's calls replace it."""
    return installed(name)


def installed_version(name: str) -> str | None:
    """The marketplace version of a module installed here, if it came from the marketplace."""
    try:
        return importlib.metadata.version(PREFIX + name)
    except importlib.metadata.PackageNotFoundError:
        return None


def gateway_version() -> str:
    return importlib.metadata.version(PACKAGE)


def fits(requires_contextgw: str | None) -> bool:
    """Whether this gateway's version is in a module's `requires_contextgw` range."""
    try:
        return Version(gateway_version()) in SpecifierSet(requires_contextgw or "")
    except (InvalidSpecifier, InvalidVersion):
        return False


def newest(versions: dict) -> str | None:
    """The newest published version that supports this gateway."""
    fitting = [v for v, entry in versions.items() if fits(entry.get("requires_contextgw"))]
    return max(fitting, key=Version) if fitting else None


def in_use(cfg: Config) -> set[tuple[str, str]]:
    """(kind, name) of every plugin the configuration uses."""
    embedder = auto_embedder() if cfg.embedder == "auto" else cfg.embedder
    used = {("store", "postgres"), ("store", "qdrant"), ("policy", _name(cfg.policy)),
            ("tokenizer", _name(auto("tokenizer", cfg.tokenizer))), ("reranker", _name(auto("reranker", cfg.reranker))),
            ("embedder", _name(embedder)), ("memory", _name(cfg.memory)),
            ("contextualizer", _name(cfg.contextualizer)), ("extractor", _name(cfg.extractor)),
            ("rewriter", _name(cfg.rewriter)), ("summarizer", _name(cfg.summarizer))}
    used |= {("guardrail", _name(g)) for g in cfg.guardrails}
    used |= {("parser", _name(spec)) for spec in {**DEFAULT_PARSERS, **cfg.parsers}.values()}
    for space in cfg.spaces.values():
        used.add(("chunker", _name(space.chunker)))
        if space.path:
            used.add(("connector", "files"))
        used |= {("connector", _name(c)) for c in space.connectors}
        used |= {("guardrail", _name(g)) for g in space.guardrails}
    optional = {("events", "nats"): cfg.nats, ("limits", "shared-rate-limits"): cfg.rate_store,
                ("telemetry", "otel"): cfg.otlp_endpoint, ("analyzer", "snowball"): cfg.analyzer.startswith("snowball")}
    used |= {plugin for plugin, on in optional.items() if on}
    return used


def uses(cfg: Config, name: str) -> list[str]:
    """Where the configuration uses a module: "space finance", "embedder onnx" and so on."""
    found = [f"space {space.space_id}" for space in cfg.spaces.values()
             if any(plugins.MARKETPLACE.get(("connector", _name(c))) == name for c in space.connectors)]
    found += sorted(f"{kind} {plugin}" for kind, plugin in in_use(cfg)
                    if kind != "connector" and plugins.MARKETPLACE.get((kind, plugin)) == name)
    return found


# The signed index

def source(cfg: Config) -> str:
    """Where modules come from: the configured marketplace, else the image's own, else nowhere."""
    if cfg.console_marketplace:
        return cfg.console_marketplace.rstrip("/")
    return str(BUNDLED) if (BUNDLED / "index.json").exists() else ""


def fetch(url: str, path: str, timeout: float = 10) -> bytes:
    if url == str(BUNDLED):
        return (BUNDLED / path).read_bytes()
    return resilience.request("GET", f"{url}/{path}", timeout=timeout).content


def signed_index(url: str, key: str | None) -> dict:
    """The index, only if signed by the configured key, unexpired and no older than the one last seen. The image's
    own index needs no signature."""
    body = fetch(url, "index.json")
    if url != str(BUNDLED):
        if not key:
            raise ValueError("console.marketplace_key is not set")
        load_pem_public_key(key.encode()).verify(base64.b64decode(fetch(url, "index.json.sig")), body)
    index = json.loads(body)
    if datetime.fromisoformat(index["expires"]) <= datetime.now(UTC):
        raise ValueError("expired")
    if _index.get("url") == url and index.get("updated", "") < _index.get("updated", ""):
        raise ValueError("older than the index already seen")
    return index


def published(cfg: Config) -> dict:
    """The marketplace's modules and versions, cached for a minute; empty without a marketplace or a valid index."""
    url = source(cfg)
    if not url:
        return {}
    if _index.get("url") == url and time.monotonic() - _index["at"] < TTL:
        return _index["modules"]
    try:
        index = signed_index(url, cfg.console_marketplace_key)
    except Exception as e:  # unreachable, unsigned, expired or rolled back: nothing is offered
        log.warning("marketplace index refused: %s", type(e).__name__)
        return {}
    _index.update(url=url, at=time.monotonic(), modules=index.get("modules", {}), updated=index.get("updated", ""))
    return _index["modules"]


# What this environment holds

def state() -> dict:
    """Modules installed here from the marketplace: name -> {"version", "lock"}."""
    try:
        return json.loads(STATE.read_text())
    except (OSError, ValueError):
        return {}


def _save(found: dict) -> None:
    try:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps(found, indent=2, sort_keys=True) + "\n")
    except OSError as e:  # the module is installed; only the record of its lock is lost
        log.warning("could not record installed modules in %s: %s", STATE, type(e).__name__)


def _pins(lock: list[str]) -> dict[str, str]:
    """package -> version for the lock lines that apply to this platform."""
    found = {}
    for line in lock:
        try:
            requirement = Requirement(line.split(" --hash", 1)[0])
        except InvalidRequirement:
            continue
        if requirement.marker is None or requirement.marker.evaluate():
            found[_norm(requirement.name)] = str(requirement.specifier).removeprefix("==")
    return found


def core_packages() -> set[str]:
    """This gateway's own dependencies, installed: never removed when a module is."""
    seen, pending = set(), [PACKAGE]
    while pending:
        name = _norm(pending.pop())
        if name in seen:
            continue
        seen.add(name)
        if not _has(name):
            continue
        for line in importlib.metadata.requires(name) or []:
            requirement = Requirement(line)
            if requirement.marker and not requirement.marker.evaluate({"extra": ""}):
                continue  # an optional extra's, or another platform's
            pending.append(requirement.name)
    return seen


def _has(name: str) -> bool:
    try:
        importlib.metadata.distribution(name)
        return True
    except importlib.metadata.PackageNotFoundError:
        return False


# Install, update and uninstall

def pip(*args: str) -> None:
    ensure_path()
    done = subprocess.run([sys.executable, "-m", "pip", *args], capture_output=True, text=True, timeout=900)
    ensure_path()
    if done.returncode:
        tail = SecretsRedaction().apply(done.stderr.strip()[-600:])[0]  # pip output can echo index credentials
        raise ContextgwError("unavailable", f"pip failed: {tail}")


def _unload(name: str) -> bool:
    """Drop a module's already imported code, so the next load imports what is installed now. True when the module
    also imported packages that only a restart frees (a feature module's)."""
    if is_code(name):
        sys.modules.pop(probe(name), None)
        return False
    top = (probe(name) or "").split(".")[0]
    return bool(top) and top in sys.modules


def install(cfg: Config, name: str, version: str | None = None) -> dict:
    """Install, or update to, one published version of a module: the newest that fits this gateway by default."""
    url = source(cfg)
    if not url:
        raise ContextgwError("invalid_request", "modules install only from a marketplace; set console.marketplace and "
                      "console.marketplace_key")
    versions = published(cfg).get(name, {}).get("versions", {})
    version = version or newest(versions)
    entry = versions.get(version or "")
    if not entry:
        raise ContextgwError("not_found", f"the marketplace has no version of '{name}' for this gateway"
                      if not version else f"the marketplace has no '{name}' {version}")
    if not fits(entry.get("requires_contextgw")):
        raise ContextgwError("invalid_request",
                             f"'{name}' {version} needs Context Gateway {entry.get('requires_contextgw')}")
    lock, shared = entry.get("lock"), {}
    if lock is not None:
        markers = entry.get("platforms") or []
        if markers and not any(Marker(m).evaluate() for m in markers):
            raise ContextgwError("invalid_request",
                                 f"'{name}' {version} is locked for other platforms: {'; '.join(markers)}")
        lock, shared = _share(name, lock)
    data = fetch(url, entry["file"], timeout=60)
    if hashlib.sha256(data).hexdigest() != entry["sha256"]:
        raise ContextgwError("unavailable", f"'{name}' {version} does not match the marketplace index; not installed")
    before = installed_version(name)
    with tempfile.TemporaryDirectory() as folder:
        wheel = Path(folder) / entry["file"].rsplit("/", 1)[-1]
        wheel.write_bytes(data)
        if lock is None:  # published before locks: its requirements resolve from PyPI, as ranges
            log.warning("module %s %s has no dependency lock; republish it to pin its dependencies", name, version)
            pip("install", str(wheel))
        else:
            fresh = [pkg for pkg in _pins(lock) if not _has(pkg)]  # what this install adds, to undo if it must
            requirements = Path(folder) / "requirements.txt"
            requirements.write_text("\n".join([f"{wheel} --hash=sha256:{entry['sha256']}", *lock]) + "\n")
            offline = ["--no-index", "--find-links", f"{url}/deps/"] if cfg.console_marketplace_offline else []
            pip("install", "--require-hashes", "--no-deps", *offline, "-r", str(requirements))
            if shared and (broken := _conflicts({PREFIX + name, *_pins(lock)})):
                pip("uninstall", "-y", PREFIX + name, *fresh)
                raise ContextgwError("invalid_request", f"'{name}' {version} cannot share {', '.join(shared)} with "
                                     f"the modules installed here: {'; '.join(broken)}")
    plugins.BLOCKED.pop(name, None)
    restart = _unload(name) and before is not None and before != version
    held = state()
    held[name] = {"version": version, "lock": lock or []}
    _save(held)
    if not loadable(name):  # pip succeeded but the gateway cannot load it: say so, not "installed"
        raise ContextgwError("unavailable",
                             f"'{name}' {version} was installed but cannot be loaded; restart the gateway")
    return {"extra": name, "version": version, "previous": before, "packages": entry.get("requires", []),
            "pinned": lock is not None, "installed": installed(name), "restart_required": restart,
            "shared": shared}  # package -> the module whose installed version this one uses


def _share(name: str, lock: list[str]) -> tuple[list[str], dict[str, str]]:
    """A lock whose packages other installed modules pin at another version take that version instead: locks are
    resolved when each module is published, so two modules often differ only by a release of a shared dependency.
    Returns the lock to install and record, and package -> the module whose pin it shares."""
    others: dict[str, tuple[str, str]] = {}
    for mod, held in state().items():
        if mod == name:
            continue
        for line in held.get("lock") or []:
            pkg = _package(line)
            if pkg and pkg in _pins([line]):
                others[pkg] = (mod, line)
    wanted = _pins(lock)
    shared = {pkg: mod for pkg, (mod, line) in others.items() if pkg in wanted and _pins([line])[pkg] != wanted[pkg]}
    if not shared:
        return lock, {}
    log.info("module %s shares %s with the modules installed here", name, ", ".join(sorted(shared)))
    kept = [line for line in lock if _package(line) not in shared]
    return kept + [others[pkg][1] for pkg in sorted(shared)], shared


def _package(line: str) -> str | None:
    try:
        return _norm(Requirement(line.split(" --hash", 1)[0]).name)
    except InvalidRequirement:
        return None


def _conflicts(packages: set[str]) -> list[str]:
    """What `pip check` finds broken among these packages, or in what needs them."""
    done = subprocess.run([sys.executable, "-m", "pip", "check"], capture_output=True, text=True, timeout=120)
    wanted = {_norm(p) for p in packages}
    return [line.strip() for line in (done.stdout or "").splitlines()
            if line.strip() and ({_norm(word) for word in re.findall(r"[A-Za-z0-9][\w.-]*", line)} & wanted)]


def update(cfg: Config, name: str) -> dict:
    """Update an installed module to the newest version that fits this gateway."""
    current = installed_version(name)
    if current is None:
        raise ContextgwError("not_found", f"the '{name}' module is not installed from the marketplace")
    latest = newest(published(cfg).get(name, {}).get("versions", {}))
    if latest is None or Version(latest) <= Version(current):
        return {"extra": name, "version": current, "previous": current, "updated": False, "restart_required": False}
    return {**install(cfg, name, latest), "updated": True}


def uninstall(cfg: Config, name: str) -> dict:
    """Remove a module and the packages only it needed. Refused while the configuration uses it."""
    if installed_version(name) is None:
        raise ContextgwError("not_found", f"the '{name}' module is not installed from the marketplace")
    if used := uses(cfg, name):
        raise ContextgwError("invalid_request", f"the '{name}' module is in use: {', '.join(used)}")
    held = state()
    others = {pkg for mod, entry in held.items() if mod != name for pkg in _pins(entry.get("lock") or [])}
    keep = others | core_packages()
    extra = sorted(pkg for pkg in _pins((held.get(name) or {}).get("lock") or []) if pkg not in keep and _has(pkg))
    pip("uninstall", "-y", PREFIX + name, *extra)
    restart = _unload(name)
    if not is_code(name) and restart:
        plugins.BLOCKED[name] = "was uninstalled; restart the gateway to finish"
    held.pop(name, None)
    _save(held)
    return {"extra": name, "removed": [PREFIX + name, *extra], "restart_required": restart}


# Startup

def verify() -> dict[str, str]:
    """Block every installed module whose `requires_contextgw` this gateway does not meet, so its code never loads."""
    for dist in importlib.metadata.distributions():
        found = _norm(dist.metadata.get("Name") or "")
        if not found.startswith(PREFIX):
            continue
        name = found.removeprefix(PREFIX)
        try:
            manifest = json.loads(dist.read_text("contextgw-module.json") or "{}")
        except ValueError:
            manifest = {}
        needed = manifest.get("requires_contextgw")
        if needed and not fits(needed):
            plugins.BLOCKED[name] = (f"needs Context Gateway {needed}, not {gateway_version()}; update the module "
                                     "from the marketplace")
            log.error("module %s %s is blocked: it %s", name, dist.version, plugins.BLOCKED[name])
    return dict(plugins.BLOCKED)



def heal(cfg: Config) -> dict[str, str]:
    """Update each installed module that `verify` blocked to the newest version that fits this gateway, so an upgrade
    never strands it: from the configured marketplace first, then from the modules this image ships. A module that
    cannot be updated stays blocked, and what it provides falls back (see retrieval.models.optional). Returns
    module -> the version it now has."""
    healed = {}
    for name in [n for n in plugins.BLOCKED if installed_version(n) is not None]:
        places = [cfg]
        if cfg.console_marketplace and (BUNDLED / "index.json").exists():
            places.append(replace(cfg, console_marketplace=None))  # the image's own modules
        for where in places:
            try:
                done = install(where, name)
            except Exception as e:  # unreachable, no fitting version, read-only disk: try the next place
                reason = e.message if isinstance(e, ContextgwError) else type(e).__name__
                log.warning("module %s not updated from %s: %s", name, source(where) or "nowhere", reason)
                continue
            healed[name] = done["version"]
            log.info("module %s updated to %s, which fits Context Gateway %s", name, done["version"],
                     gateway_version())
            break
    return healed

def overview(cfg: Config) -> list[dict]:
    """Every module: what it is, the version installed here and the newest that fits, and where it is in use."""
    index = published(cfg)
    rows = []
    for name in sorted({*plugins.MODULES, *index}):
        about = plugins.MODULES.get(name) or index[name]
        versions = index.get(name, {}).get("versions", {})
        rows.append({"name": name, "title": about.get("title", name), "description": about.get("description", ""),
                     "code": is_code(name), "installed": installed(name), "version": installed_version(name),
                     "latest": newest(versions), "versions": sorted(versions, key=Version, reverse=True),
                     "blocked": plugins.BLOCKED.get(name), "uses": uses(cfg, name)})
    return rows

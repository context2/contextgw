# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Where skills live: tables beside the users table (PostgreSQL, else JSON files), a row per skill and version."""
import base64
import hashlib
import threading
from datetime import UTC, datetime

from contextgw.core.config import Config
from contextgw.core.model import ISO, ContextgwError
from contextgw.providers.users import table

SKILLS, VERSIONS, BLOBS, JOBS = "skills", "skill_versions", "skill_blobs", "skill_jobs"
_lock = threading.RLock()


def digest(pairs) -> str:
    """sha256 over the sorted lines `path NUL sha256 newline`, so the order files arrive in never matters."""
    lines = "".join(f"{path}\0{sha}\n" for path, sha in sorted(pairs))
    return "sha256:" + hashlib.sha256(lines.encode()).hexdigest()


def now() -> str:
    return datetime.now(UTC).strftime(ISO)


class SkillStore:
    def __init__(self, cfg: Config):
        self.cfg = cfg

    def _t(self, name: str):
        return table(self.cfg, name)

    @property
    def jobs(self):
        return self._t(JOBS)

    # Skills

    def skill(self, org: str, name: str) -> dict | None:
        return self._t(SKILLS).get(f"{org}|{name}")

    def skills(self, org: str) -> list[dict]:
        return sorted((s for s in self._t(SKILLS).all().values() if s.get("org") == org), key=lambda s: s["name"])

    def set_skill(self, org: str, name: str, **fields) -> dict:
        """Create the skill's row, or change some of its fields."""
        with _lock:
            row = {**(self.skill(org, name) or {"org": org, "name": name, "latest": None, "pinned": False,
                                                 "state": "active", "read": ["*"], "write": [], "next": 0,
                                                 "created_at": now()}), **fields, "updated_at": now()}
            self._t(SKILLS).put(f"{org}|{name}", row)
            return row

    def count_of(self, org: str) -> int:
        return sum(s.get("state") != "deleted" for s in self.skills(org))

    # Versions

    def version(self, org: str, name: str, n: int) -> dict | None:
        return self._t(VERSIONS).get(f"{org}|{name}|{n}")

    def versions(self, org: str, name: str) -> list[dict]:
        found = (v for v in self._t(VERSIONS).all().values() if v.get("org") == org and v.get("name") == name)
        return sorted(found, key=lambda v: v["version"])

    def set_version(self, org: str, name: str, n: int, **fields) -> dict:
        found = self._t(VERSIONS).update(f"{org}|{name}|{n}", **fields)
        if found is None:
            raise ContextgwError("not_found", f"No version {n} of {name}.")
        return found

    def add_version(self, org: str, name: str, files: list[dict], header: dict, scan: dict, state: str,
                    source: dict, by: str) -> dict:
        """Store a new immutable version; each file is {path, data (bytes), type}. Its number is assigned here."""
        entries = []
        for f in sorted(files, key=lambda f: f["path"]):
            sha = self.put_blob(org, f["data"])
            entries.append({"path": f["path"], "size": len(f["data"]), "sha": sha, "digest": f"sha256:{sha}",
                            "type": f.get("type", "text/plain")})
        row = {"org": org, "name": name, "digest": digest((e["path"], e["sha"]) for e in entries),
               "size": sum(e["size"] for e in entries), "header": header, "files": entries, "scan": scan,
               "state": state, "published_at": now(), "published_by": by, "source": source}
        with _lock:
            n = (self.skill(org, name) or {}).get("next", 0) + 1
            while not self._t(VERSIONS).put_if_absent(f"{org}|{name}|{n}", {**row, "version": n}):
                n += 1  # another replica took this number
            self.set_skill(org, name, next=n)
        return {**row, "version": n}

    # Blobs, kept per organization so one never reads another's bytes

    def put_blob(self, org: str, data: bytes) -> str:
        sha = hashlib.sha256(data).hexdigest()
        self._t(BLOBS).put_if_absent(f"{org}/{sha}", {"data": base64.b64encode(data).decode(), "size": len(data)})
        return sha

    def blob(self, org: str, sha: str) -> bytes:
        found = self._t(BLOBS).get(f"{org}/{sha}")
        if found is None:
            raise ContextgwError("not_found", "That file is no longer stored.")
        return base64.b64decode(found["data"])

    def shas(self, org: str) -> dict[str, int]:
        """The distinct files the organization stores, across every version, quarantined ones too: sha to size."""
        return {f["sha"]: f["size"] for v in self._t(VERSIONS).all().values() if v.get("org") == org
                for f in v["files"]}

    def bytes_of(self, org: str) -> int:
        return sum(self.shas(org).values())

    def org_versions(self, org: str) -> dict[str, list[dict]]:
        """Every version of every skill of the organization, by skill name, oldest first."""
        out: dict[str, list[dict]] = {}
        for v in self._t(VERSIONS).all().values():
            if v.get("org") == org:
                out.setdefault(v["name"], []).append(v)
        return {name: sorted(rows, key=lambda v: v["version"]) for name, rows in out.items()}

    # Removing

    def purge(self, org: str, name: str) -> None:
        """Delete a skill with its versions, and the blobs no other skill of the organization uses."""
        with _lock:
            versions, rows = self._t(VERSIONS), self._t(VERSIONS).all()
            mine = {k: v for k, v in rows.items() if v.get("org") == org and v.get("name") == name}
            kept = {f["sha"] for k, v in rows.items() if k not in mine and v.get("org") == org for f in v["files"]}
            for key in mine:
                versions.take(key)
            for sha in {f["sha"] for v in mine.values() for f in v["files"]} - kept:
                self._t(BLOBS).take(f"{org}/{sha}")
            self._t(SKILLS).take(f"{org}|{name}")

    def purge_org(self, org: str) -> int:
        """Delete everything an organization holds; how many skills."""
        names = [s["name"] for s in self.skills(org)]
        for name in names:
            self.purge(org, name)
        for key in [k for k in self._t(BLOBS).all() if k.startswith(f"{org}/")]:
            self._t(BLOBS).take(key)
        return len(names)


def of(ctx) -> SkillStore:
    """The skill store of a gateway, made once."""
    if not hasattr(ctx, "_skill_store"):
        ctx._skill_store = SkillStore(ctx.cfg)
    return ctx._skill_store

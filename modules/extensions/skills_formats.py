# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What a skill is made of: its header, and the ways its files arrive (one file, a folder, a zip, a Git repository)."""
import base64
import binascii
import hashlib
import io
import posixpath
import re
import stat
import zipfile
from dataclasses import dataclass
from pathlib import PurePosixPath

import yaml

from contextgw.core.model import ContextgwError
from contextgw.extensions.skills_store import digest

try:  # the scan's own file type, once it is installed; the same shape until then
    from contextgw.guardrails.skill_scan import SkillFile
except ImportError:
    @dataclass
    class SkillFile:
        path: str
        data: bytes
        mode: int | None = None
        is_link: bool = False

NAME = re.compile(r"^[a-z0-9](?:[a-z0-9]|-(?!-)){0,62}[a-z0-9]$|^[a-z0-9]$")
FRONT = re.compile(r"\A\ufeff?---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)(.*)\Z", re.DOTALL)
KNOWN = {"name", "description", "license", "compatibility", "metadata", "allowed-tools", "version"}
MAX_SKILL_MD = 64 << 10
MAX_FILES = 200
MAX_DEPTH = 8
MAX_PATH = 255
MAX_SKILLS = 50
RATIO = 100  # a zip expanding more than this many times is a bomb
KEPT_DOTS = {".claude-plugin"}
JUNK = {".DS_Store", "Thumbs.db"}
CODE = {".py", ".js", ".ts", ".sh", ".bash", ".rb", ".go", ".rs", ".java", ".cs", ".ps1", ".sql", ".json", ".yaml",
        ".yml", ".toml"}


def _bad(message: str) -> ContextgwError:
    return ContextgwError("invalid_request", message)


def _mb(size: int) -> str:
    return f"{size / (1 << 20):g} MB"


def _text(value, key: str, limit: int, required: bool = False) -> str | None:
    if value is None:
        if required:
            raise _bad(f"SKILL.md needs a {key}.")
        return None
    if not isinstance(value, str) or (required and not value.strip()):
        raise _bad(f"The {key} in SKILL.md must be text." if value else f"SKILL.md needs a {key}.")
    if len(value) > limit:
        raise _bad(f"The {key} in SKILL.md is longer than {limit} characters.")
    return value.strip()


def parse_header(text: str) -> tuple[dict, str]:
    """A SKILL.md as its header and its instructions; a bad or missing header is refused in plain words."""
    found = FRONT.match(text)
    if not found:
        raise _bad("SKILL.md needs a header between two --- lines, with a name and a description.")
    try:
        raw = yaml.safe_load(found.group(1))
    except yaml.YAMLError:
        raise _bad("The header in SKILL.md is not valid YAML.") from None
    if not isinstance(raw, dict):
        raise _bad("The header in SKILL.md must list a name and a description.")
    name = _text(raw.get("name"), "name", 64, True)
    if not NAME.match(name):
        raise _bad("The name uses lower case letters, digits and single hyphens, up to 64 characters.")
    metadata = raw.get("metadata") or {}
    if not isinstance(metadata, dict) or not all(isinstance(k, str) for k in metadata):
        raise _bad("The metadata in SKILL.md must be a list of names and values.")
    metadata = {k: str(v) for k, v in metadata.items() if isinstance(v, str | int | float | bool)}
    if raw.get("version") is not None:  # an alias of metadata.version; the registry number is the authority
        metadata.setdefault("version", str(raw["version"]))
    tools = raw.get("allowed-tools")
    if isinstance(tools, list) and all(isinstance(t, str) for t in tools):
        tools = " ".join(tools)
    header = {"name": name, "description": _text(raw.get("description"), "description", 1024, True)}
    for key in ("license", "compatibility"):
        if (value := _text(raw.get(key), key, 500)) is not None:
            header[key] = value
    if metadata:
        header["metadata"] = metadata
    if tools is not None:
        header["allowed_tools"] = _text(tools, "allowed-tools", 1024)
    header.update({k: v for k, v in raw.items() if k not in KNOWN})  # unknown keys stay; the scan notes them
    return header, found.group(2).lstrip("\r\n")


def mime(path: str, data: bytes) -> str:
    """The type a file is shown with."""
    suffix = PurePosixPath(path).suffix.lower()
    if suffix in (".md", ".markdown"):
        return "text/markdown"
    try:
        data.decode()
    except UnicodeDecodeError:
        return "application/octet-stream"
    return "text/x-code" if suffix in CODE else "text/plain"


def digest_of(files: list[SkillFile]) -> str:
    return digest((f.path, hashlib.sha256(f.data).hexdigest()) for f in files)


def clean_path(raw: str) -> str | None:
    """A file's path as the skill keeps it; none for what is dropped (folders, junk, dot-folders)."""
    path = raw.replace("\\", "/")
    if "\0" in path or path.startswith("/") or re.match(r"^[A-Za-z]:", path):
        raise _bad(f"The path {raw[:60]!r} is not inside the skill folder.")
    parts = [p for p in path.split("/") if p not in ("", ".")]
    if ".." in parts:
        raise _bad(f"The path {raw[:60]!r} is not inside the skill folder.")
    if not parts or path.endswith("/") or parts[-1] in JUNK or parts[0] == "__MACOSX":
        return None
    if any(p.startswith(".") and p not in KEPT_DOTS for p in parts[:-1]):
        return None
    if len(parts) > MAX_DEPTH or len("/".join(parts)) > MAX_PATH:
        raise _bad(f"The path {raw[:60]!r} is too deep or too long.")
    return "/".join(parts)


def _wrapper(paths: list[str]) -> str | None:
    """The one folder that holds the whole skill when SKILL.md is not at the top."""
    tops = {p.split("/", 1)[0] for p in paths}
    return next(iter(tops)) if "SKILL.md" not in paths and len(tops) == 1 and all("/" in p for p in paths) else None


def checked(files: list[SkillFile], cfg) -> list[SkillFile]:
    """The files of one skill version, refused when they break the limits."""
    if not any(f.path == "SKILL.md" for f in files):
        raise _bad("A skill needs a SKILL.md file at the top of its folder.")
    if len(files) > MAX_FILES:
        raise _bad(f"A skill holds up to {MAX_FILES} files.")
    if len({f.path for f in files}) != len(files):
        raise _bad("Two files have the same path.")
    for f in files:
        if len(f.data) > cfg.skills_max_file_bytes:
            raise _bad(f"{f.path} is larger than {_mb(cfg.skills_max_file_bytes)}.")
        if f.path == "SKILL.md" and len(f.data) > MAX_SKILL_MD:
            raise _bad("SKILL.md is larger than 64 KB.")
    if sum(len(f.data) for f in files) > cfg.skills_max_version_bytes:
        raise _bad(f"A skill version holds up to {_mb(cfg.skills_max_version_bytes)}.")
    return sorted(files, key=lambda f: f.path)


def from_skill_md(text: str) -> list[SkillFile]:
    return [SkillFile("SKILL.md", text.encode())]


def from_files(files: list[dict], cfg) -> list[SkillFile]:
    """The files a browser sends as [{path, data}] with data in base64; one wrapping folder is dropped."""
    out = []
    for f in files:
        try:
            data = base64.b64decode(f["data"], validate=True)
        except (binascii.Error, ValueError, KeyError, TypeError):
            raise _bad(f"The file {str(f.get('path'))[:60]!r} is not valid base64.") from None
        if (path := clean_path(str(f.get("path", "")))) is not None:
            out.append(SkillFile(path, data))
    top = _wrapper([f.path for f in out])
    if top:
        out = [SkillFile(f.path[len(top) + 1:], f.data) for f in out]
    return checked(out, cfg)


def from_zip(data: bytes, cfg) -> dict[str, list[SkillFile]]:
    """The skills in a zip, by folder name ("" for one at the top); read in memory and checked before any read."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise _bad("That is not a zip file.") from None
    infos = [i for i in archive.infolist() if not i.is_dir()]
    if len(infos) > MAX_FILES * MAX_SKILLS:
        raise _bad("The zip holds too many files.")
    total = sum(i.file_size for i in infos)
    if total > RATIO * max(len(data), 1) and total > 65536:
        raise _bad("The zip expands too much to accept.")
    if total > cfg.skills_max_version_bytes * 4:
        raise _bad(f"The zip holds more than {_mb(cfg.skills_max_version_bytes * 4)}.")
    found: dict[str, bytes] = {}
    for info in infos:
        if stat.S_ISLNK(info.external_attr >> 16):
            raise _bad("Zips with links are not accepted.")
        path = clean_path(info.filename)
        if path is None:
            continue
        if info.file_size > cfg.skills_max_file_bytes:
            raise _bad(f"{path} is larger than {_mb(cfg.skills_max_file_bytes)}.")
        with archive.open(info) as handle:
            body = handle.read(info.file_size + 1)
        if len(body) != info.file_size:
            raise _bad("The zip is damaged.")
        found[path] = body
    roots = sorted({posixpath.dirname(p) for p in found if posixpath.basename(p) == "SKILL.md"}, key=len)
    if not roots:
        raise _bad("A skill needs a SKILL.md file at the top of its folder.")
    skills: dict[str, list[SkillFile]] = {}
    for root in roots:
        under = [r for r in roots if r != root and (root == "" or r.startswith(root + "/"))]
        own = {p: b for p, b in found.items() if (root == "" or p.startswith(root + "/"))
               and not any(p.startswith(r + "/") for r in under)}
        cut = len(root) + 1 if root else 0
        skills[posixpath.basename(root)] = checked([SkillFile(p[cut:], b) for p, b in own.items()], cfg)
    return skills


class Found(dict):
    """Skills read from a repository by folder name, with what was left out and the commit they came from."""

    skipped: list
    commit: str | None = None


def from_git(provider: str, repo: str, ref: str, path: str, token: str | None, cfg=None) -> Found:
    """The skills in a GitHub or GitLab folder, read through the same connectors a space uses."""
    from urllib.parse import quote

    from contextgw.connectors.github import GitHubConnector
    from contextgw.connectors.gitlab import GitLabConnector

    path = path.strip("/")
    limit = getattr(cfg, "skills_max_file_bytes", 1 << 20)
    skipped, files, commit = [], {}, None
    if provider == "github":
        con = GitHubConnector(repo, path, ref, token)
        tree = con.fetch_json(f"{con.api}/repos/{repo}/git/trees/{quote(ref, safe='')}?recursive=1")["tree"]
        items = [(i["path"], i.get("mode"), i.get("size", 0)) for i in tree if i["type"] == "blob"]

        def get(p: str) -> bytes:
            return con.fetch(f"{con.raw}/{repo}/{quote(ref, safe='')}/{quote(p)}")
        try:
            commit = con.fetch_json(f"{con.api}/repos/{repo}/commits/{quote(ref, safe='')}").get("sha")
        except Exception:  # the commit is a label only
            commit = None
    else:
        lab = GitLabConnector(repo, path, ref, token)
        root = f"{lab.base}/api/v4/projects/{quote(repo, safe='')}/repository"
        items, page = [], 1
        while True:
            batch = lab.fetch_json(f"{root}/tree?recursive=true&per_page=100&ref={quote(ref)}&page={page}")
            items += [(i["path"], i.get("mode"), 0) for i in batch if i["type"] == "blob"]
            if len(batch) < 100:
                break
            page += 1

        def get(p: str) -> bytes:
            return lab.fetch(f"{root}/files/{quote(p, safe='')}/raw?ref={quote(ref)}")
    inside = [(p, m, s) for p, m, s in items if not path or p == path or p.startswith(path + "/")]
    if len(inside) > 2000:
        raise _bad("That folder holds too many files to import.")
    roots = sorted({posixpath.dirname(p) for p, _, _ in inside if posixpath.basename(p) == "SKILL.md"}, key=len)
    for root in roots:
        under = [r for r in roots if r != root and (root == "" or r.startswith(root + "/"))]
        own = []
        for p, mode, size in inside:
            if not (root == "" or p.startswith(root + "/")) or any(p.startswith(r + "/") for r in under):
                continue
            rel = clean_path(p[len(root) + 1:] if root else p)
            if rel is None:
                continue
            if mode == "120000" or size > limit:
                skipped.append({"path": p, "reason": "A link or a file larger than the limit."})
                continue
            own.append((rel, p))
        key = posixpath.basename(root) or repo.rsplit("/", 1)[-1]
        files[key] = [SkillFile(rel, get(p)) for rel, p in own]
    out = Found(files)
    out.skipped, out.commit = skipped, commit
    return out

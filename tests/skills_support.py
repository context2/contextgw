# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Small skills the registry tests publish: files, zips and the base64 the console sends."""
import base64
import io
import zipfile


def skill_md(name: str = "pdf-forms", description: str = "Fill PDF forms. Use when a user sends a form.",
             body: str = "# PDF forms\n\nFill each field.\n", extra: str = "") -> str:
    return f"---\nname: {name}\ndescription: {description}\n{extra}---\n{body}"


def b64(data: bytes | str) -> str:
    return base64.b64encode(data.encode() if isinstance(data, str) else data).decode()


def files_of(name: str = "pdf-forms", **kw) -> list[dict]:
    return [{"path": "SKILL.md", "data": b64(skill_md(name, **kw))},
            {"path": "scripts/fill.py", "data": b64("print(1)\n")}]


def zip_of(entries: dict[str, bytes | str], links: dict[str, str] | None = None) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        for path, data in entries.items():
            z.writestr(path, data)
        for path, target in (links or {}).items():
            info = zipfile.ZipInfo(path)
            info.external_attr = (0o120777 << 16)
            z.writestr(info, target)
    return buffer.getvalue()

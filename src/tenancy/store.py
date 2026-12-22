# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Where organizations, usage counters and the control plane connection are kept: PostgreSQL, else a file."""
import json
import threading
from contextlib import suppress
from pathlib import Path

from contextgw.core.config import TENANCY_COLLECTIONS, Config


class FileKeys:
    """Every collection in one JSON file beside the audit log."""

    def __init__(self, folder: Path):
        self.lock = threading.Lock()
        self.file = folder / "tenancy.json"
        folder.mkdir(parents=True, exist_ok=True)
        self.data: dict[str, dict] = {name: {} for name in TENANCY_COLLECTIONS}
        if self.file.exists():
            with suppress(OSError, ValueError):  # a damaged file starts empty rather than stopping the gateway
                self.data |= json.loads(self.file.read_text())

    def load(self, name: str) -> dict[str, dict]:
        with self.lock:
            return dict(self.data[name])

    def put(self, name: str, entries: dict[str, dict]) -> None:
        with self.lock:
            self.data[name] |= entries
            self._save()

    def drop(self, name: str, keys: list[str]) -> None:
        with self.lock:
            for key in keys:
                self.data[name].pop(key, None)
            self._save()

    def _save(self) -> None:
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data))
        tmp.replace(self.file)


class SqlKeys:
    """PostgreSQL tables TENANCY_ORGS, TENANCY_USAGE and TENANCY_CONTROL, with upper-case names throughout."""

    def __init__(self, dsn: str):
        import sqlalchemy as sa
        from sqlalchemy.dialects.postgresql import JSONB, insert

        from contextgw.providers.sql import engine
        self.sa, self.insert, self.engine = sa, insert, engine(dsn)
        meta = sa.MetaData()
        self.tables = {name: sa.Table(
            f"TENANCY_{name}", meta, sa.Column("ENTRY_KEY", sa.Text, primary_key=True, key="entry_key"),
            sa.Column("ENTRY", JSONB, nullable=False, key="entry"),
            sa.Column("UPDATED_AT", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False,
                      key="updated_at")) for name in TENANCY_COLLECTIONS}
        meta.create_all(self.engine)

    def load(self, name: str) -> dict[str, dict]:
        t = self.tables[name]
        with self.engine.connect() as conn:
            return {k: v for k, v in conn.execute(self.sa.select(t.c.entry_key, t.c.entry))}  # noqa: C416

    def put(self, name: str, entries: dict[str, dict]) -> None:
        t = self.tables[name]
        with self.engine.begin() as conn:
            for key, entry in entries.items():
                stmt = self.insert(t).values(entry_key=key, entry=entry)
                conn.execute(stmt.on_conflict_do_update(index_elements=[t.c.entry_key],
                                                        set_={t.c.entry: stmt.excluded.entry,
                                                              t.c.updated_at: self.sa.func.now()}))

    def drop(self, name: str, keys: list[str]) -> None:
        t = self.tables[name]
        with self.engine.begin() as conn:
            conn.execute(self.sa.delete(t).where(t.c.entry_key.in_(keys)))


def open_keys(cfg: Config):
    dsn = cfg.dsn or ""
    return SqlKeys(dsn) if dsn.startswith("postgres") else FileKeys(Path(cfg.audit).parent)

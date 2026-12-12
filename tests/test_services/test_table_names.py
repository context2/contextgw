# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The tables are named content, members, access and tokens; those made as contextgw_* keep their rows."""
import pytest
import sqlalchemy as sa

from contextgw.core.model import Chunk
from contextgw.providers.sql import PostgresStore, engine
from contextgw.providers.tokens import FileRegistry, SqlRegistry

OLD = {"content": "contextgw_content", "members": "contextgw_members", "access": "contextgw_access"}


def names(dsn: str) -> set[str]:
    with engine(dsn).connect() as conn:
        return set(sa.inspect(conn).get_table_names())


def test_a_new_store_makes_the_short_names(pg_dsn):
    PostgresStore(pg_dsn, object())
    assert {"content", "members", "access"} <= names(pg_dsn)
    assert not any(n.startswith("contextgw_") for n in names(pg_dsn))


def test_tables_from_before_0_5_3_are_renamed_with_their_rows(pg_dsn):
    PostgresStore(pg_dsn, object())
    with engine(pg_dsn).begin() as conn:  # put the store back as 0.5.2 left it, with one row
        conn.exec_driver_sql("INSERT INTO content (chunk_id, document_id, seq, text, terms, length, meta, acl) "
                             "VALUES ('a:0', 'a', 0, 'canary rollback', 'canary rollback', 2, '{}', '[\"*\"]')")
        conn.exec_driver_sql("INSERT INTO members (space_id, rid, document_id) "
                             "SELECT 'engineering', rid, 'a' FROM content")
        conn.exec_driver_sql("INSERT INTO access (principal, rid) SELECT '*', rid FROM content")
        for new, old in OLD.items():
            conn.exec_driver_sql(f'ALTER TABLE "{new}" RENAME TO "{old}"')
        conn.exec_driver_sql('ALTER INDEX content_tsv RENAME TO contextgw_content_tsv')
        conn.exec_driver_sql('ALTER INDEX members_doc RENAME TO contextgw_members_doc')
    assert set(OLD.values()) <= names(pg_dsn) and "content" not in names(pg_dsn)
    store = PostgresStore(pg_dsn, object())
    assert {"content", "members", "access"} <= names(pg_dsn) and not set(OLD.values()) & names(pg_dsn)
    [found] = store.chunks(["engineering"], [["*"]])
    assert isinstance(found, Chunk) and found.text == "canary rollback"
    PostgresStore(pg_dsn, object())  # opening it again changes nothing


def test_a_table_that_is_not_the_gateways_is_never_shared(pg_dsn):
    with engine(pg_dsn).begin() as conn:
        conn.exec_driver_sql("CREATE TABLE content (title text, body text)")
    with pytest.raises(ValueError, match="table named content that is not the gateway's"):
        PostgresStore(pg_dsn, object())


def test_the_token_table_is_renamed_too(pg_dsn, tmp_path):
    SqlRegistry(pg_dsn)
    with engine(pg_dsn).begin() as conn:
        conn.exec_driver_sql("INSERT INTO tokens (jti, digest, entry) VALUES ('t1', 'abc', '{\"subject\": \"bot\"}')")
        conn.exec_driver_sql('ALTER TABLE tokens RENAME TO contextgw_tokens')
    assert "contextgw_tokens" in names(pg_dsn) and "tokens" not in names(pg_dsn)
    registry = SqlRegistry(pg_dsn, FileRegistry(tmp_path))
    assert "tokens" in names(pg_dsn) and "contextgw_tokens" not in names(pg_dsn)
    assert registry.get("t1") == {"subject": "bot"}

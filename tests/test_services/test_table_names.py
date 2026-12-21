# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The tables are named CONTENT, MEMBERS, ACCESS and TOKENS; older ones keep their rows under the new names."""
import pytest
import sqlalchemy as sa

from contextgw.core.model import Chunk
from contextgw.providers.sql import PostgresStore, engine
from contextgw.providers.tokens import FileRegistry, SqlRegistry

OLD = {"CONTENT": "contextgw_content", "MEMBERS": "contextgw_members", "ACCESS": "contextgw_access"}


COLUMNS = {"CONTENT": ["RID", "CHUNK_ID", "DOCUMENT_ID", "SEQ", "TEXT", "TERMS", "LENGTH", "META", "ACL", "TSV"],
           "MEMBERS": ["SPACE_ID", "RID", "DOCUMENT_ID"], "ACCESS": ["PRINCIPAL", "RID"],
           "TOKENS": ["JTI", "DIGEST", "ENTRY"]}


def lower_case(conn, table: str, name: str) -> None:
    """Put a table back as 0.9.3 left it: `name`, with lower-case columns."""
    conn.exec_driver_sql(f'ALTER TABLE "{table}" RENAME TO "{name}"')
    for column in COLUMNS[table]:
        conn.exec_driver_sql(f'ALTER TABLE "{name}" RENAME COLUMN "{column}" TO "{column.lower()}"')


def names(dsn: str) -> set[str]:
    with engine(dsn).connect() as conn:
        return set(sa.inspect(conn).get_table_names())


def test_a_new_store_makes_the_short_names(pg_dsn):
    PostgresStore(pg_dsn)
    assert {"CONTENT", "MEMBERS", "ACCESS"} <= names(pg_dsn)
    assert not any(n.startswith("contextgw_") for n in names(pg_dsn))


def test_tables_from_before_0_5_3_are_renamed_with_their_rows(pg_dsn):
    PostgresStore(pg_dsn)
    with engine(pg_dsn).begin() as conn:  # put the store back as 0.5.2 left it, with one row
        conn.exec_driver_sql(
            'INSERT INTO "CONTENT" ("CHUNK_ID", "DOCUMENT_ID", "SEQ", "TEXT", "TERMS", "LENGTH", "META", "ACL") '
            "VALUES ('a:0', 'a', 0, 'canary rollback', 'canary rollback', 2, '{}', '[\"*\"]')")
        conn.exec_driver_sql('INSERT INTO "MEMBERS" ("SPACE_ID", "RID", "DOCUMENT_ID") '
                             "SELECT 'engineering', \"RID\", 'a' FROM \"CONTENT\"")
        conn.exec_driver_sql('INSERT INTO "ACCESS" ("PRINCIPAL", "RID") SELECT \'*\', "RID" FROM "CONTENT"')
        for new, old in OLD.items():
            lower_case(conn, new, old)
        conn.exec_driver_sql('ALTER INDEX "CONTENT_TSV" RENAME TO contextgw_content_tsv')
        conn.exec_driver_sql('ALTER INDEX "MEMBERS_DOC" RENAME TO contextgw_members_doc')
    assert set(OLD.values()) <= names(pg_dsn) and "CONTENT" not in names(pg_dsn)
    store = PostgresStore(pg_dsn)
    assert {"CONTENT", "MEMBERS", "ACCESS"} <= names(pg_dsn) and not set(OLD.values()) & names(pg_dsn)
    [found] = store.chunks(["engineering"], [["*"]])
    assert isinstance(found, Chunk) and found.text == "canary rollback"
    PostgresStore(pg_dsn)  # opening it again changes nothing


def test_a_table_that_is_not_the_gateways_is_never_shared(pg_dsn):
    with engine(pg_dsn).begin() as conn:
        conn.exec_driver_sql('CREATE TABLE "CONTENT" (title text, body text)')
    with pytest.raises(ValueError, match="table named CONTENT that is not the gateway's"):
        PostgresStore(pg_dsn)


def test_the_token_table_is_renamed_too(pg_dsn, tmp_path):
    SqlRegistry(pg_dsn)
    with engine(pg_dsn).begin() as conn:
        conn.exec_driver_sql('INSERT INTO "TOKENS" ("JTI", "DIGEST", "ENTRY") '
                             "VALUES ('t1', 'abc', '{\"subject\": \"bot\"}')")
        lower_case(conn, "TOKENS", "contextgw_tokens")
    assert "contextgw_tokens" in names(pg_dsn) and "TOKENS" not in names(pg_dsn)
    registry = SqlRegistry(pg_dsn, FileRegistry(tmp_path))
    assert "TOKENS" in names(pg_dsn) and "contextgw_tokens" not in names(pg_dsn)
    assert registry.get("t1") == {"subject": "bot"}


def columns(dsn: str, table: str) -> set[str]:
    with engine(dsn).connect() as conn:
        return {c["name"] for c in sa.inspect(conn).get_columns(table)}


def test_every_key_and_entry_table_of_0_9_3_is_renamed_with_its_rows(pg_dsn):
    from contextgw.providers.users import SqlTable
    kinds = ("users", "console_links", "sso_logouts", "oauth_clients", "oauth_codes", "oauth_refresh")
    with engine(pg_dsn).begin() as conn:
        for name in kinds:
            conn.exec_driver_sql(f"CREATE TABLE {name} (key text primary key, entry jsonb not null)")
            conn.exec_driver_sql(f"INSERT INTO {name} VALUES ('k', '{{\"from\": \"{name}\"}}')")
    for name in kinds:
        assert SqlTable(pg_dsn, name).get("k") == {"from": name}
    assert {n.upper() for n in kinds} <= names(pg_dsn) and not set(kinds) & names(pg_dsn)


def test_tables_and_columns_are_upper_case(pg_dsn):
    PostgresStore(pg_dsn)
    SqlRegistry(pg_dsn)
    assert {"RID", "CHUNK_ID", "DOCUMENT_ID", "SEQ", "TEXT", "TERMS", "LENGTH", "META", "ACL", "TSV"} <= columns(
        pg_dsn, "CONTENT")
    assert columns(pg_dsn, "MEMBERS") == {"SPACE_ID", "RID", "DOCUMENT_ID"}
    assert columns(pg_dsn, "ACCESS") == {"PRINCIPAL", "RID"}
    assert columns(pg_dsn, "TOKENS") == {"JTI", "DIGEST", "ENTRY"}


def test_lower_case_tables_from_before_0_9_4_keep_their_rows(pg_dsn):
    with engine(pg_dsn).begin() as conn:  # the schema 0.9.3 made, in lower case
        conn.exec_driver_sql("CREATE TABLE content (rid serial primary key, chunk_id text not null, document_id text "
                             "not null, seq int not null, text text not null, terms text not null, length int not "
                             "null, meta jsonb not null, acl jsonb not null, tsv tsvector generated always as "
                             "(to_tsvector('simple', terms)) stored)")
        conn.exec_driver_sql("CREATE TABLE members (space_id text, rid int, document_id text not null, "
                             "primary key (space_id, rid))")
        conn.exec_driver_sql("CREATE TABLE access (principal text, rid int, primary key (principal, rid))")
        conn.exec_driver_sql("INSERT INTO content (chunk_id, document_id, seq, text, terms, length, meta, acl) VALUES "
                             "('a:0', 'a', 0, 'canary rollback', 'canary rollback', 2, '{}', '[\"*\"]')")
        conn.exec_driver_sql("INSERT INTO members SELECT 'engineering', rid, 'a' FROM content")
        conn.exec_driver_sql("INSERT INTO access SELECT '*', rid FROM content")
        conn.exec_driver_sql("CREATE TABLE tokens (jti text primary key, digest text, entry jsonb not null)")
        conn.exec_driver_sql("INSERT INTO tokens VALUES ('t1', 'abc', '{\"subject\": \"bot\"}')")
    store = PostgresStore(pg_dsn)
    assert {"content", "members", "access"}.isdisjoint(names(pg_dsn)) and {"CONTENT", "MEMBERS", "ACCESS"} <= names(
        pg_dsn)
    [found] = store.chunks(["engineering"], [["*"]])
    assert found.text == "canary rollback"
    assert SqlRegistry(pg_dsn).get("t1") == {"subject": "bot"} and "tokens" not in names(pg_dsn)
    PostgresStore(pg_dsn)  # opening it again changes nothing

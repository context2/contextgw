# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The connector SDK that marketplace modules build on (contextgw.providers.base) keeps its shape."""
import inspect

from contextgw.providers import base

SIGNATURES = {
    "basic_auth": "(user: str, secret: str) -> dict",
    "document": "(connector, document_id: str, name: str, body: str | bytes, content_type: str, url: str, "
                "updated: str | None = None, version: str | None = None, acl: dict | None = None) -> "
                "contextgw.core.model.SourceDocument",
    "iso": "(ts: float) -> str",
    "mapped_grants": "(mapping: dict, *keys) -> list[str]",
    "sha256": "(data: bytes) -> str",
    "source_acl": "(grants, everyone: bool = False) -> dict | None",
    "title": "(name: str) -> str",
}


def test_the_sdk_exports_what_modules_use():
    names = [*SIGNATURES, "MAX_PAGES", "PUBLIC", "TYPES", "HttpConnector", "TokenConnector"]
    assert sorted(base.__all__) == sorted(names)
    assert base.PUBLIC == {"read": ["*"]} and base.TYPES[".md"] == "text/markdown"


def test_the_sdk_functions_keep_their_signatures():
    assert {name: str(inspect.signature(getattr(base, name))) for name in SIGNATURES} == SIGNATURES


def test_the_sdk_classes_keep_their_contract():
    names = {"fetch", "fetch_json", "get_json", "send_json", "graphql", "post", "timeout", "attempts"}
    assert names <= set(dir(base.HttpConnector))
    assert issubclass(base.TokenConnector, base.HttpConnector) and hasattr(base.TokenConnector, "_token")
    assert str(inspect.signature(base.HttpConnector.post)) == "(self, url: str, **kwargs)"

# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""MediaWiki pages, as wikitext, and Wikipedia as one wiki of it."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class MediaWikiConnector(HttpConnector):
    """Pages of a MediaWiki site, all of them or only those in the listed categories or named."""

    name = "mediawiki"

    def __init__(
        self,
        base_url: str,
        categories: list[str] | None = None,
        pages: list[str] | None = None,
        namespace: int = 0,
        user: str | None = None,
        password: str | None = None,
        acl: dict | None = None,
    ):
        self.base, self.categories, self.pages, self.namespace = (
            base_url.rstrip("/"),
            categories or [],
            pages or [],
            namespace,
        )
        self.acl, self.api = acl, f"{self.base}/api.php"
        self.credentials = (user, password) if user and password else None
        self.headers = {"User-Agent": "contextgw/0.7 (context gateway connector)"}

    def _titles(self) -> Iterator[str]:
        yield from self.pages
        queries = [
            {
                "list": "categorymembers",
                "cmtitle": f"Category:{c.removeprefix('Category:')}",
                "cmlimit": 500,
                "cmnamespace": self.namespace,
                "key": "categorymembers",
            }
            for c in self.categories
        ]
        queries = queries or (
            []
            if self.pages
            else [{"list": "allpages", "aplimit": 500, "apnamespace": self.namespace, "key": "allpages"}]
        )
        for query in queries:
            key, params = query.pop("key"), {"action": "query", "format": "json", **query}
            for _ in range(MAX_PAGES):
                found = self.get_json(self.api, params)
                for item in found.get("query", {}).get(key, []):
                    yield item["title"]
                if "continue" not in found:
                    break
                params = {**params, **found["continue"]}

    def list_changes(self) -> Iterator[SourceDocument]:
        for name in dict.fromkeys(self._titles()):
            found = self.get_json(
                self.api,
                {
                    "action": "query",
                    "format": "json",
                    "prop": "revisions",
                    "titles": name,
                    "rvprop": "content|timestamp|ids",
                    "rvslots": "main",
                },
            )
            for page in found.get("query", {}).get("pages", {}).values():
                revision = (page.get("revisions") or [{}])[0]
                body = revision.get("slots", {}).get("main", {}).get("*", revision.get("*", ""))
                if "missing" in page or not body:
                    continue
                url = f"{self.base}/index.php?curid={page['pageid']}"
                yield document(
                    self,
                    f"{self.name}-{page['pageid']}",
                    page["title"],
                    f"= {page['title']} =\n\n{body}",
                    "text/plain",
                    url,
                    revision.get("timestamp"),
                    version=str(revision.get("revid", "")),
                )


class WikipediaConnector(MediaWikiConnector):
    """Wikipedia articles: named, or the members of categories, in one language edition."""

    name = "wikipedia"

    def __init__(
        self,
        language: str = "en",
        categories: list[str] | None = None,
        pages: list[str] | None = None,
        acl: dict | None = None,
    ):
        if not categories and not pages:
            raise ValueError("wikipedia needs categories or pages: the whole encyclopedia is not indexed")
        super().__init__(f"https://{language}.wikipedia.org/w", categories, pages, acl=acl)
        self.base = f"https://{language}.wikipedia.org"

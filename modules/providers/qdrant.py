# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The vector index in Qdrant, over its REST API. A point's id is its PostgreSQL content row; its payload carries what
every search filters on before scoring: the space versions holding the row, its grants, source and update time."""

import logging
from collections import defaultdict

import httpx

from contextgw.db.models import Scope
from contextgw.extensions import telemetry

log = logging.getLogger("contextgw")
KEYWORDS = ("spaces", "acl", "source")
PAGE = 1024


class QdrantIndex:
    def __init__(self, url: str, collection: str, dimensions: int | None = None, api_key: str | None = None,
                 replace_mismatch: bool = False):
        self.name = collection
        self.replace_mismatch = replace_mismatch  # a collection of another size is rebuilt, not refused
        self.replaced = False  # its vectors were dropped here, so every chunk needs embedding again
        self.http = httpx.Client(base_url=url.rstrip("/"), headers={"api-key": api_key} if api_key else {},
                                 timeout=10)
        self.ready = self._call("GET", f"/collections/{collection}/exists")["exists"]
        if dimensions:
            self._ensure(dimensions)

    def _call(self, method: str, path: str, body: dict | None = None):
        response = self.http.request(method, path, json=body, params={"wait": "true"} if method != "GET" else None)
        response.raise_for_status()
        return response.json()["result"]

    def _ensure(self, dimensions: int) -> None:
        if self.ready:
            size = self._call("GET", f"/collections/{self.name}")["config"]["params"]["vectors"]["size"]
            if size != dimensions and self.replace_mismatch:
                log.warning("Qdrant collection '%s' holds %d-dimension vectors but the embedder makes %d: replacing "
                            "it; every chunk is embedded again from PostgreSQL", self.name, size, dimensions)
                self.drop()
                self.ready, self.replaced = False, True
                return self._ensure(dimensions)
            if size != dimensions:
                raise ValueError(f"Qdrant collection '{self.name}' holds {size}-dimension vectors but the embedder "
                                 f"makes {dimensions}; set QDRANT_COLLECTION to a new collection")
        else:
            try:
                self._call("PUT", f"/collections/{self.name}", {"vectors": {"size": dimensions, "distance": "Cosine"}})
            except httpx.HTTPStatusError:
                if not self._call("GET", f"/collections/{self.name}/exists")["exists"]:  # else another replica won
                    raise
            for key, kind in [*((k, "keyword") for k in KEYWORDS), ("last_updated", "datetime")]:
                self._call("PUT", f"/collections/{self.name}/index", {"field_name": key, "field_schema": kind})
        self.ready = True

    def put(self, points: list[tuple[int, list[float], dict]]) -> None:
        if not points:
            return
        if not self.ready:
            self._ensure(len(points[0][1]))
        with telemetry.span("contextgw.qdrant.upsert", points=len(points)):
            for i in range(0, len(points), PAGE):
                batch = [{"id": rid, "vector": v, "payload": payload} for rid, v, payload in points[i:i + PAGE]]
                self._call("PUT", f"/collections/{self.name}/points", {"points": batch})

    def respace(self, ids: list[int], change) -> None:
        """Rewrite `spaces` on these points with `change`; points left in no space are deleted."""
        if not self.ready or not ids:
            return
        groups = defaultdict(list)
        for i in range(0, len(ids), PAGE):
            found = self._call("POST", f"/collections/{self.name}/points",
                               {"ids": ids[i:i + PAGE], "with_payload": ["spaces"]})
            for p in found:
                groups[tuple(change(p["payload"]["spaces"]))].append(p["id"])
        for spaces, members in groups.items():
            if spaces:
                self._call("POST", f"/collections/{self.name}/points/payload",
                           {"payload": {"spaces": list(spaces)}, "points": members})
            else:
                self.delete(members)

    def payloads(self) -> dict[int, dict]:
        """Every point's payload, by id."""
        found, offset = {}, None
        while self.ready:
            page = self._call("POST", f"/collections/{self.name}/points/scroll",
                              {"limit": PAGE, "offset": offset, "with_payload": True, "with_vector": False})
            found.update((int(p["id"]), p["payload"]) for p in page["points"])
            if (offset := page.get("next_page_offset")) is None:
                break
        return found

    def delete(self, ids: list[int]) -> None:
        for i in range(0, len(ids), PAGE):
            self._call("POST", f"/collections/{self.name}/points/delete", {"points": ids[i:i + PAGE]})

    def overwrite(self, payloads: dict[int, dict]) -> None:
        items = list(payloads.items())
        for i in range(0, len(items), PAGE):
            operations = [{"overwrite_payload": {"payload": payload, "points": [rid]}}
                          for rid, payload in items[i:i + PAGE]]
            self._call("POST", f"/collections/{self.name}/points/batch", {"operations": operations})

    def search(self, vector: list[float], scope: Scope, limit: int) -> dict[int, float]:
        if not self.ready:
            return {}
        must = [_match("spaces", scope.spaces), *(_match("acl", grants) for grants in scope.principals)]
        if source := scope.filters.get("source"):
            must.append(_match("source", source))
        if after := scope.filters.get("updated_after"):
            must.append({"key": "last_updated", "range": {"gt": after}})
        with telemetry.span("contextgw.qdrant.search", limit=limit):
            found = self._call("POST", f"/collections/{self.name}/points/query",
                               {"query": vector, "filter": {"must": must}, "limit": limit})
        return {int(p["id"]): float(p["score"]) for p in found["points"]}

    def drop(self) -> None:
        self._call("DELETE", f"/collections/{self.name}")

    def ping(self) -> str:
        try:
            self._call("GET", "/collections")
        except httpx.HTTPError:
            return "unavailable"
        return "ok"


def _match(key: str, values) -> dict:
    return {"key": key, "match": {"any": list(values)} if isinstance(values, list) else {"value": values}}

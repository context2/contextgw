# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The conformance kit: checks any context provider over HTTP, contextgw included. It finds the provider through
discovery, validates every response against the JSON Schemas below, and checks errors, auth challenges and token
budgets. Give a second, more restricted token and it also checks isolation between the two. Needs the `conformance`
extra.

    cx conformance https://provider.example --token "$TOKEN" --restricted-token "$OTHER"
"""
import json
import uuid
from collections.abc import Callable
from dataclasses import dataclass

import httpx
import yaml

SCHEMAS = yaml.safe_load("""
components:
  schemas:
    Problem:
      type: object
      required: [type, title, status, detail, code, request_id]
      properties:
        type: {type: string, format: uri-reference}
        title: {type: string}
        status: {type: integer, minimum: 400, maximum: 599}
        detail: {type: string}
        code: {$ref: '#/components/schemas/ErrorCode'}
        request_id: {type: string}
        error:
          description: The earlier error object, kept for older clients.
          type: object
          required: [code, message, request_id]
          properties:
            code: {$ref: '#/components/schemas/ErrorCode'}
            message: {type: string}
            request_id: {type: string}
    ErrorCode:
      enum: [invalid_request, unauthenticated, forbidden, not_found, rate_limited, internal, unavailable]
    Flag: {type: string, description: 'Known flags are possible_prompt_injection, secret_redacted, pii_redacted
        and truncated. Others may appear.'}
    Usage:
      type: object
      required: [tokens_returned]
      properties:
        tokens_returned: {type: integer, minimum: 0}
    Metadata:
      type: object
      description: Citation metadata. Every result carries `source_url` or a `document_id` to cite.
      properties:
        title: {type: string}
        source: {type: string}
        source_url: {type: string}
        last_updated: {type: string}
    Result:
      type: object
      required: [chunk_id, document_id, space_id, content, score, metadata, flags]
      properties:
        chunk_id: {type: string}
        document_id: {type: string}
        space_id: {type: string}
        content: {type: string}
        score: {type: number, minimum: 0, maximum: 1}
        metadata: {$ref: '#/components/schemas/Metadata'}
        highlights:
          type: array
          items:
            type: array
            prefixItems:
            - {type: integer}
            - {type: integer}
            minItems: 2
            maxItems: 2
        flags:
          type: array
          items: {$ref: '#/components/schemas/Flag'}
    Results:
      type: object
      required: [results, usage, request_id]
      properties:
        results:
          type: array
          items: {$ref: '#/components/schemas/Result'}
        usage: {$ref: '#/components/schemas/Usage'}
        request_id: {type: string}
    Capabilities:
      type: object
      required: [provider, operations, search, bindings, rest_base]
      properties:
        provider:
          type: object
          required: [name, version]
          properties:
            name: {type: string}
            version: {type: string}
        operations:
          type: array
          items: {type: string}
          contains: {const: search}
        search:
          type: object
          required: [modes, max_top_k, supports_token_budget]
          properties:
            modes:
              type: array
              items:
                enum: [keyword, vector, hybrid]
              minItems: 1
            max_top_k: {type: integer, minimum: 1}
            supports_token_budget: {type: boolean}
            supports_filters: {type: boolean}
            filters:
              type: array
              items: {type: string}
        bindings:
          type: array
          items: {type: string}
          minItems: 1
        rest_base: {type: string}
        endpoints:
          type: object
          description: Paths relative to the provider's origin, for each binding and discovery document.
          additionalProperties: {type: string}
        request_id: {type: string}
    Discovery:
      type: object
      required: [rest_base, bindings]
      properties:
        rest_base: {type: string}
        bindings:
          type: array
          items: {type: string}
          minItems: 1
        endpoints:
          type: object
          additionalProperties: {type: string}
        provider: {type: object}
    Space:
      type: object
      required: [space_id, name, document_count]
      properties:
        space_id: {type: string}
        name: {type: string}
        description: {type: string}
        document_count: {type: integer, minimum: 0}
        last_synced:
          type: [string, 'null']
    SpaceList:
      type: object
      required: [spaces, request_id]
      properties:
        spaces:
          type: array
          items: {$ref: '#/components/schemas/Space'}
        request_id: {type: string}
    Filters:
      type: object
      additionalProperties: false
      properties:
        source:
          type: array
          items: {type: string}
        updated_after: {type: string, format: date-time}
    SearchRequest:
      type: object
      required: [query]
      properties:
        query: {type: string, minLength: 1}
        spaces:
          type: array
          items: {type: string}
        mode:
          enum: [keyword, vector, hybrid]
        top_k: {type: integer, minimum: 1}
        token_budget: {type: integer, minimum: 1}
        filters: {$ref: '#/components/schemas/Filters'}
        expand: {type: integer, minimum: 0, maximum: 5}
        max_per_document: {type: integer, minimum: 1}
        diversity: {type: number, minimum: 0, maximum: 1}
    Document:
      type: object
      required: [document_id, space_id, content, metadata, flags, usage, request_id]
      properties:
        document_id: {type: string}
        space_id: {type: string}
        content: {type: string}
        metadata: {$ref: '#/components/schemas/Metadata'}
        flags:
          type: array
          items: {$ref: '#/components/schemas/Flag'}
        usage: {$ref: '#/components/schemas/Usage'}
        request_id: {type: string}
    Graph:
      type: object
      required: [spaces, request_id]
      properties:
        spaces:
          type: array
          items:
            type: object
            required: [space_id, documents]
            properties:
              space_id: {type: string}
              name: {type: string}
              documents:
                type: array
                items:
                  type: object
                  required: [document_id, sections]
                  properties:
                    document_id: {type: string}
                    title:
                      type: [string, 'null']
                    source_url:
                      type: [string, 'null']
                    last_updated:
                      type: [string, 'null']
                    sections:
                      type: array
                      items:
                        type: object
                        required: [chunk_id, heading_path]
                        properties:
                          chunk_id: {type: string}
                          heading_path:
                            type: array
                            items: {type: string}
                          tokens: {type: integer}
        entities:
          type: array
          items:
            type: object
            required: [entity, documents]
            properties:
              entity: {type: string}
              documents:
                type: array
                items: {type: string}
        links:
          type: array
          items:
            type: object
            required: [from, to]
            properties:
              from: {type: string}
              to: {type: string}
        request_id: {type: string}
    AugmentRequest:
      type: object
      required: [messages]
      properties:
        messages:
          type: array
          minItems: 1
          items: {type: object}
        retrieval:
          type: object
          additionalProperties: false
          properties:
            spaces:
              type: array
              items: {type: string}
            mode:
              enum: [keyword, vector, hybrid]
            top_k: {type: integer, minimum: 1}
            token_budget: {type: integer, minimum: 1}
            expand: {type: integer, minimum: 0, maximum: 5}
            max_per_document:
              type: [integer, 'null']
              minimum: 1
            diversity: {type: number, minimum: 0, maximum: 1}
            memory: {type: boolean}
            remember: {type: boolean}
    IngestRequest:
      type: object
      required: [space_id, document_id, content]
      properties:
        space_id: {type: string, minLength: 1}
        document_id: {type: string, minLength: 1}
        content: {type: string, minLength: 1}
        title: {type: string}
        content_type:
          enum: [text/markdown, text/plain, text/csv, text/html]
        acl:
          type: object
          properties:
            read:
              type: array
              items: {type: string}
              minItems: 1
        metadata: {type: object, description: Extra metadata. A provider sets `source` and `source_url`
            itself.}
    Ingested:
      type: object
      required: [document_id, space_id, chunks, request_id]
      properties:
        document_id: {type: string}
        space_id: {type: string}
        chunks: {type: integer, minimum: 0}
        request_id: {type: string}
    Deleted:
      type: object
      required: [document_id, space_id, deleted, request_id]
      properties:
        document_id: {type: string}
        space_id: {type: string}
        deleted: {const: true}
        request_id: {type: string}
    TableList:
      type: object
      required: [tables, request_id]
      properties:
        tables:
          type: array
          items:
            type: object
            required: [table, space_id, columns]
            properties:
              table: {type: string}
              space_id: {type: string}
              document_id: {type: string}
              columns:
                type: array
                items:
                  type: object
                  required: [name]
                  properties:
                    name: {type: string}
                    example: {}
        request_id: {type: string}
    TableQuery:
      type: object
      required: [sql]
      properties:
        sql: {type: string, minLength: 1}
        max_rows: {type: integer, minimum: 1, maximum: 1000}
    TableQuestion:
      type: object
      required: [question]
      properties:
        question: {type: string, minLength: 1}
        spaces:
          type: array
          items: {type: string}
    Rows:
      type: object
      required: [columns, rows, request_id]
      properties:
        sql: {type: string}
        columns:
          type: array
          items: {type: string}
        rows:
          type: array
          items: {type: array}
        truncated: {type: boolean}
        sources:
          type: array
          items: {type: object}
        flags:
          type: array
          items: {$ref: '#/components/schemas/Flag'}
        request_id: {type: string}
    RememberRequest:
      type: object
      required: [messages]
      properties:
        messages:
          oneOf:
          - {type: string, minLength: 1}
          - type: array
            items: {type: object}
    Remembered:
      type: object
      required: [memories, request_id]
      properties:
        memories:
          type: array
          items:
            type: object
            required: [op, memory_id, content]
            properties:
              op:
                enum: [add, update, delete]
              memory_id: {type: string}
              content: {type: string}
              flags:
                type: array
                items: {$ref: '#/components/schemas/Flag'}
        request_id: {type: string}
    Forgotten:
      type: object
      required: [forgotten, request_id]
      properties:
        forgotten:
          type: array
          items: {type: string}
        request_id: {type: string}
    Health:
      type: object
      required: [status]
      properties:
        status:
          enum: [ok, degraded, down]
        version: {type: string}
        components: {type: object}
""")  # JSON Schema 2020-12, as OpenAPI 3.1 components
DISCOVERY = "/.well-known/context-provider"
MCP_HEADERS = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}


@dataclass
class Check:
    name: str
    level: str  # core | standard | extended | context | memory
    passed: bool
    detail: str = ""


class Schemas:
    """JSON Schema 2020-12 validators for the component schemas, with $refs resolved inside the document."""

    def __init__(self, document: dict = SCHEMAS):
        from jsonschema import Draft202012Validator
        from referencing import Registry, Resource
        from referencing.jsonschema import DRAFT202012

        self.uri = "urn:x-context-provider:schemas"
        self.validator = Draft202012Validator
        self.registry = Registry().with_resource(self.uri, Resource.from_contents(document, DRAFT202012))

    def errors(self, name: str, instance) -> list[str]:
        schema = {"$ref": f"{self.uri}#/components/schemas/{name}"}
        found = self.validator(schema, registry=self.registry).iter_errors(instance)
        return [f"{'/'.join(map(str, e.absolute_path)) or '(root)'}: {e.message}" for e in found][:3]


class Kit:
    def __init__(self, base_url: str, token: str, restricted_token: str | None = None,
                 client: httpx.Client | None = None):
        self.base, self.token, self.restricted = base_url.rstrip("/"), token, restricted_token
        self.http = client or httpx.Client(timeout=30)
        self.schemas = Schemas()
        self.checks: list[Check] = []
        self.caps: dict = {}

    # Plumbing

    def call(self, method: str, path: str, token: str | None = "", **kw) -> httpx.Response:
        token = self.token if token == "" else token
        headers = {**({"Authorization": f"Bearer {token}"} if token else {}), **kw.pop("headers", {})}
        return self.http.request(method, f"{self.base}{path}", headers=headers, **kw)

    def rest(self, method: str, path: str, token: str | None = "", **kw) -> httpx.Response:
        return self.call(method, f"{self.caps.get('rest_base', '')}{path}", token, **kw)

    def check(self, name: str, level: str, test: Callable[[], str | None]) -> None:
        try:
            problem = test()
        except Exception as e:  # a crash or transport error fails the check, never the kit
            problem = f"{type(e).__name__}: {e}"
        self.checks.append(Check(name, level, not problem, problem or ""))

    def valid(self, r: httpx.Response, status: int, schema: str) -> str | None:
        if r.status_code != status:
            return f"expected HTTP {status}, got {r.status_code}: {r.text[:200]}"
        errors = self.schemas.errors(schema, r.json())
        return "; ".join(errors) or None

    def problem(self, r: httpx.Response, status: int, code: str) -> str | None:
        if r.status_code != status:
            return f"expected HTTP {status}, got {r.status_code}"
        if not r.headers.get("content-type", "").startswith("application/problem+json"):
            return f"expected application/problem+json, got {r.headers.get('content-type')}"
        body = r.json()
        return self.valid(r, status, "Problem") or (None if body.get("code") == code else f"code {body.get('code')}")

    # Checks

    def run(self) -> list[Check]:
        self.check("capabilities match the schema", "core", self._capabilities)
        if not self.caps:
            return self.checks
        self.check("OpenAPI 3.1 is served at {rest_base}/openapi.json", "core", self._openapi)
        self.check("health is public and matches the schema", "core",
                   lambda: self.valid(self.rest("GET", "/health", None), 200, "Health"))
        self.check("a missing token is a 401 problem with a Bearer challenge", "core", self._no_token)
        self.check("an invalid token is a 401 with error=invalid_token", "core", self._bad_token)
        self.check("list_spaces matches the schema", "core",
                   lambda: self.valid(self.rest("GET", "/spaces"), 200, "SpaceList"))
        self.check("search matches the schema and stays in readable spaces", "core", self._search)
        self.check("fetch_document matches the schema", "core", self._fetch)
        self.check("an unknown space is forbidden, like an unreadable one", "core", lambda: self.problem(
            self.rest("POST", "/search", json={"query": "policy", "spaces": [f"nope-{uuid.uuid4().hex}"]}),
            403, "forbidden"))
        self.check("an unknown document is not_found", "core", lambda: self.problem(
            self.rest("GET", f"/documents/nope-{uuid.uuid4().hex}"), 404, "not_found"))
        self.check("a malformed request is invalid_request", "core", lambda: self.problem(
            self.rest("POST", "/search", json={"top_k": 3}), 400, "invalid_request"))
        self.check("token_budget is never exceeded", "standard", self._budget)
        ops = set(self.caps.get("operations", []))
        if "get_related" in ops:
            self.check("get_related matches the schema", "extended", self._related)
        if "graph" in ops:
            self.check("graph matches the schema", "context",
                       lambda: self.valid(self.rest("GET", "/graph"), 200, "Graph"))
        if "list_tables" in ops:
            self.check("list_tables matches the schema", "context",
                       lambda: self.valid(self.rest("GET", "/tables"), 200, "TableList"))
        if "recall" in ops:
            self.check("recall matches the schema", "memory",
                       lambda: self.valid(self.rest("GET", "/memories"), 200, "Results"))
        endpoints = self.caps.get("endpoints", {})
        if "resource_metadata" in endpoints:
            self.check("RFC 9728 protected resource metadata", "standard", self._resource_metadata)
        if "mcp" in self.caps.get("bindings", []) and "mcp" in endpoints:
            self.check("MCP answers a missing token with HTTP 401 and a challenge", "standard", self._mcp_auth)
            self.check("MCP tools are named after the operations", "standard", self._mcp_tools)
        if self.restricted:
            self.check("isolation: a restricted principal sees a subset of spaces", "core", self._isolation_spaces)
            self.check("isolation: no content from spaces the principal cannot read", "core", self._isolation_content)
        return self.checks

    def _capabilities(self) -> str | None:
        """Discovery first: the public well-known document names the REST base; then the caller's capabilities."""
        found = self.call("GET", DISCOVERY, None)
        if found.status_code != 200:
            return f"{DISCOVERY}: HTTP {found.status_code}"
        errors = self.schemas.errors("Discovery", found.json())
        if errors:
            return f"{DISCOVERY}: {'; '.join(errors)}"
        r = self.call("GET", f"{found.json()['rest_base']}/capabilities")
        if problem := self.valid(r, 200, "Capabilities"):
            return problem
        self.caps = r.json()
        return None

    def _openapi(self) -> str | None:
        r = self.rest("GET", "/openapi.json", None)
        version = r.json().get("openapi", "") if r.status_code == 200 else ""
        return None if version.startswith("3.1") else f"HTTP {r.status_code}, openapi {version!r}"

    def _no_token(self) -> str | None:
        r = self.rest("GET", "/spaces", None)
        challenge = r.headers.get("www-authenticate", "")
        return self.problem(r, 401, "unauthenticated") or (
            None if challenge.lower().startswith("bearer") else f"WWW-Authenticate is {challenge!r}")

    def _bad_token(self) -> str | None:
        r = self.rest("GET", "/spaces", "not.a.jwt")
        return self.problem(r, 401, "unauthenticated") or (
            None if 'error="invalid_token"' in r.headers.get("www-authenticate", "") else "no invalid_token error")

    def _search(self) -> str | None:
        readable = {s["space_id"] for s in self.rest("GET", "/spaces").json()["spaces"]}
        r = self.rest("POST", "/search", json={"query": "policy guide overview", "top_k": 5})
        if problem := self.valid(r, 200, "Results"):
            return problem
        outside = {x["space_id"] for x in r.json()["results"]} - readable
        return f"results from unlisted spaces {sorted(outside)}" if outside else None

    def _fetch(self) -> str | None:
        hits = self.rest("POST", "/search", json={"query": "policy guide overview", "top_k": 1}).json()["results"]
        if not hits:
            return None  # nothing readable to fetch
        r = self.rest("GET", f"/documents/{hits[0]['document_id']}")
        return self.valid(r, 200, "Document") or (
            None if r.json()["space_id"] == hits[0]["space_id"] else "fetched from another space")

    def _related(self) -> str | None:
        hits = self.rest("POST", "/search", json={"query": "policy guide overview", "top_k": 1}).json()["results"]
        return self.valid(self.rest("GET", f"/chunks/{hits[0]['chunk_id']}/related"), 200, "Results") if hits else None

    def _budget(self) -> str | None:
        r = self.rest("POST", "/search", json={"query": "policy guide overview", "token_budget": 8})
        used = r.json()["usage"]["tokens_returned"] if r.status_code == 200 else None
        return None if used is not None and used <= 8 else f"tokens_returned {used} with token_budget 8"

    def _resource_metadata(self) -> str | None:
        meta = self.call("GET", self.caps["endpoints"]["resource_metadata"], None).json()
        missing = [k for k in ("resource", "authorization_servers") if not meta.get(k)]
        return f"missing {missing}" if missing else None

    def _mcp(self, method: str, token: str | None = "", **params) -> httpx.Response:
        body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        return self.call("POST", self.caps["endpoints"]["mcp"], token, json=body,
                         headers={**MCP_HEADERS, "MCP-Protocol-Version": "2025-06-18"})

    def _mcp_auth(self) -> str | None:
        r = self._mcp("initialize", None, protocolVersion="2025-06-18", capabilities={},
                      clientInfo={"name": "conformance", "version": "1"})
        challenge = r.headers.get("www-authenticate", "")
        if r.status_code != 401:
            return f"expected HTTP 401, got {r.status_code}"
        return None if "resource_metadata=" in challenge else f"WWW-Authenticate is {challenge!r}"

    def _mcp_tools(self) -> str | None:
        r = self._mcp("tools/list")
        text = r.text
        if r.headers.get("content-type", "").startswith("text/event-stream"):
            text = next(line[5:] for line in text.splitlines() if line.startswith("data:"))
        names = {t["name"] for t in json.loads(text)["result"]["tools"]}
        expected = {"search", "list_spaces", "fetch_document"} & set(self.caps.get("operations", []))
        return None if expected <= names else f"missing tools {sorted(expected - names)}"

    def _isolation_spaces(self) -> str | None:
        mine = {s["space_id"] for s in self.rest("GET", "/spaces").json()["spaces"]}
        theirs = {s["space_id"] for s in self.rest("GET", "/spaces", self.restricted).json()["spaces"]}
        return f"restricted sees {sorted(theirs - mine)} beyond the full token" if theirs - mine else None

    def _isolation_content(self) -> str | None:
        mine = {s["space_id"] for s in self.rest("GET", "/spaces").json()["spaces"]}
        theirs = {s["space_id"] for s in self.rest("GET", "/spaces", self.restricted).json()["spaces"]}
        for space in sorted(mine - theirs):
            r = self.rest("POST", "/search", self.restricted, json={"query": "policy", "spaces": [space]})
            if r.status_code != 403:
                return f"searching {space} with the restricted token gave HTTP {r.status_code}"
            hits = self.rest("POST", "/search", json={"query": "policy guide overview", "spaces": [space]})
            for hit in hits.json().get("results", [])[:3]:
                if self.rest("GET", f"/documents/{hit['document_id']}", self.restricted).status_code != 404:
                    return f"the restricted token fetched {hit['document_id']} from {space}"
        found = self.rest("POST", "/search", self.restricted, json={"query": "policy guide overview", "top_k": 50})
        leaked = {x["space_id"] for x in found.json()["results"]} - theirs
        return f"restricted search returned {sorted(leaked)}" if leaked else None


def run(base_url: str, token: str, restricted_token: str | None = None,
        client: httpx.Client | None = None) -> list[Check]:
    return Kit(base_url, token, restricted_token, client).run()


def report(checks: list[Check]) -> str:
    lines = []
    for c in checks:
        lines.append(f"{'PASS' if c.passed else 'FAIL'}  {c.level:<8}  {c.name}")
        if c.detail:
            lines.append(f"        {c.detail}")
    failed = [c for c in checks if not c.passed]
    levels = []
    for level in ("core", "standard", "extended", "context", "memory"):  # each level includes the ones before it
        mine = [c for c in checks if c.level == level]
        if not mine or not all(c.passed for c in mine):
            break
        levels.append(level)
    passed = f"{len(checks) - len(failed)}/{len(checks)} checks passed"
    lines.append(f"\n{passed}; levels met: {', '.join(levels) or 'none'}")
    return "\n".join(lines)

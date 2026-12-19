---
title: Writing plugins
---

Most components of Context Gateway are plugins, chosen in [`values.yaml`](../reference/configuration.md). A plugin spec
takes one of these forms:

```yaml
chunker: headings                      # a built-in name
chunker: {type: headings, max_chars: 2000}   # a built-in name with constructor options
chunker: "my_package.chunking:LineChunker"   # your own class
chunker: {type: "my_package.chunking:LineChunker", lines: 40}
```

Your class needs no registration. It only has to be importable by the Python environment that runs `cx`.

## How a plugin is loaded

The registry in `src/core/plugins.py`:

1. Takes `type` from the spec. The other keys become constructor keyword arguments.
2. Looks the name up among the built-ins for that kind, then among the entry points of the `contextgw.plugins` group (named `<kind>.<name>`). Otherwise the name must be `module:Class`.
3. Imports the class and creates it. For `policy`, `memory`, `contextualizer`, `extractor`, `summarizer` and
   `rewriter` plugins, a constructor that declares a `cfg` parameter also receives the loaded configuration.

`env:NAME` values in `values.yaml` are replaced from the environment before the plugin sees them.

## Plugin kinds

| Kind | Configured in | Built-in names |
|---|---|---|
| `connector` | `spaces.<id>.connectors` | `files`, `upload`, `json`, `github`, `github-issues`, `gitlab`, `confluence`, `jira`, `notion`, `slack`, `sitemap`, `sharepoint`, `google-drive`, `s3`, `zendesk`, and about 35 more (see [Connectors](../userguide/connectors.md)) |
| `parser` | `pipeline.parsers` (by content type) | `markdown`, `text`, `html`, `csv`, `pdf`, `docx`, `docling`, `docling-serve` |
| `chunker` | `spaces.<id>.chunker` | `headings`, `whole`, `code` |
| `contextualizer` | `pipeline.contextualizer` | `lead`, `none`, `llm` |
| `extractor` | `pipeline.extractor` | `links`, `llm` |
| `summarizer` | `pipeline.summarizer` | `llm` |
| `rewriter` | `pipeline.rewriter` | `conversation`, `llm` |
| `guardrail` | `pipeline.guardrails`, `spaces.<id>.guardrails` | `secrets-redaction`, `pii-redaction`, `prompt-injection-scan`, `presidio-pii`, `network-pii`, `invisible-text`, `markup-sanitizer`, `exfiltration-links`, `denylist`, `injection-classifier`, `safety-classifier`, `remote` |
| `embedder` | `pipeline.embedder` | `onnx`, `sentence-transformers`, `openai` |
| `reranker` | `pipeline.reranker` | `onnx`, `cross-encoder` |
| `tokenizer` | `pipeline.tokenizer` | `chars`, `tiktoken` |
| `policy` | `policy` | `grants`, `opa` |
| `memory` | `pipeline.memory` | `verbatim`, `llm` |

:::note
Storage, keyword analyzers and event transports are not loaded through the registry. The store is always PostgreSQL
with pgvector; changing it means changing `src/db/crud.py`.
:::

:::warning
In `pipeline.embedder`, a plain string other than `auto` is read as a sentence-transformers model id. Name a custom or
`onnx` embedder with the mapping form, for example `{type: "my_package.models:Embedder"}`.
:::

## Interfaces

The core types and most protocols are in `src/core/model.py`.

```python
class Connector(Protocol):
    name: str
    def list_changes(self) -> Iterator[SourceDocument]: ...

class Parser(Protocol):
    def parse(self, doc: SourceDocument) -> dict: ...  # {"title", "sections": [{"heading_path", "text"}]}

class Chunker(Protocol):
    def chunk(self, parsed: dict, doc: SourceDocument, space_id: str) -> Iterable[Chunk]: ...

class Embedder(Protocol):
    model_id: str
    dimensions: int
    def embed(self, texts: list[str]) -> list[list[float]]: ...

class Reranker(Protocol):
    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]: ...

class Guardrail(Protocol):
    name: str
    def apply(self, text: str) -> tuple[str, list[str]]: ...  # (content, flags)
```

These kinds have no declared protocol. Implement the methods the gateway calls:

| Kind | Methods |
|---|---|
| `tokenizer` | `count(text) -> int`, `truncate(text, tokens) -> str` |
| `policy` | `allows(principal, space_id, action) -> bool`, where `action` is `read` or `write` |
| `contextualizer` | `context(doc, parsed, chunk_text) -> str` |
| `extractor` | `extract(doc, parsed) -> {"entities": [...], "links": [...]}` |
| `summarizer` | `summary(doc, parsed) -> str` (empty for no summary) |
| `rewriter` | `rewrite(questions) -> str`, with the user's turns oldest first |
| `memory` | `plan(said, known) -> list` of `{"op": "add" \| "update" \| "delete", "id", "text", "importance"}` |

An embedder may also define `embed_query(text)`, which is then used for search queries.

## Example: a connector

A connector lists the documents of a source. Each document carries its access list and a content hash, which lets a
sync skip unchanged documents.

```python
import hashlib
from collections.abc import Iterator

from contextgw.core.model import SourceDocument


class NotesConnector:
    name = "notes"

    def __init__(self, notes: dict, acl: dict | None = None):
        self.notes = notes
        self.acl = acl or {"read": ["*"]}

    def list_changes(self) -> Iterator[SourceDocument]:
        for key, text in self.notes.items():
            raw = text.encode()
            yield SourceDocument(
                document_id=key, title=key, content=raw, content_type="text/markdown", acl=self.acl,
                metadata={"source": self.name, "source_url": f"https://notes.example.com/{key}"},
                content_hash=hashlib.sha256(raw).hexdigest())
```

```yaml
spaces:
  notes:
    read: [group:engineering]
    connectors:
      - type: "my_package.notes:NotesConnector"
        notes: {welcome: "# Welcome\n\nStart here."}
```

Rules for connectors:

- `name` must match the `source` in the document metadata. Sync tracks deletions per source name.
- `list_changes` must list every current document. Documents it no longer lists are removed.
- Raise an error when the source cannot be read. Never return an empty listing instead, because that removes the
  documents.
- Send credentials only to the hosts you were configured with.
- For HTTP sources, `contextgw.providers.base.HttpConnector` adds timeouts, bounded retries and a circuit breaker.

## Example: a guardrail

A guardrail receives each string that is about to be returned and gives back the text with a list of flags.

```python
import re


class TicketRedaction:
    name = "ticket-redaction"

    def __init__(self, prefix: str = "TICKET"):
        self.pattern = re.compile(rf"\b{prefix}-\d+\b")

    def apply(self, text: str) -> tuple[str, list[str]]:
        text, hits = self.pattern.subn("[REDACTED]", text)
        return text, ["term_redacted"] if hits else []
```

```yaml
pipeline:
  guardrails:
    - secrets-redaction
    - {type: "my_package.guards:TicketRedaction", prefix: OPS}
```

Guardrails run in the order listed. Give each one a `name`, so that a space can skip it with `guardrails_off`.
Clients accept [flags](../reference/flags-and-errors.md) they do not know.

## Safety rules for plugins

- A store must apply space isolation and access lists inside its search, before ranking.
- A policy must fail closed: if it cannot decide, it denies.
- Treat document content as untrusted data, including inside prompts you send to a model.

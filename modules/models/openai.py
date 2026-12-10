# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""OpenAI-compatible embeddings over HTTP (no extra): any `/embeddings` endpoint, by default `llm.upstream`.
Optional HyDE embeds each question with a short hypothetical answer written by `llm.model`."""

import logging

import httpx

from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.models.llm import chat
from contextgw.providers.resilience import CircuitOpen, request

log = logging.getLogger("contextgw")

# Native sizes; text-embedding-3 models also accept a smaller `dimensions` (Matryoshka truncation).
NATIVE = {"text-embedding-3-small": 1536, "text-embedding-3-large": 3072, "text-embedding-ada-002": 1536}

HYDE_PROMPT = ("Write a short passage, two to four sentences, that could appear in internal documentation and "
               "answers the question. Answer with the passage only.")


class OpenAIEmbedder:
    """Embeddings from an OpenAI-compatible endpoint. `url` and `api_key` default to `llm.upstream` and
    `llm.api_key`; `dimensions` shortens text-embedding-3 vectors; `hyde` expands questions before embedding."""

    def __init__(self, cfg: Config, model: str = "text-embedding-3-small", dimensions: int | None = None,
                 url: str | None = None, api_key: str | None = None, batch_size: int = 256, hyde: bool = False,
                 hyde_max_tokens: int = 150):
        self.cfg = cfg
        self.url = (url or cfg.llm_upstream or "").rstrip("/")
        if not self.url:
            raise ValueError("the openai embedder needs `url` or llm.upstream in values.yaml")
        self.api_key = api_key if api_key is not None else cfg.llm_api_key
        self.model = model
        self.requested = dimensions
        self.batch_size = max(1, min(batch_size, 2048))  # the API takes at most 2048 inputs per call
        self.hyde = hyde
        self.hyde_max_tokens = hyde_max_tokens
        self.dimensions = dimensions or NATIVE.get(model) or len(self._call(["dimensions probe"])[0])
        self.model_id = f"openai:{model}@{self.dimensions}"  # part of the index key: a change re-embeds everything

    def _call(self, texts: list[str]) -> list[list[float]]:
        body: dict = {"model": self.model, "input": [t if t.strip() else " " for t in texts]}  # empty input fails
        if self.requested:
            body["dimensions"] = self.requested
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        try:
            r = request("POST", f"{self.url}/embeddings", json=body, headers=headers, timeout=60)
            data = sorted(r.json()["data"], key=lambda d: d["index"])
            return [d["embedding"] for d in data]
        except CircuitOpen as e:
            raise ContextgwError("unavailable", f"embedding call skipped: {e}") from None
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as e:
            raise ContextgwError("unavailable", f"embedding call failed: {type(e).__name__}") from None

    def embed(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for start in range(0, len(texts), self.batch_size):
            vectors += self._call(texts[start:start + self.batch_size])
        return vectors

    def embed_query(self, text: str) -> list[float]:
        """With `hyde`, the question plus a hypothetical answer, which sits closer to answering passages. Falls back
        to the plain question when the LLM is unavailable."""
        if self.hyde:
            try:
                passage = chat(self.cfg, HYDE_PROMPT, text, self.hyde_max_tokens)
                if passage:
                    text = f"{text}\n{passage}"
            except ContextgwError as e:
                log.warning("hyde skipped: %s", e.message)
        return self._call([text])[0]

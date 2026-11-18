# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Tokenizers count and trim content for token budgets."""
from __future__ import annotations


class CharTokenizer:
    """Model-agnostic estimate: about four characters per token."""

    def count(self, text: str) -> int:
        return max(1, len(text) // 4)

    def truncate(self, text: str, tokens: int) -> str:
        return text[: tokens * 4]


class TiktokenTokenizer:
    """Exact counts for OpenAI-style BPE encodings (optional `tiktoken` extra)."""

    def __init__(self, encoding: str = "cl100k_base"):
        import tiktoken

        self.enc = tiktoken.get_encoding(encoding)

    def count(self, text: str) -> int:
        return max(1, len(self.enc.encode(text)))

    def truncate(self, text: str, tokens: int) -> str:
        return self.enc.decode(self.enc.encode(text)[:tokens])

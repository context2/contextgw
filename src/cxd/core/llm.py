# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Minimal chat-completions client for the optional LLM-backed plugins (llm.upstream)."""

import httpx

from cxd.core.config import Config
from cxd.core.model import CXError


def chat(cfg: Config, system: str, user: str, max_tokens: int = 300) -> str:
    if not cfg.llm_upstream:
        raise CXError("unavailable", "this feature needs llm.upstream in cx.yaml")
    headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
    body = {"model": cfg.llm_model, "temperature": 0, "max_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    try:
        r = httpx.post(f"{cfg.llm_upstream.rstrip('/')}/chat/completions", json=body, headers=headers, timeout=60)
        r.raise_for_status()
        return r.json()["choices"][0]["message"]["content"].strip()
    except (httpx.HTTPError, KeyError, IndexError) as e:
        raise CXError("unavailable", f"LLM call failed: {e}") from None


class LlmPlugin:
    """Base for LLM-backed plugins: the registry passes the config, and `ask` sends the class PROMPT plus text."""

    PROMPT = ""

    def __init__(self, cfg: Config):
        self.cfg = cfg

    def ask(self, text: str, max_tokens: int = 300) -> str:
        return chat(self.cfg, self.PROMPT, text, max_tokens)

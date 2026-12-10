# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Minimal chat-completions client for the optional LLM-backed plugins (llm.upstream), with a timeout, bounded
retries and a circuit breaker."""

import httpx

from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.providers.resilience import CircuitOpen, request


def chat(cfg: Config, system: str, user: str, max_tokens: int = 300) -> str:
    if not cfg.llm_upstream:
        raise ContextgwError("unavailable", "this feature needs llm.upstream in values.yaml")
    headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
    body = {"model": cfg.llm_model, "temperature": 0, "max_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    try:  # bounded retries on 429, 5xx and timeouts; the upstream's circuit breaker fails fast while it is down
        r = request("POST", f"{cfg.llm_upstream.rstrip('/')}/chat/completions", json=body, headers=headers, timeout=60)
        return r.json()["choices"][0]["message"]["content"].strip()
    except CircuitOpen as e:
        raise ContextgwError("unavailable", f"LLM call skipped: {e}") from None
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as e:
        raise ContextgwError("unavailable", f"LLM call failed: {type(e).__name__}") from None


class LlmPlugin:
    """Base for LLM-backed plugins: the registry passes the config, and `ask` sends the class PROMPT plus text."""

    PROMPT = ""

    def __init__(self, cfg: Config):
        self.cfg = cfg

    def ask(self, text: str, max_tokens: int = 300) -> str:
        return chat(self.cfg, self.PROMPT, text, max_tokens)

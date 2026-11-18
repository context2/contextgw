# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Request middleware: per-agent rate limits (in-process, or shared through Valkey or Redis) and guardrails on all
outgoing content. Secrets are redacted; suspected prompt injections are flagged, not dropped, so the agent decides."""

import re

from limits import RateLimitItemPerDay, RateLimitItemPerMinute
from limits.storage import storage_from_string
from limits.strategies import FixedWindowRateLimiter

from cxd.core.model import CXError


class RateLimiter:
    """Per agent: requests per minute, and returned tokens per day. `url` (valkey:// or redis://) shares the counts
    across replicas."""

    def __init__(self, per_minute: int = 0, url: str | None = None, tokens_per_day: int = 0):
        self.item = RateLimitItemPerMinute(per_minute) if per_minute else None
        self.tokens = RateLimitItemPerDay(tokens_per_day) if tokens_per_day else None
        backend = url.replace("valkey://", "redis://", 1) if url and (per_minute or tokens_per_day) else "memory://"
        self.limiter = FixedWindowRateLimiter(storage_from_string(backend))

    def check(self, agent: str) -> None:
        if self.item and not self.limiter.hit(self.item, "cx", agent):
            raise CXError("rate_limited", f"more than {self.item.amount} requests per minute")
        if self.tokens and not self.limiter.test(self.tokens, "cx-tokens", agent):
            raise CXError("rate_limited", f"the daily quota of {self.tokens.amount} tokens is used up")

    def spend(self, agent: str, tokens: int) -> None:
        if self.tokens and tokens:
            self.limiter.hit(self.tokens, "cx-tokens", agent, cost=tokens)

    def usage(self, agent: str) -> dict:
        if not self.tokens:
            return {"tokens_per_day": None}
        reset, remaining = self.limiter.get_window_stats(self.tokens, "cx-tokens", agent)
        return {"tokens_per_day": self.tokens.amount, "tokens_remaining": remaining, "resets_at": int(reset)}


class SecretsRedaction:
    name, flag, R = "secrets-redaction", "secret_redacted", "[REDACTED]"
    patterns = [(re.compile(p), r) for p, r in (
        (r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----", R),
        (r"\bAKIA[0-9A-Z]{16}\b", R),
        (r"\b(?:ghp_|gho_|github_pat_|xox[abpr]-|sk_live_|sk-)[A-Za-z0-9_-]{8,}", R),
        (r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/-]{20,}=*", rf"\1{R}"),
        (r"(?i)\b(api[_-]?key|secret|password|passwd|token)(\s*[:=]\s*)['\"]?[^\s'\"]{6,}['\"]?", rf"\1\2{R}"),
    )]

    def apply(self, text: str) -> tuple[str, list[str]]:
        hits = 0
        for p, repl in self.patterns:
            text, n = p.subn(repl, text)
            hits += n
        return text, [self.flag] if hits else []


class PromptInjectionScan:
    name = "prompt-injection-scan"
    pattern = re.compile(r"(?i)(ignore|disregard|forget)\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)\s+"
                         r"(instructions|rules|prompts?)|\byou are now\b|\bsystem prompt\b|\bnew instructions:"
                         r"|<\s*/?\s*(system|assistant)\s*>|\bdo not tell the user\b")

    def apply(self, text: str) -> tuple[str, list[str]]:
        return text, ["possible_prompt_injection"] if self.pattern.search(text) else []


class PiiRedaction(SecretsRedaction):
    """Emails, phone numbers and card-like numbers, by pattern."""

    name, flag = "pii-redaction", "pii_redacted"
    patterns = [(re.compile(p), SecretsRedaction.R) for p in (
        r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b", r"(?<!\w)\+?\d[\d\s().-]{8,}\d\b", r"\b(?:\d[ -]?){13,16}\b")]


class PresidioPii:
    """Named-entity PII detection with Microsoft Presidio (optional `presidio` extra)."""

    name = "presidio-pii"

    def __init__(self, entities: list[str] | None = None, language: str = "en"):
        from presidio_analyzer import AnalyzerEngine
        from presidio_anonymizer import AnonymizerEngine

        self.analyzer, self.anonymizer = AnalyzerEngine(), AnonymizerEngine()
        self.entities, self.language = entities, language

    def apply(self, text: str) -> tuple[str, list[str]]:
        found = self.analyzer.analyze(text=text, entities=self.entities, language=self.language)
        if not found:
            return text, []
        return self.anonymizer.anonymize(text=text, analyzer_results=found).text, ["pii_redacted"]


def guard(text: str, guardrails: list) -> tuple[str, list[str]]:
    """Run text through each guardrail in order, collecting distinct flags."""
    flags: list[str] = []
    for g in guardrails:
        text, f = g.apply(text)
        flags += [x for x in f if x not in flags]
    return text, flags

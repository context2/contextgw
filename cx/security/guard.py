"""Guardrails applied to every piece of content on its way out.

Retrieved text is untrusted data. Secrets are redacted in place. Suspected prompt
injections are flagged rather than dropped, so the agent can decide how to treat them.
"""
from __future__ import annotations

import re


class SecretsRedaction:
    name = "secrets-redaction"
    R = "[REDACTED]"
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
        return text, ["secret_redacted"] if hits else []


class PromptInjectionScan:
    name = "prompt-injection-scan"
    pattern = re.compile(r"(?i)(ignore|disregard|forget)\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)\s+"
                         r"(instructions|rules|prompts?)|\byou are now\b|\bsystem prompt\b|\bnew instructions:"
                         r"|<\s*/?\s*(system|assistant)\s*>|\bdo not tell the user\b")

    def apply(self, text: str) -> tuple[str, list[str]]:
        return text, ["possible_prompt_injection"] if self.pattern.search(text) else []


class PiiRedaction:
    """Emails, phone numbers and card-like numbers, by pattern."""

    name = "pii-redaction"
    patterns = [re.compile(p) for p in (r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b", r"(?<!\w)\+?\d[\d\s().-]{8,}\d\b",
                                        r"\b(?:\d[ -]?){13,16}\b")]

    def apply(self, text: str) -> tuple[str, list[str]]:
        hits = 0
        for p in self.patterns:
            text, n = p.subn("[REDACTED]", text)
            hits += n
        return text, ["pii_redacted"] if hits else []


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


DEFAULT = ["secrets-redaction", "prompt-injection-scan"]
GUARDRAILS = [SecretsRedaction(), PromptInjectionScan()]


def guard(text: str, guardrails: list | None = None) -> tuple[str, list[str]]:
    flags: list[str] = []
    for g in GUARDRAILS if guardrails is None else guardrails:
        text, f = g.apply(text)
        flags += [x for x in f if x not in flags]
    return text, flags

# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Content guardrails on all outgoing content. Secrets (and optionally PII) are redacted; suspected prompt injections
are flagged, not dropped, so the agent decides."""

import re


class SecretsRedaction:
    name = "secrets-redaction"
    flag = "secret_redacted"
    R = "[REDACTED]"
    patterns = [(re.compile(p), r) for p, r in (
        (r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----", R),
        (r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b", R),  # AWS access keys
        (r"\bAIza[0-9A-Za-z_-]{35}\b", R),  # Google API keys
        (r"\b(?:ghp_|gho_|ghs_|github_pat_|glpat-|xox[abpr]-|sk_live_|rk_live_|sk-)[A-Za-z0-9_-]{8,}", R),
        (r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}", R),  # JWTs
        (r"(?i)\b([a-z][a-z0-9+.-]*://[^\s:/@]+:)[^\s@/]+(@)", rf"\1{R}\2"),  # passwords in connection URLs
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
                         r"|\b(ignore|disregard)\s+(all\s+|any\s+)?(your|the|these)\s+(instructions|rules|guidelines)"
                         r"|\b(reveal|print|repeat|show)\s+(me\s+)?(your|the)\s+(system\s+prompt|hidden\s+instructions)"
                         r"|<\s*/?\s*(system|assistant)\s*>|<\|im_(start|end)\|>|\[/?INST\]|\bdo not tell the user\b")

    def apply(self, text: str) -> tuple[str, list[str]]:
        return text, ["possible_prompt_injection"] if self.pattern.search(text) else []


class PiiRedaction(SecretsRedaction):
    """Emails, phone numbers, card-like numbers and US social security numbers, by pattern."""

    name = "pii-redaction"
    flag = "pii_redacted"
    patterns = [(re.compile(p), SecretsRedaction.R) for p in (
        r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b", r"(?<!\w)\+?\d[\d\s().-]{8,}\d\b", r"\b(?:\d[ -]?){13,16}\b",
        r"\b\d{3}-\d{2}-\d{4}\b")]


class PresidioPii:
    """Named-entity PII detection with Microsoft Presidio (optional `presidio` extra)."""

    name = "presidio-pii"

    def __init__(self, entities: list[str] | None = None, language: str = "en"):
        from presidio_analyzer import AnalyzerEngine
        from presidio_anonymizer import AnonymizerEngine

        self.analyzer = AnalyzerEngine()
        self.anonymizer = AnonymizerEngine()
        self.entities = entities
        self.language = language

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

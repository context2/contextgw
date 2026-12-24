# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Content guardrails an organization tunes itself: plain patterns and limits, no model, URL or outside service."""

from contextgw.guardrails.content import PiiRedaction, SecretsRedaction

PII_KINDS = ("iban", "email", "phone", "card", "ssn")  # PiiRedaction's patterns, in its order


class PersonalData(SecretsRedaction):
    """Personal data masking limited to the kinds an organization picked; every kind when none is given."""

    name = "pii-redaction"
    flag = "pii_redacted"

    def __init__(self, kinds: list[str] | None = None):
        wanted = set(kinds or PII_KINDS)
        if unknown := wanted - set(PII_KINDS):
            raise ValueError(f"unknown kinds of personal data: {', '.join(sorted(unknown))}")
        self.patterns = tuple(p for kind, p in zip(PII_KINDS, PiiRedaction.patterns, strict=True) if kind in wanted)


class LengthLimit:
    """Cuts each piece of content to a number of characters, so one long document cannot fill an answer."""

    name = "length-limit"
    flag = "length_limited"

    def __init__(self, max_characters: int = 4000):
        if not 100 <= int(max_characters) <= 100_000:
            raise ValueError("max_characters is between 100 and 100000")
        self.max = int(max_characters)

    def apply(self, text: str) -> tuple[str, list[str]]:
        if len(text) <= self.max:
            return text, []
        return text[:self.max].rstrip() + " [cut]", [self.flag]

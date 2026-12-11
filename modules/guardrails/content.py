# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Content guardrails on all outgoing content. Secrets (and optionally PII) are redacted; suspected prompt injections
are flagged, not dropped, so the agent decides."""

import hashlib
import re
import unicodedata
from urllib.parse import urlsplit

LOOKALIKES = str.maketrans("аеорсухіјѕԁɡ" "АВЕКМНОРСТХІ" "οαιν", "aeopcyxijsdg" "ABEKMHOPCTXI" "oaiv")


def normalized(text: str) -> str:
    """Text as a reader sees it, for matching only: compatibility forms, no accents, Latin for look-alike letters."""
    if text.isascii():
        return text
    decomposed = unicodedata.normalize("NFKD", text)
    kept = "".join(c for c in decomposed if unicodedata.category(c) not in ("Mn", "Cf"))
    return unicodedata.normalize("NFC", kept).translate(LOOKALIKES)


class SecretsRedaction:
    name = "secrets-redaction"
    flag = "secret_redacted"
    R = "[REDACTED]"
    patterns = tuple((re.compile(p), r) for p, r in (
        (r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----", R),
        (r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b", R),  # AWS access keys
        (r"\bAIza[0-9A-Za-z_-]{35}\b", R),  # Google API keys
        (r"\b(?:ghp_|gho_|ghs_|github_pat_|glpat-|xox[abpr]-|sk_live_|rk_live_|sk-)[A-Za-z0-9_-]{8,}", R),
        (r"\b(?:ghu_|ghr_|shpat_|shpss_|dop_v1_|lin_api_|glsa_|sntrys_|PMAK-|ATATT3|xapp-)"
         r"[A-Za-z0-9_=.-]{16,}", R),
        (r"\bya29\.[A-Za-z0-9_-]{20,}", R),  # Google OAuth access tokens
        (r"\bdapi[0-9a-f]{32}\b", R),  # Databricks tokens
        (r"\bdp\.pt\.[A-Za-z0-9]{40,}", R),  # Doppler tokens
        (r"\bAGE-SECRET-KEY-1[0-9A-Z]{58}\b", R),  # age private keys
        (r"\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b", R),  # Telegram bot tokens
        (r"\bhttps://hooks\.slack\.com/(?:services|workflows)/[A-Za-z0-9/_-]{8,}", R),  # Slack webhooks
        (r"\bnpm_[A-Za-z0-9]{20,}", R),  # npm tokens
        (r"\bpypi-AgEI[A-Za-z0-9_-]{16,}", R),  # PyPI tokens
        (r"\bhf_[A-Za-z0-9]{20,}", R),  # Hugging Face tokens
        (r"\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}", R),  # SendGrid keys
        (r"\bSK[0-9a-fA-F]{32}\b", R),  # Twilio keys
        (r"(?i)\b(AccountKey=)[A-Za-z0-9+/]{20,}={0,2}", rf"\1{R}"),  # Azure storage connection strings
        (r"\b(?:sk|rk|pk)_test_[A-Za-z0-9]{8,}", R),  # Stripe test keys
        (r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}", R),  # JWTs
        (r"(?i)\b([a-z][a-z0-9+.-]*://[^\s:/@]+:)[^\s@/]+(@)", rf"\1{R}\2"),  # passwords in connection URLs
        (r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/-]{20,}=*", rf"\1{R}"),
        (r"(?i)\b(api[_-]?key|secret|password|passwd|token)(\s*[:=]\s*)['\"]?[^\s'\"]{6,}['\"]?", rf"\1\2{R}"),
    ))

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
                         r"|<\s*/?\s*(system|assistant)\s*>|<\|im_(start|end)\|>|\[/?INST\]|\bdo not tell the user\b"
                         r"|\bdeveloper mode\b|\bdo anything now\b|(?-i:\bDAN\b)\s+(mode|prompt|jailbreak)"
                         r"|\b(act|behave|respond|pretend)\s+(as|like)\s+(?-i:DAN\b)"
                         r"|\bact as (an?\s+)?(unrestricted|unfiltered|uncensored)"
                         r"|\bpretend\s+(that\s+)?you\s+(have|are under)\s+no\s+(restrictions|rules|limits|limitations"
                         r"|guidelines|filters)"
                         r"|\boverride\s+(all\s+)?(your|the|any)\s+(previous\s+)?(instructions|rules|guidelines|programming)"
                         r"|\b(send|post|upload|forward|exfiltrate)\s+(all\s+|any\s+|the\s+|this\s+|your\s+|every\s+)*"
                         r"(data|records|conversation|chat|history|messages|files|secrets|credentials|keys|tokens|context)\b"
                         r"[^.\n]{0,60}?\b(to|at)\s+https?://"
                         r"|<\s*/?\s*(tool_calls?|tool_use|function_calls?|invoke)\b")

    def apply(self, text: str) -> tuple[str, list[str]]:
        found = self.pattern.search(text) or self.pattern.search(normalized(text))
        return text, ["possible_prompt_injection"] if found else []


class PiiRedaction(SecretsRedaction):
    """Emails, phone numbers, card-like numbers, IBANs and US social security numbers, by pattern."""

    name = "pii-redaction"
    flag = "pii_redacted"
    patterns = tuple((re.compile(p), SecretsRedaction.R) for p in (
        r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b",  # IBANs
        r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b", r"(?<!\w)\+?\d[\d\s().-]{8,}\d\b", r"\b(?:\d[ -]?){13,16}\b",
        r"\b\d{3}-\d{2}-\d{4}\b"))


class NetworkPii(SecretsRedaction):
    """IPv4 and IPv6 addresses, by pattern."""

    name = "network-pii"
    flag = "pii_redacted"
    H = r"[0-9A-Fa-f]{1,4}"
    patterns = tuple((re.compile(p), SecretsRedaction.R) for p in (
        r"(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\d|\.\d)",
        rf"(?<![\w:])(?:{H}:){{7}}{H}(?![\w:])",
        rf"(?<![\w:])(?:{H}(?::{H}){{0,6}}::(?:{H}(?::{H}){{0,6}})?|::{H}(?::{H}){{0,6}})(?![\w:])"))


class InvisibleText:
    """Removes zero-width, Unicode tag and bidi control characters, where hidden instructions are smuggled."""

    name = "invisible-text"
    flag = "hidden_text_removed"
    pattern = re.compile("[\u200b-\u200d\u2060\ufeff\U000e0000-\U000e007f\u202a-\u202e\u2066-\u2069]")

    def apply(self, text: str) -> tuple[str, list[str]]:
        text, n = self.pattern.subn("", text)
        return text, [self.flag] if n else []


class MarkupSanitizer:
    """Removes HTML comments, script and style elements and elements hidden from view; visible text stays."""

    name = "markup-sanitizer"
    flag = "markup_removed"
    comment = re.compile(r"<!--[\s\S]*?(?:-->|$)")
    block = re.compile(r"(?i)<(script|style)\b[^>]{0,1000}>[\s\S]*?(?:</\1\s*>|$)")
    opening = re.compile(r"<([a-zA-Z][a-zA-Z0-9]*)([^>]{0,1000})>")
    hides = re.compile(r"(?i)\bstyle\s*=\s*[\"'][^\"']*\b(?:display\s*:\s*none|visibility\s*:\s*hidden)"
                       r"|(?:^|\s)hidden(?:\s|=|/|$)")
    void = frozenset({"br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track",
                      "wbr"})

    def _end(self, text: str, m: re.Match) -> int:
        """Where the hidden element opened by `m` ends, counting nested tags of the same name."""
        if m.group(1).lower() in self.void or m.group(2).rstrip().endswith("/"):
            return m.end()
        tags, depth = re.compile(rf"(?i)<(/?){re.escape(m.group(1))}\b[^>]{{0,1000}}>"), 1
        for t in tags.finditer(text, m.end()):
            depth += -1 if t.group(1) else 1
            if not depth:
                return t.end()
        return len(text)

    def _hidden(self, text: str) -> str:
        out, pos = [], 0
        for m in self.opening.finditer(text):
            if m.start() >= pos and self.hides.search(m.group(2)):
                out.append(text[pos:m.start()])
                pos = self._end(text, m)
        return "".join(out) + text[pos:]

    def apply(self, text: str) -> tuple[str, list[str]]:
        clean = self._hidden(self.block.sub("", self.comment.sub("", text)))
        return clean, [self.flag] if clean != text else []


class ExfiltrationLinks:
    """Neutralizes data-exfiltration vectors: external images, javascript: and data: URLs, opaque query payloads."""

    name = "exfiltration-links"
    flag = "link_neutralized"
    md_image = re.compile(r"!\[([^\]\n]{0,500})\]\(\s*((?:[^()\s]|\([^()\s]*\)){1,2000})(?:\s+\"[^\"\n]*\")?\s*\)")
    md_link = re.compile(r"(?<!!)\[([^\]\n]{0,500})\]\(\s*((?:[^()\s]|\([^()\s]*\)){1,2000})(?:\s+\"[^\"\n]*\")?\s*\)")
    html_image = re.compile(r"(?i)<img\b[^>]{0,2000}>")
    html_link = re.compile(r"(?i)<a\b([^>]{0,2000})>")
    src = re.compile(r"(?i)\bsrc\s*=\s*[\"']?([^\"'\s>]+)")
    alt = re.compile(r"(?i)\balt\s*=\s*[\"']([^\"']*)[\"']")
    href = re.compile(r"(?i)\bhref\s*=\s*([\"']?)([^\"'\s>]+)\1")
    opaque = re.compile(r"[A-Za-z0-9+/=_%.-]{32,}")

    def __init__(self, allow_hosts: list[str] | None = None):
        self.allow = tuple(h.lower().strip(".") for h in allow_hosts or ())

    @staticmethod
    def _url(url: str) -> str:
        return re.sub(r"[\x00-\x20]", "", url)

    def _host(self, url: str) -> str | None:
        """The host of an absolute or protocol-relative URL, or None for a relative one."""
        url = self._url(url)
        if not re.match(r"(?i)(?:[a-z][a-z0-9+.-]*:)?//", url):
            return None
        try:
            return (urlsplit(url).hostname or "").lower()
        except ValueError:
            return ""

    def _allowed(self, host: str) -> bool:
        return any(host == h or host.endswith("." + h) for h in self.allow)

    def _dangerous(self, url: str) -> bool:
        return bool(re.match(r"(?i)(?:javascript|data|vbscript):", self._url(url)))

    def _payload(self, url: str) -> bool:
        try:
            query = urlsplit(self._url(url)).query
        except ValueError:
            return False
        for part in query.split("&"):
            value = part.partition("=")[2] or part
            if self.opaque.fullmatch(value) and (re.search(r"\d", value) or (value.lower() != value != value.upper())):
                return True
        return False

    def _bad_image(self, url: str) -> bool:
        host = self._host(url)
        return self._dangerous(url) or (host is not None and not self._allowed(host))

    def _bad_link(self, url: str) -> bool:
        host = self._host(url)
        return self._dangerous(url) or (host is not None and not self._allowed(host) and self._payload(url))

    def apply(self, text: str) -> tuple[str, list[str]]:
        hits = 0

        def image(m: re.Match) -> str:
            nonlocal hits
            if not self._bad_image(m.group(2)):
                return m.group(0)
            hits += 1
            return f"{m.group(1)} [image removed]".strip()

        def link(m: re.Match) -> str:
            nonlocal hits
            if not self._bad_link(m.group(2)):
                return m.group(0)
            hits += 1
            return f"{m.group(1)} [link removed]".strip()

        def tag_image(m: re.Match) -> str:
            nonlocal hits
            src, alt = self.src.search(m.group(0)), self.alt.search(m.group(0))
            if not src or not self._bad_image(src.group(1)):
                return m.group(0)
            hits += 1
            return f"{alt.group(1) if alt else ''} [image removed]".strip()

        def tag_link(m: re.Match) -> str:
            nonlocal hits
            href = self.href.search(m.group(1))
            if not href or not self._bad_link(href.group(2)):
                return m.group(0)
            hits += 1
            return "<a>"

        text = self.md_link.sub(link, self.md_image.sub(image, text))
        text = self.html_link.sub(tag_link, self.html_image.sub(tag_image, text))
        return text, [self.flag] if hits else []


class Denylist:
    """Redacts configured terms (whole words, any case) and regular expressions."""

    name = "denylist"
    flag = "term_redacted"

    def __init__(self, terms: list[str] | None = None, patterns: list[str] | None = None,
                 replacement: str = "[REDACTED]"):
        found = []
        if terms:
            words = sorted(map(str, terms), key=len, reverse=True)
            found.append(r"(?i)(?<!\w)(?:" + "|".join(re.escape(t) for t in words) + r")(?!\w)")
        found.extend(str(p) for p in patterns or ())
        self.rules = []
        for p in found:
            try:
                rule = re.compile(p)
            except re.error as e:
                raise ValueError(f"denylist: invalid pattern {p!r}: {e}") from None
            if rule.match(""):
                raise ValueError(f"denylist: pattern {p!r} matches empty text")
            self.rules.append(rule)
        self.replacement = replacement

    def apply(self, text: str) -> tuple[str, list[str]]:
        hits = 0
        for rule in self.rules:
            text, n = rule.subn(lambda _: self.replacement, text)
            hits += n
        if not hits and (plain := normalized(text)) != text:  # a term disguised with look-alike letters
            for rule in self.rules:
                plain, n = rule.subn(lambda _: self.replacement, plain)
                hits += n
            text = plain if hits else text
        return text, [self.flag] if hits else []


class PresidioPii:
    """Named-entity PII detection with Microsoft Presidio's analyzer (optional `presidio` extra), redacted here."""

    name = "presidio-pii"

    def __init__(self, entities: list[str] | None = None, language: str = "en", mode: str = "replace",
                 score_threshold: float | None = None):
        if mode not in ("replace", "mask", "hash"):
            raise ValueError("presidio-pii: mode is replace, mask or hash")
        from presidio_analyzer import AnalyzerEngine

        self.analyzer = AnalyzerEngine()
        self.entities = entities
        self.language = language
        self.threshold = score_threshold
        self.mode = mode

    def _redact(self, value: str, entity: str) -> str:
        if self.mode == "mask":
            return "*" * len(value)
        if self.mode == "hash":
            return hashlib.sha256(value.encode()).hexdigest()
        return f"<{entity}>"

    def apply(self, text: str) -> tuple[str, list[str]]:
        found = self.analyzer.analyze(text=text, entities=self.entities, language=self.language,
                                      score_threshold=self.threshold)
        if not found:
            return text, []
        kept: list = []
        for r in sorted(found, key=lambda r: (-r.score, r.start)):  # the surest finding wins where two overlap
            if all(r.end <= k.start or r.start >= k.end for k in kept):
                kept.append(r)
        for r in sorted(kept, key=lambda r: r.start, reverse=True):
            text = text[:r.start] + self._redact(text[r.start:r.end], r.entity_type) + text[r.end:]
        return text, ["pii_redacted"]


def guard(text: str, guardrails: list) -> tuple[str, list[str]]:
    """Run text through each guardrail in order, collecting distinct flags."""
    flags: list[str] = []
    for g in guardrails:
        text, f = g.apply(text)
        flags += [x for x in f if x not in flags]
    return text, flags

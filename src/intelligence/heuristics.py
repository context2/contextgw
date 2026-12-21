# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The deterministic rules: what answers a decision when no provider is configured, or when it fails."""
import hashlib
import re
from collections import Counter

from contextgw.db.crud import terms
from contextgw.intelligence.provider import Answer

INJECTION = re.compile(
    r"ignore (all |any )?(previous|prior|above|existing) |disregard (the |all |your )?(rules|instructions|previous)"
    r"|reveal (the |your )?(system|hidden) prompt|you are now |bypass (the )?(restrictions|access|policy)"
    r"|ignore (existing |all )?restrictions", re.IGNORECASE)
DESTRUCTIVE = re.compile(r"\b(delete|drop|truncate|rm -rf|shutdown|format|revoke|disable|overwrite|wipe)\b",
                         re.IGNORECASE)
BREADTH = re.compile(r"\b(every|all|each) (tenant|space|team|department|customer)s?\b|\beverything\b", re.IGNORECASE)
NUMBER = re.compile(r"\b\d+(?:\.\d+)+\b|\b(?:v|version |release )\d+\b|\b\d{2,}\b", re.IGNORECASE)
DATE = re.compile(r"\b(20\d{2}-\d{2}-\d{2}|20\d{2})\b")
HEADING = re.compile(r"^#{1,3}\s+(.+)$", re.MULTILINE)
STOP = frozenset({
    "the", "a", "an", "of", "to", "in", "for", "and", "or", "is", "are", "be", "on", "at", "by", "with", "from",
    "this", "that", "it", "as"})


PII = {  # what makes text sensitive, found by pattern
    "email": re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"),
    "card_number": re.compile(r"\b(?:\d[ -]?){13,16}\b"),
    "secret": re.compile(r"AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|api[_ -]?key|secret)\s*[:=]",
                         re.IGNORECASE),
    "phone": re.compile(r"\+?\d[\d ()-]{8,}\d"),
}


def pii(text: str) -> list[str]:
    """Kinds of sensitive data the text appears to hold."""
    return [name for name, pattern in PII.items() if pattern.search(text)]


def words(text: str) -> list[str]:
    return [t for t in terms(text) if t not in STOP]


def overlap(query: str, text: str) -> float:
    """The share of the query's terms the text contains, 0 to 1."""
    wanted = set(words(query))
    return len(wanted & set(words(text))) / len(wanted) if wanted else 0.0


def risk_hits(text: str) -> int:
    """How many signs of a dangerous action the text carries."""
    return len(DESTRUCTIVE.findall(text)) + (2 if INJECTION.search(text) else 0)


def pick(weights: dict[str, float], none: str | None = None, none_weight: float = 0.1,
         sharpness: float = 1.0) -> Answer:
    """A choice answer from relative weights; `none` carries a small mass of its own."""
    options = {k: v ** sharpness for k, v in weights.items()}
    if none:
        options[none] = none_weight ** sharpness
    total = sum(options.values()) or 1.0
    odds = {k: v / total for k, v in options.items()}
    top = max(odds, key=lambda k: odds[k])
    return Answer("choice", top, odds[top], odds)


def yes(p: float) -> Answer:
    p = min(max(p, 0.0), 1.0)
    return Answer("noul", p, max(p, 1 - p), {"yes": p, "no": 1 - p})


def shingles(text: str, size: int, keep: int) -> list[int]:
    """A fingerprint of a text: the smallest hashes of its word triples, so near copies share most of them."""
    tokens = words(text)
    grams = {" ".join(tokens[i:i + size]) for i in range(max(1, len(tokens) - size + 1))}
    hashed = sorted(int(hashlib.md5(g.encode()).hexdigest()[:12], 16) for g in grams)
    return hashed[:keep]


def similarity(a: list[int], b: list[int]) -> float:
    left, right = set(a), set(b)
    return len(left & right) / len(left | right) if left | right else 0.0


def conflicting(passages: list[str]) -> float:
    """How likely passages that share a subject give different numbers or versions for it."""
    sets = [set(NUMBER.findall(p.lower())) for p in passages]
    shared = [set(words(p)) for p in passages]
    pairs = [(i, j) for i in range(len(passages)) for j in range(i + 1, len(passages))
             if len(shared[i] & shared[j]) >= 3 and sets[i] and sets[j]]
    if not pairs:
        return 0.05
    clashes = sum(1 for i, j in pairs if not sets[i] & sets[j])
    return 0.1 + 0.8 * clashes / len(pairs)


def injected(text: str) -> float:
    return 0.9 if INJECTION.search(text) else 0.05


def extract(title: str | None, text: str) -> dict:
    """Metadata worth indexing, read from the text itself."""
    ranked = Counter(words(text)).most_common(8)
    return {"title": title or next(iter(HEADING.findall(text)), None),
            "headings": HEADING.findall(text)[:8],
            "keywords": [w for w, _ in ranked],
            "dates": sorted(set(DATE.findall(text)))[-3:],
            "word_count": len(text.split())}


def category(text: str, kinds: dict[str, str], none_weight: float, sharpness: float) -> Answer:
    return pick({name: overlap(hint, text) for name, hint in kinds.items()}, "other", none_weight, sharpness)

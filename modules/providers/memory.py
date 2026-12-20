# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Memory providers, mem0-style: how what users say becomes memories that are added, updated or deleted."""
import json
import re
from datetime import UTC, datetime, timedelta

from contextgw.core.model import ISO, Chunk, ContextgwError
from contextgw.db.models import terms
from contextgw.models.llm import LlmPlugin

SLOTS = (("home", re.compile(r"\b(?:i|we)\s+(?:live|moved|relocated|reside|am based|are based)\b", re.IGNORECASE)),
         ("employer", re.compile(r"\b(?:i|we)\s+(?:work|worked|joined)\b", re.IGNORECASE)),
         ("name", re.compile(r"\bmy name is\b|\bcall me\b", re.IGNORECASE)))
MY_THING = re.compile(r"\bmy\s+((?:[a-z]+\s+){0,2}?[a-z]+)\s+(?:is|are)\b", re.IGNORECASE)


def slot(text: str) -> str | None:
    """What a statement is about, when it states one fact a newer statement replaces: where the user lives, works..."""
    for name, pattern in SLOTS:
        if pattern.search(text):
            return name
    thing = MY_THING.search(text)
    return f"my {thing.group(1).lower()}" if thing else None


class VerbatimMemory:
    """Each statement is kept as said; one that nearly repeats a memory, or restates the same fact, replaces it."""

    def plan(self, said: list[str], known: dict[str, str]) -> list[dict]:
        ops = []
        for text in said:
            same = self._near_duplicate(text, known) or self._same_fact(text, known)
            if same:
                ops.append({"op": "update", "id": same, "text": text})
            else:
                ops.append({"op": "add", "text": text})
        return ops

    @staticmethod
    def _same_fact(text: str, known: dict[str, str]) -> str | None:
        """The id of a known memory about the same thing as `text` (where the user lives, their name...), if any."""
        wanted = slot(text)
        return next((memory_id for memory_id, old in known.items() if wanted and slot(old) == wanted), None)

    @staticmethod
    def _near_duplicate(text: str, known: dict[str, str]) -> str | None:
        """The id of a known memory sharing at least 80% of its terms with `text`, if any."""
        new = set(terms(text))
        for memory_id, existing in known.items():
            old = set(terms(existing))
            if len(new & old) >= 0.8 * len(new | old):
                return memory_id
        return None


class LlmMemory(LlmPlugin):
    """An LLM extracts durable facts and reconciles them with what is already remembered."""

    PROMPT = ("You maintain an assistant's long-term memory about its user. Extract durable facts and preferences "
              "from the new messages and reconcile them with the existing memories. Answer with a JSON array only, "
              'of {"op": "add", "text": ...}, {"op": "update", "id": ..., "text": ...} or {"op": "delete", "id": ...}, '
              'adding "importance" from 0 to 1 to adds and updates. Update or delete memories that new facts change '
              "or contradict, and skip what is already known.")

    def digest(self, texts: list[str]) -> str:
        """One short statement keeping what lasts of memories that are about to fade."""
        lines = "\n".join(f"- {t}" for t in texts)
        return self.ask("Merge these old memories about a user into one short statement that keeps the lasting "
                        f"facts and drops the rest. Answer with the statement only.\n{lines}", 200).strip()

    def plan(self, said: list[str], known: dict[str, str]) -> list[dict]:
        memories = "\n".join(f"{i}: {t}" for i, t in known.items()) or "(none)"
        answer = self.ask(f"Existing memories:\n{memories}\n\nNew messages:\n" + "\n".join(said), 500)
        try:
            ops = json.loads(re.sub(r"^```(?:json)?|```$", "", answer.strip(), flags=re.MULTILINE))
        except ValueError:
            raise ContextgwError("unavailable", "the LLM answered with invalid memory operations") from None
        return [op for op in ops if isinstance(op, dict)] if isinstance(ops, list) else []


# What decides which memories are worth keeping, how fast unused ones fade, and how a recall reinforces one.

FLOOR = 0.05  # a memory whose strength fades below this is pruned
KEEP = 0.9  # importance at or above this is never pruned
MIN_WORDS = 3
SMALLTALK = re.compile(r"^(hi|hello|hey|thanks|thank you|ok|okay|yes|no|sure|bye|good (morning|evening))\b[\s\W]*$",
                       re.IGNORECASE)
SECRET = re.compile(r"(api[_-]?key|secret|password|passwd|token)\s*[:=]|-----BEGIN [A-Z ]*PRIVATE KEY"
                    r"|\b(sk|ghp|xox[bp])[-_][A-Za-z0-9_-]{16,}", re.IGNORECASE)
FIRST_PERSON = re.compile(r"\b(i|i'm|i've|my|we|our|me)\b", re.IGNORECASE)
COMMAND = re.compile(r"^(please\s+)?(write|create|show|give|list|explain|summari[sz]e|translate|fix|generate|run"
                     r"|find)\b", re.IGNORECASE)


def worth(text: str) -> bool:
    """Whether a user turn is a durable statement about the user, not chatter, a question, a task or a secret."""
    text = text.strip()
    if len(text.split()) < MIN_WORDS or SMALLTALK.match(text) or SECRET.search(text):
        return False
    if text.endswith("?") or COMMAND.match(text):
        return False
    return bool(FIRST_PERSON.search(text))


def _age_days(metadata: dict, now: datetime) -> float:
    """Days since the memory was last written or recalled."""
    last = max(metadata.get("last_updated") or "", metadata.get("accessed") or "")
    try:
        return max((now - datetime.strptime(last, ISO).replace(tzinfo=UTC)).total_seconds() / 86400, 0.0)
    except ValueError:
        return 0.0


def strength(metadata: dict, now: datetime, half_life: float) -> float:
    """Importance, halved every `half_life` days unused and lifted by each recall (up to +100%); no decay when 0."""
    importance = metadata.get("importance", 0.5)
    if not half_life:
        return importance
    reinforced = 1 + 0.1 * min(metadata.get("hits", 0), 10)
    return importance * 0.5 ** (_age_days(metadata, now) / half_life) * reinforced


def faded(metadata: dict, now: datetime, half_life: float) -> bool:
    """Whether decay has taken a memory below the floor; important and pinned memories never fade."""
    keep = metadata.get("pinned") or metadata.get("importance", 0.5) >= KEEP
    return bool(half_life) and not keep and strength(metadata, now, half_life) < FLOOR


def importance(value) -> float:
    """A planner's rating clamped to 0..1; anything else is 0.5."""
    return min(max(value, 0.0), 1.0) if isinstance(value, int | float) and not isinstance(value, bool) else 0.5


def stale(metadata: dict, now: datetime, ttl: float) -> bool:
    """Whether a memory has gone `ttl` days without a write; pinned memories never do."""
    cutoff = (now - timedelta(days=ttl)).strftime(ISO)
    return bool(ttl) and not metadata.get("pinned") and metadata["last_updated"] < cutoff


def weight(metadata: dict, now: datetime, half_life: float) -> float:
    """How much a memory's relevance counts in recall: 0.5 to 1.5 by its strength."""
    return 0.5 + min(strength(metadata, now, half_life), 1.0)


def reinforce(store, embed, chunks: list[Chunk], now: datetime) -> None:
    """Record that these memories were just recalled, which reinforces them against decay."""
    stamp = now.strftime(ISO)
    store.upsert([Chunk(c.chunk_id, c.document_id, c.space_id, c.text,
                        {**c.metadata, "accessed": stamp, "hits": c.metadata.get("hits", 0) + 1}, c.acl, c.seq)
                  for c in chunks], [embed(c.text) for c in chunks] if embed else None)

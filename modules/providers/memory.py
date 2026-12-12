# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Memory providers, mem0-style: how what users say becomes memories that are added, updated or deleted."""
import json
import re
from datetime import UTC, datetime, timedelta

from contextgw.core.model import ISO, Chunk, ContextgwError
from contextgw.db.models import terms
from contextgw.models.llm import LlmPlugin


class VerbatimMemory:
    """Each statement is kept as said; one that nearly repeats a memory (term-set Jaccard >= 0.8) replaces it."""

    def plan(self, said: list[str], known: dict[str, str]) -> list[dict]:
        ops = []
        for text in said:
            same = self._near_duplicate(text, known)
            if same:
                ops.append({"op": "update", "id": same, "text": text})
            else:
                ops.append({"op": "add", "text": text})
        return ops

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
    """Whether decay has taken a memory below the floor; important memories never fade."""
    return bool(half_life) and metadata.get("importance", 0.5) < KEEP and strength(metadata, now, half_life) < FLOOR


def importance(value) -> float:
    """A planner's rating clamped to 0..1; anything else is 0.5."""
    return min(max(value, 0.0), 1.0) if isinstance(value, int | float) and not isinstance(value, bool) else 0.5


def expired(metadata: dict, now: datetime, ttl: float, half_life: float) -> bool:
    """Whether a memory is past `ttl` days since its last write, or has faded."""
    old = ttl and metadata["last_updated"] < (now - timedelta(days=ttl)).strftime(ISO)
    return bool(old) or faded(metadata, now, half_life)


def weight(metadata: dict, now: datetime, half_life: float) -> float:
    """How much a memory's relevance counts in recall: 0.5 to 1.5 by its strength."""
    return 0.5 + min(strength(metadata, now, half_life), 1.0)


def reinforce(store, embed, chunks: list[Chunk], now: datetime) -> None:
    """Record that these memories were just recalled, which reinforces them against decay."""
    stamp = now.strftime(ISO)
    store.upsert([Chunk(c.chunk_id, c.document_id, c.space_id, c.text,
                        {**c.metadata, "accessed": stamp, "hits": c.metadata.get("hits", 0) + 1}, c.acl, c.seq)
                  for c in chunks], [embed(c.text) for c in chunks] if embed else None)

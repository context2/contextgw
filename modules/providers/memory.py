# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Memory providers, mem0-style: how what users say becomes memories that are added, updated or deleted."""
import json
import re

from contextgw.core.model import ContextgwError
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

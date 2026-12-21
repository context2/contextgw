# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Decision providers: ask a few questions about some content, get normalised answers; Typesafe (Jev) or rules."""
import time
from collections.abc import Callable
from dataclasses import dataclass, field

import httpx

BASE_URL = "https://api.typesafe.ai"
RETRY = {408, 429, 500, 502, 503, 504, 529}


class ProviderError(Exception):
    """The provider could not answer; the engine falls back to its deterministic rules."""


@dataclass
class Answer:
    """One answer in the gateway's own shape, whichever provider gave it."""

    kind: str  # choice | score | noul
    value: str | float  # the chosen option, the score, or the probability of yes
    confidence: float  # 0 to 1; choice: the chosen option's probability, score: its own, noul: the leaning's
    probabilities: dict = field(default_factory=dict)

    def as_dict(self) -> dict:
        return {"kind": self.kind, "value": self.value, "confidence": round(self.confidence, 4),
                "probabilities": {k: round(v, 4) for k, v in self.probabilities.items()}}


@dataclass
class Question:
    """What to decide: Typesafe reads `instructions` and `criteria`; `heuristic` is the rule used without it."""

    kind: str
    instructions: str
    criteria: dict | list | None = None
    heuristic: Callable[[], Answer] | None = None


@dataclass
class Result:
    answers: dict[str, Answer]
    provider: str
    model: str | None = None
    tokens: int = 0
    fallback: bool = False


def answer_from(kind: str, body: dict) -> Answer:
    """A Typesafe answer as an Answer; the provider's own confidence semantics stay in this function."""
    if kind == "noul":
        p = float(body["noul"])
        return Answer("noul", p, max(p, 1 - p), {"yes": p, "no": 1 - p})
    odds = {str(k): float(v) for k, v in (body.get("probabilities") or {}).items()}
    if kind == "choice":
        pick = str(body["choice"])
        return Answer("choice", pick, odds.get(pick, float(body.get("confidence") or 0)), odds)
    return Answer("score", float(body["score"]), float(body.get("confidence") or 0), odds)


class TypesafeProvider:
    """Typesafe's Jev over POST /v1/systemone; retries throttling and overload, never holds a request open."""

    name = "typesafe"

    def __init__(self, api_key: str | None, model: str = "jev-1.16.0", base_url: str = BASE_URL, timeout: float = 30,
                 retries: int = 2, transport: httpx.BaseTransport | None = None, sleep=time.sleep):
        if not api_key:
            raise ProviderError("the typesafe provider needs an api_key")
        self.model, self.retries, self.sleep = model, retries, sleep
        self.client = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout, transport=transport,
                                   headers={"Authorization": f"Bearer {api_key}"})

    def ask(self, state: str, questions: dict[str, Question]) -> Result:
        body = {"model": self.model, "state": state, "questions": {
            name: {"type": q.kind, "instructions": q.instructions,
                   **({"criteria": q.criteria} if q.criteria is not None else {})} for name, q in questions.items()}}
        reply = self._post(body)
        try:
            answers = {name: answer_from(q.kind, reply["answers"][name]) for name, q in questions.items()}
            usage = reply.get("usage") or {}
            return Result(answers, self.name, reply.get("model", self.model),
                          int(usage.get("input_tokens", 0)) + int(usage.get("output_tokens", 0)))
        except (KeyError, TypeError, ValueError) as e:
            raise ProviderError(f"typesafe sent an answer in a shape the gateway does not know: {e!r}") from None

    def _post(self, body: dict) -> dict:
        wait = 0.5
        for attempt in range(self.retries + 1):
            try:
                reply = self.client.post("/v1/systemone", json=body)
            except httpx.HTTPError as e:
                if attempt == self.retries:
                    raise ProviderError(f"typesafe is unreachable: {type(e).__name__}") from None
            else:
                if reply.status_code == 200:
                    try:
                        return reply.json()
                    except ValueError:
                        raise ProviderError("typesafe sent a reply that is not JSON") from None
                if reply.status_code not in RETRY or attempt == self.retries:
                    raise ProviderError(f"typesafe answered {reply.status_code}")
                wait = max(wait, _retry_after(reply))
            self.sleep(min(wait, 5.0))
            wait *= 2
        raise ProviderError("typesafe did not answer")  # unreachable: the loop returns or raises

    def close(self) -> None:
        self.client.close()


def _retry_after(reply: httpx.Response) -> float:
    try:
        return float(reply.headers.get("retry-after", 0))
    except ValueError:
        return 0.0


class RulesProvider:
    """The deterministic fallback: each question's own heuristic, with no network and no cost."""

    name = "rules"
    model = None

    def ask(self, state: str, questions: dict[str, Question]) -> Result:
        answers = {}
        for name, q in questions.items():
            if q.heuristic is None:
                raise ProviderError(f"no rule answers '{name}'")
            answers[name] = q.heuristic()
        return Result(answers, self.name, fallback=True)

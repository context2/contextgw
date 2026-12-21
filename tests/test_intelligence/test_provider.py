# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import httpx
import pytest

from contextgw.intelligence.provider import ProviderError, Question, RulesProvider, TypesafeProvider
from tests.test_intelligence.conftest import asked, reply, typesafe

CHOICE = {"type": "choice", "choice": "engineering", "confidence": 0.8,
          "probabilities": {"engineering": 0.9, "company": 0.1}}


def test_a_choice_noul_and_score_come_back_in_one_shape():
    def handler(request):
        assert request.url.path == "/v1/systemone" and request.headers["authorization"] == "Bearer test-key"
        body = asked(request)
        assert body["model"] == "jev-1.16.0" and body["state"] == "deploy a service"
        assert body["questions"]["pick"]["criteria"] == {"engineering": "x", "company": "y"}
        return reply({"pick": CHOICE, "ok": {"type": "noul", "noul": 0.2},
                      "level": {"type": "score", "score": 1.5, "confidence": 0.4,
                                "probabilities": {"1": 0.5, "2": 0.5}}})

    out = typesafe(handler).ask("deploy a service", {
        "pick": Question("choice", "where?", {"engineering": "x", "company": "y"}),
        "ok": Question("noul", "fine?"), "level": Question("score", "how bad?", ["a", "b", "c"])})
    pick, ok, level = out.answers["pick"], out.answers["ok"], out.answers["level"]
    assert (pick.value, pick.confidence) == ("engineering", 0.9)  # the probability of the chosen option
    assert ok.value == 0.2 and ok.confidence == pytest.approx(0.8)  # a noul has no confidence: its leaning stands in
    assert level.value == 1.5 and level.confidence == 0.4
    assert out.provider == "typesafe" and out.tokens == 10 and not out.fallback


def test_throttling_is_retried_and_then_answered():
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) == 1:
            return httpx.Response(429, headers={"retry-after": "1"})
        return reply({"ok": {"type": "noul", "noul": 1}})

    assert typesafe(handler).ask("s", {"ok": Question("noul", "?")}).answers["ok"].value == 1.0 and len(calls) == 2


@pytest.mark.parametrize("status", [401, 422, 500])
def test_a_refusal_or_exhausted_retries_raises(status):
    with pytest.raises(ProviderError, match=str(status)):
        typesafe(lambda r: httpx.Response(status), retries=1).ask("s", {"ok": Question("noul", "?")})


def test_an_unknown_answer_shape_is_a_provider_error():
    with pytest.raises(ProviderError, match="shape"):
        typesafe(lambda r: reply({"ok": {"type": "noul"}})).ask("s", {"ok": Question("noul", "?")})


def test_the_provider_needs_a_key():
    with pytest.raises(ProviderError, match="api_key"):
        TypesafeProvider(None)


def test_rules_need_a_heuristic_for_every_question():
    with pytest.raises(ProviderError):
        RulesProvider().ask("s", {"ok": Question("noul", "?")})

# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import pytest

from contextgw.core.model import ContextgwError
from contextgw.intelligence import policy as pol


def test_a_policy_starts_from_the_configured_defaults_and_is_checked():
    got = pol.parse({"context-routing": {"threshold": 0.5}})["context_routing"]
    assert got.threshold == 0.5 and got.fallback == "manual_selection"
    for bad in ({"nonsense": {}}, {"context_routing": {"threshold": 2}}, {"context_routing": {"fallback": "x"}}):
        with pytest.raises(ContextgwError, match="policy"):
            pol.parse(bad)


def test_a_space_policy_wins_over_the_type_policy():
    policies = pol.parse({"context_routing": {"threshold": 0.5}, "context_routing:finance": {"threshold": 0.99}})
    assert pol.lookup(policies, "context_routing", "finance").threshold == 0.99
    assert pol.lookup(policies, "context_routing", "company").threshold == 0.5
    assert pol.lookup({}, "lifecycle").threshold == pol.DEFAULTS["lifecycle"].threshold


def test_the_outcome_is_the_fallback_below_the_threshold_or_without_a_provider():
    policy = pol.Policy(threshold=0.8, fallback="human_review")
    assert pol.outcome(policy, 0.9) == "accepted"
    assert pol.outcome(policy, 0.7) == "human_review"
    assert pol.outcome(policy, 0.99, provider_failed=True) == "human_review"
    assert pol.outcome(pol.Policy(enabled=False), 1) == "disabled"
